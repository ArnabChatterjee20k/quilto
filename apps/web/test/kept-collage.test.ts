import { describe, expect, it } from "vitest";
import type { Background, Layout } from "@quilto/engine";
import { startingChoices } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { KEPT_FORMAT, pictureIdsOf, readCollage, readPicture } from "../src/kept-collage.ts";

const photoBackground: Background = { kind: "photo", photoId: "photo-7", blur: 0.4, color: [1, 0.5, 0, 1], grain: 0.1 };
const choices: CollageChoices = {
  photoIds: ["photo-3", "photo-0", "photo-12"], lockedPhotoIds: ["photo-0"],
  crops: { "photo-3": { zoom: 2.5, x: 0, y: 1 }, "photo-12": { zoom: 1, y: 0.25 } }, placesTaken: { "photo-3": "photo-0", "photo-0": "photo-3" }, layout: { kind: "mosaic", seed: 9 }, isFreeform: true,
  arrangement: { width: 2400, height: 1600, tiles: [{ photoId: "photo-3", x: -4.5, y: 900, width: 300, height: 200, angle: -33.5, locked: false }] },
  keepLayout: true, size: "A4 print", gap: 7, margin: 0, corners: 80, background: photoBackground,
};
const stored = { format: KEPT_FORMAT, changedAt: 5, choices, photoNames: ["a.jpg", "b.jpg", "<b>c</b>.jpg"] };
const pictures = new Set(["photo-3", "photo-0", "photo-12", "photo-7"]);
const read = (value: unknown, ids: ReadonlySet<string> = pictures) => {
  const result = readCollage(value, ids);
  if (result.kind !== "collage") throw new Error("not a collage");
  return result;
};

describe("readCollage", () => {
  it("gives back everything that was stored", () => {
    const { nameOf, ...rest } = read(structuredClone(stored));
    expect(rest).toEqual({ kind: "collage", choices, changedAt: 5, isRepaired: false });
    expect([...nameOf]).toEqual([["photo-3", "a.jpg"], ["photo-0", "b.jpg"], ["photo-12", "<b>c</b>.jpg"]]);
    for (const layout of [{ kind: "grid", columns: "auto" }, { kind: "masonry", columns: 4 }, { kind: "justified", rows: 2 }] as const)
      expect(read({ ...stored, choices: { ...choices, layout } }).choices.layout).toEqual(layout);
  });

  it("leaves a newer format alone", () => {
    expect(readCollage({ ...stored, format: KEPT_FORMAT + 1 }, pictures)).toEqual({ kind: "newer" });
  });

  it("opens a collage from before a choice existed, and ignores choices it doesn't know", () => {
    const { corners: _, crops: __, placesTaken: ___, ...older } = choices;
    const { choices: opened, isRepaired } = read({ ...stored, choices: { ...older, sparkles: 3 } });
    expect(opened).toEqual({ ...choices, corners: startingChoices.corners, crops: {}, placesTaken: {} });
    expect(isRepaired).toBe(false);
  });

  it("keeps every kind of layout", () => {
    const layouts: { [Kind in Layout["kind"]]: Extract<Layout, { kind: Kind }> } = {
      grid: { kind: "grid", columns: 3 }, justified: { kind: "justified", rows: "auto" }, masonry: { kind: "masonry", columns: 4 },
      mosaic: { kind: "mosaic", seed: 2 }, feature: { kind: "feature", at: "center" }, scatter: { kind: "scatter" },
    };
    for (const layout of Object.values(layouts)) expect(read({ ...stored, choices: { ...choices, layout } }).choices.layout).toEqual(layout);
  });

  it("replaces only what is broken", () => {
    const broken: { [Name in keyof CollageChoices]: unknown[] } = {
      photoIds: ["photo-3", [1], ["photo-3", "photo-3"], [""], ["x".repeat(300)]],
      lockedPhotoIds: [null, { length: 3 }],
      crops: [null, [], 3, { "photo-3": null }, ...[{ zoom: 0.5 }, { zoom: 8.1 }, { zoom: NaN }, { x: 0.5 }, { zoom: 2, x: -0.1 }, { zoom: 2, y: "1" }].map((crop) => ({ ...choices.crops, "photo-3": crop }))],
      placesTaken: [null, [], 3, { "photo-3": null }, { "photo-3": "" }, { "photo-3": "photo-0", "photo-12": "photo-0" }],
      layout: [null, [], { kind: "spiral" }, { kind: "grid" }, { kind: "grid", columns: 0 }, { kind: "justified", rows: 1.5 }, { kind: "mosaic", seed: NaN }, { kind: "feature" }, { kind: "feature", at: "left" }],
      isFreeform: ["true", 1],
      arrangement: [{}, { width: 0, height: 1, tiles: [] }, { width: 1, height: 1, tiles: [{ ...choices.arrangement!.tiles[0], angle: Infinity }] },
        { ...choices.arrangement, tiles: [...choices.arrangement!.tiles, ...choices.arrangement!.tiles] }, { ...choices.arrangement, tiles: new Array(5) }],
      keepLayout: [null],
      size: ["constructor", "__proto__", 3],
      gap: ["wide", -1, NaN, 1e9],
      margin: ["auto", Infinity, -1],
      corners: [undefined, 81],
      background: [null, { kind: "solid" }, { ...photoBackground, blur: 2 }, "#fff"],
    };
    for (const [name, values] of Object.entries(broken))
      for (const value of values) {
        const { choices: opened, isRepaired } = read({ ...stored, choices: { ...choices, [name]: value } });
        expect(isRepaired, `${name} ${JSON.stringify(value)}`).toBe(true);
        for (const [other, expected] of Object.entries(choices))
          if (other !== name) expect(opened[other as keyof CollageChoices], `${other} when ${name} is ${JSON.stringify(value)}`).toEqual(expected);
      }
  });

  it("shows every stored photo when the list or all of it is broken", () => {
    for (const value of [null, 5, "x", [], {}, { ...stored, choices: 4 }]) {
      const { choices: opened, isRepaired } = read(value, new Set(["photo-1", "photo-2", "image-0"]));
      expect(opened).toEqual({ ...startingChoices, photoIds: ["photo-1", "photo-2"] });
      expect(isRepaired).toBe(true);
    }
  });

  it("falls back to the background's color when its picture is gone, and forgets locks, crops and places of photos that are not there", () => {
    const { choices: opened } = read({ ...stored, choices: { ...choices, lockedPhotoIds: ["photo-0", "photo-99"], crops: { ...choices.crops, "photo-99": { zoom: 3 } }, placesTaken: { ...choices.placesTaken, "photo-12": "photo-99", "photo-99": "photo-12" } } }, new Set(["photo-3"]));
    expect(opened.background).toEqual({ kind: "solid", color: photoBackground.color, grain: 0.1 });
    expect(opened.lockedPhotoIds).toEqual(["photo-0"]);
    expect(opened.crops).toEqual(choices.crops);
    expect(opened.placesTaken).toEqual(choices.placesTaken);
  });

  it("never throws, whatever part is replaced by whatever", () => {
    const junk = [undefined, null, NaN, -1, 1e300, "", "photo-3", [], {}, [[]], true, { length: 1e9 }];
    const everywhere = (value: unknown, replacement: unknown): unknown[] => [
      replacement,
      ...(typeof value === "object" && value !== null
        ? Object.entries(value).flatMap(([key, part]) => everywhere(part, replacement).map((changed) => (Array.isArray(value) ? value.with(Number(key), changed) : { ...value, [key]: changed })))
        : []),
    ];
    for (const replacement of junk) for (const value of everywhere(stored, replacement)) expect(() => readCollage(value, pictures)).not.toThrow();
  });
});

describe("readPicture", () => {
  const sample = { width: 2, height: 1, pixels: new Uint8ClampedArray(8) };
  const picture = { name: "a.jpg", width: 4000, height: 3000, sample, small: new Uint8Array([1, 2]) };

  it("reads what was stored, with and without a small copy", () => {
    expect(readPicture(picture)).toEqual(picture);
    const { small: _, ...image } = picture;
    expect(readPicture(image)).toEqual(image);
  });

  it("refuses anything broken", () => {
    for (const changes of [{ name: 3 }, { width: 0 }, { width: 1.5 }, { height: Infinity }, { small: "x" }, { small: [1] }, { sample: undefined }, { sample: { ...sample, width: 3 } }, { sample: { ...sample, pixels: [0] } }])
      expect(readPicture({ ...picture, ...changes }), JSON.stringify(changes)).toBeUndefined();
    for (const value of [undefined, null, 3, []]) expect(readPicture(value)).toBeUndefined();
  });
});

describe("pictureIdsOf", () => {
  it("has the photos and the picture behind them", () => {
    expect([...pictureIdsOf(choices)]).toEqual(["photo-3", "photo-0", "photo-12", "photo-7"]);
    expect([...pictureIdsOf({ ...choices, background: { kind: "image", imageId: "image-2", fit: "tile", blur: 0, color: [0, 0, 0, 1], grain: 0 } })].at(-1)).toBe("image-2");
    expect([...pictureIdsOf(startingChoices)]).toEqual([]);
    expect([...pictureIdsOf({ ...choices, photoIds: [] })]).toEqual([]);
  });
});
