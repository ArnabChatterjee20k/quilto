import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { laterPartsFile, laterPartsPath, patternsFile, patternsPath, shapesFile, shapesPath } from "../drawings/build.ts";
import { addSticker, captionLimits, changeSticker, moveInPile, parseStickers, stickerDrawings, stickerGroups, stickerLimits, stickerSides, stickerTones } from "../src/index.ts";
import type { CollageSticker, Color, StickerPart } from "../src/index.ts";
import { oklabFromSrgb } from "../src/oklab.ts";

const heart: CollageSticker = { id: "a", drawing: "heart", x: 0.3, y: 0.4, size: 0.2, angle: 10, color: [0.9, 0.2, 0.3, 1], hasEdge: true };

test("the shapes in the app are the ones that were drawn", async () => {
  for (const [path, drawn] of [[shapesPath, shapesFile()], [laterPartsPath, laterPartsFile()], [patternsPath, patternsFile()]] as const) expect(await readFile(path, "utf8") === drawn, "Run npm run build:stickers, and commit the files.").toBe(true);
});

test("every group has drawings, and each has a name of its own", () => {
  const drawings = Object.values(stickerDrawings);
  for (const group of stickerGroups) expect(drawings.filter((drawing) => drawing.group === group).length, group).toBeGreaterThan(3);
  expect(new Set(drawings.map(({ name }) => name)).size).toBe(drawings.length);
  const later = JSON.parse(laterPartsFile()) as Record<string, StickerPart[]>;
  expect(Object.entries(stickerDrawings).filter(([, { isLater }]) => isLater).map(([id]) => id)).toEqual(Object.keys(later));
  for (const parts of Object.values(later)) expect(parts.length).toBeGreaterThan(0);
  for (const { name, parts } of [...drawings, ...Object.entries(later).map(([name, parts]) => ({ name, parts }))]) for (const { path } of parts) expect(path, name).toMatch(/^M[-\d.,\sMLHVCSQTAZmlhvcsqtaz]+$/);
});

test("a sticker is put on top within the limits, once for each id", () => {
  const stickers = addSticker([heart], { ...heart, id: "b", x: 7, y: NaN, size: 9, angle: 350, color: [2, NaN, 0.5, 0.2] });
  expect(stickers[1]).toEqual({ ...heart, id: "b", x: 1, y: 0.5, size: stickerLimits.maxSize, angle: -10, color: [1, 0, 0.5, 1] });
  expect(addSticker(stickers, heart)).toBe(stickers);
  expect(addSticker(stickers, { ...heart, id: "" })).toBe(stickers);
  const full = Array.from({ length: stickerLimits.stickers }, (_, i) => ({ ...heart, id: `${i}` }));
  expect(addSticker(full, heart)).toBe(full);
});

test("a change keeps what isn't a number, takes away what is undefined, and gives the same list when nothing changes", () => {
  const stickers = [heart, { ...heart, id: "b" }];
  expect(changeSticker(stickers, "b", { x: 0.3, angle: NaN })).toBe(stickers);
  expect(changeSticker(stickers, "gone", { x: 0.9 })).toBe(stickers);
  expect(changeSticker(stickers, "b", { size: 0, isMirrored: true, hasEdge: undefined })[1]).toEqual({
    id: "b", drawing: "heart", x: 0.3, y: 0.4, size: stickerLimits.minSize, angle: 10, color: heart.color, isMirrored: true,
  });
});

test("whether Quilto may move it stays through other changes and storing, until it is taken away", () => {
  const found: CollageSticker = { ...heart, findsPlace: true };
  const [turned] = changeSticker([found], "a", { angle: 45 });
  expect(turned).toEqual({ ...found, angle: 45 });
  expect(parseStickers(JSON.parse(JSON.stringify([turned]))).stickers).toEqual([turned]);
  expect(changeSticker([found], "a", { findsPlace: undefined })).toEqual([heart]);
  expect(parseStickers([heart, { ...heart, id: "b", findsPlace: "yes" }]).stickers.some((sticker) => "findsPlace" in sticker)).toBe(false);
});

test("its longer side is as long as its size", () => {
  for (const drawing of ["banner", "balloon"] as const) {
    const [, , width, height] = stickerDrawings[drawing].box;
    const sides = stickerSides({ drawing, size: 0.3 });
    expect(Math.max(...sides)).toBeCloseTo(0.3, 10);
    expect(sides[0] / sides[1]).toBeCloseTo(width / height, 10);
  }
});

test("the three tones can be told apart in every color", () => {
  const steps = [0, 0.2, 0.4, 0.6, 0.8, 1];
  for (const red of steps) for (const green of steps) for (const blue of steps) {
    const { color, dark, light } = stickerTones([red, green, blue, 1]);
    const apart = (one: Color, other: Color) => Math.hypot(...oklabFromSrgb(one[0], one[1], one[2]).map((part, i) => part - oklabFromSrgb(other[0], other[1], other[2])[i]!));
    expect(Math.min(apart(color, dark), apart(color, light), apart(dark, light)), `${red} ${green} ${blue}`).toBeGreaterThan(0.06);
  }
});

test("stored stickers are read back, and a damaged one doesn't take the others with it", () => {
  expect(parseStickers(JSON.parse(JSON.stringify([heart, { ...heart, id: "b", isMirrored: true }])))).toEqual({ stickers: [heart, { ...heart, id: "b", isMirrored: true }], problems: [] });
  const damaged: unknown[] = [
    null, 5, {}, { ...heart, id: "c", drawing: "toString" }, { ...heart, id: "d", drawing: "gone" }, { ...heart, id: "e", x: "0.5" }, { ...heart, id: "f", size: Infinity },
    { ...heart, id: "g", color: [1, 1, 1] }, { ...heart, id: "h", color: [1, 1, 1, 0.5] }, heart, { ...heart, id: "x".repeat(300) }, { get id() { throw new Error("secret"); } },
  ];
  const { stickers, problems } = parseStickers([heart, ...damaged, { ...heart, id: "last", more: "things", hasEdge: "yes" }]);
  const { hasEdge: _, ...plain } = heart;
  expect(stickers).toEqual([heart, { ...plain, id: "last" }]);
  expect(problems).toHaveLength(damaged.length);
  expect(problems.join(" ")).not.toMatch(/secret|xxx|toString/);
  for (const value of [undefined, null, "stickers", { length: 3 }]) expect(parseStickers(value).stickers).toEqual([]);
  expect(parseStickers(Array.from({ length: 150 }, (_, i) => ({ ...heart, id: `${i}` }))).stickers).toHaveLength(stickerLimits.stickers);
});

const bubble: CollageSticker = { ...heart, id: "bubble", drawing: "bubble", words: { text: "Hip hip", font: "caveat" } };

test("words stand only on a drawing with room for them, in one line that can be read", () => {
  expect(changeSticker([bubble], "bubble", { words: { text: "  Hello \n Mia ", font: "caveat" } })[0]!.words).toEqual({ text: "Hello Mia", font: "caveat" });
  expect(changeSticker([bubble], "bubble", { words: { text: "a".repeat(200), font: "caveat" } })[0]!.words!.text).toHaveLength(captionLimits.length);
  for (const words of [{ text: " \u200b ", font: "caveat" }, undefined] as const) expect(changeSticker([bubble], "bubble", { words })[0]).not.toHaveProperty("words");
  expect(changeSticker([bubble], "bubble", { size: 0.5 })[0]!.words).toEqual(bubble.words);
  expect(changeSticker([heart], "a", { words: bubble.words })).toEqual([heart]);
  for (const { name, room, box: [x, y, width, height] } of Object.values(stickerDrawings)) {
    if (!room) continue;
    const [left, top, wide, high] = room.area;
    expect(left > x && top > y && left + wide < x + width && top + high < y + height, name).toBe(true);
  }
});

test("stored words are read back, and damaged ones leave the sticker out", () => {
  expect(parseStickers(JSON.parse(JSON.stringify([bubble])))).toEqual({ stickers: [bubble], problems: [] });
  for (const words of [null, "Hi", { text: 5, font: "caveat" }, { text: "Hi", font: "arial" }, { text: "a".repeat(100), font: "caveat" }]) {
    const { stickers, problems } = parseStickers([{ ...bubble, words }, heart]);
    expect(stickers).toEqual([heart]);
    expect(problems).toHaveLength(1);
  }
  expect(parseStickers([{ ...heart, words: bubble.words }]).stickers).toEqual([heart]);
});

test("one goes over or under all others", () => {
  const all = ["a", "b", "c"].map((id) => ({ ...heart, id }));
  const ids = (stickers: readonly CollageSticker[]) => stickers.map(({ id }) => id).join("");
  expect(ids(moveInPile(all, "b", "front"))).toBe("acb");
  expect(ids(moveInPile(all, "b", "back"))).toBe("bac");
  for (const [id, to] of [["c", "front"], ["a", "back"], ["gone", "front"]] as const) expect(moveInPile(all, id, to)).toBe(all);
});
