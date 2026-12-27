import { describe, expect, it } from "vitest";
import { coverCrop, frameKinds, frameMaterial, paperArea, edgeAlongShape, photoArea, photoInTile, photoShadow, photoStyleLimits, parsePhotoStyle, stackLevels, tileCornerRadiusOf, wholePhotoPlacement, magnetColors, magnetOf } from "../src/index.ts";
import type { PhotoFrame, PhotoStyle } from "../src/index.ts";
import { partOfAllowedTime } from "./timing.ts";

const border: PhotoFrame = { kind: "border", width: 10, color: [1, 0, 0, 0.5] };
const shadow = { strength: 0.3, softness: 24, distance: 8 };

describe("parsePhotoStyle", () => {
  const styles: PhotoStyle[] = [{}, { shadow }, { frame: border }, { shadow, frame: { kind: "print", width: 0 } }, { frame: { kind: "paper", width: 1000 } },
    ...(["double", "framed", "tape"] as const).map((kind): PhotoStyle => ({ frame: { kind, width: 8, color: [1, 0.5, 0, 1] } })), ...(["film", "stamp", "torn", "magnet"] as const).map((kind): PhotoStyle => ({ frame: { kind, width: 8 } })), { frame: { kind: "magnet", width: 8, color: [1, 0.5, 0, 1] } }];

  it("keeps every valid style and drops unknown fields", () => {
    for (const style of styles) {
      const saved = JSON.parse(JSON.stringify(style));
      expect(parsePhotoStyle(saved)).toEqual({ ok: true, photoStyle: style });
      expect(parsePhotoStyle({ ...saved, extra: 1, ...(saved.frame ? { frame: { ...saved.frame, extra: 1 } } : {}) })).toEqual({ ok: true, photoStyle: style });
    }
    expect(parsePhotoStyle({ shadow: null, frame: null })).toEqual({ ok: true, photoStyle: {} });
  });

  it("refuses anything outside the limits with a sentence", () => {
    const { maxShadowSoftness, maxShadowDistance, maxFrameWidth } = photoStyleLimits;
    const wrong: unknown[] = [
      null, undefined, 1, "x", [], { shadow: [] }, { shadow: "soft" }, { shadow: {} }, { frame: 5 }, { frame: { kind: "gold", width: 1 } },
      { frame: { kind: "border", width: 1 } }, { frame: { kind: "tape", width: 1 } }, { frame: { kind: "magnet", width: 1, color: "red" } }, { frame: { kind: "magnet", width: 1, color: null } }, { frame: { ...border, color: [1, 1, 1] } }, { frame: { ...border, color: [1, 1, 1, 2] } },
      ...[-0.1, 1.1, NaN, "0.5", null].map((strength) => ({ shadow: { ...shadow, strength } })),
      ...[-1, maxShadowSoftness + 1, Infinity].map((softness) => ({ shadow: { ...shadow, softness } })),
      ...[-1, maxShadowDistance + 1, NaN].map((distance) => ({ shadow: { ...shadow, distance } })),
      ...[-1, maxFrameWidth + 1, NaN, undefined].map((width) => ({ frame: { kind: "paper", width } })),
      { get shadow() { throw new Error("secret"); } },
    ];
    for (const value of wrong) {
      const parsed = parsePhotoStyle(value);
      if (parsed.ok) expect.fail(`accepted ${JSON.stringify(value)}`);
      expect(parsed.error).toMatch(/^[\w\s[\].,:-]+\.$/);
      expect(parsed.error).not.toContain("secret");
    }
  });
});

describe("photoArea", () => {
  it("is the whole tile without a frame", () => {
    for (const frame of [undefined, { ...border, width: 0 }, { ...border, width: NaN }, { ...border, width: -5 }]) {
      expect(photoArea(300, 200, 20, frame, "rectangle")).toEqual({ x: 0, y: 0, width: 300, height: 200, cornerRadius: 20 });
    }
  });

  it("takes an even edge off for a border and a print, and more at the bottom for paper", () => {
    for (const frame of [border, { kind: "print", width: 10 }] as const) {
      expect(photoArea(300, 200, 25, frame, "rectangle")).toEqual({ x: 10, y: 10, width: 280, height: 180, cornerRadius: 15 });
    }
    expect(photoArea(300, 200, 5, { kind: "paper", width: 10 }, "rectangle")).toEqual({ x: 10, y: 10, width: 280, height: 155, cornerRadius: 0 });
  });

  it("gives the lower edge the height of a caption's strip, if that is more than the frame's", () => {
    expect(photoArea(300, 200, 20, undefined, "rectangle", 40)).toEqual({ x: 0, y: 0, width: 300, height: 160, cornerRadius: 20 });
    expect(photoArea(300, 200, 0, border, "rectangle", 40)).toMatchObject({ x: 10, y: 10, width: 280, height: 150 });
    expect(photoArea(300, 200, 0, { kind: "paper", width: 10 }, "rectangle", 20).height).toBe(155);
    for (const outline of ["hexagon", "circle"] as const) expect(photoArea(300, 200, 0, border, outline, 40)).toEqual(photoArea(300, 200, 0, border, outline));
  });

  it("has film's holes at the long sides, and tape above the paper", () => {
    const film = { kind: "film", width: 20 } as const, tape = { kind: "tape", width: 10, color: [1, 1, 0, 1] } as const;
    expect(photoArea(300, 200, 5, film, "rectangle")).toEqual({ x: 4, y: 20, width: 292, height: 160, cornerRadius: 5 });
    expect(photoArea(200, 300, 5, film, "rectangle")).toEqual({ x: 20, y: 4, width: 160, height: 292, cornerRadius: 5 });
    expect(photoArea(300, 200, 5, film, "circle")).toEqual({ x: 8, y: 8, width: 284, height: 184, cornerRadius: 0 });
    expect(photoArea(300, 200, 5, tape, "rectangle")).toEqual({ x: 10, y: 20, width: 280, height: 170, cornerRadius: 5 });
    expect(paperArea(300, 200, tape, "rectangle")).toEqual({ x: 0, y: 10, width: 300, height: 190, cutInto: 0 });
    for (const outline of ["circle", "hexagon"] as const) expect(paperArea(300, 200, tape, outline)).toEqual({ x: 0, y: 0, width: 300, height: 200, cutInto: 0 });
    const magnet = { kind: "magnet", width: 10 } as const;
    expect(photoArea(300, 200, 5, magnet, "rectangle")).toEqual({ x: 10, y: 30, width: 280, height: 160, cornerRadius: 5 });
    expect(paperArea(300, 200, magnet, "rectangle")).toEqual({ x: 0, y: 0, width: 300, height: 200, cutInto: 0 });
    expect(paperArea(300, 200, { kind: "stamp", width: 10 }, "circle").cutInto).toBe(10);
    expect(paperArea(300, 200, undefined, "rectangle")).toEqual({ x: 0, y: 0, width: 300, height: 200, cutInto: 0 });
  });

  it("gives each photo a magnet of its own color, and with many photos about every third one", () => {
    const names = Array.from({ length: 600 }, (_, i) => `photo-${i}`), frame = { kind: "magnet", width: 9 } as const;
    const few = names.map((id) => magnetOf(frame, id, 39)), many = names.map((id) => magnetOf(frame, id, 40));
    for (const color of magnetColors.keys()) expect(few.filter((one) => one === color).length / 600).toBeCloseTo(1 / magnetColors.length, 1);
    expect(many.filter((one) => one >= 0).length / 600).toBeCloseTo(1 / 3, 1);
    many.forEach((one, i) => expect([few[i], -2]).toContain(one)); // Those that stay keep their color.
    expect(names.map((id) => magnetOf({ ...frame, color: [0, 0, 1, 1] }, id, 40))).toEqual(many.map((one) => (one < 0 ? -2 : -1)));
  });

  it("rounds the paper of a print, but only the photo in film, a stamp, tape, torn paper and under a magnet", () => {
    const radiusWith = (kind: (typeof frameKinds)[number], layout: "grid" | "circles") => tileCornerRadiusOf({
      canvas: { width: 900, height: 600 }, layout: layout === "grid" ? { kind: layout, columns: "auto" } : { kind: layout }, margin: 0, gap: 0, cornerRadius: 12, background: [1, 1, 1, 1],
      photoStyle: { frame: { kind, width: 5, color: [0, 0, 0, 1] } },
    });
    expect(frameKinds.filter((kind) => radiusWith(kind, "grid") === 0)).toEqual(frameKinds.filter((kind) => ["film", "stamp", "tape", "magnet", "torn"].includes(kind)));
    for (const kind of frameKinds) expect(radiusWith(kind, "circles")).toBeGreaterThan(1000);
  });

  it("shows the background between two lines, or the color of the captions", () => {
    expect(frameMaterial({ kind: "double", width: 5, color: [1, 0, 0, 1] })).toEqual({ color: [0, 0, 0, 0], isPaper: false, secondColor: [1, 0, 0, 1] });
    expect(frameMaterial({ kind: "double", width: 5, color: [1, 0, 0, 1] }, [1, 1, 1, 1]).color).toEqual([1, 1, 1, 1]);
  });

  it("lets a border with its own limit get wide, and still leaves three fifths of the tile", () => {
    const [color, sizes] = [[0, 0, 0, 1] as const, [[300, 200], [200, 300], [100, 100], [40, 400], [900, 3], [173.2, 200]] as const];
    const border = (width: number, most?: number): PhotoFrame => ({ kind: "border", width, color, ...(most !== undefined && { most }) });
    for (const outline of ["rectangle", "circle", "hexagon"] as const) for (const [width, height] of sizes) {
      const short = Math.min(width, height);
      const edge = (width_: number, most?: number) => photoArea(width, height, 0, border(width_, most), outline).x;
      expect(edge(1000)).toBeCloseTo(short * 0.05); // As before there were wide ones.
      expect(edge(1000, 0.08)).toBeCloseTo(short * 0.08);
      expect(edge(short * 0.02, 0.5)).toBeCloseTo(short * 0.02);
      const widest = photoArea(width, height, 0, border(1000, 1), outline);
      expect((widest.width * widest.height) / (width * height)).toBeCloseTo(0.6);
      expect(widest.x).toBeGreaterThan(short * 0.1);
    }
    expect(photoArea(0, 0, 0, border(9, 1), "rectangle")).toEqual({ x: 0, y: 0, width: 0, height: 0, cornerRadius: 0 });
    expect(parsePhotoStyle({ frame: border(9, 0.3) })).toEqual({ ok: true, photoStyle: { frame: border(9, 0.3) } });
    expect(parsePhotoStyle({ frame: { ...border(9), most: null } })).toEqual({ ok: true, photoStyle: { frame: border(9) } });
    for (const most of [-0.1, 1.1, NaN, "0.1"]) expect(parsePhotoStyle({ frame: { ...border(9), most } }).ok).toBe(false);
  });

  it("always leaves most of the tile, however small, thin or wide it is", () => {
    for (const kind of frameKinds) {
      for (const [width, height] of [[1, 1], [40, 30], [30, 40], [3000, 10], [10, 3000], [0.01, 500]] as const) {
        const area = photoArea(width, height, 1000, { kind, width: 1000, color: [0, 0, 0, 1] }, "rectangle");
        expect(Math.min(area.width / width, area.height / height)).toBeGreaterThan(0.6);
        expect(area.x + area.width).toBeLessThan(width);
        expect(area.y + area.height).toBeLessThan(height);
        expect(area.cornerRadius).toBeLessThanOrEqual(Math.min(area.width, area.height) / 2);
      }
      const empty = photoArea(0, 0, 10, { kind, width: 10, color: [0, 0, 0, 1] }, "rectangle");
      expect([empty.width, empty.height, empty.cornerRadius]).toEqual([0, 0, 0]);
    }
  });
});

it("makes a border wider along a shape, but never narrower than between the photos, nor so wide that little is left of a photo", () => {
  const border = (edge?: number) => ({ kind: "border", width: 4, color: [0, 0, 0, 1], ...(edge !== undefined && { edge }) }) as const;
  expect(edgeAlongShape(300, 200, border())).toBe(4);
  expect(edgeAlongShape(300, 200, border(15))).toBe(15);
  expect(edgeAlongShape(300, 200, border(1))).toBe(4);
  expect(edgeAlongShape(30, 50, border(15))).toBe(6);
  expect(edgeAlongShape(300, 200, { kind: "print", width: 7 })).toBe(7);
  expect(parsePhotoStyle({ frame: border(15) })).toEqual({ ok: true, photoStyle: { frame: border(15) } });
  expect(parsePhotoStyle({ frame: border(-1) }).ok).toBe(false);
  expect(parsePhotoStyle({ frame: { ...border(), edge: "wide" } }).ok).toBe(false);
});

describe("photoInTile", () => {
  const paper: PhotoFrame = { kind: "paper", width: 10 };

  it("is the tile without a frame, and its inside with one", () => {
    expect(photoInTile([50, 60, 300, 200], 30, 5, undefined, "rectangle")).toEqual([50, 60, 300, 200]);
    for (const angle of [0, 30, 90, 180]) expect(photoInTile([50, 60, 300, 200], angle, 5, border, "rectangle")[0]).toBeCloseTo(60);
    expect(photoInTile([50, 60, 300, 200], 0, 5, paper, "rectangle")).toEqual([60, 70, 280, 155]);
  });

  it("follows the wider lower edge of a turned tile", () => {
    // The photo's middle is 12.5 above the tile's, at 200, 160. So it goes right, then down, then left.
    for (const [angle, x, y] of [[90, 212.5, 160], [180, 200, 172.5], [-90, 187.5, 160]] as const) {
      const [left, top, width, height] = photoInTile([50, 60, 300, 200], angle, 5, paper, "rectangle");
      expect([width, height]).toEqual([280, 155]);
      expect(left + width / 2).toBeCloseTo(x);
      expect(top + height / 2).toBeCloseTo(y);
    }
  });

  it("puts the chosen part of the whole photo exactly in every frame", () => {
    const photo = { id: "a", width: 4000, height: 3000, crop: { zoom: 1.7, x: 0.6, y: 0.4 } };
    for (const frame of [undefined, border, paper, { kind: "print", width: 10 }] as const) {
      const [left, top, width, height] = photoInTile([50, 60, 300, 200], 0, 5, frame, "rectangle");
      const [x, y, partWidth] = coverCrop(4000, 3000, width, height, photo.crop, "rectangle");
      const [wholeLeft, wholeTop, wholeWidth] = wholePhotoPlacement(photo, [left, top, width, height], 0, "rectangle");
      expect(wholeLeft + (x / 4000) * wholeWidth).toBeCloseTo(left);
      expect(wholeTop + (y / 4000) * wholeWidth).toBeCloseTo(top);
      expect((partWidth / 4000) * wholeWidth).toBeCloseTo(width);
    }
  });
});

it("a shadow keeps its lengths on large photos and shrinks on small ones", () => {
  expect(photoShadow(600, 400, shadow)).toEqual({ deviation: 12, distance: 8, reach: 56 });
  const small = photoShadow(40, 20, shadow);
  expect(small.deviation).toBeCloseTo(2.5);
  expect(small.distance).toBeCloseTo(1.6);
  expect(photoShadow(600, 400, { strength: 1, softness: NaN, distance: -1 })).toEqual({ deviation: 0, distance: 0, reach: 0 });
});

describe("stackLevels", () => {
  const levels = (tiles: number[][], angles?: number[]) => [...stackLevels(Float32Array.from(tiles.flat()), angles && Float32Array.from(angles))];

  it("puts tiles that only touch on the same level", () => {
    const grid = Array.from({ length: 12 }, (_, i) => [(i % 4) * 33.3, Math.floor(i / 4) * 33.3, 33.3, 33.3]);
    expect(levels(grid)).toEqual(grid.map(() => 0));
    expect(levels(grid, grid.map(() => 90))).toEqual(grid.map(() => 0));
  });

  it("takes an overlap by a rounding error for touching", () => {
    for (const angle of [0, 90, 30]) {
      const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
      const beside = (overlap: number) => levels([[0, 0, 100, 100], [(100 - overlap) * cos, (100 - overlap) * sin, 100, 100]], [angle, angle]);
      expect(beside(0.1)).toEqual([0, 0]);
      expect(beside(1)).toEqual([0, 1]);
    }
  });

  it("puts a tile above everything it covers a part of", () => {
    expect(levels([[0, 0, 100, 100], [50, 50, 100, 100], [120, 0, 40, 40], [140, 20, 40, 40]])).toEqual([0, 1, 0, 2]);
    expect(levels([[0, 0, 0, 0], [0, 0, 100, 100], [NaN, 0, 100, 100], [10, 10, 10, 10]])).toEqual([0, 0, 0, 1]);
    expect(levels([])).toEqual([]);
  });

  it("looks at turned tiles as they lie", () => {
    // Side by side when straight. A turned square reaches over, but two turned the same way pass each other corner to corner.
    expect(levels([[0, 0, 100, 100], [105, 0, 100, 100]], [0, 45])).toEqual([0, 1]);
    expect(levels([[0, 0, 100, 100], [90, 90, 100, 100]], [45, 45])).toEqual([0, 0]);
  });

  it("is quick for thousands of tiles, also when they lie in one pile", () => {
    const grid = Float32Array.from({ length: 5000 * 4 }, (_, i) => [((i >> 2) % 100) * 10, Math.floor((i >> 2) / 100) * 10, 10, 10][i % 4]!);
    const pile = Float32Array.from({ length: 1000 * 4 }, (_, i) => [(i >> 2) % 7, (i >> 2) % 11, 900, 700][i % 4]!);
    const angles = Float32Array.from({ length: 5000 }, (_, i) => i % 5);
    expect(partOfAllowedTime(20, 8, () => { stackLevels(grid, angles); })).toBeLessThan(1);
    expect(partOfAllowedTime(20, 8, () => { stackLevels(pile, angles); })).toBeLessThan(1);
  });

  it("agrees with comparing every pair, and never puts two overlapping tiles on one level", () => {
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (const size of [30, 120, 500]) {
      const tiles = Array.from({ length: 150 }, () => [random() * 1000, random() * 800, size * (0.5 + random()), size * (0.5 + random())]);
      const angles = tiles.map(() => random() * 360 - 180);
      const all = levels(tiles, angles);
      const expected: number[] = [];
      for (const [i, tile] of tiles.entries()) {
        const below = tiles.slice(0, i).flatMap((other, j) => (levels([other, tile], [angles[j]!, angles[i]!])[1] === 1 ? [expected[j]!] : []));
        expected.push(below.length ? Math.max(...below) + 1 : 0);
      }
      expect(all).toEqual(expected);
      expect(Math.max(...all)).toBeGreaterThan(0);
    }
  });
});
