//! Encodes a photo-like A2 picture at 300 DPI into the given folder and prints
//! the time, file size and peak memory (Linux only) of this process.
//! `cargo run --release --example measure -- <png|jpeg> <folder> [strip rows]`

use std::error::Error;
use std::fs::{self, File};
use std::io::Write;
use std::path::Path;
use std::time::{Duration, Instant};

use quilto_imaging::{Format, PictureEncoder, PictureSettings};

const WIDTH: u32 = 4961;
const HEIGHT: u32 = 7016;

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args().skip(1);
    let kind = args.next().ok_or("give png or jpeg")?;
    let folder = args.next().ok_or("give a folder")?;
    let strip_rows: u32 = args.next().map_or(Ok(64), |rows| rows.parse())?;
    let format = match kind.as_str() {
        "png" => Format::Png,
        "jpeg" => Format::Jpeg {
            quality: 92,
            background: [255; 3],
        },
        _ => return Err("give png or jpeg".into()),
    };
    let mut encoder = PictureEncoder::new(&PictureSettings {
        width: WIDTH,
        height: HEIGHT,
        dpi: 300,
        format,
    })?;
    let path = Path::new(&folder).join(format!("a2.{kind}"));
    let mut file = File::create(&path)?;
    let mut strip = Vec::new();
    let mut encoding = Duration::ZERO;
    for top in (0..HEIGHT).step_by(strip_rows.max(1) as usize) {
        strip.clear();
        for y in top..HEIGHT.min(top + strip_rows) {
            strip.extend((0..WIDTH).flat_map(|x| pixel(x, y)));
        }
        let start = Instant::now();
        let bytes = encoder.write_strip(&strip)?;
        encoding += start.elapsed();
        file.write_all(&bytes)?;
    }
    file.write_all(&encoder.finish()?)?;
    let peak = fs::read_to_string("/proc/self/status").unwrap_or_default();
    let peak = peak
        .lines()
        .find(|line| line.starts_with("VmHWM"))
        .unwrap_or("");
    println!(
        "{kind}: {} ms, {} bytes, strip {} bytes, {peak}",
        encoding.as_millis(),
        fs::metadata(&path)?.len(),
        strip_rows * WIDTH * 4,
    );
    Ok(())
}

/// Smooth shapes with a little grain, like a photo.
fn pixel(x: u32, y: u32) -> [u8; 4] {
    let (fx, fy) = (x as f32, y as f32);
    let mut grain = x.wrapping_mul(0x9E37_79B1) ^ y.wrapping_mul(0x85EB_CA77);
    grain = (grain ^ (grain >> 15)).wrapping_mul(0xC2B2_AE3D);
    grain = (grain ^ (grain >> 13)).wrapping_mul(0x27D4_EB2F) >> 29;
    let wave = |scale: f32, phase: f32| {
        (127.0 + 100.0 * ((fx / scale + phase).sin() * (fy / scale * 0.7).cos())) as u8
            + grain as u8
    };
    [wave(180.0, 0.0), wave(260.0, 1.0), wave(90.0, 2.0), 255]
}
