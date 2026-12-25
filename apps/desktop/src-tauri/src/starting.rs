use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use gtk::prelude::*;
use gtk::{cairo, glib};
use tauri::{State, WebviewWindow};
use webkit2gtk::WebView;

/// Whether the page is on the screen.
#[derive(Clone, Default)]
pub struct PageIsShown(Arc<AtomicBool>);

/// Then it goes even if the page never tells: nothing may hide the page for good.
const MOST: Duration = Duration::from_secs(60);
const TEXT: &str = "<span foreground='#f4f2ef' size='20pt' weight='600'>Quilto is starting</span>\n\n<span foreground='#b3b1ad' size='11pt'>The first time can take a little longer.</span>";
/// As the page's own, `--stage` in style.css.
const BACKGROUND: f64 = 22.0 / 255.0;

/// Says that Quilto is starting until the page shows. On a computer without a graphics card, WebKitGTK needs many seconds
/// for its first picture ever, and the window was empty for so long. The window draws this itself, over the page.
pub fn say_so(webview: &WebView, PageIsShown(is_shown): PageIsShown) {
    webview.connect_local("draw", true, {
        let is_shown = is_shown.clone();
        move |values| {
            if !is_shown.load(Ordering::Relaxed)
                && let (Ok(webview), Ok(context)) = (values[0].get::<WebView>(), values[1].get::<cairo::Context>())
            {
                let _ = draw(&webview, &context);
            }
            Some(false.to_value())
        }
    });
    let webview = webview.clone();
    glib::timeout_add_local_once(MOST, move || {
        is_shown.store(true, Ordering::Relaxed);
        webview.queue_draw();
    });
}

/// `page.js` tells it.
#[tauri::command]
pub fn page_is_shown(window: WebviewWindow, state: State<PageIsShown>) {
    state.0.store(true, Ordering::Relaxed);
    let _ = window.with_webview(|webview| webview.inner().queue_draw());
}

fn draw(webview: &WebView, context: &cairo::Context) -> Result<(), cairo::Error> {
    context.set_source_rgb(BACKGROUND, BACKGROUND, BACKGROUND + 1.0 / 255.0);
    context.paint()?;
    let text = webview.create_pango_layout(None);
    text.set_markup(TEXT);
    text.set_alignment(gtk::pango::Alignment::Center);
    let (width, height) = text.pixel_size();
    let [x, y] =
        [webview.allocated_width() - width, webview.allocated_height() - height].map(|room| f64::from(room / 2));
    gtk::render_layout(&webview.style_context(), context, x, y, &text);
    Ok(())
}
