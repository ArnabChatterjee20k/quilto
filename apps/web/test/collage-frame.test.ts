import { describe, expect, it } from "vitest";
import { solid } from "../src/background-choices.ts";
import { collageFrom, frameIn, insideOf, marginFor, startingChoices } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { frameInWords, frameLimits, placeOf, startingFrame } from "../src/collage-frame.ts";
import type { CollageFrame } from "../src/collage-frame.ts";
import { differsOnlyOverPhotos } from "../src/editing.ts";
import { collageFrameKinds } from "../src/frame-kinds.ts";

const kinds = Object.keys(collageFrameKinds) as CollageFrame["kind"][];
const white = solid("#ffffff");
const withFrame = (kind: CollageFrame["kind"], changed: Partial<CollageChoices> = {}): CollageChoices => ({ ...startingChoices, background: white, collageFrame: startingFrame(kind, white), ...changed });

describe("the frame around the collage", () => {
  it("leaves room for photos in every size, however wide it is", () => {
    const widest = Object.fromEntries(Object.entries(frameLimits).map(([name, { max }]) => [name, max]));
    for (const kind of kinds) for (const canvas of [{ width: 2000, height: 2000 }, { width: 1080, height: 1920 }, { width: 100, height: 400 }, { width: 4000, height: 1000 }])
      for (const frame of [startingFrame(kind, white), { ...startingFrame(kind, white), ...widest }]) {
        const { inside, outside } = placeOf(frame, canvas);
        expect(inside.width, `${kind} ${canvas.width}`).toBeGreaterThan(canvas.width * 0.25);
        expect(inside.height, `${kind} ${canvas.width}`).toBeGreaterThan(canvas.height * 0.2);
        for (const [length] of [[inside.x], [inside.y], [inside.width], [inside.height]]) expect(Number.isInteger(length)).toBe(true);
        expect(inside.x).toBeGreaterThanOrEqual(outside.x);
        expect(inside.x + inside.width).toBeLessThanOrEqual(outside.x + outside.width);
        expect(outside.x + outside.width).toBeLessThanOrEqual(canvas.width + 1e-6);
      }
  });

  it("starts at the edge when nothing would be around it", () => {
    for (const kind of kinds) expect(startingFrame(kind, { kind: "transparent" }).space).toBe(0);
    expect(startingFrame("wood", white).space).toBeGreaterThan(0);
  });

  it("has dark or light lines, whichever can be seen, until a color is chosen", () => {
    const brightness = (choices: CollageChoices) => frameIn(choices)!.color.slice(0, 3).reduce((sum, part) => sum + part, 0);
    for (const kind of ["line", "double"] as const) {
      expect(brightness(withFrame(kind))).toBeLessThan(1);
      expect(brightness(withFrame(kind, { background: solid("#0d0d1a") }))).toBeGreaterThan(2);
      expect(frameIn(withFrame(kind, { collageFrame: { ...startingFrame(kind, white), color: [1, 0, 0, 1] } }))!.color).toEqual([1, 0, 0, 1]);
    }
  });

  it("is light or dark with one switch, until a color is chosen", () => {
    const colorWith = (changed: Partial<CollageFrame>) => frameIn(withFrame("mac", { collageFrame: { ...startingFrame("mac", white), ...changed } }))!.color;
    expect(colorWith({})[0]).toBeGreaterThan(0.8);
    expect(colorWith({ isDark: true })[0]).toBeLessThan(0.3);
    expect(colorWith({ isDark: true, color: [1, 0, 0, 1] })).toEqual([1, 0, 0, 1]);
  });

  it("halves the padding of a look, and keeps one that the person chose", () => {
    const [plain, framed] = [{ ...startingChoices, margin: 30 }, withFrame("border", { margin: 30 })];
    expect(marginFor(framed)).toBe(marginFor(plain) / 2);
    expect(marginFor({ ...framed, spacesFrom: null })).toBe(30);
  });

  it("lays the collage out inside of it, and the background on all of the canvas", () => {
    for (const kind of kinds) {
      const choices = withFrame(kind);
      const collage = collageFrom(choices, 9);
      expect(collage.canvas).toEqual(insideOf(choices));
      expect(collage.within!.canvas).toEqual(collageFrom({ ...choices, collageFrame: null }, 9).canvas);
    }
    expect(collageFrom(startingChoices, 9)).not.toHaveProperty("within");
  });

  it("gives the photos the room of words that nobody has written, and lays them out again once there are some", () => {
    const [empty, named] = [withFrame("card", { frameWords: { title: "Favorites" } }), withFrame("card", { frameWords: { title: "Mia" } })];
    const special = withFrame("card", { frameWords: { title: "Mia", second: "Finds every ice cream shop" } });
    expect(insideOf(named)).toEqual(insideOf(empty));
    expect(insideOf(named).height).toBeGreaterThan(insideOf(special).height * 1.05);
    for (const choices of [named, special]) {
      const { inside } = placeOf(frameIn(choices)!, collageFrom(choices, 9).within!.canvas); // As the frame is drawn.
      expect({ width: inside.width, height: inside.height }).toEqual(collageFrom(choices, 9).canvas);
    }
    expect([differsOnlyOverPhotos(empty, named), differsOnlyOverPhotos(named, special)]).toEqual([true, false]);
  });

  it("takes little of the photos when it is thin", () => {
    const [plain, framed] = [collageFrom({ ...startingChoices, background: white }, 9), collageFrom(withFrame("line"), 9)];
    const room = ({ canvas, margin }: typeof plain) => canvas.width - margin * 2;
    expect(room(framed)).toBeGreaterThan(room(plain) * 0.93);
  });

  it("shows words only where there is room for them, and keeps them", () => {
    const frameWords = { title: "Summer", address: "lisbon" };
    expect(frameInWords(frameIn(withFrame("print", { frameWords })))).toBe("Summer");
    expect(frameInWords(frameIn(withFrame("browser", { frameWords })))).toBe("Summer, lisbon");
    expect(frameInWords(frameIn(withFrame("wood", { frameWords })))).toBe("");
  });
});
