/** One picture of the video as the encoder gave it. */
export interface EncodedPicture {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly isKey: boolean;
}

export interface VideoTrack {
  readonly width: number;
  readonly height: number;
  readonly picturesPerSecond: number;
  /** The `avcC` record that the encoder gave with its first picture. */
  readonly description: Uint8Array<ArrayBuffer>;
  /** Numbers from ISO 23091-2, for the color, its curve and its matrix. */
  readonly color: readonly [primaries: number, transfer: number, matrix: number];
  readonly isFullRange: boolean;
}

/** Ticks per second. Every usual number of pictures per second divides it. */
const TIMESCALE = 90_000;
const UNTURNED = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];

type Part = Uint8Array<ArrayBuffer>;

const text = (value: string): Part => Uint8Array.from(value, (letter) => letter.charCodeAt(0));
const u16 = (...values: number[]): Part => bytesOf(2, values, (view, at, value) => view.setUint16(at, value));
const u32 = (...values: number[]): Part => bytesOf(4, values, (view, at, value) => view.setUint32(at, value));

function bytesOf(size: number, values: readonly number[], write: (view: DataView, at: number, value: number) => void): Part {
  const bytes = new Uint8Array(values.length * size);
  const view = new DataView(bytes.buffer);
  values.forEach((value, i) => write(view, i * size, value));
  return bytes;
}

function box(kind: string, ...parts: readonly Part[]): Part {
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 8));
  bytes.set(u32(bytes.length));
  bytes.set(text(kind), 4);
  let at = 8;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}

/** An MP4 file with one H.264 track and no sound. What a player needs first is at its beginning, so it can start before all has arrived. */
export function mp4File(pictures: readonly EncodedPicture[], track: VideoTrack): Blob {
  const start = box("ftyp", text("isom"), u32(0x200), text("isomiso2avc1mp41"));
  const contentSize = pictures.reduce((sum, { bytes }) => sum + bytes.length, 8);
  // Its size doesn't depend on the numbers in it.
  const about = aboutTrack(pictures, track, start.length + aboutTrack(pictures, track, 0).length + 8);
  return new Blob([start, about, u32(contentSize), text("mdat"), ...pictures.map(({ bytes }) => bytes)], { type: "video/mp4" });
}

function aboutTrack(pictures: readonly EncodedPicture[], { width, height, picturesPerSecond, description, color, isFullRange }: VideoTrack, contentAt: number): Part {
  const ticks = TIMESCALE / picturesPerSecond, length = pictures.length * ticks;
  const sampleEntry = box("avc1",
    u32(0), u16(0, 1), u32(0, 0, 0, 0), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xffff),
    box("avcC", description), box("colr", text("nclx"), u16(...color), Uint8Array.of(isFullRange ? 0x80 : 0)));
  const keys = pictures.flatMap(({ isKey }, i) => (isKey ? [i + 1] : []));
  return box("moov",
    box("mvhd", u32(0, 0, 0, TIMESCALE, length, 0x10000), u16(0x100, 0), u32(0, 0, ...UNTURNED, 0, 0, 0, 0, 0, 0, 2)),
    box("trak",
      box("tkhd", u32(3, 0, 0, 1, 0, length, 0, 0), u16(0, 0, 0, 0), u32(...UNTURNED, width * 0x10000, height * 0x10000)),
      box("mdia",
        box("mdhd", u32(0, 0, 0, TIMESCALE, length), u16(0x55c4, 0)),
        box("hdlr", u32(0, 0), text("vide"), u32(0, 0, 0), text("Video\0")),
        box("minf",
          box("vmhd", u32(1), u16(0, 0, 0, 0)),
          box("dinf", box("dref", u32(0, 1), box("url ", u32(1)))),
          box("stbl",
            box("stsd", u32(0, 1), sampleEntry),
            box("stts", u32(0, 1, pictures.length, ticks)),
            box("stss", u32(0, keys.length, ...keys)),
            box("stsc", u32(0, 1, 1, pictures.length, 1)), // All in one piece.
            box("stsz", u32(0, 0, pictures.length, ...pictures.map(({ bytes }) => bytes.length))),
            box("stco", u32(0, 1, contentAt)))))));
}
