use std::io::{self, Write};
use std::mem;
use std::sync::{Arc, Mutex, PoisonError};

use png::{
    BitDepth, ColorType, DeflateCompression, Encoder, EncodingError, Filter, Info, PixelDimensions,
    StreamWriter, Unit,
};

use crate::{ImagingError, SRGB_PROFILE};

const INCHES_PER_METRE: f64 = 1.0 / 0.0254;
/// The default level 6 made files 12% smaller but took 15 times as long.
const COMPRESSION_LEVEL: u8 = 2;
const CHUNK_BYTES: usize = 64 * 1024;

pub struct PngEncoder {
    rows: StreamWriter<'static, ReadyBytes>,
    ready: ReadyBytes,
}

impl PngEncoder {
    pub fn new(width: u32, height: u32, dpi: u32) -> Result<Self, ImagingError> {
        let ready = ReadyBytes::default();
        let mut info = Info::with_size(width, height);
        info.icc_profile = Some(SRGB_PROFILE.into());
        let mut encoder = Encoder::with_info(ready.clone(), info)?;
        encoder.set_color(ColorType::Rgba);
        encoder.set_depth(BitDepth::Eight);
        encoder.set_deflate_compression(DeflateCompression::Level(COMPRESSION_LEVEL));
        encoder.set_filter(Filter::Adaptive);
        let per_metre = (f64::from(dpi) * INCHES_PER_METRE).round() as u32;
        encoder.set_pixel_dims(Some(PixelDimensions {
            xppu: per_metre,
            yppu: per_metre,
            unit: Unit::Meter,
        }));
        let rows = encoder
            .write_header()?
            .into_stream_writer_with_size(CHUNK_BYTES)?;
        Ok(Self { rows, ready })
    }

    pub fn write_rows(&mut self, rgba: &[u8]) -> Result<Vec<u8>, ImagingError> {
        self.rows
            .write_all(rgba)
            .map_err(|error| ImagingError::Encoder(error.to_string()))?;
        Ok(self.ready.take())
    }

    pub fn finish(self) -> Result<Vec<u8>, ImagingError> {
        self.rows.finish()?;
        Ok(self.ready.take())
    }
}

impl From<EncodingError> for ImagingError {
    fn from(error: EncodingError) -> Self {
        Self::Encoder(error.to_string())
    }
}

/// The png crate keeps its writer to itself, so the bytes are shared with it.
#[derive(Clone, Default)]
struct ReadyBytes(Arc<Mutex<Vec<u8>>>);

impl ReadyBytes {
    fn take(&self) -> Vec<u8> {
        mem::take(&mut self.0.lock().unwrap_or_else(PoisonError::into_inner))
    }
}

impl Write for ReadyBytes {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}
