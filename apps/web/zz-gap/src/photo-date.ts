/** When a JPEG was taken, by the camera's clock. Undefined if the start of its file doesn't tell. */
export function dateTaken(start: DataView): number | undefined {
  try {
    if (start.getUint16(0) !== 0xffd8) return undefined;
    // A list of parts, each with a marker and a length, up to the picture.
    for (let at = 2; start.getUint8(at) === 0xff; ) {
      const marker = start.getUint8(at + 1);
      if (marker === 0xda) return undefined;
      if (marker === 0xff) at++; // Padding.
      else if (marker === 0xe1 && start.getUint32(at + 4) === 0x45786966) {
        return exifDate(new DataView(start.buffer, start.byteOffset + at + 10, Math.min(start.getUint16(at + 2) - 8, start.byteLength - at - 10)));
      } else at += 2 + start.getUint16(at + 2);
    }
  } catch (error) {
    if (!(error instanceof RangeError)) throw error; // It ends too early.
  }
  return undefined;
}

function exifDate(exif: DataView): number | undefined {
  const isLittleEndian = exif.getUint16(0) === 0x4949;
  const details = tagIn(exif, exif.getUint32(4, isLittleEndian), 0x8769, isLittleEndian);
  const date = details === undefined ? undefined : tagIn(exif, details, 0x9003, isLittleEndian);
  if (date === undefined) return undefined;
  const text = Array.from({ length: 19 }, (_, i) => String.fromCharCode(exif.getUint8(date + i))).join("");
  const [, year, month, day, hour, minute, second] = (/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)$/.exec(text) ?? []).map(Number);
  if (!year || !month || !day) return undefined; // Cameras without a clock write zeros.
  const taken = new Date(year, month - 1, day, hour, minute, second);
  // A day that doesn't exist would become another one.
  return taken.getFullYear() === year && taken.getMonth() === month - 1 && taken.getDate() === day ? taken.getTime() : undefined;
}

/** What a tag in a list of tags says: for these two, where to go on. */
function tagIn(exif: DataView, tags: number, wanted: number, isLittleEndian: boolean): number | undefined {
  const count = exif.getUint16(tags, isLittleEndian);
  for (let i = 0; i < count; i++) {
    const tag = tags + 2 + i * 12;
    if (exif.getUint16(tag, isLittleEndian) === wanted) return exif.getUint32(tag + 8, isLittleEndian);
  }
  return undefined;
}
