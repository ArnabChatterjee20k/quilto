//! Asks before the window closes, in the cases in which the page would ask in a browser. Then lets the page finish.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Sender, channel};
use std::thread;
use std::time::{Duration, Instant};

use tauri::{WebviewWindow, WindowEvent};

/// The page can be busy for a moment, or not work any more.
const WAIT_FOR_PAGE: Duration = Duration::from_secs(2);

/// Longer than removing 1,000 photos takes. What is left then goes at the next start.
const WAIT_FOR_REMOVING: Duration = Duration::from_secs(60);
const LOOK_EVERY: Duration = Duration::from_millis(50);

/// The page removes the photos that only Undo could still bring back.
const PREPARE: &str = "
    window.isReadyToClose = false;
    Promise.resolve(window.prepareToClose?.()).catch(() => {}).then(() => { window.isReadyToClose = true; });
";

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
            let (window, is_asking) = (window.clone(), is_asking.clone());
            thread::spawn(move || {
                // Without an answer, asking is safer than closing.
                let lost = ask_page(&window, WHAT_WOULD_BE_LOST).unwrap_or_default();
                if lost.contains("nothing") || wants_to_close(&window, lost.contains("picture")) {
                    let _ = window.eval(PREPARE);
                    let start = Instant::now();
                    while start.elapsed() < WAIT_FOR_REMOVING
                        && ask_page(&window, "window.isReadyToClose").is_some_and(|answer| answer.contains("false"))
                    {
                        thread::sleep(LOOK_EVERY);
                    }
                    let _ = window.destroy();
                }
                is_asking.store(false, Ordering::Relaxed);
            });
        }
    });
}

/// Nothing when the page doesn't answer.
fn ask_page(window: &WebviewWindow, script: &str) -> Option<String> {
    let (tell, told) = channel();
    let _ = window.eval_with_callback(script, move |answer| drop(tell.send(answer)));
    told.recv_timeout(WAIT_FOR_PAGE).ok()
}

/// Space and Enter keep the app open, and so does closing the question itself. The dialog plugin can't tell that apart
/// from "Close anyway".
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
    let (tell, told) = channel();
    let parent = window.clone();
    // It has to open on the main thread.
    let _ = window.run_on_main_thread(move || show_question(&parent, text, stay, tell));
    told.recv().unwrap_or(false)
}

#[cfg(target_os = "linux")]
fn show_question(parent: &WebviewWindow, text: &str, stay: &str, tell: Sender<bool>) {
    use gtk::{ButtonsType, DialogFlags, MessageDialog, MessageType, ResponseType, prelude::*};

    let parent = parent.gtk_window().ok();
    let dialog = MessageDialog::new(
        parent.as_ref(),
        DialogFlags::MODAL,
        MessageType::Warning,
        ButtonsType::None,
        "Close Quilto?",
    );
    dialog.set_title("Quilto");
    dialog.set_secondary_text(Some(text));
    dialog.add_button("Close anyway", ResponseType::Accept);
    dialog.add_button(stay, ResponseType::Cancel);
    dialog.set_default_response(ResponseType::Cancel);
    dialog.connect_response(move |dialog, response| {
        let _ = tell.send(response == ResponseType::Accept);
        dialog.close();
    });
    dialog.show();
}

#[cfg(not(target_os = "linux"))]
fn show_question(parent: &WebviewWindow, text: &str, stay: &str, tell: Sender<bool>) {
    use rfd::{AsyncMessageDialog, MessageButtons, MessageDialogResult, MessageLevel};

    let close = "Close anyway";
    let answer = AsyncMessageDialog::new()
        .set_parent(parent)
        .set_level(MessageLevel::Warning)
        .set_title("Close Quilto?")
        .set_description(text)
        // The first one has the focus.
        .set_buttons(MessageButtons::OkCancelCustom(stay.into(), close.into()))
        .show();
    tauri::async_runtime::spawn(async move {
        let _ = tell.send(answer.await == MessageDialogResult::Custom(close.into()));
    });
}
