//! The functions `web/face-finder.ts` calls.
#![allow(unsafe_code)] // Only for exporting names: there are no unsafe blocks.

use std::cell::RefCell;

use crate::FaceFinder;

thread_local! {
    static FINDER: FaceFinder = FaceFinder::new();
    static PIXELS: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static BOXES: RefCell<Vec<f32>> = const { RefCell::new(Vec::new()) };
}

/// Where to copy the `len` bytes of the next picture.
#[unsafe(no_mangle)]
pub extern "C" fn pixel_buffer(len: usize) -> *mut u8 {
    PIXELS.with_borrow_mut(|pixels| {
        pixels.resize(len, 0);
        pixels.as_mut_ptr()
    })
}

/// How many faces there are. For each, `boxes` has its left, top, width and height.
#[unsafe(no_mangle)]
pub extern "C" fn find_faces(width: usize, height: usize) -> usize {
    let faces =
        PIXELS.with_borrow(|pixels| FINDER.with(|finder| finder.find(pixels, width, height)));
    BOXES.set(
        faces
            .iter()
            .flat_map(|face| [face.x, face.y, face.width, face.height])
            .collect(),
    );
    faces.len()
}

#[unsafe(no_mangle)]
pub extern "C" fn boxes() -> *const f32 {
    BOXES.with_borrow(|boxes| boxes.as_ptr())
}
