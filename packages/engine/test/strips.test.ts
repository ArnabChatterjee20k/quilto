import { describe, expect, it } from "vitest";
import { photoArea, placeLayout, placePhotos } from "../src/index.ts";
import type { Collage, GridLayout, Photo } from "../src/index.ts";

const shapes = [[3, 2], [2, 3], [3, 2], [1, 1], [3, 4]] as const;
const photos = (count: number): Photo[] => Array.from({ length: count }, (_, i) => ({ id: `photo-${i}`, width: shapes[i % 5]![0], height: shapes[i % 5]![1] }));
const canvases = [{ width: 3000, height: 2000 }, { width: 2000, height: 2500 }, { width: 1080, height: 1920 }, { width: 2000, height: 2000 }];
const collage = (canvas: Collage["canvas"], strips: NonNullable<GridLayout["strips"]>, columns: number | "auto" = "auto"): Collage =>
  ({ canvas, layout: { kind: "grid", columns, strips }, margin: canvas.width * 0.05, gap: canvas.width * 0.03, cornerRadius: 0, background: [1, 1, 1, 1] });

/** The strips from left to right or from top to bottom, with their photos in order. */
function stripsOf(placements: Float32Array, isUpright: boolean) {
  const strips = new Map<number, { start: number; end: number; photo: number }[]>();
  for (let i = 0; i < placements.length / 4; i++) {
    const [x, y, width, height] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
    const [across, start, long] = isUpright ? [x, y, height] : [y, x, width];
    const key = Math.round(across);
    strips.set(key, [...(strips.get(key) ?? []), { start, end: start + long, photo: i }]);
  }
  return [...strips.entries()].sort(([one], [other]) => one - other).map(([, strip]) => strip);
}
/** The next photo doesn't join on the right. Strips of one photo go either way, and then side by side means upright. */
const isUpright = (placements: Float32Array) => placements.length <= 4 || (Math.abs(placements[1]! - placements[5]!) > 0.5 ? Math.abs(placements[1]! + placements[3]! - placements[5]!) < 0.5 : Math.abs(placements[0]! + placements[2]! - placements[4]!) > 0.5);

describe("a grid in strips", () => {
  it("joins the photos of a strip, begins all at one side, and has the shorter ones last", () => {
    for (const strips of ["columns", "film"] as const) for (const canvas of canvases) for (const count of [1, 2, 3, 5, 7, 12, 13, 30, 41, 130]) {
      const placements = placePhotos(photos(count), collage(canvas, strips));
      const name = `${strips}, ${count} photos, ${canvas.width}x${canvas.height}`;
      const upright = isUpright(placements);
      if (strips === "columns" && count > 3) expect(upright, name).toBe(true);
      const all = stripsOf(placements, upright);
      expect(all.flat().map(({ photo }) => photo), name).toEqual(photos(count).map((_, i) => i));
      const lengths = all.map((strip) => strip.length);
      expect(lengths, name).toEqual([...lengths].sort((one, other) => other - one));
      expect(lengths[0]! - lengths.at(-1)!, name).toBeLessThanOrEqual(1);
      for (const strip of all) {
        expect(strip[0]!.start, name).toBeCloseTo(all[0]![0]!.start, 1);
        strip.slice(1).forEach(({ start }, i) => expect(start, name).toBeCloseTo(strip[i]!.end, 1));
      }
    }
  });

  it("has pictures of one size inside the margin", () => {
    for (const strips of ["columns", "film"] as const) for (const canvas of canvases) for (const count of [1, 5, 30, 130]) {
      const placements = placePhotos(photos(count), collage(canvas, strips));
      for (let i = 0; i < count; i++) {
        const [x, y, width, height] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
        expect(width).toBeCloseTo(placements[2]!, 1);
        expect(height).toBeCloseTo(placements[3]!, 1);
        expect(Math.min(x, y)).toBeGreaterThanOrEqual(canvas.width * 0.05 - 0.1);
        expect(x + width).toBeLessThanOrEqual(canvas.width * 0.95 + 0.1);
        expect(y + height).toBeLessThanOrEqual(canvas.height - canvas.width * 0.05 + 0.1);
      }
    }
  });

  it("has the holes of film along the strip, and shows pictures of about 4:3", () => {
    for (const canvas of canvases) for (const count of [2, 5, 12, 30, 130]) {
      const placements = placePhotos(photos(count), collage(canvas, "film"));
      const [width, height] = [placements[2]!, placements[3]!];
      if (count > 2) expect(isUpright(placements) ? height > width : width > height).toBe(true);
      const area = photoArea(width, height, 0, { kind: "film", width: canvas.width * 0.024 }, "rectangle");
      const shape = Math.max(area.width, area.height) / Math.min(area.width, area.height);
      expect(shape, `${count} photos, ${canvas.width}x${canvas.height}`).toBeGreaterThan(1.1);
      expect(shape, `${count} photos, ${canvas.width}x${canvas.height}`).toBeLessThan(1.7);
    }
  });

  it("has as many strips as the person asks for", () => {
    for (const strips of ["columns", "film"] as const) for (const columns of [1, 2, 3, 5, 12, 99]) {
      const placements = placePhotos(photos(12), collage(canvases[0]!, strips, columns));
      const expected = Math.min(columns, 12);
      // With one photo in each strip, both directions look like one.
      if (expected < 12) expect(stripsOf(placements, isUpright(placements)).length, `${strips}, ${columns}`).toBe(expected);
      expect(placements.every((value) => value >= 0 && value < 3000)).toBe(true);
    }
  });

  it("copes with no photos and no room", () => {
    const layout: GridLayout = { kind: "grid", columns: "auto", strips: "film" };
    expect(placePhotos([], collage(canvases[0]!, "film"))).toHaveLength(0);
    for (const value of placeLayout(photos(9), { canvas: { width: 10, height: 1 }, layout, margin: 400, gap: 900, cornerRadius: 0, background: [1, 1, 1, 1] }).placements) expect(Number.isFinite(value)).toBe(true);
  });
});

describe("strips in rows", () => {
  /** How long each strip is, one row under the other. */
  const lengthsIn = (placements: Float32Array) => {
    const rows: number[][] = [];
    let before = "";
    for (let i = 0; i < placements.length; i += 4) {
      const [x, y, , height] = placements.subarray(i, i + 4) as unknown as [number, number, number, number];
      const joins = before === `${Math.round(x)}` && i > 0 && Math.abs(placements[i - 3]! + height - y) < 0.5;
      if (joins) rows.at(-1)![rows.at(-1)!.length - 1]!++;
      else if (i > 0 && x > placements[i - 4]!) rows.at(-1)!.push(1);
      else rows.push([1]);
      before = `${Math.round(x)}`;
    }
    return rows;
  };

  it("are all equally long, but for one in the middle of the last row, and leave little empty", () => {
    for (const canvas of canvases) for (const count of [1, 2, 3, 5, 7, 12, 13, 24, 30, 38, 40, 41, 97, 130]) {
      const placements = placePhotos(photos(count), collage(canvas, "rows")), rows = lengthsIn(placements);
      const name = `${count} photos, ${canvas.width}x${canvas.height}: ${JSON.stringify(rows)}`;
      expect(rows.flat().reduce((sum, each) => sum + each, 0), name).toBe(count);
      expect(new Set(rows.map(({ length }) => length)).size, name).toBe(1);
      const most = Math.max(...rows.flat()), shorter = rows.flat().filter((length) => length < most);
      expect(shorter.length, name).toBeLessThanOrEqual(1);
      if (shorter.length > 0) expect(rows.at(-1)![Math.floor(rows[0]!.length / 2)], name).toBe(shorter[0]);
      const [width, height] = [canvas.width * 0.9, canvas.height - canvas.width * 0.1];
      expect(placements.every((value, i) => value >= canvas.width * 0.05 - 0.1 || i % 4 > 1), name).toBe(true);
      if (count >= 12) expect((count * placements[2]! * placements[3]!) / (width * height), name).toBeGreaterThan(0.62);
    }
  });

  it("have a shorter one among few in the middle of the others, in Film strip too", () => {
    for (const strips of ["rows", "reels"] as const) for (const canvas of canvases) for (const count of [3, 5, 7, 11]) {
      const placements = placePhotos(photos(count), collage(canvas, strips)), upright = isUpright(placements), all = stripsOf(placements, upright);
      const name = `${strips}, ${count} photos, ${canvas.width}x${canvas.height}: ${all.map(({ length }) => length)}`;
      expect(all.flat().map(({ photo }) => photo), name).toEqual(photos(count).map((_, i) => i));
      const middle = all[Math.floor(all.length / 2)]!, [one] = all, most = Math.max(...all.map(({ length }) => length));
      if (count % all.length === 0) continue;
      expect(all.filter(({ length }) => length < most), name).toEqual([middle]);
      expect(middle[0]!.start + middle.at(-1)!.end, name).toBeCloseTo(one![0]!.start + one!.at(-1)!.end, 0);
    }
  });

  it("are as many side by side as the person asks for", () => {
    for (const columns of [1, 2, 3, 5, 12, 99]) for (const count of [12, 38]) {
      const rows = lengthsIn(placePhotos(photos(count), collage(canvases[1]!, "rows", columns)));
      expect(rows[0]!.length, `${columns} of ${count}`).toBe(Math.min(columns, count));
      expect(rows.flat().reduce((sum, each) => sum + each, 0)).toBe(count);
    }
  });
});
