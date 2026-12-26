use std::ffi::{CStr, c_char, c_int};
use std::path::{Path, PathBuf};
use std::sync::mpsc::channel;
use std::sync::{Arc, Mutex};

use gtk::glib;
use gtk::glib::translate::ToGlibPtr;
use gtk::prelude::*;
use gtk::{FileChooserAction, FileChooserNative, FileFilter, ResponseType, Window};
use tauri::{DragDropEvent, Manager, WebviewWindow, WindowEvent};
use webkit2gtk::{FileChooserRequest, FileChooserRequestExt, Settings, WebView, WebViewExt};

use crate::collage_file;
use crate::starting::PageIsShown;

/// The private storage of the page, which is still off by default in WebKitGTK. WebGL in workers is off too and has to
/// stay so: in 2.52 it can empty the page's own canvas.
const NEEDED: [&CStr; 2] = [c"FileSystem", c"StorageAPI"];

/// Of the page's chooser for a collage file.
const COLLAGE_TYPE: &str = "application/x-quilto";

pub fn prepare(window: &WebviewWindow) -> tauri::Result<()> {
    // WebKitGTK tells the page of dropped files only as links. So a drop opens the page's own chooser for a folder,
    // which gets the dropped files and folders as its answer, without a dialog.
    let dropped = Arc::new(Mutex::new(Vec::<PathBuf>::new()));
    window.on_window_event({
        let (window, dropped) = (window.clone(), dropped.clone());
        let dragged = Mutex::new("more"); // Only told at the start.
        move |event| {
            let WindowEvent::DragDrop(event) = event else { return };
            if let DragDropEvent::Enter { paths, .. } = event {
                let is_collage = matches!(paths.as_slice(), [path] if collage_file::is_collage(path));
                *dragged.lock().unwrap() = if is_collage { "collage" } else { "more" };
            }
            let is_over = matches!(event, DragDropEvent::Enter { .. } | DragDropEvent::Over { .. });
            let mut script = "";
            if let DragDropEvent::Drop { paths, .. } = event {
                // A dropped link comes as a path too.
                let files: Vec<_> = paths.iter().filter(|path| path.exists()).cloned().collect();
                if !files.is_empty() {
                    *dropped.lock().unwrap() = files;
                    script = "document.querySelector('#choose-folder').click()";
                }
            }
            // Also on every move, because the page hides its hint whenever WebKitGTK says that a part was left.
            let hint = if is_over {
                format!("document.body.dataset.draggingFiles = '{}'", dragged.lock().unwrap())
            } else {
                "delete document.body.dataset.draggingFiles".to_owned()
            };
            let _ = window.eval(format!("{hint}; {script}"));
        }
    });
    let page_is_shown = window.state::<PageIsShown>().inner().clone();
    window.with_webview(move |webview| {
        let webview = webview.inner();
        crate::starting::say_so(&webview, page_is_shown);
        if let Some(settings) = WebViewExt::settings(&webview) {
            turn_on_needed(&settings);
        }
        webview.connect_run_file_chooser(move |webview, request| {
            let dropped = std::mem::take(&mut *dropped.lock().unwrap());
            if !dropped.is_empty() {
                select(request, &dropped);
                return true;
            }
            if request.mime_types().iter().any(|kind| kind == COLLAGE_TYPE) {
                choose(webview, request, "Open a collage", FileChooserAction::Open);
                return true;
            }
            // WebKitGTK doesn't say that a folder is wanted and shows a dialog for files. The page's only chooser that
            // takes any kind of file is the one for a folder.
            let wants_folder = request.mime_types().is_empty();
            if wants_folder {
                choose(webview, request, "Choose a folder", FileChooserAction::SelectFolder);
            }
            wants_folder
        });
    })
}

/// For one collage file or a folder. Of a folder, WebKitGTK gives the page the files.
fn choose(webview: &WebView, request: &FileChooserRequest, title: &str, action: FileChooserAction) {
    let window = webview.toplevel().and_downcast::<Window>();
    let dialog = FileChooserNative::new(Some(title), window.as_ref(), action, None, None);
    if action == FileChooserAction::Open {
        // By its ending, because the system may not know the type.
        let filter = FileFilter::new();
        filter.set_name(Some("Quilto collages"));
        filter.add_pattern("*.[qQ][uU][iI][lL][tT][oO]");
        dialog.add_filter(filter);
        // One that lost its ending opens all the same.
        let all = FileFilter::new();
        all.set_name(Some("All files"));
        all.add_pattern("*");
        dialog.add_filter(all);
    }
    dialog.set_modal(true);
    let request = request.clone();
    glib::spawn_future_local(async move {
        let response = dialog.run_future().await;
        match dialog.filename().filter(|_| response == ResponseType::Accept) {
            Some(folder) => select(&request, &[folder]),
            None => request.cancel(),
        }
    });
}

/// The dialog plugin's own has no parent here, so the app's window could cover it.
pub fn ask_for_file(window: &WebviewWindow, folder: Option<&Path>, name: &str, ending: &str) -> Option<PathBuf> {
    let (tell, told) = channel();
    let (parent, name, ending) = (window.clone(), name.to_owned(), ending.to_owned());
    let folder = folder.map(Path::to_owned);
    // It has to open on the main thread.
    let _ = window.run_on_main_thread(move || {
        let parent = parent.gtk_window().ok();
        let dialog = FileChooserNative::new(Some("Save File"), parent.as_ref(), FileChooserAction::Save, None, None);
        dialog.set_modal(true);
        dialog.set_do_overwrite_confirmation(true);
        dialog.set_current_name(&name);
        if let Some(folder) = folder {
            dialog.set_current_folder(folder);
        }
        let filter = FileFilter::new();
        filter.set_name(Some(&ending.to_uppercase()));
        filter.add_pattern(&format!("*.{ending}"));
        dialog.add_filter(filter);
        glib::spawn_future_local(async move {
            let response = dialog.run_future().await;
            let _ = tell.send(dialog.filename().filter(|_| response == ResponseType::Accept));
        });
    });
    told.recv().ok().flatten()
}

/// For the pages of a collage.
pub fn ask_for_folder(window: &WebviewWindow) -> Option<PathBuf> {
    let (tell, told) = channel();
    let parent = window.clone();
    let _ = window.run_on_main_thread(move || {
        let (title, action) = ("Choose a folder", FileChooserAction::SelectFolder);
        let dialog = FileChooserNative::new(Some(title), parent.gtk_window().ok().as_ref(), action, None, None);
        dialog.set_modal(true);
        // Without one, it opens on recent files, where no folder can be picked.
        let start = glib::user_special_dir(glib::UserDirectory::Pictures).filter(|folder| folder.is_dir());
        dialog.set_current_folder(start.unwrap_or_else(glib::home_dir));
        glib::spawn_future_local(async move {
            let response = dialog.run_future().await;
            let _ = tell.send(dialog.filename().filter(|_| response == ResponseType::Accept));
        });
    });
    told.recv().ok().flatten()
}

fn select(request: &FileChooserRequest, paths: &[PathBuf]) {
    let paths: Vec<_> = paths.iter().filter_map(|path| path.to_str()).collect();
    request.select_files(&paths);
}

#[repr(C)]
struct FeatureList(std::marker::PhantomData<u8>, [u8; 0]);
#[repr(C)]
struct Feature(std::marker::PhantomData<u8>, [u8; 0]);

// WebKitGTK 2.42 and later have these, the webkit2gtk crate doesn't yet.
unsafe extern "C" {
    fn webkit_settings_get_all_features() -> *mut FeatureList;
    fn webkit_feature_list_get_length(list: *mut FeatureList) -> usize;
    fn webkit_feature_list_get(list: *mut FeatureList, index: usize) -> *mut Feature;
    fn webkit_feature_list_unref(list: *mut FeatureList);
    fn webkit_feature_get_identifier(feature: *mut Feature) -> *const c_char;
    fn webkit_settings_set_feature_enabled(
        settings: *mut webkit2gtk::ffi::WebKitSettings,
        feature: *mut Feature,
        enabled: c_int,
    );
}

fn turn_on_needed(settings: &Settings) {
    // SAFETY: the list owns its features and is freed last. Names are C strings that live as long as their feature.
    unsafe {
        let list = webkit_settings_get_all_features();
        for i in 0..webkit_feature_list_get_length(list) {
            let feature = webkit_feature_list_get(list, i);
            if NEEDED.contains(&CStr::from_ptr(webkit_feature_get_identifier(feature))) {
                webkit_settings_set_feature_enabled(settings.to_glib_none().0, feature, 1);
            }
        }
        webkit_feature_list_unref(list);
    }
}
