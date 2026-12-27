import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Color } from "@quilto/engine";
import { colorOf, contrast, solid } from "../src/background-choices.ts";
import { createMarksBesideFaces, drawCollageFrame, drawnFrame, frameLimits, loadFrame, monthOf, placeOf, startingFrame, startingWords } from "../src/collage-frame.ts";
import type { CollageFrame, Context, DrawnFrame, Rectangle } from "../src/collage-frame.ts";
import { collageFrameKinds } from "../src/frame-kinds.ts";
import type { FrameKind } from "../src/frame-kinds.ts";
import { fontShapes } from "../src/text-fonts.ts";
import { laterFrameDrawings } from "../src/later-frame-drawings.ts";
import type { Area } from "../src/text-place.ts";

const later = Object.entries<FrameKind>(collageFrameKinds).filter(([, { isLater }]) => isLater).map(([kind]) => kind as CollageFrame["kind"]);
const white = solid("#ffffff");
const portrait = { width: 1080, height: 1350 };
const canvases = [{ width: 1080, height: 1920 }, portrait, { width: 1500, height: 1000 }, { width: 2000, height: 1000 }];
const LONG = "Holiday by the glittering sea with grandpa Joseph and everybody else";

/** Notes the words and lines that are drawn, with their style. Every letter is half as wide as it is high, unless a test says otherwise. */
let letterWidth = 50;
function recording() {
  const words: { readonly text: string; readonly style: string }[] = [], strokes: string[] = [];
  const state: Record<string, unknown> = {
    getTransform: () => ({ a: 1, e: 0, f: 0 }),
    measureText: (text: string) => ({ width: text.length * letterWidth, actualBoundingBoxAscent: 70, actualBoundingBoxDescent: 20 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    fillText: (text: string) => words.push({ text, style: state.fillStyle as string }),
    stroke: () => strokes.push(state.strokeStyle as string),
  };
  const context = new Proxy(state, { get: (target, name: string) => target[name] ?? (() => {}) }) as unknown as Context;
  return { context, words, strokes };
}

beforeEach(async () => {
  letterWidth = 50;
  vi.stubGlobal("OffscreenCanvas", class { getContext = () => recording().context; });
  await loadFrame(startingFrame("music", white));
});
afterEach(() => vi.unstubAllGlobals());

const allWords = (kind: CollageFrame["kind"], words: string) => Object.fromEntries((collageFrameKinds[kind] as FrameKind).words!.map(({ id }) => [id, id === "month" ? "2026-02" : words]));
const frameWith = (kind: CollageFrame["kind"], words = {}, color?: Color): DrawnFrame => drawnFrame({ ...startingFrame(kind, white), ...(color && { color }) }, words, white);

describe("the frames whose drawings come later", () => {
  it("have a drawing each, and none is left over", () => {
    expect(Object.keys(laterFrameDrawings).sort()).toEqual([...later].sort());
  });

  it("have all their words on the frame and none on the photos, also long ones", () => {
    for (const kind of later) for (const canvas of canvases) for (const words of ["Mia", LONG]) {
      const frame = frameWith(kind, allWords(kind, words));
      const { inside, outside } = placeOf(frame, canvas), areas: [string, Rectangle][] = [];
      drawCollageFrame(recording().context, frame, canvas, 1, 1, undefined, (id, area) => areas.push([id, area]));
      expect(areas.map(([id]) => id).sort(), kind).toEqual(Object.keys(frame.words).sort());
      for (const [id, { x, y, width, height }] of areas) {
        const [what, middle] = [`${kind} ${id} ${canvas.width}x${canvas.height} "${words}"`, y + height / 2];
        expect(x, what).toBeGreaterThanOrEqual(outside.x);
        expect(x + width, what).toBeLessThanOrEqual(outside.x + outside.width);
        expect(middle < inside.y || middle > inside.y + inside.height, what).toBe(true);
        expect(middle > outside.y && middle < outside.y + outside.height, what).toBe(true);
      }
    }
  });

  it("start with words of their own where they are nothing without, until somebody writes some", () => {
    const starting = Object.fromEntries(later.flatMap((kind) => { const { title } = startingWords(kind, {}); return title ? [[kind, title]] : []; }));
    expect(starting).toEqual({ magazine: "MEMORIES", newspaper: "Good News", card: "Favorites", notebook: "Notes" });
    // Another frame's go, and what the person wrote stays, on every frame.
    expect(startingWords("newspaper", { title: "MEMORIES", second: "12 July" })).toEqual({ title: "Good News", second: "12 July" });
    expect(startingWords("ticket", { title: "Notes", second: "Row 7" })).toEqual({ second: "Row 7" });
    for (const kind of later) expect(startingWords(kind, { title: "Ours" }, true)).toEqual({ title: "Ours" });
    expect(startingWords("magazine", {}, true)).toEqual({});
  });

  it("have words that can be read when a story is as small as on a phone", () => {
    const canvas = canvases[0]!, shown = 200 / canvas.width;
    for (const kind of later) {
      const frame = frameWith(kind, allWords(kind, "Mia"));
      drawCollageFrame(recording().context, frame, canvas, 1, 1, undefined, (id, { height }) =>
        expect((height * shown) / fontShapes[(collageFrameKinds[kind] as FrameKind).words!.find((words) => words.id === id)!.font].lineHeight, `${kind} ${id}`).toBeGreaterThan(7.4));
    }
  });

  it("have words that can be read on any color", () => {
    const channels = (style: string) => (style.startsWith("#") ? [...colorOf(style).slice(0, 3), 1] : style.match(/[\d.]+/g)!.map((part, i) => (i < 3 ? Number(part) / 255 : Number(part)))) as [number, number, number, number];
    const steps = [0, 0.25, 0.5, 0.75, 1];
    for (const kind of later.filter((kind) => kind !== "card" && kind !== "cassette")) // Their words are on paper of their own.
      for (const red of steps) for (const green of steps) for (const blue of steps) {
        const color: Color = [red, green, blue, 1], { context, words } = recording();
        drawCollageFrame(context, frameWith(kind, allWords(kind, "Mia"), color), portrait, 1);
        for (const { text, style } of words) {
          const [, , , opacity] = channels(style);
          const seen = channels(style).map((part, i) => (i < 3 ? color[i]! + (part - color[i]!) * opacity : 1)) as unknown as Color;
          expect(contrast(seen, color), `${kind} "${text}" on ${color}`).toBeGreaterThanOrEqual(4.45); // 4.5, but for rounding.
        }
      }
  });

  it("have marks over the photos only where no face is", () => {
    const [viewfinder, stamp] = [frameWith("viewfinder"), frameWith("stamp")], { width, height } = placeOf(viewfinder, portrait).inside;
    const strokesOf = (frame: DrawnFrame) => {
      const { context, strokes } = recording();
      drawCollageFrame(context, frame, portrait, 1);
      return strokes.length;
    };
    const inMiddle = { left: width * 0.4, right: width * 0.6, top: height * 0.4, bottom: height * 0.6 };
    const inCorner = { left: width - 90, right: width - 10, top: 10, bottom: 90 };
    const withFace = (frame: DrawnFrame, ...faces: Area[]) => createMarksBesideFaces({ count: 1, tileAt: () => ({ left: 0, top: 0, right: width, bottom: height }), facesAt: () => faces, madeFrom: [] })(frame, portrait);
    expect(withFace(viewfinder, inMiddle)).toBe(viewfinder);
    expect(withFace(viewfinder, inCorner).hiddenMarks).toEqual([1]);
    expect(withFace(viewfinder, inMiddle, { ...inCorner, left: 0, right: 60 }).hiddenMarks).toEqual([0]);
    expect(withFace(stamp, inMiddle)).toBe(stamp);
    expect(strokesOf(withFace(stamp, inCorner))).toBeLessThan(strokesOf(stamp));
  });

  it("look for faces only below their marks, and only again when something has moved", () => {
    const viewfinder = frameWith("viewfinder"), { width, height } = placeOf(viewfinder, portrait).inside;
    const columns = 25, rows = 40, asked: number[] = [];
    let [tilesAsked, face, drawn] = [0, 0, {}];
    const tileAt = (index: number) => {
      tilesAsked++;
      const [column, row] = [index % columns, Math.floor(index / columns)];
      return { left: (column / columns) * width, right: ((column + 1) / columns) * width, top: (row / rows) * height, bottom: ((row + 1) / rows) * height };
    };
    const without = createMarksBesideFaces({
      count: columns * rows, tileAt, facesAt: (index) => (asked.push(index), index === face ? [tileAt(index)] : []),
      get madeFrom() {
        return [drawn];
      },
    });
    expect(without(viewfinder, portrait).hiddenMarks).toEqual([0]);
    expect(asked.length).toBeGreaterThan(3);
    expect(asked.length).toBeLessThan(100);
    const before = [tilesAsked, asked.length];
    // As while a slider of the frame moves, or the view.
    for (let step = 0; step < 100; step++) expect(without({ ...viewfinder, corners: viewfinder.corners, color: [step / 100, 0, 0, 1] }, portrait).hiddenMarks).toEqual([0]);
    expect([tilesAsked, asked.length]).toEqual(before);
    [face, drawn] = [columns - 1, {}];
    expect(without(viewfinder, portrait).hiddenMarks).toEqual([1]);
  });

  it("have a calendar page with every day of the month", () => {
    expect(monthOf({ month: "2028-02" })).toEqual({ name: "February 2028", first: 1, days: 29 });
    expect(monthOf({ month: "2026-12" })).toEqual({ name: "December 2026", first: 1, days: 31 });
    for (const canvas of canvases) {
      const { context, words } = recording();
      drawCollageFrame(context, frameWith("calendar", { month: "2027-08" }), canvas, 1); // Begins on a Sunday, so it needs six rows.
      expect(words.map(({ text }) => text)).toEqual(["August 2027", ...Array.from({ length: 31 }, (_, i) => `${i + 1}`)]);
    }
  });

  it("have a calendar page with the whole month and year in every size and width, also beside many words", () => {
    letterWidth = 62; // About as wide as they are there.
    const { min, max } = frameLimits.width;
    for (const canvas of [...canvases, { width: 1000, height: 3000 }, { width: 3000, height: 1000 }]) for (const width of [min, max]) for (const title of ["", "Lisbon", LONG]) for (const [month, name] of [["2026-05", "May 2026"], ["2026-09", "September 2026"], ["2026-12", "December 2026"]] as const) {
      const { context, words } = recording();
      drawCollageFrame(context, { ...frameWith("calendar", { month, ...(title && { title }) }), width }, canvas, 1);
      expect(words[0]!.text, `${canvas.width}x${canvas.height}, ${width}, "${title}"`).toBe(name);
    }
  });
});
