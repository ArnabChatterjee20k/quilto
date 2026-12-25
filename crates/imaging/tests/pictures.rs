//! Decodes the files with crates that share no code with the encoders.

use jpeg_encoder::{ChromaSubsamplingMethod, ColorType, Encoder, SamplingFactor};
use quilto_imaging::{
    Format, ImagingError, JPEG_MAX_SIDE, MAX_DPI, PNG_MAX_SIDE, PictureEncoder, PictureSettings,
};
use zune_core::bytestream::ZCursor;
use zune_core::colorspace::ColorSpace;
use zune_core::options::DecoderOptions;
use zune_jpeg::JpegDecoder;
use zune_png::PngDecoder;

const BACKGROUND: [u8; 3] = [250, 128, 3];
const SIZES: [(u32, u32); 9] = [
    (1, 1),
    (1, 40),
    (40, 1),
    (7, 9),
    (16, 16),
    (17, 33),
    (64, 48),
    (131, 301),
    (5000, 3),
];
const STRIP_ROWS: [u32; 6] = [1, 3, 7, 8, 16, 1000];

fn settings(width: u32, height: u32, format: Format) -> PictureSettings {
    PictureSettings {
        width,
        height,
        dpi: 300,
        format,
    }
}

fn jpeg(quality: u8) -> Format {
    Format::Jpeg {
        quality,
        background: BACKGROUND,
    }
}

/// Every byte is unrelated to its neighbours, including alpha.
fn noise(width: u32, height: u32) -> Vec<u8> {
    let mut state = 0x9E37_79B9_7F4A_7C15_u64;
    (0..width * height * 4)
        .map(|_| {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            state as u8
        })
        .collect()
}

fn gradient(width: u32, height: u32) -> Vec<u8> {
    let part = |at: u32, size: u32| (at * 255 / size) as u8;
    (0..height)
        .flat_map(|y| (0..width).map(move |x| (x, y)))
        .flat_map(|(x, y)| {
            [
                part(x, width),
                part(y, height),
                part(x + y, width + height),
                255 - part(y, height) / 2,
            ]
        })
        .collect()
}

fn encode(settings: PictureSettings, rgba: &[u8], strip_rows: u32) -> Vec<u8> {
    let mut encoder = PictureEncoder::new(&settings).unwrap();
    let mut file = Vec::new();
    for strip in rgba.chunks((settings.width * 4 * strip_rows) as usize) {
        file.extend(encoder.write_strip(strip).unwrap());
    }
    file.extend(encoder.finish().unwrap());
    file
}

fn decode_png(file: &[u8]) -> (usize, usize, Vec<u8>) {
    let mut decoder = PngDecoder::new(ZCursor::new(file));
    let pixels = decoder.decode_raw().unwrap();
    let (width, height) = decoder.dimensions().unwrap();
    (width, height, pixels)
}

fn decode_jpeg(file: &[u8]) -> (usize, usize, Vec<u8>) {
    let options = DecoderOptions::default()
        .set_strict_mode(true)
        .set_max_width(1 << 16)
        .set_max_height(1 << 16)
        .jpeg_set_out_colorspace(ColorSpace::RGB);
    let mut decoder = JpegDecoder::new_with_options(ZCursor::new(file), options);
    let pixels = decoder.decode().unwrap();
    let (width, height) = decoder.dimensions().unwrap();
    (width, height, pixels)
}

fn flattened(rgba: &[u8]) -> Vec<u8> {
    rgba.chunks(4)
        .flat_map(|pixel| {
            let alpha = f64::from(pixel[3]) / 255.0;
            [0, 1, 2].map(|channel| {
                (f64::from(pixel[channel]) * alpha + f64::from(BACKGROUND[channel]) * (1.0 - alpha))
                    .round() as u8
            })
        })
        .collect()
}

#[test]
fn png_keeps_every_pixel() {
    for (width, height) in SIZES {
        let rgba = noise(width, height);
        for strip_rows in STRIP_ROWS {
            let file = encode(settings(width, height, Format::Png), &rgba, strip_rows);
            let decoded = decode_png(&file);
            assert!(
                decoded == (width as usize, height as usize, rgba.clone()),
                "{width} x {height} in strips of {strip_rows}"
            );
        }
    }
}

/// Joining rows of blocks must not change a single pixel compared with encoding
/// the whole picture at once.
#[test]
fn jpeg_matches_the_picture_encoded_whole() {
    for (width, height) in SIZES {
        let rgba = noise(width, height);
        let rgb = flattened(&rgba);
        for quality in [1, 50, 89, 90, 100] {
            let mut whole = Vec::new();
            let mut encoder = Encoder::new(&mut whole, quality);
            encoder.set_sampling_factor(if quality < 90 {
                SamplingFactor::F_2_2
            } else {
                SamplingFactor::F_1_1
            });
            encoder.set_chroma_subsampling_method(ChromaSubsamplingMethod::Average);
            encoder
                .encode(&rgb, width as u16, height as u16, ColorType::Rgb)
                .unwrap();
            let expected = decode_jpeg(&whole);
            for strip_rows in STRIP_ROWS {
                let file = encode(settings(width, height, jpeg(quality)), &rgba, strip_rows);
                assert!(
                    decode_jpeg(&file) == expected,
                    "{width} x {height}, quality {quality}, strips of {strip_rows}"
                );
            }
        }
    }
}

/// Some decoders ignore the restart numbers, but others drop blocks when one is wrong.
#[test]
fn jpeg_restarts_are_numbered_in_order() {
    let file = encode(settings(20, 301, jpeg(90)), &noise(20, 301), 7);
    let scan = file.windows(2).position(|pair| pair == [0xFF, 0xDA]);
    let restarts: Vec<u8> = file[scan.unwrap() + 2..]
        .windows(2)
        .filter(|pair| pair[0] == 0xFF && pair[1] & 0xF8 == 0xD0)
        .map(|pair| pair[1] - 0xD0)
        .collect();
    // 301 rows are 38 rows of blocks, with a restart between each two.
    let expected: Vec<u8> = (0..37).map(|number| number % 8).collect();
    assert_eq!(restarts, expected);
}

#[test]
fn jpeg_looks_like_the_original_on_its_background() {
    let (width, height) = (300, 211);
    let rgba = gradient(width, height);
    for (quality, most_off) in [(80, 12), (95, 4)] {
        let file = encode(settings(width, height, jpeg(quality)), &rgba, 10);
        let (_, _, decoded) = decode_jpeg(&file);
        let off = decoded
            .iter()
            .zip(flattened(&rgba))
            .map(|(&seen, wanted)| seen.abs_diff(wanted))
            .max();
        assert!(
            off <= Some(most_off),
            "quality {quality} is off by {off:?} of 255"
        );
    }
}

#[test]
fn jpeg_reaches_its_longest_side() {
    assert_eq!(JPEG_MAX_SIDE, 65_500); // libjpeg opens nothing longer
    for (width, height) in [(JPEG_MAX_SIDE, 2), (2, JPEG_MAX_SIDE)] {
        for quality in [80, 95] {
            let file = encode(
                settings(width, height, jpeg(quality)),
                &noise(width, height),
                999,
            );
            let (seen_width, seen_height, _) = decode_jpeg(&file);
            assert_eq!((seen_width, seen_height), (width as usize, height as usize));
        }
    }
}

#[test]
fn files_say_300_dpi() {
    let has = |file: &[u8], part: &[u8]| file.windows(part.len()).any(|bytes| bytes == part);
    let rgba = noise(20, 20);

    let png = encode(settings(20, 20, Format::Png), &rgba, 20);
    // 300 pixels per inch is 11,811 per metre.
    let mut density = b"pHYs".to_vec();
    density.extend(11_811_u32.to_be_bytes());
    density.extend(11_811_u32.to_be_bytes());
    density.push(1);
    assert!(has(&png, &density));

    let jpeg = encode(settings(20, 20, jpeg(80)), &rgba, 20);
    assert!(has(&jpeg, b"JFIF\0\x01\x02\x01\x01\x2C\x01\x2C"));
}

#[test]
fn files_carry_the_srgb_profile_once() {
    let profile = include_bytes!("../src/sRGB-v2-magic.icc");
    let times = |file: &[u8], part: &[u8]| {
        file.windows(part.len())
            .filter(|bytes| *bytes == part)
            .count()
    };
    // Enough rows for several rows of blocks and compressed chunks.
    let rgba = noise(200, 301);

    let png = encode(settings(200, 301, Format::Png), &rgba, 7);
    let mut decoder = PngDecoder::new(ZCursor::new(&png));
    decoder.decode_headers().unwrap();
    let info = decoder.info().unwrap();
    assert_eq!(info.icc_profile.as_deref(), Some(&profile[..]));
    assert_eq!(times(&png, b"iCCP"), 1);
    // The PNG standard advises against having both.
    assert_eq!(times(&png, b"sRGB"), 0);

    for quality in [80, 92] {
        let jpeg = encode(settings(200, 301, jpeg(quality)), &rgba, 7);
        let mut decoder = JpegDecoder::new(ZCursor::new(&jpeg));
        decoder.decode_headers().unwrap();
        assert_eq!(decoder.icc_profile().as_deref(), Some(&profile[..]));
        assert_eq!(times(&jpeg, b"ICC_PROFILE\0"), 1);
    }
}

/// The tags of the directory at `at`, with their type, count and the four value bytes.
fn exif_directory(tiff: &[u8], at: u32) -> Vec<(u16, u16, u32, [u8; 4])> {
    let at = at as usize;
    let count = u16::from_be_bytes(tiff[at..at + 2].try_into().unwrap());
    let end = at + 2 + usize::from(count) * 12;
    assert_eq!(tiff[end..end + 4], [0; 4], "there is no next directory");
    tiff[at + 2..end]
        .chunks(12)
        .map(|entry| {
            (
                u16::from_be_bytes([entry[0], entry[1]]),
                u16::from_be_bytes([entry[2], entry[3]]),
                u32::from_be_bytes(entry[4..8].try_into().unwrap()),
                entry[8..].try_into().unwrap(),
            )
        })
        .collect()
}

#[test]
fn exif_has_the_resolution_size_and_colour_space() {
    const SHORT: u16 = 3;
    const LONG: u16 = 4;
    const RATIONAL: u16 = 5;
    const UNDEFINED: u16 = 7;
    let (width, height) = (300, 7);
    let file = encode(
        settings(width, height, jpeg(80)),
        &noise(width, height),
        height,
    );
    // The Exif segment follows the 2-byte start marker and the 18-byte JFIF segment.
    assert_eq!(file[20..22], [0xFF, 0xE1]);
    let end = 22 + usize::from(u16::from_be_bytes([file[22], file[23]]));
    assert_eq!(&file[24..30], b"Exif\0\0");
    let tiff = &file[30..end];
    assert_eq!(tiff[..8], *b"MM\0\x2A\0\0\0\x08");

    let main = exif_directory(tiff, 8);
    let [x, y, unit, position, exif] = main[..] else {
        panic!("unexpected tags: {main:?}");
    };
    for (entry, tag) in [(x, 0x011A), (y, 0x011B)] {
        assert_eq!((entry.0, entry.1, entry.2), (tag, RATIONAL, 1));
        let at = u32::from_be_bytes(entry.3) as usize;
        assert_eq!(tiff[at..at + 8], [0, 0, 1, 0x2C, 0, 0, 0, 1]); // 300 / 1
    }
    assert_eq!(unit, (0x0128, SHORT, 1, [0, 2, 0, 0])); // inch
    assert_eq!(position, (0x0213, SHORT, 1, [0, 1, 0, 0])); // centred
    assert_eq!((exif.0, exif.1, exif.2), (0x8769, LONG, 1));

    assert_eq!(
        exif_directory(tiff, u32::from_be_bytes(exif.3)),
        [
            (0x9000, UNDEFINED, 4, *b"0232"),
            (0xA001, SHORT, 1, [0, 1, 0, 0]), // sRGB
            (0xA002, LONG, 1, width.to_be_bytes()),
            (0xA003, LONG, 1, height.to_be_bytes()),
        ]
    );
}

#[test]
fn bytes_come_out_while_rows_go_in() {
    for format in [Format::Png, jpeg(90)] {
        let mut encoder = PictureEncoder::new(&settings(1000, 640, format)).unwrap();
        let strip = noise(1000, 64);
        for number in 0..10 {
            let bytes = encoder.write_strip(&strip).unwrap();
            assert!(!bytes.is_empty(), "{format:?} strip {number}");
        }
        // Less than one strip was held back.
        assert!(encoder.finish().unwrap().len() < strip.len());
    }
}

#[test]
fn refuses_bad_settings() {
    let refusal = |settings: PictureSettings| PictureEncoder::new(&settings).err();
    for format in [Format::Png, jpeg(90)] {
        for (width, height) in [(0, 5), (5, 0), (0, 0)] {
            assert_eq!(
                refusal(settings(width, height, format)),
                Some(ImagingError::EmptyPicture { width, height })
            );
        }
        for dpi in [0, MAX_DPI + 1, u32::MAX] {
            let settings = PictureSettings {
                dpi,
                ..settings(5, 5, format)
            };
            assert_eq!(refusal(settings), Some(ImagingError::InvalidDpi(dpi)));
        }
        let max_side = if format == Format::Png {
            PNG_MAX_SIDE
        } else {
            JPEG_MAX_SIDE
        };
        for (width, height) in [(max_side + 1, 1), (1, max_side + 1), (u32::MAX, u32::MAX)] {
            assert_eq!(
                refusal(settings(width, height, format)),
                Some(ImagingError::SideTooLong {
                    width,
                    height,
                    max_side
                })
            );
        }
    }
    for quality in [0, 101, 255] {
        assert_eq!(
            refusal(settings(5, 5, jpeg(quality))),
            Some(ImagingError::InvalidQuality(quality.into()))
        );
    }
}

#[test]
fn a_refused_strip_changes_nothing() {
    let rgba = noise(5, 20);
    for format in [Format::Png, jpeg(90)] {
        let settings = settings(5, 20, format);
        let mut encoder = PictureEncoder::new(&settings).unwrap();
        let mut file = encoder.write_strip(&rgba[..5 * 4 * 12]).unwrap();
        for strip_bytes in [0, 1, 19, 21] {
            assert_eq!(
                encoder.write_strip(&rgba[..strip_bytes]),
                Err(ImagingError::PartialRow {
                    strip_bytes,
                    row_bytes: 20
                })
            );
        }
        assert_eq!(
            encoder.write_strip(&rgba[..20 * 9]),
            Err(ImagingError::TooManyRows {
                rows: 9,
                rows_left: 8
            })
        );
        file.extend(encoder.write_strip(&rgba[5 * 4 * 12..]).unwrap());
        assert!(encoder.write_strip(&rgba[..20]).is_err());
        file.extend(encoder.finish().unwrap());
        assert!(file == encode(settings, &rgba, 20));
    }
}

#[test]
fn an_incomplete_picture_does_not_finish() {
    for format in [Format::Png, jpeg(90)] {
        let mut encoder = PictureEncoder::new(&settings(5, 20, format)).unwrap();
        encoder.write_strip(&noise(5, 19)).unwrap();
        assert_eq!(encoder.finish(), Err(ImagingError::MissingRows(1)));
    }
}

#[test]
fn encoder_can_move_between_threads() {
    fn movable<T: Send>() {}
    movable::<PictureEncoder>();
}
