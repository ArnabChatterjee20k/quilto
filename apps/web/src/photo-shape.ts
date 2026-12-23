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
  // A list of parts, each with a marker and a length. The one with the size comes before the picture.
  for (let at = 2; start.getUint8(at) === 0xff; ) {
    const marker = start.getUint8(at + 1);
    if (marker === 0xff) at++; // Padding.
    else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const [height, width] = [start.getUint16(at + 5), start.getUint16(at + 7)];
      return isTurned ? { width: height, height: width } : { width, height };
    } else if (marker === 0xda) return undefined; // The picture.
    else {
      const isExif = marker === 0xe1 && start.getUint32(at + 4) === 0x45786966;
      if (isExif) isTurned = exifOrientation(new DataView(start.buffer, start.byteOffset + at + 10, Math.min(start.getUint16(at + 2) - 8, start.byteLength - at - 10))) >= 5;
      at += 2 + start.getUint16(at + 2);
    }
  }
  return undefined;
}

/** 1 is upright. From 5 on, the photo is stored on its side. */
function exifOrientation(exif: DataView): number {
  const isLittleEndian = exif.getUint16(0) === 0x4949;
  const tags = exif.getUint32(4, isLittleEndian);
  const count = exif.getUint16(tags, isLittleEndian);
  for (let i = 0; i < count; i++) {
    const tag = tags + 2 + i * 12;
    if (exif.getUint16(tag, isLittleEndian) === 0x0112) return exif.getUint16(tag + 8, isLittleEndian);
  }
  return 1;
}
