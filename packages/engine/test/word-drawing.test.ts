import { describe, expect, it } from "vitest";
import {
  charactersIn, drawingFrom, figuresIn, lettersIn, lettersOf, mapOf, MOST_CELLS, MOST_LINES, needsDrawing, outsideFigures, parseWordDrawing, placePhotos, scriptOf, splitLetters,
  type Collage, type Photo, type ShapeLayout, type WordDrawing,
} from "../src/index.ts";
import { orderInShape, placesInShape, shapePlaces } from "../src/photo-shape.ts";

const area = { x: 40, y: 40, width: 1000, height: 920 };
const photosOf = (count: number): Photo[] => Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: [1500, 700, 1000][i % 3]!, height: 1000 }));
/** From how far outside a point is, in lines. */
const drawing = (columns: number, lines: number, outside: (x: number, y: number) => number): WordDrawing =>
  drawingFrom({ columns, lines, distances: Float32Array.from({ length: columns * lines }, (_, i) => outside(i % columns + 0.5, Math.floor(i / columns) + 0.5)) });
const box = (x: number, y: number, left: number, top: number, right: number, bottom: number) => Math.max(left - x, x - right, top - y, y - bottom);
/** A line on top, a stroke below it, and a dot of its own above. */
const plainWord = drawing(120, 150, (x, y) => Math.min(box(x, y, 2, 40, 118, 65), box(x, y, 60, 40, 90, 148), Math.hypot(x - 40, y - 16) - 14));
const wordOf = (drawn: WordDrawing): ShapeLayout => ({ kind: "shape", form: "letters", words: "क", drawn });

describe("letters that a person sees as one", () => {
  it("stay together with their marks and with what is joined to them", () => {
    for (const [words, letters] of [
      ["माँ", ["माँ"]], ["श्री", ["श्री"]], ["क्षँु", ["क्षँु"]], ["प्रेम", ["प्रे", "म"]], ["हिन्दी", ["हि", "न्दी"]], ["१२", ["१", "२"]], ["ॐ", ["ॐ"]],
      ["শ্রী", ["শ্রী"]], ["ক্ষ", ["ক্ষ"]], ["বিয়ে", ["বি", "য়ে"]], ["কু", ["কু"]], ["১০০", ["১", "০", "০"]], ["मা", ["म", "া"]], ["Éक♥", ["É", "क", "♥"]],
    ] as const) expect(splitLetters(words), words).toEqual(letters.map((letter) => letter.normalize("NFC")));
    expect([scriptOf("श्री"), scriptOf("ক্ষ"), scriptOf("A"), scriptOf("த"), scriptOf("ि"), scriptOf("কক")]).toEqual(["devanagari", "bengali", undefined, undefined, undefined, undefined]);
  });
  it("count as one of four, and are the same however they were typed", () => {
    expect(charactersIn("a শ্রী 5 ♥ ক")).toEqual(["A", "শ্রী", "5", "♥"]);
    expect(charactersIn("\u09a1\u09bc")).toEqual(charactersIn("\u09dc"));
    expect(charactersIn("\u0915\u093c")).toEqual(charactersIn("\u0958"));
    expect(charactersIn("कि\u200d")).toHaveLength(1);
    expect(charactersIn("ि")).toEqual([]);
    expect(charactersIn(`क${"\u0941".repeat(5000)}`).join("").length).toBeLessThan(20);
    expect(lettersIn("Aकশ্রী9")).toBe("A9"); // Those that need no drawing.
    expect([needsDrawing("A9♥É"), needsDrawing("A9ক")]).toEqual([false, true]);
  });
  it("are an example without their drawing", () => {
    expect(lettersOf({ words: "क" })).toBe("50");
    expect(lettersOf({ words: "कA" })).toBe("A");
    expect(lettersOf(wordOf(plainWord))).toBe("क");
  });
});

describe("a drawing", () => {
  it("keeps distances to a small part of a line, and is the same map for the same text", () => {
    const outside = (x: number, y: number) => Math.hypot(x - 30, y - 50) - 22;
    const { columns, lines, distances } = mapOf(drawing(60, 80, outside));
    expect([columns, lines]).toEqual([60, 80]);
    for (let i = 0; i < distances.length; i++) expect(Math.abs(distances[i]! - Math.min(40, outside(i % 60 + 0.5, Math.floor(i / 60) + 0.5)))).toBeLessThan(0.013);
    expect(mapOf({ ...plainWord })).toBe(mapOf(plainWord));
    expect(JSON.stringify(plainWord).length).toBeLessThan(plainWord.cells.length + 40);
  });
  it("is as far away as it is from anywhere outside of it", () => {
    const [figure] = figuresIn(wordOf(plainWord), area), figures = [figure!], { x, y, height } = figure!.box, line = height / 150;
    // Straight above and left of the line on top, whose corner is at 2, 40.
    for (const far of [0, 100, 5000]) {
      expect(outsideFigures(figures, x + 60 * line, y - far)).toBeCloseTo(outsideFigures(figures, x + 60 * line, y) + far, -1);
      expect(outsideFigures(figures, x - far, y + 50 * line)).toBeCloseTo(2 * line + far, -1);
    }
  });
  it("is taken from a kept collage only when it is whole", () => {
    expect(parseWordDrawing(JSON.parse(JSON.stringify(plainWord)))).toEqual(plainWord);
    const { columns, cells } = plainWord;
    for (const broken of [
      null, "क", 5, [], {}, { columns }, { cells }, { columns: 0, cells }, { columns: -120, cells }, { columns: 120.5, cells }, { columns: "120", cells }, { columns: 121, cells }, { columns: 1, cells },
      { columns, cells: "" }, { columns, cells: cells.slice(1) }, { columns, cells: cells.slice(0, columns * 2) }, { columns, cells: `\\${cells.slice(1)}` }, { columns, cells: `é${cells.slice(1)}` }, { columns, cells: `"${cells.slice(1)}` },
      { columns: 400, cells: "#".repeat((MOST_CELLS + 400) * 2) }, { columns: 2, cells: "#".repeat((MOST_LINES + 1) * 4) },
      drawing(100, 100, () => 9), drawing(100, 100, (x, y) => Math.hypot(x - 50, y - 50) - 5), // Hardly a place for a photo.
    ]) expect(parseWordDrawing(broken), JSON.stringify(broken)?.slice(0, 60)).toBeUndefined();
  });
});

describe("photos in a drawn word", () => {
  it("each have a place in it, the same in any order, and cover it", () => {
    for (const count of [1, 5, 12, 40, 150]) for (const gap of [0, 10]) {
      const photos = photosOf(count), places = placesInShape(photos, wordOf(plainWord), area, gap);
      expect(places).toHaveLength(count);
      expect(placesInShape([...photos].reverse(), wordOf(plainWord), area, gap)).toEqual(places);
      for (const { x, y, width, height } of places) {
        expect(Math.min(width, height)).toBeGreaterThan(0);
        expect(Math.min(x - area.x, y - area.y, area.x + area.width - x - width, area.y + area.height - y - height)).toBeGreaterThan(-1e-6);
      }
      if (gap > 0) continue;
      const figures = figuresIn(wordOf(plainWord), area);
      for (let y = 45; y < 960; y += 13) for (let x = 45; x < 1040; x += 13)
        if (outsideFigures(figures, x, y) < -8) expect(places.some((place) => x >= place.x - 1 && x <= place.x + place.width + 1 && y >= place.y - 1 && y <= place.y + place.height + 1), `${count}: ${x}, ${y}`).toBe(true);
    }
  });
  it("follow the drawing, also right after another one of the same word", () => {
    const upsideDown = drawing(120, 150, (x, y) => Math.min(box(x, 150 - y, 2, 40, 118, 65), box(x, 150 - y, 60, 40, 90, 148), Math.hypot(x - 40, 134 - y) - 14));
    const places = [plainWord, upsideDown, plainWord].map((drawn) => placesInShape(photosOf(9), wordOf(drawn), area, 0));
    expect(places[1]).not.toEqual(places[0]);
    expect(places[2]).toEqual(places[0]);
  });
  it("don't end right under the line on top in a neat word", () => {
    const hanging = drawing(200, 100, (x, y) => Math.min(box(x, y, 2, 5, 198, 30), ...[10, 60, 110, 160].map((left) => box(x, y, left, 5, left + 25, 98))));
    const under = (count: number, isNeat?: true) => Math.min(...placesInShape(photosOf(count), { ...wordOf(hanging), isNeat }, { x: 0, y: 0, width: 800, height: 400 }, 0).map(({ y, height }) => Math.abs(y + height - 120)));
    for (const count of [18, 20]) {
      expect(under(count), `${count}`).toBeLessThan(3);
      expect(under(count, true), `${count}`).toBeGreaterThan(10);
    }
  });
  it("have places also in drawings that no font makes", () => {
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < 40; i++) {
      const [columns, lines, blobs] = [2 + Math.floor(random() * 90), 2 + Math.floor(random() * 90), Array.from({ length: 1 + Math.floor(random() * 6) }, () => [random(), random(), random() * 0.3])];
      const drawn = parseWordDrawing(drawing(columns, lines, (x, y) => (i % 4 === 0 ? random() * 10 - 1 : Math.min(...blobs.map(([left, top, size]) => Math.hypot(x - left! * columns, y - top! * lines) - size! * lines)))));
      if (!drawn) continue;
      for (const { x, y, width, height, seen } of placesInShape(photosOf(9), wordOf(drawn), area, 6)) expect([x, y, width, height, seen].every(Number.isFinite), `${i}`).toBe(true);
    }
  });
  it("aren't a scrap where the one beside them can take it", () => {
    // The end of a slanted stroke, and close below it the top of a bow.
    let least = 1;
    for (const slant of [1.1, 1.4]) {
      const word = drawing(150, 150, (x, y) => Math.min(
        box(x, y, 2, 2, 148, 40), Math.max((Math.abs(x - 118 + (y - 40) * slant) - 16) / 1.5, 38 - y, y - 88), Math.hypot(x - 40, y - 118) - 22, box(x, y, 118, 2, 148, 148)));
      for (let count = 12; count < 40; count++) for (const { seen } of placesInShape(photosOf(count), wordOf(word), area, 0)) least = Math.min(least, seen);
    }
    expect(least).toBeGreaterThan(1 / 3);
  });
  it("show people whole where another place allows it", () => {
    const photos = photosOf(24).map((photo, i): Photo => (i % 4 === 0 ? { ...photo, crop: { faces: [{ x: 0.3, y: 0.2, width: 0.3, height: 0.4 }] } as never } : photo));
    const collage = { canvas: { width: 1080, height: 1000 }, layout: wordOf(plainWord), margin: 40, gap: 6, cornerRadius: 0, background: [1, 1, 1, 1] } as Collage;
    const places = shapePlaces(photos, collage), order = orderInShape(photos, collage);
    const cut = (order: readonly number[]) => order.filter((photo, at) => photo % 4 === 0 && places[at]!.seen < 0.9).length;
    expect(cut(photos.map((_, i) => i))).toBeGreaterThan(0);
    expect(cut(order)).toBe(0);
    expect(placePhotos(photos, collage)).toBeDefined();
  });
});
