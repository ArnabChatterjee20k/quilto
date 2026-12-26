import { describe, expect, it } from "vitest";
import { mp4File } from "../src/video-file.ts";

const track = { width: 32, height: 16, picturesPerSecond: 30, description: Uint8Array.of(1, 100, 0, 40) };
const picture = (index: number, ...bytes: number[]) => ({ index, isKey: index === 0, bytes: Uint8Array.from(bytes) });

/** Each box by its path, such as "moov/trak". */
async function boxesIn(file: Blob): Promise<Map<string, { at: number; data: DataView<ArrayBuffer> }>> {
  const bytes = await file.arrayBuffer();
  const found = new Map<string, { at: number; data: DataView<ArrayBuffer> }>();
  const read = (from: number, to: number, path: string) => {
    for (let at = from; at < to;) {
      const view = new DataView(bytes, at);
      const size = view.getUint32(0), name = path + String.fromCharCode(...new Uint8Array(bytes, at + 4, 4));
      found.set(name, { at: at + 8, data: new DataView(bytes, at + 8, size - 8) });
      if (/(moov|trak|mdia|minf|stbl)$/.test(name)) read(at + 8, at + size, `${name}/`);
      at += size;
    }
  };
  read(0, bytes.byteLength, "");
  return found;
}

const TABLES = "moov/trak/mdia/minf/stbl";

describe("mp4File", () => {
  it("says where its pictures begin, how large each is and how long all take", async () => {
    const file = mp4File([picture(0, 1, 2, 3), picture(1, 4), picture(2, 5, 6)], track);
    const boxes = await boxesIn(file);
    expect([...boxes.keys()].filter((name) => !name.includes("/"))).toEqual(["ftyp", "moov", "mdat"]);
    expect(boxes.get(`${TABLES}/stco`)!.data.getUint32(8)).toBe(boxes.get("mdat")!.at);
    const sizes = boxes.get(`${TABLES}/stsz`)!.data;
    expect([12, 16, 20].map((at) => sizes.getUint32(at))).toEqual([3, 1, 2]);
    const length = boxes.get("moov/mvhd")!.data;
    expect(length.getUint32(16) / length.getUint32(12)).toBeCloseTo(0.1);
    expect(boxes.has(`${TABLES}/ctts`)).toBe(false);
    expect(file.type).toBe("video/mp4");
  });

  it("says when each is shown if the encoder gave them in another order", async () => {
    const boxes = await boxesIn(mp4File([picture(0, 1), picture(2, 2), picture(1, 3)], track));
    const shown = boxes.get(`${TABLES}/ctts`)!.data;
    expect(shown.getUint8(0)).toBe(1);
    expect([12, 20, 28].map((at) => shown.getInt32(at))).toEqual([0, 3000, -3000]);
  });
});
