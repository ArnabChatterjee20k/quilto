use std::ffi::{CStr, c_char, c_int};

use webkit2gtk::glib::translate::ToGlibPtr;
use webkit2gtk::{Settings, WebViewExt};

/// What the app needs from WebKitGTK that is still off by default there.
const NEEDED: [&CStr; 3] = [c"AllowWebGLInWorkers", c"FileSystem", c"StorageAPI"];

pub fn prepare(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    window.with_webview(|webview| {
        if let Some(settings) = webview.inner().settings() {
            turn_on_needed(&settings);
        }
    })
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
    fn webkit_settings_set_feature_enabled(settings: *mut webkit2gtk::ffi::WebKitSettings, feature: *mut Feature, enabled: c_int);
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
