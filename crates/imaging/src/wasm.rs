//! The functions `web/picture-encoder.ts` calls. A wasm instance encodes one picture,
//! so its memory goes away with it. Each function that can fail returns 0 for success;
//! otherwise the output holds the message.
#![allow(unsafe_code)] // Only for exporting names: there are no unsafe blocks.

use std::cell::RefCell;

use crate::{Format, ImagingError, PictureEncoder, PictureSettings};

thread_local! {
    static ENCODER: RefCell<Option<PictureEncoder>> = const { RefCell::new(None) };
    static STRIP: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn respond(result: Result<Vec<u8>, String>) -> u32 {
    let failed = result.is_err();
    OUTPUT.set(result.unwrap_or_else(String::into_bytes));
    failed.into()
}

fn start(width: u32, height: u32, dpi: u32, format: Format) -> u32 {
    let settings = PictureSettings {
        width,
        height,
        dpi,
        format,
    };
    respond(
        PictureEncoder::new(&settings)
            .map(|encoder| {
                ENCODER.set(Some(encoder));
                Vec::new()
            })
            .map_err(|error| error.to_string()),
    )
}

#[unsafe(no_mangle)]
pub extern "C" fn start_png(width: u32, height: u32, dpi: u32) -> u32 {
    start(width, height, dpi, Format::Png)
}

/// `background` is 0xRRGGBB.
#[unsafe(no_mangle)]
pub extern "C" fn start_jpeg(
    width: u32,
    height: u32,
    dpi: u32,
    quality: u32,
    background: u32,
) -> u32 {
    let [_, red, green, blue] = background.to_be_bytes();
    match u8::try_from(quality) {
        Ok(quality) => start(
            width,
            height,
            dpi,
            Format::Jpeg {
                quality,
                background: [red, green, blue],
            },
        ),
        Err(_) => respond(Err(ImagingError::InvalidQuality(quality).to_string())),
    }
}

/// Where to copy the next strip of `len` bytes, or null if there is no memory for it.
#[unsafe(no_mangle)]
pub extern "C" fn strip_buffer(len: usize) -> *mut u8 {
    STRIP.with_borrow_mut(|strip| {
        strip.clear();
        if strip.try_reserve_exact(len).is_err() {
            return std::ptr::null_mut();
        }
        strip.resize(len, 0);
        strip.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn write_strip() -> u32 {
    respond(ENCODER.with_borrow_mut(|encoder| {
        let encoder = encoder.as_mut().ok_or("the picture is not being written")?;
        STRIP
            .with_borrow(|strip| encoder.write_strip(strip))
            .map_err(|error| error.to_string())
    }))
}

#[unsafe(no_mangle)]
pub extern "C" fn finish() -> u32 {
    respond(
        ENCODER
            .take()
            .ok_or_else(|| "the picture is not being written".to_owned())
            .and_then(|encoder| encoder.finish().map_err(|error| error.to_string())),
    )
}

#[unsafe(no_mangle)]
pub extern "C" fn output_ptr() -> *const u8 {
    OUTPUT.with_borrow(|output| output.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn output_len() -> usize {
    OUTPUT.with_borrow(Vec::len)
}
