export interface PhotoShape {
  readonly width: number;
  readonly height: number;
}

/** The size usually comes after a small preview and a color profile. */
const BYTES_READ = 128 * 1024;

/** Undefined when the file can't be read or its start doesn't tell. */
export async function readPhotoShape(file: File): Promise<PhotoShape | undefined> {
  const start = await file.slice(0, BYTES_READ).arrayBuffer().catch(() => undefined);
  return start && photoShape(new DataView(start));
}

/**
 * Reads how large a JPEG or PNG is when shown upright from the start of its file. Returns undefined if that doesn't tell
 * for certain: a photo is shrunk to this shape without asking the browser again.
 */
export function photoShape(start: DataView): PhotoShape | undefined {
  try {
    const shape = start.getUint32(0) === 0x89504e47 ? pngShape(start) : start.getUint16(0) === 0xffd8 ? jpegShape(start) : undefined;
    return shape && shape.width > 0 && shape.height > 0 ? shape : undefined;
  } catch (error) {
    if (error instanceof RangeError) return undefined; // It ends too early.
    throw error;
  }
}

/** PNG, JPEG, GIF, WebP, and what an iPhone takes: HEIC or AVIF. */
const PICTURE_STARTS = [/^\x89PNG/, /^\xff\xd8/, /^GIF8/, /^RIFF.{4}WEBP/s, /^.{4}ftyp/s];

/** Whether a file that begins like this can be a picture of that shape. True as well when it is a picture that doesn't tell its shape for certain. */
export function canHaveShape(start: DataView, { width, height }: PhotoShape): boolean {
  const shape = photoShape(start);
  if (shape) return shape.width === width && shape.height === height;
  const letters = String.fromCharCode(...new Uint8Array(start.buffer, start.byteOffset, Math.min(start.byteLength, 12)));
  return PICTURE_STARTS.some((begins) => begins.test(letters));
}

function pngShape(start: DataView): PhotoShape | undefined {
  // Parts with a length, a name and a checksum, up to the picture. Chromium turns a PNG with an Exif part, WebKit doesn't.
  for (let at = 8, name = 0; name !== 0x49444154; at += 12 + start.getUint32(at)) {
    name = start.getUint32(at + 4);
    if (name === 0x65584966) return undefined;
  }
  return { width: start.getUint32(16), height: start.getUint32(20) };
}

function jpegShape(start: DataView): PhotoShape | undefined {
  let isTurned: boolean | undefined;
  let size: PhotoShape | undefined;
  // A list of parts, each with a marker and a length, up to the picture.
  for (let at = 2; start.getUint8(at) === 0xff; ) {
    const marker = start.getUint8(at + 1);
    if (marker === 0xff) at++; // Padding.
    else if (marker === 0xda) return size && (isTurned ? { width: size.height, height: size.width } : size); // The picture.
    else {
      const length = start.getUint16(at + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) size = { width: start.getUint16(at + 7), height: start.getUint16(at + 5) };
      const isExif = marker === 0xe1 && start.getUint32(at + 4) === 0x45786966;
      if (isExif && isTurned === undefined) { // Browsers go by the first.
        if (start.getUint16(at + 8) !== 0) return undefined; // WebKit doesn't take it for Exif then.
        const orientation = exifOrientation(new DataView(start.buffer, start.byteOffset + at + 10, Math.min(length - 8, start.byteLength - at - 10)));
        if (orientation === undefined) return undefined;
        isTurned = orientation >= 5;
      }
      at += 2 + length;
    }
  }
  return undefined;
}

/** 1 is upright. From 5 on, the photo is stored on its side. Undefined when browsers may not go by what it says. */
function exifOrientation(exif: DataView): number | undefined {
  const byteOrder = exif.getUint16(0);
  const isLittleEndian = byteOrder === 0x4949;
  if ((!isLittleEndian && byteOrder !== 0x4d4d) || exif.getUint16(2, isLittleEndian) !== 42) return undefined;
  const tags = exif.getUint32(4, isLittleEndian);
  const count = exif.getUint16(tags, isLittleEndian);
  for (let i = 0; i < count; i++) {
    const tag = tags + 2 + i * 12;
    if (exif.getUint16(tag, isLittleEndian) !== 0x0112) continue;
    const orientation = exif.getUint16(tag + 8, isLittleEndian);
    const isOneShort = exif.getUint16(tag + 2, isLittleEndian) === 3 && exif.getUint32(tag + 4, isLittleEndian) === 1;
    return isOneShort && orientation <= 8 ? orientation : undefined;
  }
  return 1;
}
