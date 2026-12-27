// A ZIP file that holds other files as they are. Pictures are small already, so nothing is made smaller.

/** Of numbers with 32 bits. Larger ones need the longer form, "ZIP64". */
const MOST = 0xffffffff;
/** Says that names are UTF-8. */
const UTF8_NAMES = 0x800;
const PART_BYTES = 4 * 1024 * 1024;

const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte;
  for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  return crc;
});

/** Numbers with the lowest byte first, each with its count of bytes. */
function record(...numbers: readonly (readonly [value: number, bytes: 2 | 4 | 8])[]): Uint8Array<ArrayBuffer> {
  const view = new DataView(new ArrayBuffer(numbers.reduce((sum, [, bytes]) => sum + bytes, 0)));
  let at = 0;
  for (const [value, bytes] of numbers) {
    if (bytes === 2) view.setUint16(at, value, true);
    else if (bytes === 4) view.setUint32(at, value, true);
    else view.setBigUint64(at, BigInt(value), true);
    at += bytes;
  }
  return new Uint8Array(view.buffer);
}

/** Reads every file once, for its checksum, and never a whole one at a time. Each has less than 4 GB, and all names are different. */
export async function zipOf(files: readonly File[], name: string, signal: AbortSignal, onProgress: (part: number) => void = () => {}, now = new Date()): Promise<File> {
  const total = files.reduce((sum, { size }) => sum + size, 0);
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const day = (Math.max(0, now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const [parts, list]: [BlobPart[], BlobPart[]] = [[], []];
  let [at, listBytes, read] = [0, 0, 0];
  for (const file of files) {
    let crc = MOST;
    for (let start = 0; start < file.size; start += PART_BYTES) {
      const bytes = new Uint8Array(await file.slice(start, start + PART_BYTES).arrayBuffer());
      signal.throwIfAborted();
      for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
      onProgress((read += bytes.length) / total);
    }
    const nameBytes = new TextEncoder().encode(file.name);
    const isFar = at >= MOST;
    const about = [[isFar ? 45 : 20, 2], [UTF8_NAMES, 2], [0, 2], [time, 2], [day, 2], [(crc ^ MOST) >>> 0, 4], [file.size, 4], [file.size, 4], [nameBytes.length, 2]] as const;
    const extra = isFar ? record([1, 2], [8, 2], [at, 8]) : record();
    const head = record([0x04034b50, 4], ...about, [0, 2]);
    parts.push(head, nameBytes, file);
    const entry = record([0x02014b50, 4], [45, 2], ...about, [extra.length, 2], [0, 2], [0, 2], [0, 2], [0, 4], [isFar ? MOST : at, 4]);
    list.push(entry, nameBytes, extra);
    listBytes += entry.length + nameBytes.length + extra.length;
    at += head.length + nameBytes.length + file.size;
  }
  const isLong = at >= MOST;
  const longEnd = isLong ? [
    record([0x06064b50, 4], [44, 8], [45, 2], [45, 2], [0, 4], [0, 4], [files.length, 8], [files.length, 8], [listBytes, 8], [at, 8]),
    record([0x07064b50, 4], [0, 4], [at + listBytes, 8], [1, 4]),
  ] : [];
  const end = record([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [listBytes, 4], [isLong ? MOST : at, 4], [0, 2]);
  return new File([...parts, ...list, ...longEnd, end], name, { type: "application/zip" });
}
