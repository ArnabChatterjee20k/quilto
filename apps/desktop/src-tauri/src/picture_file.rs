//! Writes a collage to the file that the person picked in the system's own dialog, and nowhere else.

use std::ffi::OsStr;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request};
use tauri::{State, Window};
use tauri_plugin_dialog::DialogExt;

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
            io::ErrorKind::StorageFull
            | io::ErrorKind::QuotaExceeded
            | io::ErrorKind::FileTooLarge => Self::DiskIsFull,
            io::ErrorKind::PermissionDenied | io::ErrorKind::ReadOnlyFilesystem => {
                Self::FolderNotWritable
            }
            _ => Self::Other,
        }
    }
}

/// The picture being saved now, if any.
#[derive(Default)]
pub struct OpenPicture(Mutex<Option<UnfinishedPicture>>);

impl OpenPicture {
    fn lock(&self) -> MutexGuard<'_, Option<UnfinishedPicture>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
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
        let file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&unfinished)?;
        Ok(Self {
            chosen,
            unfinished,
            file,
        })
    }

    fn finish(self) -> io::Result<()> {
        self.file.sync_all()?;
        fs::rename(&self.unfinished, &self.chosen)
    }
}

impl Drop for UnfinishedPicture {
    /// After `finish` it is gone already.
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.unfinished);
    }
}

/// Gives the name of the folder the person picked, or nothing when they closed the dialog.
#[tauri::command(async)]
pub fn choose_picture_file(
    window: Window,
    picture: State<OpenPicture>,
    name: &str,
) -> Result<Option<String>, Problem> {
    let suggested = Path::new(name)
        .file_name()
        .unwrap_or(OsStr::new("collage.png"))
        .to_string_lossy();
    let ending = Path::new(&*suggested)
        .extension()
        .unwrap_or_default()
        .to_string_lossy();
    let dialog = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_file_name(&*suggested)
        .add_filter(ending.to_uppercase(), &[&*ending]);
    let Some(chosen) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let chosen = chosen.into_path().map_err(|_| Problem::Other)?;
    let folder = chosen
        .parent()
        .and_then(Path::file_name)
        .unwrap_or(OsStr::new("the folder you picked"))
        .to_string_lossy()
        .into_owned();
    let mut open = picture.lock();
    // First removes one that was never finished, because it can have the same name.
    *open = None;
    *open = Some(UnfinishedPicture::create(chosen)?);
    Ok(Some(folder))
}

/// Adds the bytes in the request's body to the end.
#[tauri::command(async)]
pub fn write_picture(picture: State<OpenPicture>, request: Request) -> Result<(), Problem> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(Problem::Other);
    };
    let mut open = picture.lock();
    Ok(open.as_mut().ok_or(Problem::Other)?.file.write_all(bytes)?)
}

#[tauri::command(async)]
pub fn finish_picture(picture: State<OpenPicture>) -> Result<(), Problem> {
    let finished = picture.lock().take();
    Ok(finished.ok_or(Problem::Other)?.finish()?)
}

#[tauri::command(async)]
pub fn discard_picture(picture: State<OpenPicture>) {
    picture.lock().take();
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
        let mut picture = UnfinishedPicture::create(chosen.clone()).unwrap();
        picture.file.write_all(b"new ").unwrap();
        picture.file.write_all(b"picture").unwrap();
        assert_eq!(fs::read(&chosen).unwrap(), b"earlier");
        picture.finish().unwrap();
        assert_eq!(fs::read(&chosen).unwrap(), b"new picture");
        assert_eq!(folder.names(), ["collage.png"]);
    }

    #[test]
    fn leaves_nothing_behind_when_discarded() {
        let folder = Folder::new("discarded");
        let mut picture = UnfinishedPicture::create(folder.0.join("collage.png")).unwrap();
        picture.file.write_all(b"half").unwrap();
        drop(picture);
        assert!(folder.names().is_empty());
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
