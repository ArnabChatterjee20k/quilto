#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod closing;
mod collage_file;
#[cfg(target_os = "linux")]
mod linux;
mod page_bytes;
mod picture_file;
mod room;
#[cfg_attr(target_os = "macos", allow(dead_code))] // A Mac opens no second one by itself.
mod second_start;
mod small_copies;
#[cfg(target_os = "linux")]
mod starting;
mod unfinished_files;

use tauri::http::header::{CONTENT_SECURITY_POLICY, HeaderValue};
use tauri::webview::NewWindowResponse;
use tauri::{Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};

fn main() {
    let builder = tauri::Builder::default();
    // The first, so that a second start ends before it does anything else.
    #[cfg(not(target_os = "macos"))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, arguments, folder| {
        let folder = folder.into();
        second_start::take(app, second_start::Start { arguments, folder });
    }));
    #[cfg(target_os = "linux")]
    let builder = builder.manage(starting::PageIsShown::default());
    builder
        .plugin(tauri_plugin_dialog::init())
        .manage(closing::Questions::default())
        .manage(second_start::WaitingStarts::default())
        .manage(picture_file::OpenPicture::default())
        .manage(picture_file::ChosenFolder::default())
        .manage(collage_file::GivenFile::default())
        .manage(small_copies::SmallCopies::default())
        .invoke_handler(tauri::generate_handler![
            picture_file::choose_picture_file,
            picture_file::choose_picture_folder,
            picture_file::open_in_folder,
            picture_file::write_picture,
            picture_file::finish_picture,
            picture_file::discard_picture,
            collage_file::take_collage_file,
            collage_file::read_collage_file,
            room::room_to_keep,
            small_copies::read_small_copy,
            small_copies::keep_small_copy,
            small_copies::small_copies_size,
            small_copies::remove_small_copies,
            #[cfg(target_os = "linux")]
            starting::page_is_shown
        ])
        .setup(|app| {
            if let Some(path) = collage_file::among(std::env::args_os(), &std::env::current_dir().unwrap_or_default()) {
                collage_file::give(app.handle(), &path);
            }
            #[cfg(target_os = "linux")]
            second_start::wait_for_storage(app.handle());
            let security = &app.config().app.security;
            let rules = HeaderValue::from_str(&security.csp.as_ref().ok_or("no rules for the page")?.to_string())?;
            let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("Quilto")
                .inner_size(1280.0, 840.0)
                .min_inner_size(360.0, 480.0)
                .initialization_script(include_str!("page.js"))
                .on_navigation(is_own_page)
                // A worker follows the rules of its own file, not the page's. The page's are more exact already.
                .on_web_resource_request(move |_, response| {
                    response
                        .headers_mut()
                        .entry(CONTENT_SECURITY_POLICY)
                        .or_insert(rules.clone());
                })
                .on_download(|_, _| false)
                .on_new_window(|_, _| NewWindowResponse::Deny);
            // The page handles dropped files itself, as in a browser.
            #[cfg(not(target_os = "linux"))]
            let builder = builder.disable_drag_drop_handler();
            let window = builder.build()?;
            #[cfg(target_os = "linux")]
            linux::prepare(&window)?;
            closing::ask_before_closing(&window);
            Ok(())
        })
        .build(tauri::generate_context!())
        .inspect_err(|_error| {
            #[cfg(target_os = "linux")]
            second_start::try_again(_error);
        })
        .expect("Quilto could not open its window")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let RunEvent::Opened { urls } = &event
                && let Some(path) = urls.iter().find_map(|url| url.to_file_path().ok())
            {
                collage_file::give(app, &path);
            }
            if let RunEvent::Exit = event {
                app.state::<picture_file::OpenPicture>().discard_any();
                second_start::app_closes(app); // Those that came too late for closing.rs.
            }
        });
}

/// The address of the built-in page is different on Windows.
fn is_own_page(url: &Url) -> bool {
    let own = if cfg!(windows) {
        ("http", "tauri.localhost")
    } else {
        ("tauri", "localhost")
    };
    (url.scheme(), url.host_str(), url.port()) == (own.0, Some(own.1), None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stays_on_its_own_page() {
        let own = if cfg!(windows) {
            "http://tauri.localhost"
        } else {
            "tauri://localhost"
        };
        let is_own = |address: String| is_own_page(&Url::parse(&address).unwrap());
        assert!(is_own(format!("{own}/index.html")));
        assert!(!is_own(format!("{own}:8080/")));
        assert!(!is_own("https://example.com/".into()));
        assert!(!is_own("file:///".into()));
    }
}
