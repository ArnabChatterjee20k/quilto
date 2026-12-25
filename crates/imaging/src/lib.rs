//! Writes PNG and JPEG pictures from horizontal strips of RGBA pixels, without
//! ever holding the whole picture. See `README.md` for limits and memory use.
//!
//! ```
//! use quilto_imaging::{Format, PictureEncoder, PictureSettings};
//!
//! let settings = PictureSettings { width: 2, height: 3, dpi: 300, format: Format::Png };
//! let mut encoder = PictureEncoder::new(&settings)?;
//! let mut file = encoder.write_strip(&[255; 2 * 2 * 4])?;
//! file.extend(encoder.write_strip(&[255; 2 * 4])?);
//! file.extend(encoder.finish()?);
//! assert!(file.starts_with(b"\x89PNG"));
//! # Ok::<(), quilto_imaging::ImagingError>(())
//! ```
#![deny(unsafe_code)]

mod error;
mod jpeg;
mod png;
#[cfg(target_arch = "wasm32")]
mod wasm;

pub use error::ImagingError;

/// JPEG can store 65,535, but libjpeg, and so browsers, cannot open sides over 65,500.
pub const JPEG_MAX_SIDE: u32 = 65_500;
/// The largest width or height a PNG can have.
pub const PNG_MAX_SIDE: u32 = i32::MAX as u32;
/// JPEG and Exif store the resolution in 16 bits.
pub const MAX_DPI: u32 = u16::MAX as u32;

const BYTES_PER_PIXEL: usize = 4;
/// In the public domain (CC0), see `README.md`.
const SRGB_PROFILE: &[u8] = include_bytes!("sRGB-v2-magic.icc");

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Format {
    /// Lossless, keeps transparency.
    Png,
    /// `quality` is 1 to 100. JPEG has no transparency, so pixels are laid over
    /// `background` (red, green, blue).
    Jpeg { quality: u8, background: [u8; 3] },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PictureSettings {
    pub width: u32,
    pub height: u32,
    /// Pixels per inch, which decides the printed size.
    pub dpi: u32,
    pub format: Format,
}

/// Turns strips of pixels, given from top to bottom, into the bytes of one file.
///
/// Every call returns the file bytes that are ready; write them out in order.
/// The result may be empty. An error about a strip leaves the encoder as it was.
pub struct PictureEncoder {
    row_bytes: usize,
    rows_left: u32,
    encoder: FormatEncoder,
}

enum FormatEncoder {
    Png(Box<png::PngEncoder>),
    Jpeg(jpeg::JpegEncoder),
}

impl PictureEncoder {
    pub fn new(settings: &PictureSettings) -> Result<Self, ImagingError> {
        let &PictureSettings {
            width,
            height,
            dpi,
            format,
        } = settings;
        if width == 0 || height == 0 {
            return Err(ImagingError::EmptyPicture { width, height });
        }
        let max_side = match format {
            Format::Png => PNG_MAX_SIDE,
            Format::Jpeg { .. } => JPEG_MAX_SIDE,
        };
        if width > max_side || height > max_side {
            return Err(ImagingError::SideTooLong {
                width,
                height,
                max_side,
            });
        }
        // The png crate counts all bytes of the picture in a usize, which is 32 bits in wasm.
        // JPEG never counts them.
        let row_bytes = (width as usize)
            .checked_mul(BYTES_PER_PIXEL)
            .filter(|row_bytes| {
                format != Format::Png || row_bytes.checked_mul(height as usize).is_some()
            })
            .ok_or(ImagingError::TooManyPixels { width, height })?;
        if dpi == 0 || dpi > MAX_DPI {
            return Err(ImagingError::InvalidDpi(dpi));
        }
        let encoder = match format {
            Format::Png => FormatEncoder::Png(Box::new(png::PngEncoder::new(width, height, dpi)?)),
            Format::Jpeg {
                quality,
                background,
            } => {
                if !(1..=100).contains(&quality) {
                    return Err(ImagingError::InvalidQuality(quality.into()));
                }
                FormatEncoder::Jpeg(jpeg::JpegEncoder::new(
                    width as u16,
                    height as u16,
                    dpi as u16,
                    quality,
                    background,
                ))
            }
        };
        Ok(Self {
            row_bytes,
            rows_left: height,
            encoder,
        })
    }

    /// Adds the next rows: straight (not premultiplied) RGBA, 8 bits per channel,
    /// no padding between rows. Any number of whole rows is fine.
    pub fn write_strip(&mut self, rgba: &[u8]) -> Result<Vec<u8>, ImagingError> {
        if rgba.is_empty() || !rgba.len().is_multiple_of(self.row_bytes) {
            return Err(ImagingError::PartialRow {
                strip_bytes: rgba.len(),
                row_bytes: self.row_bytes,
            });
        }
        let rows = rgba.len() / self.row_bytes;
        if rows > self.rows_left as usize {
            return Err(ImagingError::TooManyRows {
                rows,
                rows_left: self.rows_left,
            });
        }
        let bytes = match &mut self.encoder {
            FormatEncoder::Png(encoder) => encoder.write_rows(rgba),
            FormatEncoder::Jpeg(encoder) => encoder.write_rows(rgba),
        }?;
        self.rows_left -= rows as u32;
        Ok(bytes)
    }

    /// Returns the last bytes of the file. Fails if rows are still missing.
    pub fn finish(self) -> Result<Vec<u8>, ImagingError> {
        if self.rows_left > 0 {
            return Err(ImagingError::MissingRows(self.rows_left));
        }
        match self.encoder {
            FormatEncoder::Png(encoder) => encoder.finish(),
            FormatEncoder::Jpeg(encoder) => encoder.finish(),
        }
    }
}
