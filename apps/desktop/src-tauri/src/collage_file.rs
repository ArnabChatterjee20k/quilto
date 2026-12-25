//! Hands the page the collage file that the person opened outside of it: with a double click, or by dropping it on the app's
//! icon. The page can't name a file, so it can read this one and nothing else.

use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde::Serialize;
use tauri::ipc::Response;
use tauri::{AppHandle, Manager, State};

const ENDING: &str = "quilto";
const MOST_BYTES_AT_ONCE: u64 = 8 * 1024 * 1024;

/// The file that was opened last.
#[derive(Default)]
pub struct GivenFile(Mutex<Given>);

#[derive(Default)]
struct Given {
    /// Goes up with each file, so nothing that is asked about an earlier one is answered with this one.
    number: u32,
    /// Until the page took it.
    waiting: Option<io::Result<PathBuf>>,
    /// Only its path, because a disk with an open file can't be ejected.
    taken: Option<PathBuf>,
}

fn open(path: &Path) -> io::Result<File> {
    // Asked first, because opening something else, such as a pipe, can wait forever.
    if fs::metadata(path)?.is_file() {
        File::open(path)
    } else {
        Err(io::ErrorKind::InvalidInput.into())
    }
}

#[derive(Debug, PartialEq, Serialize)]
pub struct TakenFile {
    file: u32,
    name: String,
    size: u64,
}

impl GivenFile {
    fn lock(&self) -> MutexGuard<'_, Given> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn give(&self, path: &Path) {
        let file = open(path).map(|_| path.to_path_buf());
        let mut given = self.lock();
        given.number += 1;
        given.waiting = Some(file);
        given.taken = None;
    }

    /// Only once, because the page starts again with the collage.
    fn take(&self) -> io::Result<Option<TakenFile>> {
        let mut given = self.lock();
        let Some(path) = given.waiting.take().transpose()? else {
            return Ok(None);
        };
        let size = fs::metadata(&path)?.len();
        let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
        given.taken = Some(path);
        Ok(Some(TakenFile {
            file: given.number,
            name,
            size,
        }))
    }

    fn read(&self, number: u32, start: u64, end: u64) -> io::Result<Vec<u8>> {
        let given = self.lock();
        let is_right = number == given.number && start <= end && end - start <= MOST_BYTES_AT_ONCE;
        let path = given
            .taken
            .as_ref()
            .filter(|_| is_right)
            .ok_or(io::ErrorKind::InvalidInput)?;
        let mut file = open(path)?;
        file.seek(SeekFrom::Start(start))?;
        let mut bytes = Vec::new();
        file.take(end - start).read_to_end(&mut bytes)?;
        Ok(bytes)
    }
}

pub fn is_collage(path: &Path) -> bool {
    path.extension()
        .is_some_and(|ending| ending.eq_ignore_ascii_case(ENDING))
}

/// The first collage among the arguments that the app was started with.
pub fn among(arguments: impl IntoIterator<Item = impl Into<PathBuf>>, folder: &Path) -> Option<PathBuf> {
    let mut paths = arguments.into_iter().skip(1).map(Into::into);
    let named = paths.find(|path: &PathBuf| is_collage(path))?;
    Some(folder.join(named))
}

/// The page asks for it when it starts, and when it is told here.
pub fn give(app: &AppHandle, path: &Path) {
    app.state::<GivenFile>().give(path);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.eval("window.openCollageFile?.()");
    }
}

fn text(error: impl ToString) -> String {
    error.to_string()
}

#[tauri::command(async)]
pub fn take_collage_file(given: State<GivenFile>) -> Result<Option<TakenFile>, String> {
    given.take().map_err(text)
}

#[tauri::command(async)]
pub fn read_collage_file(given: State<GivenFile>, file: u32, start: u64, end: u64) -> Result<Response, String> {
    given.read(file, start, end).map(Response::new).map_err(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A file that is removed at the end.
    struct Collage(PathBuf);

    impl Collage {
        fn new(name: &str, contents: &str) -> Self {
            let path = std::env::temp_dir().join(format!("quilto-{name}-{}.quilto", std::process::id()));
            fs::write(&path, contents).unwrap();
            Self(path)
        }
    }

    impl Drop for Collage {
        fn drop(&mut self) {
            let _ = fs::remove_file(&self.0);
        }
    }

    #[test]
    fn gives_a_file_once_and_reads_only_that_one() {
        let (first, second) = (Collage::new("first", "0123456789"), Collage::new("second", "abc"));
        let given = GivenFile::default();
        assert_eq!(given.take().unwrap(), None);
        assert!(given.read(0, 0, 1).is_err());
        given.give(&first.0);
        assert!(given.read(1, 0, 1).is_err(), "before it was taken");
        let taken = |file, size, collage: &Collage| {
            let name = collage.0.file_name().unwrap().to_str().unwrap().to_owned();
            Some(TakenFile { file, name, size })
        };
        assert_eq!(given.take().unwrap(), taken(1, 10, &first));
        assert_eq!(given.take().unwrap(), None);
        assert_eq!(given.read(1, 2, 5).unwrap(), b"234");
        assert_eq!(given.read(1, 8, 20).unwrap(), b"89");
        assert!(given.read(1, 5, 2).is_err());
        assert!(given.read(1, 0, MOST_BYTES_AT_ONCE + 1).is_err());
        given.give(&second.0);
        assert!(given.read(1, 0, 1).is_err(), "the earlier one");
        assert_eq!(given.take().unwrap(), taken(2, 3, &second));
        assert!(given.read(1, 0, 1).is_err(), "the earlier one");
        assert_eq!(given.read(2, 0, 3).unwrap(), b"abc");
        fs::remove_file(&second.0).unwrap();
        assert!(given.read(2, 0, 3).is_err(), "it was kept open");
    }

    #[test]
    fn says_once_that_a_file_is_gone_or_is_none() {
        let given = GivenFile::default();
        for path in [std::env::temp_dir().join("quilto-gone.quilto"), std::env::temp_dir()] {
            given.give(&path);
            assert!(given.take().is_err());
            assert_eq!(given.take().unwrap(), None);
        }
    }

    #[test]
    fn finds_the_collage_among_the_arguments() {
        let folder = Path::new("/photos");
        let found = |arguments: &[&str]| among(arguments, folder);
        assert_eq!(found(&["quilto"]), None);
        assert_eq!(found(&["app.quilto", "a.jpg", "--quilto"]), None);
        assert_eq!(
            found(&["quilto", "a.jpg", "Lake days.QUILTO", "b.quilto"]),
            Some(folder.join("Lake days.QUILTO"))
        );
        let elsewhere = std::env::temp_dir().join("c.quilto");
        assert_eq!(among([Path::new("quilto"), &elsewhere], folder), Some(elsewhere));
    }
}
