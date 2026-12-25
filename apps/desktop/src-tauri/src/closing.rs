//! Asks before the window closes, in the cases in which the page would ask in a browser. Then lets the page finish.

use std::io;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex, PoisonError, TryLockError};
use std::thread;
use std::time::{Duration, Instant};

use tauri::{Manager, WebviewWindow, WindowEvent};

use crate::second_start;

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

/// Lets the app ask the person one thing at a time, because a second question can cover the first, or not react.
#[derive(Default)]
pub struct Questions {
    is_closing: Mutex<bool>,
    /// Held while a picture waits for its file.
    for_file: Mutex<()>,
}

impl Questions {
    /// For the file of a picture. Waits while the app asks whether to close, and asks nothing once it closes.
    /// Fails while another picture waits for its file, so that closing never waits behind several.
    pub fn ask_for_file<File>(&self, question: impl FnOnce() -> Option<File>) -> io::Result<Option<File>> {
        let _held = match self.for_file.try_lock() {
            Err(TryLockError::WouldBlock) => return Err(io::Error::other("another picture waits for its file")),
            Err(TryLockError::Poisoned(held)) => held.into_inner(),
            Ok(held) => held,
        };
        let is_closing = self.is_closing.lock().unwrap_or_else(PoisonError::into_inner);
        Ok(if *is_closing { None } else { question() })
    }

    /// Waits for the question before it.
    fn ask_to_close(&self, question: impl FnOnce() -> bool) -> bool {
        let mut is_closing = self.is_closing.lock().unwrap_or_else(PoisonError::into_inner);
        *is_closing = question();
        *is_closing
    }
}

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
            second_start::app_may_close(window.app_handle());
            let (window, is_asking) = (window.clone(), is_asking.clone());
            thread::spawn(move || {
                let closes = window.state::<Questions>().ask_to_close(|| {
                    // Without an answer, asking is safer than closing.
                    let lost = ask_page(&window, WHAT_WOULD_BE_LOST).unwrap_or_default();
                    lost.contains("nothing") || wants_to_close(&window, lost.contains("picture"))
                });
                if closes {
                    let _ = window.run_on_main_thread({
                        let app = window.app_handle().clone();
                        move || second_start::app_closes(&app)
                    });
                    let _ = window.eval(PREPARE);
                    let start = Instant::now();
                    while start.elapsed() < WAIT_FOR_REMOVING
                        && ask_page(&window, "window.isReadyToClose").is_some_and(|answer| answer.contains("false"))
                    {
                        thread::sleep(LOOK_EVERY);
                    }
                    let _ = window.destroy();
                } else {
                    second_start::app_stays(window.app_handle());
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

fn wants_to_close(window: &WebviewWindow, is_saving: bool) -> bool {
    let (text, stay) = if is_saving {
        (
            "Your collage is still being saved as a file. If you close Quilto now, there won’t be a file.",
            "Keep saving",
        )
    } else {
        (
            "Not all of your collage is kept yet. If you close Quilto now, a part can be missing next time.",
            "Keep open",
        )
    };
    ask(window, "Close Quilto?", text, "Close anyway", stay)
}

/// Whether the person wants to `act`. Space, Enter and closing the question itself mean `stay`. The dialog plugin can't tell
/// that apart.
pub fn ask(window: &WebviewWindow, title: &'static str, text: &str, act: &'static str, stay: &'static str) -> bool {
    let (tell, told) = channel();
    let (parent, text) = (window.clone(), text.to_owned());
    // It has to open on the main thread.
    let _ = window.run_on_main_thread(move || show_question(&parent, title, &text, act, stay, tell));
    told.recv().unwrap_or(false)
}

#[cfg(target_os = "linux")]
fn show_question(parent: &WebviewWindow, title: &str, text: &str, act: &str, stay: &str, tell: Sender<bool>) {
    use gtk::{ButtonsType, DialogFlags, MessageDialog, MessageType, ResponseType, prelude::*};

    let parent = parent.gtk_window().ok();
    let dialog = MessageDialog::new(
        parent.as_ref(),
        DialogFlags::MODAL,
        MessageType::Warning,
        ButtonsType::None,
        title,
    );
    dialog.set_title("Quilto");
    dialog.set_secondary_text(Some(text));
    dialog.add_button(act, ResponseType::Accept);
    dialog.add_button(stay, ResponseType::Cancel);
    dialog.set_default_response(ResponseType::Cancel);
    dialog.connect_response(move |dialog, response| {
        let _ = tell.send(response == ResponseType::Accept);
        dialog.close();
    });
    dialog.show();
}

#[cfg(not(target_os = "linux"))]
fn show_question(parent: &WebviewWindow, title: &str, text: &str, act: &'static str, stay: &str, tell: Sender<bool>) {
    use rfd::{AsyncMessageDialog, MessageButtons, MessageDialogResult, MessageLevel};

    let answer = AsyncMessageDialog::new()
        .set_parent(parent)
        .set_level(MessageLevel::Warning)
        .set_title(title)
        .set_description(text)
        // The first one has the focus.
        .set_buttons(MessageButtons::OkCancelCustom(stay.into(), act.into()))
        .show();
    // Not on a thread of the async runtime: a picture that waits for this question can have the only one.
    thread::spawn(move || {
        let answer = tauri::async_runtime::block_on(answer);
        let _ = tell.send(answer == MessageDialogResult::Custom(act.into()));
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Whether a picture asks for its file while and after the app asks whether to close.
    fn asked_beside(closes: bool) -> (bool, Option<()>) {
        let questions = Questions::default();
        let was_asked = AtomicBool::new(false);
        thread::scope(|threads| {
            let (mut other, mut asked_meanwhile) = (None, false);
            questions.ask_to_close(|| {
                other = Some(threads.spawn(|| {
                    questions.ask_for_file(|| {
                        was_asked.store(true, Ordering::Relaxed);
                        Some(())
                    })
                }));
                thread::sleep(Duration::from_millis(200));
                asked_meanwhile = was_asked.load(Ordering::Relaxed);
                closes
            });
            (asked_meanwhile, other.unwrap().join().unwrap().unwrap())
        })
    }

    #[test]
    fn asks_the_next_question_after_the_app_stays_open() {
        assert_eq!(asked_beside(false), (false, Some(())));
    }

    #[test]
    fn asks_nothing_more_once_the_app_closes() {
        assert_eq!(asked_beside(true), (false, None));
    }

    #[test]
    fn refuses_a_second_picture_until_the_first_has_its_answer() {
        let questions = Questions::default();
        let first = questions.ask_for_file(|| {
            assert!(questions.ask_for_file(|| Some("second")).is_err());
            Some("first")
        });
        assert_eq!(first.unwrap(), Some("first"));
        assert_eq!(questions.ask_for_file(|| Some("next")).unwrap(), Some("next"));
    }

    #[test]
    fn refuses_a_second_picture_while_the_app_asks_whether_to_close() {
        let questions = Questions::default();
        thread::scope(|threads| {
            let mut first = None;
            questions.ask_to_close(|| {
                first = Some(threads.spawn(|| questions.ask_for_file(|| Some("first"))));
                thread::sleep(Duration::from_millis(200));
                assert!(questions.ask_for_file(|| Some("second")).is_err()); // At once: this question would never end.
                false
            });
            assert_eq!(first.unwrap().join().unwrap().unwrap(), Some("first"));
        });
    }
}
