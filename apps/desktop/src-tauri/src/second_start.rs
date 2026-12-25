//! What happens when the person starts Quilto while it is open: that start hands over what it was given and ends.
//! But when the open one is about to close, a new one has to open, or the person would see nothing.

#[cfg(target_os = "linux")]
use std::fs;
#[cfg(target_os = "linux")]
use std::path::Path;
use std::path::PathBuf;
use std::process::Command;
use std::sync::mpsc::channel;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;
#[cfg(target_os = "linux")]
use std::time::Instant;

use tauri::{AppHandle, Manager};

use crate::collage_file;

/// A click on the close button is older than a start that comes after it, but can be noticed later.
const WAIT_FOR_CLOSING: Duration = Duration::from_millis(500);
/// A little longer than closing can take, see closing.rs. Then the window opens anyway.
#[cfg(target_os = "linux")]
const WAIT_FOR_STORAGE: Duration = Duration::from_secs(70);
/// How often a start has tried again.
const TIMES: &str = "QUILTO_STARTED_AGAIN";

#[derive(Debug, PartialEq)]
pub struct Start {
    pub arguments: Vec<String>,
    pub folder: PathBuf,
}

/// The starts that wait until it is known whether the app closes.
#[derive(Default)]
pub struct WaitingStarts(Mutex<Waiting>);

#[derive(Default)]
struct Waiting {
    may_close: bool,
    starts: Vec<Start>,
}

impl WaitingStarts {
    fn lock(&self) -> MutexGuard<'_, Waiting> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn take(&self) -> Vec<Start> {
        std::mem::take(&mut self.lock().starts)
    }

    fn take_unless_closing(&self) -> Vec<Start> {
        let mut waiting = self.lock();
        if waiting.may_close {
            Vec::new()
        } else {
            std::mem::take(&mut waiting.starts)
        }
    }
}

pub fn take(app: &AppHandle, start: Start) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    app.state::<WaitingStarts>().lock().starts.push(start);
    let app = app.clone();
    thread::spawn(move || {
        // The person can have closed the window just before, and the app was too busy to notice.
        let (tell, told) = channel::<()>();
        let _ = app.run_on_main_thread(move || drop(tell));
        let _ = told.recv(); // Ends once the main thread has dropped the other side.
        thread::sleep(WAIT_FOR_CLOSING);
        give_files(&app, app.state::<WaitingStarts>().take_unless_closing());
    });
}

fn give_files(app: &AppHandle, starts: Vec<Start>) {
    for Start { arguments, folder } in starts {
        if let Some(path) = collage_file::among(arguments, &folder) {
            collage_file::give(app, &path);
        }
    }
}

pub fn app_may_close(app: &AppHandle) {
    app.state::<WaitingStarts>().lock().may_close = true;
}

pub fn app_stays(app: &AppHandle) {
    let waiting = app.state::<WaitingStarts>();
    waiting.lock().may_close = false;
    give_files(app, waiting.take());
}

/// From now on, a start opens a window of its own. On the main thread.
pub fn app_closes(app: &AppHandle) {
    #[cfg(not(target_os = "macos"))]
    tauri_plugin_single_instance::destroy(app);
    for Start { arguments, folder } in app.state::<WaitingStarts>().take() {
        let opened = tauri::process::current_binary(&app.env()).and_then(|program| {
            Command::new(program)
                .args(arguments.iter().skip(1))
                .current_dir(folder)
                .env_remove(TIMES)
                .spawn()
        });
        if let Err(error) = opened {
            eprintln!("Quilto could not start again: {error}");
        }
    }
}

/// WebKit writes in a process of its own, which can end after its app. Two that write to the same collage could damage it.
#[cfg(target_os = "linux")]
pub fn wait_for_storage(app: &AppHandle) {
    // Without links in its path, as the system names the open files. A first start has no such folder.
    let Ok(folder) = app
        .path()
        .app_local_data_dir()
        .and_then(|folder| Ok(folder.canonicalize()?))
    else {
        return;
    };
    let start = Instant::now();
    while start.elapsed() < WAIT_FOR_STORAGE && is_written_to(&folder) {
        thread::sleep(Duration::from_millis(20));
    }
}

/// Whether a process of WebKit has a file in the folder open. The app itself writes nothing of the collage there.
#[cfg(target_os = "linux")]
fn is_written_to(folder: &Path) -> bool {
    let Ok(processes) = fs::read_dir("/proc") else {
        return false;
    };
    processes.flatten().any(|process| {
        fs::read(process.path().join("comm")).is_ok_and(|name| name.starts_with(b"WebKit"))
            && has_open(&process.path(), folder)
    })
}

#[cfg(target_os = "linux")]
fn has_open(process: &Path, folder: &Path) -> bool {
    // Those of other people can't be read, and have nothing to do with this folder.
    fs::read_dir(process.join("fd")).is_ok_and(|files| {
        files
            .flatten()
            .any(|file| fs::read_link(file.path()).is_ok_and(|path| path.starts_with(folder)))
    })
}

/// The open Quilto can end while it takes a start. Then this start failed, and has to try again. Only the one on Linux says so.
#[cfg(target_os = "linux")]
pub fn try_again(error: &tauri::Error) {
    use std::os::unix::process::CommandExt;

    const MOST_TIMES: u32 = 20;

    let times = std::env::var(TIMES)
        .ok()
        .and_then(|times| times.parse().ok())
        .unwrap_or(0);
    if !matches!(error, tauri::Error::PluginInitialization(plugin, _) if plugin == "single-instance")
        || times >= MOST_TIMES
    {
        return;
    }
    thread::sleep(Duration::from_millis(200));
    if let Ok(program) = std::env::current_exe() {
        // Comes back only when it fails.
        let error = Command::new(program)
            .args(std::env::args_os().skip(1))
            .env(TIMES, (times + 1).to_string())
            .exec();
        eprintln!("Quilto could not start again: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_start_waits_while_the_app_may_close() {
        let start = |name: &str| Start {
            arguments: vec!["quilto".into(), name.into()],
            folder: "/photos".into(),
        };
        let waiting = WaitingStarts::default();
        waiting.lock().starts.push(start("a.quilto"));
        assert_eq!(waiting.take_unless_closing(), [start("a.quilto")]);
        waiting.lock().starts.push(start("b.quilto"));
        waiting.lock().may_close = true;
        waiting.lock().starts.push(start("c.quilto"));
        assert_eq!(waiting.take_unless_closing(), []);
        assert_eq!(waiting.take(), [start("b.quilto"), start("c.quilto")]);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn notices_a_file_that_is_open_in_the_folder() {
        let folder = std::env::temp_dir().join(format!("quilto-open-{}", std::process::id()));
        fs::create_dir(&folder).unwrap();
        let (this, folder_now) = (Path::new("/proc/self"), folder.canonicalize().unwrap());
        assert!(!has_open(this, &folder_now));
        let file = fs::File::create(folder.join("collage")).unwrap();
        assert!(has_open(this, &folder_now));
        drop(file);
        assert!(!has_open(this, &folder_now));
        fs::remove_dir_all(&folder).unwrap();
    }
}
