use std::fmt;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ImagingError {
    EmptyPicture {
        width: u32,
        height: u32,
    },
    SideTooLong {
        width: u32,
        height: u32,
        max_side: u32,
    },
    /// Only possible where memory addresses are 32 bits, such as wasm.
    TooManyPixels {
        width: u32,
        height: u32,
    },
    InvalidDpi(u32),
    InvalidQuality(u32),
    PartialRow {
        strip_bytes: usize,
        row_bytes: usize,
    },
    TooManyRows {
        rows: usize,
        rows_left: u32,
    },
    MissingRows(u32),
    /// The PNG or JPEG crate refused the input. The picture cannot be continued.
    Encoder(String),
}

impl fmt::Display for ImagingError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::EmptyPicture { width, height } => {
                write!(
                    f,
                    "the picture is {width} x {height}; both sides must be at least 1 pixel"
                )
            }
            Self::SideTooLong {
                width,
                height,
                max_side,
            } => {
                write!(
                    f,
                    "the picture is {width} x {height}; this format allows at most {max_side} pixels per side"
                )
            }
            Self::TooManyPixels { width, height } => {
                write!(
                    f,
                    "a picture of {width} x {height} has too many pixels for a 32-bit encoder"
                )
            }
            Self::InvalidDpi(dpi) => {
                write!(
                    f,
                    "the resolution is {dpi} DPI; it must be 1 to {}",
                    crate::MAX_DPI
                )
            }
            Self::InvalidQuality(quality) => {
                write!(f, "the JPEG quality is {quality}; it must be 1 to 100")
            }
            Self::PartialRow {
                strip_bytes,
                row_bytes,
            } => write!(
                f,
                "the strip has {strip_bytes} bytes; it must be one or more whole rows of {row_bytes} bytes"
            ),
            Self::TooManyRows { rows, rows_left } => {
                write!(
                    f,
                    "the strip has {rows} rows, but only {rows_left} are left in the picture"
                )
            }
            Self::MissingRows(rows) => {
                write!(f, "the picture is not complete: {rows} rows are missing")
            }
            Self::Encoder(message) => write!(f, "the encoder failed: {message}"),
        }
    }
}

impl std::error::Error for ImagingError {}
