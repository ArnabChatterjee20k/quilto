//! Files that a save left behind because the app was killed. Only those that a note of this app names, and that nobody
//! has locked, are removed. A name alone proves nothing: in a shared folder it can be the running save of another computer.

use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

const ENDING: &str = ".unfinished";

/// Notes that this app makes the file, and locks it until it is closed. Without a lock there is no note, so the file would stay.
pub fn note(notes: &Path, path: &Path, file: &File) -> Option<PathBuf> {
    let text = path.to_str()?;
    file.try_lock().ok()?;
    fs::create_dir_all(notes).ok()?;
    let (note, mut written) = (0..).find_map(|number| {
        let note = notes.join(format!("{}-{number}", std::process::id()));
        match OpenOptions::new().write(true).create_new(true).open(&note) {
            Ok(file) => Some(Some((note, file))),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => None,
            Err(_) => Some(None),
        }
    })??;
    written.write_all(text.as_bytes()).ok()?;
    Some(note)
}

/// Those of earlier saves into this folder.
pub fn remove_left_in(folder: &Path, notes: &Path) {
    for note in fs::read_dir(notes).into_iter().flatten().flatten() {
        let Ok(text) = fs::read_to_string(note.path()) else {
            continue;
        };
        let path = Path::new(&text);
        if path.parent() == Some(folder) && remove_left(path) {
            let _ = fs::remove_file(note.path());
        }
    }
}

/// Whether it is gone.
fn remove_left(path: &Path) -> bool {
    let is_named_so = path
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.starts_with('.') && name.ends_with(ENDING));
    if !is_named_so {
        return false;
    }
    match fs::symlink_metadata(path) {
        Err(error) => return error.kind() == std::io::ErrorKind::NotFound,
        Ok(found) if !found.is_file() => return false,
        Ok(_) => {}
    }
    // A running save holds the lock.
    OpenOptions::new()
        .write(true)
        .open(path)
        .is_ok_and(|file| file.try_lock().is_ok() && fs::remove_file(path).is_ok())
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
            let (path, file) = folder.file(".Lake.png.1.unfinished");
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
        let (running, file) = chosen.file(".Lake.png.1.unfinished");
        let noted = note(&notes.0, &running, &file).unwrap();
        let (unknown, _) = chosen.file(".Sea.png.2.unfinished");
        remove_left_in(&chosen.0, &notes.0);
        assert!(running.exists() && unknown.exists() && noted.exists());
        drop(file);
        remove_left_in(&chosen.0, &notes.0);
        assert!(!running.exists() && unknown.exists() && !noted.exists());
    }

    #[test]
    fn leaves_what_a_damaged_note_names() {
        let (chosen, notes) = (Folder::new("damaged"), Folder::new("damaged-notes"));
        let (picture, _) = chosen.file("Lake.png");
        fs::create_dir(chosen.0.join(".a.unfinished")).unwrap();
        for (i, text) in [
            picture.to_str().unwrap(),
            chosen.0.join(".a.unfinished").to_str().unwrap(),
            "",
            "/",
        ]
        .iter()
        .enumerate()
        {
            fs::write(notes.0.join(i.to_string()), text).unwrap();
        }
        remove_left_in(&chosen.0, &notes.0);
        assert_eq!(count(&chosen.0), 2);
    }

    #[test]
    fn forgets_a_file_that_is_gone() {
        let (chosen, notes) = (Folder::new("gone"), Folder::new("gone-notes"));
        let (path, file) = chosen.file(".Lake.png.1.unfinished");
        note(&notes.0, &path, &file).unwrap();
        drop(file);
        fs::remove_file(path).unwrap();
        remove_left_in(&chosen.0, &notes.0);
        assert_eq!(count(&notes.0), 0);
    }
}
