#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(target_os = "linux")]
mod linux;
mod picture_file;

use tauri::webview::NewWindowResponse;
use tauri::{Url, WebviewUrl, WebviewWindowBuilder};

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(picture_file::OpenPicture::default())
        .invoke_handler(tauri::generate_handler![
            picture_file::choose_picture_file,
            picture_file::write_picture,
            picture_file::finish_picture,
            picture_file::discard_picture
        ])
        .setup(|app| {
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("Quilto")
                .inner_size(1280.0, 840.0)
                .min_inner_size(360.0, 480.0)
                .initialization_script(include_str!("page.js"))
                // The page handles dropped files itself, as in a browser.
                .disable_drag_drop_handler()
                .on_navigation(is_own_page)
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .build()?;
            #[cfg(target_os = "linux")]
            linux::prepare(&window)?;
            #[cfg(not(target_os = "linux"))]
            let _ = window;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Quilto could not open its window");
}

/// The address of the built-in page is different on Windows.
fn is_own_page(url: &Url) -> bool {
    let own = if cfg!(windows) {
        ("http", "tauri.localhost")
    } else {
        ("tauri", "localhost")
    };
    (url.scheme(), url.host_str()) == (own.0, Some(own.1))
}
