use std::ffi::{CStr, c_char, c_int};

use gtk::glib;
use gtk::glib::translate::ToGlibPtr;
use gtk::prelude::*;
use gtk::{FileChooserAction, FileChooserNative, ResponseType, Window};
use webkit2gtk::{FileChooserRequest, FileChooserRequestExt, Settings, WebView, WebViewExt};

/// What the app needs from WebKitGTK that is still off by default there.
const NEEDED: [&CStr; 3] = [c"AllowWebGLInWorkers", c"FileSystem", c"StorageAPI"];

pub fn prepare(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    window.with_webview(|webview| {
        let webview = webview.inner();
        if let Some(settings) = WebViewExt::settings(&webview) {
            turn_on_needed(&settings);
        }
        webview.connect_run_file_chooser(|webview, request| {
            // WebKitGTK doesn't say that a folder is wanted and shows a dialog for files. The page's only chooser that
            // takes any kind of file is the one for a folder.
            let wants_folder = request.mime_types().is_empty();
            if wants_folder {
                choose_folder(webview, request);
            }
            wants_folder
        });
    })
}

/// WebKitGTK gives the page the files in the folder.
fn choose_folder(webview: &WebView, request: &FileChooserRequest) {
    let window = webview.toplevel().and_downcast::<Window>();
    let dialog = FileChooserNative::new(
        Some("Choose a folder"),
        window.as_ref(),
        FileChooserAction::SelectFolder,
        None,
        None,
    );
    let request = request.clone();
    glib::spawn_future_local(async move {
        let response = dialog.run_future().await;
        let folder = dialog
            .filename()
            .filter(|_| response == ResponseType::Accept);
        match folder.as_deref().and_then(|path| path.to_str()) {
            Some(path) => request.select_files(&[path]),
            None => request.cancel(),
        }
    });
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
