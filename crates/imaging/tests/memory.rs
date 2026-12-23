//! Alone in its file because it counts every allocation of the process.

use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

use quilto_imaging::{Format, PictureEncoder, PictureSettings};

static HELD: AtomicUsize = AtomicUsize::new(0);
static MOST_HELD: AtomicUsize = AtomicUsize::new(0);

struct Counting;

unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let held = HELD.fetch_add(layout.size(), Relaxed) + layout.size();
        MOST_HELD.fetch_max(held, Relaxed);
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, address: *mut u8, layout: Layout) {
        HELD.fetch_sub(layout.size(), Relaxed);
        unsafe { System.dealloc(address, layout) }
    }
}

#[global_allocator]
static COUNTING: Counting = Counting;

/// The most memory the encoder held, without the strip itself.
fn most_held(height: u32, format: Format) -> usize {
    const WIDTH: u32 = 2000;
    const STRIP_ROWS: u32 = 16;
    let mut noise = 1_u32;
    let strip: Vec<u8> = (0..WIDTH * STRIP_ROWS * 4)
        .map(|_| {
            noise = noise.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (noise >> 24) as u8
        })
        .collect();
    let before = HELD.load(Relaxed);
    MOST_HELD.store(before, Relaxed);
    let settings = PictureSettings {
        width: WIDTH,
        height,
        dpi: 300,
        format,
    };
    let mut encoder = PictureEncoder::new(&settings).unwrap();
    for _ in 0..height / STRIP_ROWS {
        encoder.write_strip(&strip).unwrap();
    }
    encoder.finish().unwrap();
    MOST_HELD.load(Relaxed) - before
}

#[test]
fn memory_does_not_grow_with_the_height() {
    let jpeg = Format::Jpeg {
        quality: 95,
        background: [255; 3],
    };
    for format in [Format::Png, jpeg] {
        let short = most_held(160, format);
        let tall = most_held(1600, format);
        println!("{format:?}: {short} bytes for 160 rows, {tall} for 1600");
        assert!(tall < short + 64 * 1024);
        assert!(tall < 2 * 1024 * 1024);
    }
}
