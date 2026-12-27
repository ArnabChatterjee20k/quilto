//! Writes a collage to the file that the person picked in the system's own dialog, or its pages into the folder, and nowhere else.

use std::ffi::OsStr;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde::Serialize;
use tauri::ipc::Request;
use tauri::{Manager, State, WebviewWindow};

use crate::closing::{Questions, ask};
#[cfg(target_os = "linux")]
use crate::linux::{ask_for_file, ask_for_folder};
use crate::unfinished_files;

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
/// When only the answer to a request is lost, Tauri sends the request again. So each may come twice.
#[derive(Default)]
pub struct OpenPicture {
    picture: Mutex<Option<(u32, UnfinishedPicture)>>,
    /// The number of the one that was finished last.
    finished: AtomicU32,
}

impl OpenPicture {
    fn lock(&self) -> MutexGuard<'_, Option<(u32, UnfinishedPicture)>> {
        self.picture.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Replaces one that was never finished. Gives the number of the new one. In `notes` are those that a killed app left behind.
    fn open(&self, chosen: PathBuf, notes: &Path) -> io::Result<u32> {
        static LAST_NUMBER: AtomicU32 = AtomicU32::new(0);
        let number = LAST_NUMBER.fetch_add(1, Ordering::Relaxed) + 1;
        let mut open = self.lock();
        // First removes the earlier one, because the disk can be nearly full.
        *open = None;
        if let Some(folder) = chosen.parent() {
            unfinished_files::remove_left_in(folder, notes);
        }
        *open = Some((number, UnfinishedPicture::create(chosen, notes)?));
        Ok(number)
    }

    /// The bytes from `start` on. All before them must be there.
    fn write(&self, number: u32, start: u64, bytes: &[u8]) -> io::Result<()> {
        match &mut *self.lock() {
            Some((open, UnfinishedPicture { file, .. })) if *open == number => {
                if start > file.metadata()?.len() {
                    return Err(io::Error::other("a part is missing"));
                }
                file.seek(SeekFrom::Start(start))?;
                file.write_all(bytes)
            }
            _ => Err(discarded()),
        }
    }

    /// Only with the size that the page sent, so that a damaged file never replaces another.
    fn finish(&self, number: u32, size: u64) -> io::Result<()> {
        let file = match &*self.lock() {
            Some((open, picture)) if *open == number => picture.file.try_clone()?,
            _ => return self.finished_before(number),
        };
        if file.metadata()?.len() != size {
            return Err(io::Error::other("it has the wrong size"));
        }
        // Can take long on a slow disk. It can be discarded meanwhile.
        file.sync_all()?;
        match self.lock().take_if(|(open, _)| *open == number) {
            Some((_, picture)) => {
                fs::rename(&picture.unfinished, &picture.chosen)?;
                self.finished.store(number, Ordering::Relaxed);
                Ok(())
            }
            None => self.finished_before(number),
        }
    }

    fn finished_before(&self, number: u32) -> io::Result<()> {
        if self.finished.load(Ordering::Relaxed) == number {
            Ok(())
        } else {
            Err(discarded())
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
    note: Option<PathBuf>,
    file: File,
}

impl UnfinishedPicture {
    fn create(chosen: PathBuf, notes: &Path) -> io::Result<Self> {
        let unfinished = chosen.with_file_name(unfinished_files::new_name());
        // Never through a file or link that is already there.
        let file = OpenOptions::new().write(true).create_new(true).open(&unfinished)?;
        Ok(Self {
            note: unfinished_files::note(notes, &unfinished, &file),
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
        if let Some(note) = self.note.take_if(|_| !self.unfinished.exists()) {
            let _ = fs::remove_file(note);
        }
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

/// Without its ending, the system wouldn't know what the file is. Not every system adds one that was typed over.
fn with_ending(chosen: PathBuf, ending: &str) -> PathBuf {
    let has_it = chosen
        .extension()
        .is_some_and(|own| own.eq_ignore_ascii_case(ending) || (ending == "jpg" && own.eq_ignore_ascii_case("jpeg")));
    if has_it {
        return chosen;
    }
    let mut name = chosen.into_os_string();
    name.push(format!(".{ending}"));
    name.into()
}

/// The system's dialog only asks about the name that was typed. So `replaces` asks about a file that has the final one, and
/// after a no the dialog comes again, with that name in the same folder.
fn choose_place(
    ending: &str,
    ask_for_file: impl Fn(Option<&Path>) -> Option<PathBuf>,
    replaces: impl Fn(&Path) -> bool,
) -> Option<PathBuf> {
    let mut before = None;
    loop {
        let chosen = ask_for_file(before.as_deref())?;
        let place = with_ending(chosen.clone(), ending);
        if place == chosen || !place.exists() || replaces(&place) {
            return Some(place);
        }
        before = Some(place);
    }
}

fn wants_to_replace(window: &WebviewWindow, file: &Path) -> bool {
    let name = file.file_name().unwrap_or_default().to_string_lossy();
    let text = format!("“{name}” is already in that folder. Replacing it removes what it has now.");
    ask(window, "Replace the file?", &text, "Replace", "Pick another name")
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
    let Some(chosen) = questions.ask_for_file(|| {
        choose_place(
            ending,
            |before| {
                let name = before.and_then(|place| place.file_name()?.to_str()).unwrap_or(name);
                ask_for_file(&window, before.and_then(Path::parent), name, ending)
            },
            |file| wants_to_replace(&window, file),
        )
    })?
    else {
        return Ok(None);
    };
    let folder = chosen
        .parent()
        .and_then(Path::file_name)
        .unwrap_or(OsStr::new("the folder you picked"))
        .to_string_lossy()
        .into_owned();
    let picture = open.open(chosen, &notes_folder(&window)?)?;
    Ok(Some(ChosenPlace { picture, folder }))
}

#[cfg(not(target_os = "linux"))]
fn ask_for_file(window: &WebviewWindow, folder: Option<&Path>, name: &str, ending: &str) -> Option<PathBuf> {
    use tauri_plugin_dialog::DialogExt;

    let mut dialog = window.dialog().file().set_parent(window).set_file_name(name);
    if let Some(folder) = folder {
        dialog = dialog.set_directory(folder);
    }
    let chosen = dialog
        .add_filter(ending.to_uppercase(), &[ending])
        .blocking_save_file()?;
    chosen.into_path().ok()
}

/// Where the pages go. Only the last one that was picked.
#[derive(Default)]
pub struct ChosenFolder(Mutex<Option<PathBuf>>);

/// Gives the folder's name, or nothing when the person closed the dialog, or the app.
#[tauri::command(async)]
pub fn choose_picture_folder(
    window: WebviewWindow,
    questions: State<Questions>,
    folder: State<ChosenFolder>,
) -> Result<Option<String>, Problem> {
    let Some(chosen) = questions.ask_for_file(|| ask_for_folder(&window))? else {
        return Ok(None);
    };
    let name = chosen
        .file_name()
        .unwrap_or(OsStr::new("the folder you picked"))
        .to_string_lossy()
        .into_owned();
    *folder.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(chosen);
    Ok(Some(name))
}

#[cfg(not(target_os = "linux"))]
fn ask_for_folder(window: &WebviewWindow) -> Option<PathBuf> {
    use tauri_plugin_dialog::DialogExt;

    let chosen = window.dialog().file().set_parent(window).blocking_pick_folder()?;
    chosen.into_path().ok()
}

/// A new picture in the folder that was picked. The page can't choose another one, and no file there is replaced.
#[tauri::command(async)]
pub fn open_in_folder(
    window: WebviewWindow,
    folder: State<ChosenFolder>,
    open: State<OpenPicture>,
    name: &str,
) -> Result<u32, Problem> {
    let folder = folder.0.lock().unwrap_or_else(PoisonError::into_inner).clone();
    let place = folder
        .and_then(|folder| free_place(&folder, name))
        .ok_or(Problem::Other)?;
    Ok(open.open(place, &notes_folder(&window)?)?)
}

/// Such as "Summer 2 (3).png", when there is a "Summer 2.png" already. Nothing when this is no name for a picture.
fn free_place(folder: &Path, name: &str) -> Option<PathBuf> {
    let ending = ending_of(name).filter(|ending| ["png", "jpg"].contains(ending))?;
    let start = name.strip_suffix(ending)?.strip_suffix('.')?;
    let is_free =
        |place: &PathBuf| fs::symlink_metadata(place).is_err_and(|error| error.kind() == io::ErrorKind::NotFound);
    let others = (2..10_000).map(|number| folder.join(format!("{start} ({number}).{ending}")));
    let first = folder.join(name);
    // In a folder that is gone or closed to us every name is free, and writing says what is wrong.
    if !folder.is_dir() {
        return Some(first);
    }
    std::iter::once(first).chain(others).find(is_free)
}

fn notes_folder(window: &WebviewWindow) -> io::Result<PathBuf> {
    let data = window.path().app_local_data_dir().map_err(io::Error::other)?;
    Ok(data.join("unfinished-files"))
}

/// Writes the bytes in the request's body. The header `picture` has the number, and `start` the place of the first byte.
#[tauri::command(async)]
pub fn write_picture(open: State<OpenPicture>, request: Request) -> Result<(), Problem> {
    let bytes = crate::page_bytes::bytes_in(request.body()).ok_or(Problem::Other)?;
    let header = |name| request.headers().get(name)?.to_str().ok()?.parse::<u64>().ok();
    let number = header("picture").and_then(|number| u32::try_from(number).ok());
    let (Some(number), Some(start)) = (number, header("start")) else {
        return Err(Problem::Other);
    };
    Ok(open.write(number, start, &bytes)?)
}

#[tauri::command(async)]
pub fn finish_picture(open: State<OpenPicture>, picture: u32, size: u64) -> Result<(), Problem> {
    Ok(open.finish(picture, size)?)
}

#[tauri::command(async)]
pub fn discard_picture(open: State<OpenPicture>, picture: u32) {
    open.discard(picture);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// No folder can be there.
    const NO_NOTES: &str = "/dev/null/notes";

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
        let picture = open.open(chosen.clone(), NO_NOTES.as_ref()).unwrap();
        open.write(picture, 0, b"new ").unwrap();
        open.write(picture, 4, b"picture").unwrap();
        assert_eq!(fs::read(&chosen).unwrap(), b"earlier");
        open.finish(picture, 11).unwrap();
        assert_eq!(fs::read(&chosen).unwrap(), b"new picture");
        assert_eq!(folder.names(), ["collage.png"]);
    }

    #[test]
    fn is_right_when_requests_come_twice() {
        let folder = Folder::new("twice");
        let chosen = folder.0.join("collage.png");
        let open = OpenPicture::default();
        let picture = open.open(chosen.clone(), NO_NOTES.as_ref()).unwrap();
        for (start, part) in [(0, b"new "), (4, b"pict"), (8, b"ure!")] {
            open.write(picture, start, part).unwrap();
            open.write(picture, start, part).unwrap();
        }
        open.finish(picture, 12).unwrap();
        open.finish(picture, 12).unwrap();
        assert_eq!(fs::read(&chosen).unwrap(), b"new picture!");
        assert_eq!(folder.names(), ["collage.png"]);
        assert!(open.finish(picture + 1, 12).is_err());
    }

    #[test]
    fn a_missing_part_never_replaces_a_file() {
        let folder = Folder::new("missing-part");
        let chosen = folder.0.join("collage.png");
        fs::write(&chosen, "earlier").unwrap();
        let open = OpenPicture::default();
        let picture = open.open(chosen.clone(), NO_NOTES.as_ref()).unwrap();
        open.write(picture, 0, b"new ").unwrap();
        assert!(open.write(picture, 5, b"picture").is_err());
        assert!(open.finish(picture, 11).is_err());
        open.discard(picture);
        assert_eq!(fs::read(&chosen).unwrap(), b"earlier");
        assert_eq!(folder.names(), ["collage.png"]);
    }

    #[test]
    fn leaves_nothing_behind_when_discarded() {
        let folder = Folder::new("discarded");
        let chosen = folder.0.join("collage.png");
        fs::write(&chosen, "earlier").unwrap();
        let open = OpenPicture::default();
        let picture = open.open(chosen.clone(), NO_NOTES.as_ref()).unwrap();
        open.write(picture, 0, b"half").unwrap();
        open.discard(picture);
        assert!(open.write(picture, 0, b"more").is_err());
        assert!(open.finish(picture, 11).is_err());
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
        let picture = open.open(chosen.clone(), NO_NOTES.as_ref()).unwrap();
        open.write(picture, 0, b"half").unwrap();
        open.discard_any();
        assert!(open.finish(picture, 11).is_err());
        assert_eq!(fs::read(&chosen).unwrap(), b"earlier");
        assert_eq!(folder.names(), ["collage.png"]);
    }

    #[test]
    fn keeps_what_is_left_of_a_canceled_picture_out_of_the_next() {
        let folder = Folder::new("next");
        let open = OpenPicture::default();
        let canceled = open.open(folder.0.join("canceled.png"), NO_NOTES.as_ref()).unwrap();
        let next = open.open(folder.0.join("next.png"), NO_NOTES.as_ref()).unwrap();
        assert!(open.write(canceled, 0, b"canceled").is_err());
        assert!(open.finish(canceled, 4).is_err());
        open.discard(canceled);
        open.write(next, 0, b"next").unwrap();
        open.finish(next, 4).unwrap();
        assert_eq!(fs::read(folder.0.join("next.png")).unwrap(), b"next");
        assert_eq!(folder.names(), ["next.png"]);
    }

    #[test]
    fn pages_get_a_free_name_in_their_folder_and_nowhere_else() {
        let folder = Folder::new("pages");
        assert_eq!(
            free_place(&folder.0, "Summer 2.png"),
            Some(folder.0.join("Summer 2.png"))
        );
        fs::write(folder.0.join("Summer 2.png"), "earlier").unwrap();
        fs::create_dir(folder.0.join("Summer 2 (2).png")).unwrap();
        assert_eq!(
            free_place(&folder.0, "Summer 2.png"),
            Some(folder.0.join("Summer 2 (3).png"))
        );
        for name in [
            "../out.png",
            "/out.png",
            "in/out.png",
            "..",
            ".png",
            "run.sh",
            "png",
            "",
        ] {
            assert_eq!(free_place(&folder.0, name), None, "{name}");
        }
        assert_eq!(folder.names(), ["Summer 2 (2).png", "Summer 2.png"]);
    }

    #[test]
    fn two_saves_of_one_file_never_share_what_is_unfinished() {
        let folder = Folder::new("another");
        let chosen = folder.0.join("collage.png");
        let first = UnfinishedPicture::create(chosen.clone(), NO_NOTES.as_ref()).unwrap();
        drop(UnfinishedPicture::create(chosen, NO_NOTES.as_ref()).unwrap());
        assert!(first.unfinished.exists());
    }

    #[test]
    fn removes_what_a_killed_app_left_and_notes_nothing_more() {
        let (folder, notes) = (Folder::new("killed"), Folder::new("killed-notes"));
        let left = folder.0.join(".quilto-1.unfinished");
        unfinished_files::note(&notes.0, &left, &File::create(&left).unwrap()).unwrap();
        let open = OpenPicture::default();
        let picture = open.open(folder.0.join("collage.png"), &notes.0).unwrap();
        assert!(!left.exists());
        assert_eq!(notes.names().len(), 1);
        open.write(picture, 0, b"new").unwrap();
        open.finish(picture, 3).unwrap();
        assert_eq!(
            (folder.names(), notes.names()),
            (vec!["collage.png".to_owned()], vec![])
        );
        open.open(folder.0.join("canceled.png"), &notes.0).unwrap();
        open.discard_any();
        assert_eq!(
            (folder.names(), notes.names()),
            (vec!["collage.png".to_owned()], vec![])
        );
    }

    #[test]
    fn adds_the_ending_that_is_missing() {
        let named = |name: &str, ending| with_ending(Path::new("/photos").join(name), ending);
        let found = |name: &str| Path::new("/photos").join(name);
        assert_eq!(named("Lake for Anna", "quilto"), found("Lake for Anna.quilto"));
        assert_eq!(named("Lake v1.2", "quilto"), found("Lake v1.2.quilto"));
        assert_eq!(named("Lake.QUILTO", "quilto"), found("Lake.QUILTO"));
        assert_eq!(named("Lake.jpeg", "jpg"), found("Lake.jpeg"));
        assert_eq!(named("Lake.jpg", "png"), found("Lake.jpg.png"));
    }

    #[test]
    fn asks_before_a_file_with_the_final_name_is_replaced() {
        let folder = Folder::new("final-name");
        fs::write(folder.0.join("Lake.quilto"), "earlier").unwrap();
        let place = |names: &[&str], replaces: bool| {
            let names = std::cell::RefCell::new(names.iter());
            let asked = std::cell::Cell::new(0);
            let chosen = choose_place(
                "quilto",
                |before| {
                    // Starts with the name that was not to be replaced.
                    assert_eq!(
                        before.map(Path::to_owned),
                        (asked.get() > 0).then(|| folder.0.join("Lake.quilto"))
                    );
                    names.borrow_mut().next().map(|name| folder.0.join(name))
                },
                |file| {
                    assert_eq!(file, folder.0.join("Lake.quilto"));
                    asked.set(asked.get() + 1);
                    replaces
                },
            );
            (chosen, asked.get())
        };
        assert_eq!(place(&["Lake"], true), (Some(folder.0.join("Lake.quilto")), 1));
        assert_eq!(place(&["Lake", "Sea"], false), (Some(folder.0.join("Sea.quilto")), 1));
        assert_eq!(place(&["Lake"], false), (None, 1));
        // The dialog itself has asked already.
        assert_eq!(place(&["Lake.quilto"], false), (Some(folder.0.join("Lake.quilto")), 0));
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
