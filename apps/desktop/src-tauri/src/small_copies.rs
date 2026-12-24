//! Keeps the small copies that the page makes of photos, so that the same photos open faster the next time. The page
//! names a photo by its file name, size and date. It reads no photo here, and no other file.

use std::fs::{self, File};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::SystemTime;

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State};

/// Room for well over 10,000 photos. Beyond it, those that were not used for the longest time go.
const MOST_BYTES: u64 = 100_000_000;
/// One is 5 to 10 kB. The largest possible, 128 x 128 see-through pixels as PNG, is under 70 kB.
const MOST_BYTES_OF_ONE: usize = 100_000;
const MOST_BYTES_OF_KEY: usize = 4096;

/// How many bytes are kept, once that is known. The lock lets one at a time change the folder.
#[derive(Default)]
pub struct SmallCopies(Mutex<Option<u64>>);

#[derive(Debug, Default, PartialEq, Serialize)]
pub struct Size {
    count: u64,
    bytes: u64,
}

impl SmallCopies {
    fn lock(&self) -> MutexGuard<'_, Option<u64>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn keep(&self, folder: &Path, key: &str, copy: &[u8], most_bytes: u64) -> io::Result<()> {
        if copy.len() > MOST_BYTES_OF_ONE || key.len() > MOST_BYTES_OF_KEY {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let mut kept = self.lock();
        fs::create_dir_all(folder)?;
        let path = path_of(folder, key);
        let before = fs::metadata(&path).map_or(0, |file| file.len());
        // The key is in it, because two keys can have the same file. The lengths tell when a part is missing.
        let lengths = [key.len(), copy.len()].map(|length| u32::try_from(length).unwrap_or(0));
        let mut bytes = lengths.map(u32::to_le_bytes).concat();
        bytes.extend_from_slice(key.as_bytes());
        bytes.extend_from_slice(copy);
        // Renamed when complete, so a full disk leaves no half of one.
        let unfinished = path.with_extension("unfinished");
        if let Err(error) = fs::write(&unfinished, &bytes).and_then(|()| fs::rename(&unfinished, &path)) {
            let _ = fs::remove_file(&unfinished);
            return Err(error);
        }
        let total = match *kept {
            Some(total) => (total + bytes.len() as u64).saturating_sub(before),
            None => size_of(&all_in(folder)?).bytes,
        };
        *kept = Some(if total > most_bytes {
            remove_oldest(folder, most_bytes / 5 * 4)?
        } else {
            total
        });
        Ok(())
    }

    fn remove_all(&self, folder: &Path) -> io::Result<()> {
        let mut kept = self.lock();
        *kept = None;
        match fs::remove_dir_all(folder) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        }
    }
}

fn path_of(folder: &Path, key: &str) -> PathBuf {
    let mut hasher = DefaultHasher::new();
    key.hash(&mut hasher);
    folder.join(format!("{:016x}", hasher.finish()))
}

fn read(folder: &Path, key: &str) -> Option<Vec<u8>> {
    let path = path_of(folder, key);
    let bytes = fs::read(&path).ok()?;
    let (key_length, rest) = bytes.split_first_chunk::<4>()?;
    let (copy_length, rest) = rest.split_first_chunk::<4>()?;
    let (found, copy) = rest.split_at_checked(u32::from_le_bytes(*key_length) as usize)?;
    if found != key.as_bytes() || copy.len() != u32::from_le_bytes(*copy_length) as usize {
        return None;
    }
    // It was used now, so it is not among the oldest.
    let _ = File::options()
        .append(true)
        .open(&path)
        .and_then(|file| file.set_modified(SystemTime::now()));
    Some(copy.to_vec())
}

struct Copy {
    path: PathBuf,
    bytes: u64,
    used_at: SystemTime,
}

fn all_in(folder: &Path) -> io::Result<Vec<Copy>> {
    let entries = match fs::read_dir(folder) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(vec![]),
        entries => entries?,
    };
    Ok(entries
        .filter_map(|entry| {
            let entry = entry.ok()?;
            let about = entry.metadata().ok()?;
            Some(Copy {
                path: entry.path(),
                bytes: about.len(),
                used_at: about.modified().ok()?,
            })
        })
        .collect())
}

fn size_of(copies: &[Copy]) -> Size {
    Size {
        count: copies.len() as u64,
        bytes: copies.iter().map(|copy| copy.bytes).sum(),
    }
}

/// Gives how many bytes are left.
fn remove_oldest(folder: &Path, most_bytes: u64) -> io::Result<u64> {
    let mut copies = all_in(folder)?;
    copies.sort_by_key(|copy| copy.used_at);
    let mut total = size_of(&copies).bytes;
    for copy in copies {
        if total <= most_bytes {
            break;
        }
        if fs::remove_file(&copy.path).is_ok() {
            total -= copy.bytes;
        }
    }
    Ok(total)
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_cache_dir().map_err(text)?.join("small-copies"))
}

fn text(error: impl ToString) -> String {
    error.to_string()
}

/// Empty when there is none.
#[tauri::command(async)]
pub fn read_small_copy(app: AppHandle, key: &str) -> Result<Response, String> {
    Ok(Response::new(read(&folder(&app)?, key).unwrap_or_default()))
}

/// The copy is the request's body. The header `key` names the photo.
#[tauri::command(async)]
pub fn keep_small_copy(app: AppHandle, copies: State<SmallCopies>, request: Request) -> Result<(), String> {
    let InvokeBody::Raw(copy) = request.body() else {
        return Err("no bytes".into());
    };
    let key = request
        .headers()
        .get("key")
        .and_then(|key| key.to_str().ok())
        .ok_or("no key")?;
    let folder = folder(&app)?;
    // Whole photos need the room more.
    if crate::room::room_in(&folder).map_err(text)? < MOST_BYTES {
        return Err("no room".into());
    }
    copies.keep(&folder, key, copy, MOST_BYTES).map_err(text)
}

#[tauri::command(async)]
pub fn small_copies_size(app: AppHandle) -> Result<Size, String> {
    Ok(size_of(&all_in(&folder(&app)?).map_err(text)?))
}

#[tauri::command(async)]
pub fn remove_small_copies(app: AppHandle, copies: State<SmallCopies>) -> Result<(), String> {
    copies.remove_all(&folder(&app)?).map_err(text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    /// Not there yet, and removed at the end.
    struct Folder(PathBuf);

    impl Folder {
        fn new(name: &str) -> Self {
            Self(std::env::temp_dir().join(format!("quilto-copies-{name}-{}", std::process::id())))
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn gives_back_what_was_kept_until_it_is_removed() {
        let folder = Folder::new("kept");
        let copies = SmallCopies::default();
        assert_eq!(read(&folder.0, "one"), None);
        assert_eq!(size_of(&all_in(&folder.0).unwrap()), Size::default());
        copies.keep(&folder.0, "one", b"first", MOST_BYTES).unwrap();
        copies.keep(&folder.0, "one", b"second", MOST_BYTES).unwrap();
        copies.keep(&folder.0, "../../two", b"2", MOST_BYTES).unwrap();
        assert_eq!(read(&folder.0, "one").unwrap(), b"second");
        assert_eq!(read(&folder.0, "../../two").unwrap(), b"2");
        let size = size_of(&all_in(&folder.0).unwrap());
        assert_eq!(size.count, 2);
        assert_eq!(*copies.lock(), Some(size.bytes));
        copies.remove_all(&folder.0).unwrap();
        copies.remove_all(&folder.0).unwrap();
        assert_eq!(read(&folder.0, "one"), None);
        assert!(!folder.0.exists());
    }

    #[test]
    fn never_gives_the_copy_of_another_photo_or_a_broken_file() {
        let folder = Folder::new("other");
        SmallCopies::default()
            .keep(&folder.0, "one", b"first", MOST_BYTES)
            .unwrap();
        fs::rename(path_of(&folder.0, "one"), path_of(&folder.0, "other")).unwrap();
        assert_eq!(read(&folder.0, "other"), None);
        let whole = b"\x03\0\0\0\x05\0\0\0onefirst";
        fs::write(path_of(&folder.0, "one"), whole).unwrap();
        assert_eq!(read(&folder.0, "one").unwrap(), b"first");
        let longer = [&whole[..], b"!"].concat();
        let cut = (0..whole.len()).map(|length| &whole[..length]);
        for broken in cut.chain([&longer[..], b"\xff\xff\xff\xff\x05\0\0\0onefirst"]) {
            fs::write(path_of(&folder.0, "one"), broken).unwrap();
            assert_eq!(read(&folder.0, "one"), None);
        }
    }

    #[test]
    fn removes_the_ones_not_used_for_longest() {
        let folder = Folder::new("oldest");
        let copies = SmallCopies::default();
        for (key, age) in [("used", 40), ("old", 30), ("newer", 20), ("new", 10)] {
            copies.keep(&folder.0, key, &[7; 100], MOST_BYTES).unwrap();
            let file = File::options().append(true).open(path_of(&folder.0, key)).unwrap();
            file.set_modified(SystemTime::now() - Duration::from_secs(age)).unwrap();
        }
        assert!(read(&folder.0, "used").is_some());
        // Each takes a little over 100 bytes, so four fit and a fifth doesn't. Three are left.
        copies.keep(&folder.0, "last", &[7; 100], 450).unwrap();
        let left = |key| read(&folder.0, key).is_some();
        assert_eq!(
            ["old", "newer", "new", "used", "last"].map(left),
            [false, false, true, true, true]
        );
        assert_eq!(*copies.lock(), Some(size_of(&all_in(&folder.0).unwrap()).bytes));
    }

    #[test]
    fn refuses_what_is_no_small_copy() {
        let folder = Folder::new("large");
        let copies = SmallCopies::default();
        assert!(
            copies
                .keep(&folder.0, "one", &vec![0; MOST_BYTES_OF_ONE + 1], MOST_BYTES)
                .is_err()
        );
        assert!(
            copies
                .keep(&folder.0, &"k".repeat(MOST_BYTES_OF_KEY + 1), b"1", MOST_BYTES)
                .is_err()
        );
        assert!(!folder.0.exists());
    }
}
