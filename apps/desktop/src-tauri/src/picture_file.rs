//! Writes a collage to the file that the person picked in the system's own dialog, and nowhere else.

use std::ffi::OsStr;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request};
use tauri::{State, WebviewWindow};

use crate::closing::Questions;
#[cfg(target_os = "linux")]
use crate::linux::ask_for_file;

/// Why nothing was saved, in the names that the page's `saveFile` promises.
#[derive(Debug, PartialEq, Serialize)]
pub enum Problem {
    #[serde(rename = "QuotaExceededError")]
    DiskIsFull,
    #[serde(rename = "NoModificationAllowedError")]
    FolderNotWritable,
    #[serde(rename = "UnknownError")]
    Other,
}

impl From<io::Error> for Problem {
    fn from(error: io::Error) -> Self {
        eprintln!("The picture was not saved: {error}");
        match error.kind() {
            io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded | io::ErrorKind::FileTooLarge => Self::DiskIsFull,
            io::ErrorKind::PermissionDenied | io::ErrorKind::ReadOnlyFilesystem => Self::FolderNotWritable,
            _ => Self::Other,
        }
    }
}

/// The picture being saved now, if any. A canceled one can still be on its way, so each has a number.
#[derive(Default)]
pub struct OpenPicture(Mutex<Option<(u32, UnfinishedPicture)>>);

impl OpenPicture {
    fn lock(&self) -> MutexGuard<'_, Option<(u32, UnfinishedPicture)>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Replaces one that was never finished. Gives the number of the new one.
    fn open(&self, chosen: PathBuf) -> io::Result<u32> {
        static LAST_NUMBER: AtomicU32 = AtomicU32::new(0);
        let number = LAST_NUMBER.fetch_add(1, Ordering::Relaxed) + 1;
        let mut open = self.lock();
        // First removes the earlier one, because it can have the same name.
        *open = None;
        *open = Some((number, UnfinishedPicture::create(chosen)?));
        Ok(number)
    }

    fn write(&self, number: u32, bytes: &[u8]) -> io::Result<()> {
        match &mut *self.lock() {
            Some((open, picture)) if *open == number => picture.file.write_all(bytes),
            _ => Err(discarded()),
        }
    }

    fn finish(&self, number: u32) -> io::Result<()> {
        let file = match &*self.lock() {
            Some((open, picture)) if *open == number => picture.file.try_clone()?,
            _ => return Err(discarded()),
        };
        // Can take long on a slow disk. It can be discarded meanwhile.
        file.sync_all()?;
        match self.lock().take_if(|(open, _)| *open == number) {
            Some((_, picture)) => fs::rename(&picture.unfinished, &picture.chosen),
            None => Err(discarded()),
        }
    }

    fn discard(&self, number: u32) {
        self.lock().take_if(|(open, _)| *open == number);
    }

    /// Before the app ends, which drops nothing by itself.
    pub fn discard_any(&self) {
        *self.lock() = None;
    }
}

fn discarded() -> io::Error {
    io::Error::other("it was discarded")
}

/// Written next to the chosen file and renamed when complete, so a full disk can't destroy an earlier picture.
struct UnfinishedPicture {
    chosen: PathBuf,
    unfinished: PathBuf,
    file: File,
}

impl UnfinishedPicture {
    fn create(chosen: PathBuf) -> io::Result<Self> {
        let mut name = OsStr::new(".").to_owned();
        name.push(chosen.file_name().ok_or(io::ErrorKind::InvalidInput)?);
        name.push(format!(".{}.unfinished", std::process::id()));
        let unfinished = chosen.with_file_name(name);
        // Never through a file or link that is already there.
        let file = OpenOptions::new().write(true).create_new(true).open(&unfinished)?;
        Ok(Self {
            chosen,
            unfinished,
            file,
        })
    }
}

impl Drop for UnfinishedPicture {
    /// A finished one is gone already.
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.unfinished);
    }
}

/// The place the person picked.
#[derive(Serialize)]
pub struct ChosenPlace {
    picture: u32,
    /// Its name.
    folder: String,
}

/// The ending of a file name. Nothing when this is no name for a file.
fn ending_of(name: &str) -> Option<&str> {
    let path = Path::new(name);
    if path.file_name() != Some(OsStr::new(name)) || name.contains(char::is_control) {
        return None;
    }
    path.extension()?.to_str()
}

/// Gives nothing when the person closed the dialog, or the app.
#[tauri::command(async)]
pub fn choose_picture_file(
    window: WebviewWindow,
    questions: State<Questions>,
    open: State<OpenPicture>,
    name: &str,
) -> Result<Option<ChosenPlace>, Problem> {
    let ending = ending_of(name).ok_or(io::Error::from(io::ErrorKind::InvalidFilename))?;
    let Some(chosen) = questions.ask_for_file(|| ask_for_file(&window, name, ending))? else {
        return Ok(None);
    };
    let folder = chosen
        .parent()
        .and_then(Path::file_name)
        .unwrap_or(OsStr::new("the folder you picked"))
        .to_string_lossy()
        .into_owned();
    let picture = open.open(chosen)?;
    Ok(Some(ChosenPlace { picture, folder }))
}

#[cfg(not(target_os = "linux"))]
fn ask_for_file(window: &WebviewWindow, name: &str, ending: &str) -> Option<PathBuf> {
    use tauri_plugin_dialog::DialogExt;

    let dialog = window.dialog().file().set_parent(window).set_file_name(name);
    let chosen = dialog
        .add_filter(ending.to_uppercase(), &[ending])
        .blocking_save_file()?;
    chosen.into_path().ok()
}

/// Adds the bytes in the request's body to the end. The header `picture` has the number.
#[tauri::command(async)]
pub fn write_picture(open: State<OpenPicture>, request: Request) -> Result<(), Problem> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(Problem::Other);
    };
    let number = request
        .headers()
        .get("picture")
        .and_then(|value| value.to_str().ok()?.parse().ok());
    Ok(open.write(number.ok_or(Problem::Other)?, bytes)?)
}

#[tauri::command(async)]
pub fn finish_picture(open: State<OpenPicture>, picture: u32) -> Result<(), Problem> {
    Ok(open.finish(picture)?)
}

#[tauri::command(async)]
pub fn discard_picture(open: State<OpenPicture>, picture: u32) {
    open.discard(picture);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A new empty folder, removed at the end.
    struct Folder(PathBuf);

    impl Folder {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!("quilto-{name}-{}", std::process::id()));
            fs::create_dir(&path).unwrap();
            Self(path)
        }
        fn names(&self) -> Vec<String> {
            let mut names: Vec<_> = fs::read_dir(&self.0)
                .unwrap()
                .map(|entry| entry.unwrap().file_name().into_string().unwrap())
                .collect();
            names.sort();
            names
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn replaces_the_chosen_file_only_when_complete() {
        let folder = Folder::new("complete");
        let chosen = folder.0.join("collage.png");
        fs::write(&chosen, "earlier").unwrap();
        let open = OpenPicture::default();
        let picture = open.open(chosen.clone()).unwrap();
        open.write(picture, b"new ").unwrap();
        open.write(picture, b"picture").unwrap();
        assert_eq!(fs::read(&chosen).unwrap(), b"earlier");
        open.finish(picture).unwrap();
        assert_eq!(fs::read(&chosen).unwrap(), b"new picture");
        assert_eq!(folder.names(), ["collage.png"]);
    }

    #[test]
    fn leaves_nothing_behind_when_discarded() {
        let folder = Folder::new("discarded");
        let chosen = folder.0.join("collage.png");
        fs::write(&chosen, "earlier").unwrap();
        let open = OpenPicture::default();
        let picture = open.open(chosen.clone()).unwrap();
        open.write(picture, b"half").unwrap();
        open.discard(picture);
        assert!(open.write(picture, b"more").is_err());
        assert!(open.finish(picture).is_err());
        assert_eq!(fs::read(&chosen).unwrap(), b"earlier");
        assert_eq!(folder.names(), ["collage.png"]);
    }

    #[test]
    fn leaves_nothing_behind_when_the_app_ends() {
        let folder = Folder::new("ends");
        let chosen = folder.0.join("collage.png");
        fs::write(&chosen, "earlier").unwrap();
        let open = OpenPicture::default();
        open.discard_any();
        let picture = open.open(chosen.clone()).unwrap();
        open.write(picture, b"half").unwrap();
        open.discard_any();
        assert!(open.finish(picture).is_err());
        assert_eq!(fs::read(&chosen).unwrap(), b"earlier");
        assert_eq!(folder.names(), ["collage.png"]);
    }

    #[test]
    fn keeps_what_is_left_of_a_canceled_picture_out_of_the_next() {
        let folder = Folder::new("next");
        let open = OpenPicture::default();
        let canceled = open.open(folder.0.join("canceled.png")).unwrap();
        let next = open.open(folder.0.join("next.png")).unwrap();
        assert!(open.write(canceled, b"canceled").is_err());
        assert!(open.finish(canceled).is_err());
        open.discard(canceled);
        open.write(next, b"next").unwrap();
        open.finish(next).unwrap();
        assert_eq!(fs::read(folder.0.join("next.png")).unwrap(), b"next");
        assert_eq!(folder.names(), ["next.png"]);
    }

    #[test]
    fn never_writes_over_another_file_on_the_way() {
        let folder = Folder::new("another");
        let chosen = folder.0.join("collage.png");
        let first = UnfinishedPicture::create(chosen.clone()).unwrap();
        assert!(UnfinishedPicture::create(chosen).is_err());
        assert!(first.unfinished.exists());
    }

    #[test]
    fn takes_only_names_that_a_file_can_have() {
        assert_eq!(ending_of("Lake days, story.png"), Some("png"));
        assert_eq!(ending_of("Été 🎉 v1.2.jpg"), Some("jpg"));
        for name in [
            "", ".", "..", "collage", ".png", "a/b.png", "/b.png", "b.png/", "a\0b.png", "a\nb.png", "b.png\0",
        ] {
            assert_eq!(ending_of(name), None, "{name:?}");
        }
    }

    #[test]
    fn says_what_the_person_can_change() {
        assert_eq!(
            Problem::from(io::Error::from(io::ErrorKind::StorageFull)),
            Problem::DiskIsFull
        );
        assert_eq!(
            Problem::from(io::Error::from(io::ErrorKind::PermissionDenied)),
            Problem::FolderNotWritable
        );
        assert_eq!(
            serde_json::to_string(&Problem::DiskIsFull).unwrap(),
            "\"QuotaExceededError\""
        );
    }
}
