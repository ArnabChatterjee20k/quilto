//! `jpeg-encoder` only encodes whole pictures. So each row of blocks is encoded as
//! its own small picture, and the compressed blocks are joined with restart markers,
//! which JPEG defines for exactly this: the decoder starts afresh after each one.

use jpeg_encoder::{
    ChromaSubsamplingMethod, ColorType, Encoder, EncodingError, PixelDensity, SamplingFactor,
};

use crate::{BYTES_PER_PIXEL, ImagingError, SRGB_PROFILE};

const MARKER: u8 = 0xFF;
const FRAME_HEADER: u8 = 0xC0;
const FIRST_RESTART: u8 = 0xD0;
const END_OF_IMAGE: u8 = 0xD9;
const SCAN_HEADER: u8 = 0xDA;
/// From this quality on, colour is kept at full resolution.
const FULL_COLOUR_QUALITY: u8 = 90;

pub struct JpegEncoder {
    width: u16,
    height: u16,
    dpi: u16,
    quality: u8,
    background: [u8; 3],
    block_side: usize,
    /// Flattened RGB rows waiting for a full row of blocks.
    waiting: Vec<u8>,
    rows_of_blocks: usize,
}

impl JpegEncoder {
    pub fn new(width: u16, height: u16, dpi: u16, quality: u8, background: [u8; 3]) -> Self {
        Self {
            width,
            height,
            dpi,
            quality,
            background,
            block_side: if quality < FULL_COLOUR_QUALITY { 16 } else { 8 },
            waiting: Vec::new(),
            rows_of_blocks: 0,
        }
    }

    pub fn write_rows(&mut self, rgba: &[u8]) -> Result<Vec<u8>, ImagingError> {
        let mut file = Vec::new();
        let full = usize::from(self.width) * 3 * self.block_side;
        for row in rgba.chunks_exact(usize::from(self.width) * BYTES_PER_PIXEL) {
            for pixel in row.as_chunks::<BYTES_PER_PIXEL>().0 {
                self.waiting.extend(flatten(*pixel, self.background));
            }
            if self.waiting.len() == full {
                self.encode_waiting(&mut file)?;
            }
        }
        Ok(file)
    }

    pub fn finish(mut self) -> Result<Vec<u8>, ImagingError> {
        let mut file = Vec::new();
        if !self.waiting.is_empty() {
            self.encode_waiting(&mut file)?;
        }
        file.extend([MARKER, END_OF_IMAGE]);
        Ok(file)
    }

    fn encode_waiting(&mut self, file: &mut Vec<u8>) -> Result<(), ImagingError> {
        let first = self.rows_of_blocks == 0;
        let mut picture = Vec::new();
        let mut encoder = Encoder::new(&mut picture, self.quality);
        encoder.set_density(PixelDensity::dpi(self.dpi));
        encoder.set_sampling_factor(if self.block_side == 16 {
            SamplingFactor::F_2_2
        } else {
            SamplingFactor::F_1_1
        });
        encoder.set_chroma_subsampling_method(ChromaSubsamplingMethod::Average);
        encoder.set_restart_interval(usize::from(self.width).div_ceil(self.block_side) as u16);
        if first {
            encoder.add_exif_metadata(&exif(self.width, self.height, self.dpi))?;
            encoder.add_icc_profile(SRGB_PROFILE)?;
        }
        let rows = self.waiting.len() / (usize::from(self.width) * 3);
        encoder.encode(&self.waiting, self.width, rows as u16, ColorType::Rgb)?;
        self.waiting.clear();

        let layout = Layout::of(&picture)
            .ok_or_else(|| ImagingError::Encoder("unexpected JPEG layout".into()))?;
        if first {
            picture[layout.height_at..][..2].copy_from_slice(&self.height.to_be_bytes());
            file.extend_from_slice(&picture[..layout.blocks_at]);
        } else {
            file.extend([
                MARKER,
                FIRST_RESTART + ((self.rows_of_blocks - 1) % 8) as u8,
            ]);
        }
        file.extend_from_slice(&picture[layout.blocks_at..picture.len() - 2]);
        self.rows_of_blocks += 1;
        Ok(())
    }
}

impl From<EncodingError> for ImagingError {
    fn from(error: EncodingError) -> Self {
        Self::Encoder(error.to_string())
    }
}

fn flatten([red, green, blue, alpha]: [u8; 4], background: [u8; 3]) -> [u8; 3] {
    if alpha == 255 {
        return [red, green, blue];
    }
    let over = |colour: u8, behind: u8| {
        let alpha = u32::from(alpha);
        ((u32::from(colour) * alpha + u32::from(behind) * (255 - alpha) + 127) / 255) as u8
    };
    [
        over(red, background[0]),
        over(green, background[1]),
        over(blue, background[2]),
    ]
}

/// Where the parts we need are inside an encoded JPEG.
struct Layout {
    height_at: usize,
    blocks_at: usize,
}

impl Layout {
    fn of(picture: &[u8]) -> Option<Self> {
        let mut height_at = None;
        let mut at = 2;
        loop {
            let &[MARKER, kind, high, low] = picture.get(at..at + 4)? else {
                return None;
            };
            let next = at + 2 + usize::from(u16::from_be_bytes([high, low]));
            if kind == FRAME_HEADER {
                height_at = Some(at + 5);
            }
            if kind == SCAN_HEADER {
                return picture.ends_with(&[MARKER, END_OF_IMAGE]).then_some(Self {
                    height_at: height_at?,
                    blocks_at: next,
                });
            }
            at = next;
        }
    }
}

/// Exif with the resolution and "colours are sRGB", which JFIF cannot say.
fn exif(width: u16, height: u16, dpi: u16) -> Vec<u8> {
    const SHORT: u16 = 3;
    const LONG: u16 = 4;
    const RATIONAL: u16 = 5;
    const UNDEFINED: u16 = 7;
    const RESOLUTION_AT: u32 = 74;
    const EXIF_AT: u32 = 82;

    let short = |value: u16| u32::from(value) << 16;
    let mut tiff = b"MM\0\x2A\0\0\0\x08".to_vec();
    let mut directory = |entries: &[(u16, u16, u32, u32)], after: &[u8]| {
        tiff.extend((entries.len() as u16).to_be_bytes());
        for (tag, kind, count, value) in entries {
            tiff.extend(tag.to_be_bytes());
            tiff.extend(kind.to_be_bytes());
            tiff.extend(count.to_be_bytes());
            tiff.extend(value.to_be_bytes());
        }
        tiff.extend([0; 4]);
        tiff.extend(after);
    };
    let mut resolution = [0, 0, 0, 0, 0, 0, 0, 1];
    resolution[..4].copy_from_slice(&u32::from(dpi).to_be_bytes());
    directory(
        &[
            (0x011A, RATIONAL, 1, RESOLUTION_AT), // XResolution
            (0x011B, RATIONAL, 1, RESOLUTION_AT), // YResolution
            (0x0128, SHORT, 1, short(2)),         // ResolutionUnit: inch
            (0x0213, SHORT, 1, short(1)),         // YCbCrPositioning: centred
            (0x8769, LONG, 1, EXIF_AT),
        ],
        &resolution,
    );
    directory(
        &[
            (0x9000, UNDEFINED, 4, u32::from_be_bytes(*b"0232")), // ExifVersion
            (0xA001, SHORT, 1, short(1)),                         // ColorSpace: sRGB
            (0xA002, LONG, 1, width.into()),                      // PixelXDimension
            (0xA003, LONG, 1, height.into()),                     // PixelYDimension
        ],
        &[],
    );
    tiff
}
