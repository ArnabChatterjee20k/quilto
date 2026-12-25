//! Files that a save left behind because the app was killed. Only those that a note of this app names, and that nobody
//! has locked, are removed. A name alone proves nothing, so the note also tells which file it was.

use std::fs::{self, File, Metadata, OpenOptions};
use std::hash::{BuildHasher, Hasher, RandomState};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const START: &str = ".quilto-";
const ENDING: &str = ".unfinished";

/// No other file ever has it, also none of another computer.
pub fn new_name() -> String {
    // Its start is random each time, from the system.
    let random = || RandomState::new().build_hasher().finish();
    format!("{START}{:016x}{:016x}{ENDING}", random(), random())
}

/// Tells the file from a later one in its place. The system can use a number again, but not at the same moment.
fn identity(file: &Metadata) -> Option<String> {
    #[cfg(unix)]
    let number = std::os::unix::fs::MetadataExt::ino(file);
    #[cfg(not(unix))]
    let number = 0;
    let created = file.created().ok()?.duration_since(UNIX_EPOCH).ok()?;
    Some(format!("{number} {}", created.as_nanos()))
}

/// Notes that this app makes the file, and locks it until it is closed. Without a lock there is no note, so the file would stay.
pub fn note(notes: &Path, path: &Path, file: &File) -> Option<PathBuf> {
    let text = format!("{}\n{}", identity(&file.metadata().ok()?)?, path.to_str()?);
    file.try_lock().ok()?;
    fs::create_dir_all(notes).ok()?;
    let note = notes.join(path.file_name()?);
    File::create_new(&note).ok()?.write_all(text.as_bytes()).ok()?;
    Some(note)
}

/// Those of earlier saves into this folder.
pub fn remove_left_in(folder: &Path, notes: &Path) {
    for note in fs::read_dir(notes).into_iter().flatten().flatten() {
        let Ok(text) = fs::read_to_string(note.path()) else {
            continue;
        };
        let Some((identity, path)) = text.split_once('\n') else {
            continue;
        };
        let path = Path::new(path);
        if path.parent() == Some(folder) && remove_left(path, identity) {
            let _ = fs::remove_file(note.path());
        }
    }
}

/// Whether it is gone.
fn remove_left(path: &Path, noted: &str) -> bool {
    let is_named_so = path
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.starts_with(START) && name.ends_with(ENDING));
    if !is_named_so {
        return false;
    }
    match fs::symlink_metadata(path) {
        Err(error) => return error.kind() == std::io::ErrorKind::NotFound,
        Ok(found) if !found.is_file() => return false,
        Ok(_) => {}
    }
    let Ok(file) = OpenOptions::new().write(true).open(path) else {
        return false;
    };
    // A running save holds the lock.
    file.try_lock().is_ok()
        && file.metadata().ok().and_then(|found| identity(&found)).as_deref() == Some(noted)
        && fs::remove_file(path).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Folder(PathBuf);

    impl Folder {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!("quilto-left-{name}-{}", std::process::id()));
            fs::create_dir(&path).unwrap();
            Self(path)
        }
        fn file(&self, name: &str) -> (PathBuf, File) {
            let path = self.0.join(name);
            (path.clone(), File::create_new(&path).unwrap())
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn count(folder: &Path) -> usize {
        fs::read_dir(folder).unwrap().count()
    }

    #[test]
    fn removes_what_a_killed_save_left_in_this_folder_only() {
        let (chosen, other, notes) = (Folder::new("chosen"), Folder::new("other"), Folder::new("notes"));
        let mut paths = Vec::new();
        for folder in [&chosen, &other] {
            let (path, file) = folder.file(&new_name());
            note(&notes.0, &path, &file).unwrap();
            paths.push(path);
        } // Closed, as when the app is killed.
        remove_left_in(&chosen.0, &notes.0);
        assert!(!paths[0].exists() && paths[1].exists());
        assert_eq!(count(&notes.0), 1);
    }

    #[test]
    fn leaves_a_running_save_and_all_that_has_no_note() {
        let (chosen, notes) = (Folder::new("running"), Folder::new("running-notes"));
        let (running, file) = chosen.file(".quilto-1.unfinished");
        let noted = note(&notes.0, &running, &file).unwrap();
        let (unknown, _) = chosen.file(".quilto-2.unfinished");
        remove_left_in(&chosen.0, &notes.0);
        assert!(running.exists() && unknown.exists() && noted.exists());
        drop(file);
        remove_left_in(&chosen.0, &notes.0);
        assert!(!running.exists() && unknown.exists() && !noted.exists());
    }

    #[test]
    fn leaves_what_a_damaged_note_names() {
        let (chosen, notes) = (Folder::new("damaged"), Folder::new("damaged-notes"));
        let (picture, file) = chosen.file("Lake.png");
        let folder = chosen.0.join(".quilto-a.unfinished");
        fs::create_dir(&folder).unwrap();
        let (unfinished, _) = chosen.file(".quilto-b.unfinished");
        let right = identity(&file.metadata().unwrap()).unwrap();
        let texts = [
            format!("{right}\n{}", picture.display()),
            format!("{right}\n{}", folder.display()),
            unfinished.display().to_string(),
            format!("\n{}", unfinished.display()),
            "\n/".into(),
            String::new(),
        ];
        for (i, text) in texts.iter().enumerate() {
            fs::write(notes.0.join(i.to_string()), text).unwrap();
        }
        remove_left_in(&chosen.0, &notes.0);
        assert_eq!(count(&chosen.0), 3);
    }

    #[test]
    fn leaves_a_later_file_with_the_same_name() {
        let (chosen, notes) = (Folder::new("later"), Folder::new("later-notes"));
        let (path, file) = chosen.file(".quilto-1.unfinished");
        note(&notes.0, &path, &file).unwrap();
        drop(file);
        fs::remove_file(&path).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(50)); // Some systems count time in steps.
        File::create_new(&path).unwrap();
        remove_left_in(&chosen.0, &notes.0);
        assert!(path.exists());
    }

    #[cfg(unix)]
    #[test]
    fn leaves_files_behind_links() {
        use std::os::unix::fs::symlink;

        let (place, other, notes) = (
            Folder::new("links"),
            Folder::new("links-other"),
            Folder::new("links-notes"),
        );
        let folder = place.0.join("photos");
        fs::create_dir(&folder).unwrap();
        for name in [".quilto-1.unfinished", ".quilto-2.unfinished"] {
            let path = folder.join(name);
            note(&notes.0, &path, &File::create_new(&path).unwrap()).unwrap();
        }
        // The file becomes a link to itself in another folder, and then the whole folder a link.
        fs::rename(folder.join(".quilto-1.unfinished"), other.0.join("moved")).unwrap();
        symlink(other.0.join("moved"), folder.join(".quilto-1.unfinished")).unwrap();
        remove_left_in(&folder, &notes.0);
        assert_eq!((count(&folder), count(&other.0)), (1, 1));
        fs::remove_dir_all(&folder).unwrap();
        other.file(".quilto-1.unfinished");
        symlink(&other.0, &folder).unwrap();
        remove_left_in(&folder, &notes.0);
        assert_eq!(count(&other.0), 2);
    }

    #[test]
    fn never_gives_a_name_twice() {
        let names: std::collections::HashSet<_> = (0..1000).map(|_| new_name()).collect();
        assert_eq!(names.len(), 1000);
        assert!(names.iter().all(|name| name.len() == 51));
    }

    #[test]
    fn forgets_a_file_that_is_gone() {
        let (chosen, notes) = (Folder::new("gone"), Folder::new("gone-notes"));
        let (path, file) = chosen.file(".quilto-1.unfinished");
        note(&notes.0, &path, &file).unwrap();
        drop(file);
        fs::remove_file(path).unwrap();
        remove_left_in(&chosen.0, &notes.0);
        assert_eq!(count(&notes.0), 0);
    }
}
