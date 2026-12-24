export interface PhotoShape {
  readonly width: number;
  readonly height: number;
}

/** Reads how large a JPEG or PNG is when shown upright from the start of its file. Returns undefined if that doesn't tell. */
export function photoShape(start: DataView): PhotoShape | undefined {
  try {
    const shape = start.getUint32(0) === 0x89504e47 ? pngShape(start) : start.getUint16(0) === 0xffd8 ? jpegShape(start) : undefined;
    return shape && shape.width > 0 && shape.height > 0 ? shape : undefined;
  } catch (error) {
    if (error instanceof RangeError) return undefined; // It ends too early.
    throw error;
  }
}

function pngShape(start: DataView): PhotoShape {
  return { width: start.getUint32(16), height: start.getUint32(20) };
}

function jpegShape(start: DataView): PhotoShape | undefined {
  let isTurned = false;
  for (const { marker, at } of jpegParts(start)) {
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const [height, width] = [start.getUint16(at + 5), start.getUint16(at + 7)];
      return isTurned ? { width: height, height: width } : { width, height };
    }
    const exif = exifIn(start, marker, at);
    if (exif) isTurned = exifOrientation(exif) >= 5;
  }
  return undefined;
}

/** When a JPEG was taken, by the camera's clock. Undefined if the start of its file doesn't tell. */
export function dateTaken(start: DataView): number | undefined {
  try {
    if (start.getUint16(0) !== 0xffd8) return undefined;
    for (const { marker, at } of jpegParts(start)) {
      const exif = exifIn(start, marker, at);
      if (exif) return exifDate(exif);
    }
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
  return undefined;
}

/** A list of parts, each with a marker and a length. The size and what the camera noted come before the picture. */
function* jpegParts(start: DataView): Generator<{ readonly marker: number; readonly at: number }> {
  for (let at = 2; start.getUint8(at) === 0xff; ) {
    const marker = start.getUint8(at + 1);
    if (marker === 0xff) at++; // Padding.
    else if (marker === 0xda) return; // The picture.
    else {
      yield { marker, at };
      at += 2 + start.getUint16(at + 2);
    }
  }
}

function exifIn(start: DataView, marker: number, at: number): DataView | undefined {
  if (marker !== 0xe1 || start.getUint32(at + 4) !== 0x45786966) return undefined;
  return new DataView(start.buffer, start.byteOffset + at + 10, Math.min(start.getUint16(at + 2) - 8, start.byteLength - at - 10));
}

/** 1 is upright. From 5 on, the photo is stored on its side. */
function exifOrientation(exif: DataView): number {
  const isLittleEndian = exif.getUint16(0) === 0x4949;
  const tag = exifTag(exif, exif.getUint32(4, isLittleEndian), 0x0112);
  return tag === undefined ? 1 : exif.getUint16(tag + 8, isLittleEndian);
}

function exifDate(exif: DataView): number | undefined {
  const isLittleEndian = exif.getUint16(0) === 0x4949;
  const details = exifTag(exif, exif.getUint32(4, isLittleEndian), 0x8769);
  const tag = details === undefined ? undefined : exifTag(exif, exif.getUint32(details + 8, isLittleEndian), 0x9003);
  if (tag === undefined) return undefined;
  const at = exif.getUint32(tag + 8, isLittleEndian);
  const text = Array.from({ length: 19 }, (_, i) => String.fromCharCode(exif.getUint8(at + i))).join("");
  const [, year, month, day, hour, minute, second] = (/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)$/.exec(text) ?? []).map(Number);
  if (!year || !month || !day) return undefined; // Cameras without a clock write zeros.
  return new Date(year, month - 1, day, hour, minute, second).getTime();
}

/** Where a tag starts in a list of tags. */
function exifTag(exif: DataView, tags: number, wanted: number): number | undefined {
  const isLittleEndian = exif.getUint16(0) === 0x4949;
  const count = exif.getUint16(tags, isLittleEndian);
  for (let i = 0; i < count; i++) {
    const tag = tags + 2 + i * 12;
    if (exif.getUint16(tag, isLittleEndian) === wanted) return tag;
  }
  return undefined;
}
