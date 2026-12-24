//! Asks before the window closes, in the cases in which the page would ask in a browser.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::channel;
use std::thread;
use std::time::Duration;

use tauri::{WebviewWindow, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

/// The page can be busy for a moment, or not work any more.
const WAIT_FOR_PAGE: Duration = Duration::from_secs(2);

/// Tells whether the page would ask, and whether a picture is being saved.
const WHAT_WOULD_BE_LOST: &str = "
    dispatchEvent(new Event('beforeunload', { cancelable: true })) ? 'nothing'
        : document.querySelector('#saving').hidden ? 'collage' : 'picture'
";

pub fn ask_before_closing(window: &WebviewWindow) {
    let is_asking = Arc::new(AtomicBool::new(false));
    window.on_window_event({
        let window = window.clone();
        move |event| {
            let WindowEvent::CloseRequested { api, .. } = event else {
                return;
            };
            api.prevent_close();
            if is_asking.swap(true, Ordering::Relaxed) {
                return;
            }
            let (tell, told) = channel();
            let _ = window.eval_with_callback(WHAT_WOULD_BE_LOST, move |answer| drop(tell.send(answer)));
            let (window, is_asking) = (window.clone(), is_asking.clone());
            thread::spawn(move || {
                // Without an answer, asking is safer than closing.
                let lost = told.recv_timeout(WAIT_FOR_PAGE).unwrap_or_default();
                if lost.contains("nothing") || wants_to_close(&window, lost.contains("picture")) {
                    let _ = window.destroy();
                }
                is_asking.store(false, Ordering::Relaxed);
            });
        }
    });
}

/// Closing the question itself counts as no.
fn wants_to_close(window: &WebviewWindow, is_saving: bool) -> bool {
    let (text, stay) = if is_saving {
        (
            "Your picture is still being saved. If you close Quilto now, there won’t be a picture.",
            "Keep saving",
        )
    } else {
        (
            "Not all of your collage is kept yet. If you close Quilto now, a part can be missing next time.",
            "Keep open",
        )
    };
    window
        .dialog()
        .message(text)
        .title("Close Quilto?")
        .kind(MessageDialogKind::Warning)
        .parent(window)
        .buttons(MessageDialogButtons::OkCancelCustom("Close anyway".into(), stay.into()))
        .blocking_show()
}
