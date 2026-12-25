# quilto-imaging

Writes PNG and JPEG pictures from horizontal strips of RGBA pixels. It never holds the whole picture: file bytes come out while strips go in. The same code runs natively and as WebAssembly.

## Limits

| | PNG | JPEG |
|---|---|---|
| Longest side | 2,147,483,647 px | 65,500 px |
| In WebAssembly | also at most 4 GiB of pixels, about 1,073 megapixels | same as native |
| Transparency | kept | laid over a background colour |
| Resolution | 1 to 65,535 DPI | 1 to 65,535 DPI |

- JPEG can store sides up to 65,535 px, but libjpeg, which Chromium and many other programs use, opens nothing over 65,500.
- Strips are straight (not premultiplied) RGBA, 8 bits per channel, whole rows without padding. Any number of rows works.
- Every picture carries an sRGB color profile, because some print programs look for nothing else. It adds about 0.6 KB to a PNG and 0.8 KB to a JPEG. JPEG also says sRGB in an Exif tag. PNG has no `sRGB` chunk, because the standard advises against having both.
- The profile is `sRGB-v2-magic.icc` from [Compact ICC Profiles](https://github.com/saucecontrol/Compact-ICC-Profiles), unchanged and in the public domain (CC0 1.0). It is an ICC version 2 profile, which older programs read too.
- PNG stores pixels per metre, so 300 DPI reads back as 299.9994.
- JPEG quality 90 and up keeps colour at full resolution; below that, colour is halved in both directions.
- Bad settings and strips give an error. Running out of memory ends the process, or this encoder's wasm instance; memory needed depends on the width and the strip size, not the height.

## Memory and speed

An A2 picture at 300 DPI (4961 x 7016, 139 MB of pixels) with some grain, in strips of 64 rows (1.3 MB). Measured on a shared 4-core cloud machine, so times are rough and only cover encoding.

| | PNG | JPEG, quality 92 |
|---|---|---|
| Native time | 1.3 s | 0.6 s |
| Native peak memory of the whole process | 5.0 MB | 4.3 MB |
| Chromium worker time | 2.3 s | 1.0 s |
| Chromium wasm memory | 4.7 MB | 2.9 MB |
| File size | 46 MB | 6.5 MB |

The wasm file is 162 KB, 74 KB with gzip.

## Dependencies

- [`png`](https://crates.io/crates/png) (image-rs): its `StreamWriter` keeps two rows, one filtered row, the compressor's window and one 64 KB chunk.
- [`jpeg-encoder`](https://crates.io/crates/jpeg-encoder): small, pure Rust and builds for wasm. It only accepts whole pictures, so this crate gives it one row of blocks (8 or 16 pixel rows) at a time and joins the results with standard restart markers. The pixels are identical to encoding the whole picture at once, and a file grows by 2 bytes per row of blocks. It reads blocks from RGB rows of that height, which is all that is held.
- `zune-png` and `zune-jpeg` only decode in tests.

There is no `wasm-bindgen`: seven plain functions and `web/picture-encoder.ts` do the job without an extra build tool.

`jpeg-encoder` contains code from the Independent JPEG Group. An app that ships this crate must say: "this software is based in part on the work of the Independent JPEG Group".

## Build, test, measure

```bash
cargo test
npm run build:imaging   # writes web/quilto_imaging.wasm
cd crates/imaging
node --test web/picture-encoder.test.ts
node web/measure.ts                                              # Chromium
cargo run --release --example measure -- png /tmp                # native; or jpeg
```

The compiled `web/quilto_imaging.wasm` is kept in the repo, so the web app starts without Rust. Commit it with every change to this crate, `Cargo.lock` or `rust-toolchain.toml`. The build gives the same bytes on every Linux machine; CI rebuilds it and fails when they differ. Other systems may give different bytes.

## Using it in the apps

- **Browser**: `apps/web/src/picture-worker.ts` draws each strip, passes it to `PictureEncoder` and writes the returned bytes to disk.
- **Tauri**: depend on this crate, keep a `PictureEncoder` in the app state (it can move between threads), and write what `write_strip` returns to the open file.
