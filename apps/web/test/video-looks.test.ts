import { describe, expect, it } from "vitest";
import { canvasSizes } from "../src/collage-choices.ts";
import { CHANGE_SECONDS, CLOSEST_AT, GO_CLOSE_SECONDS, movement, STILL_SECONDS, videoSize, WHOLE_SECONDS } from "../src/video-looks.ts";
import { shadeGroups, shadeNames } from "../src/light-and-shadow.ts";
import type { ShadeKind } from "../src/light-and-shadow.ts";
import type { VideoLook } from "../src/video-looks.ts";

const canvas = { width: 1000, height: 1000 };
const focus = { left: 700, right: 900, top: 100, bottom: 200 };
/** In rows of five. */
const inRows = (count: number) => Float32Array.from({ length: count }, (_, i) => i).reduce((all, i) => (all.set([(i % 5) * 200, Math.floor(i / 5) * 100, 200, 100], i * 4), all), new Float32Array(count * 4));

/** Those that are in their places. */
function inPlace(placements: Float32Array, at: { readonly placements: Float32Array; readonly angles: Float32Array }): number[] {
  return Array.from(at.angles, (_, i) => i).filter((i) => Math.abs(at.angles[i]!) < 0.01 && placements.subarray(i * 4, i * 4 + 4).every((value, side) => Math.abs(value - at.placements[i * 4 + side]!) < 0.01));
}

const looks: readonly VideoLook[] = ["fly-in", "one-by-one", "slow-zoom"];
const begins = WHOLE_SECONDS + CHANGE_SECONDS;
const beginOf = (look: VideoLook) => (look === "slow-zoom" ? WHOLE_SECONDS + GO_CLOSE_SECONDS : begins);

describe("movement", () => {
  it.each(looks.flatMap((look) => [1, 2, 4, 15, 50].map((count) => [look, count] as const)))("%s begins with the whole collage, then with some of it, and ends with all in the last second, with %i photos", (look, count) => {
    const placements = inRows(count);
    for (const seconds of [5, 8, 12]) for (const hasTexts of [true, false]) {
      const at = movement(look, { canvas, placements, angles: undefined, focus, seconds, hasTexts });
      for (const second of [0, 0.2, WHOLE_SECONDS]) expect(at(second).whole).toBe(1);
      const midway = at(WHOLE_SECONDS + CHANGE_SECONDS / 2);
      // In the same size, or the photos would show double.
      if (look !== "slow-zoom") expect([midway.whole, midway.zoom]).toEqual([expect.closeTo(0.5), 1]);
      else expect(at(WHOLE_SECONDS + 0.005)).toMatchObject({ whole: 0, zoom: expect.closeTo(1, 2), textOpacity: expect.closeTo(1, 2) });
      expect(at(beginOf(look)).whole).toBe(0);
      expect(inPlace(placements, at(beginOf(look)))).toEqual(look === "slow-zoom" ? [...Array(count).keys()] : [0, 1, 2].slice(0, Math.ceil(count / 2)));
      expect(at(beginOf(look)).textOpacity).toBe(hasTexts ? 0 : 1);
      for (const second of [seconds - STILL_SECONDS, seconds - 0.5, seconds]) {
        const still = at(second);
        expect(inPlace(placements, still)).toHaveLength(count);
        expect(still.textOpacity).toBe(1);
        expect([still.zoom, still.whole]).toEqual([1, 0]);
        expect([...(still.sizes ?? [1])].every((size) => size === 1)).toBe(true);
      }
    }
  });

  it.each(["fly-in", "one-by-one"] as const)("%s brings the photos in reading order, and the texts after all of them", (look) => {
    const placements = inRows(12);
    const at = movement(look, { canvas, placements, angles: undefined, focus, seconds: 8, hasTexts: true });
    let [before, textsCame] = [3, false];
    for (let second = begins; second < 8; second += 0.05) {
      const still = at(second);
      const there = inPlace(placements, still);
      if (still.textOpacity === 0) {
        // In One by one, a photo passes its full size once before it rests there.
        if (look === "fly-in") expect(there).toEqual(there.map((_, i) => i));
        expect(there.length).toBeGreaterThanOrEqual(before - (look === "fly-in" ? 0 : 1));
        before = Math.max(before, there.length);
      } else {
        textsCame = true;
        expect(there).toHaveLength(12);
      }
    }
    expect(textsCame).toBe(true);
  });

  it.each(["fly-in", "one-by-one"] as const)("%s has the next photo on its way at once, and there within half a second", (look) => {
    const at = movement(look, { canvas, placements: inRows(12), angles: undefined, focus, seconds: 12, hasTexts: true });
    const { placements } = at(0);
    expect(placements[3 * 4]! < canvas.width && placements[3 * 4 + 1]! < canvas.height).toBe(true);
    expect(inPlace(inRows(12), at(begins + 0.51))).toContain(3);
  });

  it("grows each photo around its middle", () => {
    const placements = inRows(4);
    const at = movement("one-by-one", { canvas, placements, angles: undefined, focus, seconds: 5, hasTexts: false });
    const { placements: now, sizes } = at(0);
    const [x, y, width, height] = now.subarray(8, 12) as unknown as [number, number, number, number];
    expect(sizes![2]).toBeGreaterThan(0.05);
    expect(sizes![2]).toBeLessThan(0.95);
    expect([x + width / 2, y + height / 2, width / height]).toEqual([expect.closeTo(500, 2), expect.closeTo(50, 2), expect.closeTo(2, 3)]);
  });

  it.each([
    ["in the middle", { left: 400, right: 600, top: 400, bottom: 600 }], ["at a corner", { left: 900, right: 1000, top: 0, bottom: 60 }],
    ["as large as the collage", { left: 0, right: 1000, top: 0, bottom: 1000 }], ["without a size", { left: 500, right: 500, top: 500, bottom: 500 }],
  ])("slow-zoom begins close to a focus %s, goes out all the time and never shows what is beside the collage", (_, focus) => {
    const at = movement("slow-zoom", { canvas, placements: inRows(10), angles: undefined, focus, seconds: 8, hasTexts: true });
    let before = Infinity;
    for (let second = beginOf("slow-zoom"); second <= 8; second += 0.1) {
      const { zoom, fixed } = at(second);
      expect(zoom).toBeLessThanOrEqual(before);
      before = zoom;
      const [left, top] = [fixed.x * (1 - 1 / zoom), fixed.y * (1 - 1 / zoom)];
      const [right, bottom] = [left + canvas.width / zoom, top + canvas.height / zoom];
      expect(Math.min(left, top, canvas.width - right, canvas.height - bottom)).toBeGreaterThan(-0.01);
      if (second > beginOf("slow-zoom")) continue;
      expect(zoom).toBeGreaterThan(1.2);
      expect(at(CLOSEST_AT).zoom).toBeCloseTo(zoom); // Sharper photos are asked for because of it.
      const [x, y] = [(focus.left + focus.right) / 2, (focus.top + focus.bottom) / 2];
      expect(x >= left && x <= right && y >= top && y <= bottom).toBe(true);
    }
  });

  it.each([5, 12])("slow-zoom shows no text while photos lie elsewhere than in the finished collage, in a video of %i seconds", (seconds) => {
    const at = movement("slow-zoom", { canvas, placements: inRows(10), angles: undefined, focus, seconds, hasTexts: true });
    const [seen, closest] = [new Set<string>(), at(CLOSEST_AT).zoom];
    for (let second = 0; second < seconds; second += 1 / 30) {
      const { zoom, textOpacity } = at(second);
      if (textOpacity > 0.02) expect(zoom).toBeLessThan(1.01);
      seen.add(textOpacity > 0.02 ? "texts" : zoom > closest * 0.99 ? "close" : "between");
    }
    expect([...seen].sort()).toEqual(["between", "close", "texts"]);
    expect([at(WHOLE_SECONDS).textOpacity, at(seconds - 1 / 30).textOpacity]).toEqual([1, 1]);
  });

  it.each(looks)("%s ends with the angles that the photos have, and leaves what it was given", (look) => {
    const [placements, angles] = [inRows(4), Float32Array.of(5, -5, 0, 90)];
    const at = movement(look, { canvas, placements, angles, focus, seconds: 5, hasTexts: false });
    at(1);
    expect([...angles]).toEqual([5, -5, 0, 90]);
    expect(placements).toEqual(inRows(4));
    expect([...at(5).angles]).toEqual([5, -5, 0, 90]);
  });
});

describe("the look of light", () => {
  const collage = { canvas, placements: inRows(6), angles: undefined, focus, hasTexts: true };
  const kinds = Object.keys(shadeNames) as ShadeKind[];

  it.each(kinds.flatMap((light) => [5, 8, 12].map((seconds) => [light, seconds] as const)))("moves only %s, softly from its place and back, in %i seconds", (light, seconds) => {
    const at = movement("light", { ...collage, seconds, light });
    const isFast = ["disco", "prism", "spotlight"].includes(light), isSmall = ["fairy", "birds", "water"].includes(light); // Hops and shimmers are small.
    let [before, furthest] = [{ x: 0, y: 0, turn: 0 }, 0];
    for (let i = 0; i <= seconds * 30; i++) {
      const second = i / 30, still = at(second), now = still.light ?? { x: 0, y: 0, turn: 0 };
      expect([still.placements, still.zoom, still.textOpacity, still.whole]).toEqual([collage.placements, 1, 1, second <= WHOLE_SECONDS ? 1 : 0]);
      if (second <= WHOLE_SECONDS || second >= seconds - STILL_SECONDS) expect(still.light).toBeUndefined();
      // Of a collage that is about one unit wide, in a thirtieth of a second.
      expect(Math.hypot(now.x - before.x, now.y - before.y)).toBeLessThan(isFast ? 0.013 : 0.006);
      expect(Math.abs(now.turn - before.turn)).toBeLessThan(0.5);
      furthest = Math.max(furthest, Math.hypot(now.x, now.y) + (Math.abs(now.turn) * Math.PI) / 180);
      before = now;
    }
    expect(furthest).toBeGreaterThan(isSmall ? 0.008 : 0.05);
    expect(furthest).toBeLessThan(isFast ? 0.4 : 0.15);
  });

  it("turns leaves, and never the light through a window", () => {
    const turnsOf = (light: ShadeKind) => Math.abs(movement("light", { ...collage, seconds: 8, light })(3).light!.turn);
    expect(kinds.filter((kind) => turnsOf(kind) > 0)).toEqual(kinds.filter((kind) => shadeGroups.leaves.kinds.some((leaf) => leaf === kind) || ["water", "disco", "glass", "prism", "fairy"].includes(kind)));
  });

  it("parts the lines on water, dims fairy lights and lets birds hop, each only there", () => {
    const all = (light: ShadeKind) => Array.from({ length: 240 }, (_, i) => movement("light", { ...collage, seconds: 8, light })(i / 30).light).filter((light) => light !== undefined);
    expect(kinds.filter((kind) => all(kind).some(({ parted }) => parted))).toEqual(["water"]);
    expect(kinds.filter((kind) => all(kind).some(({ glow }) => glow !== undefined))).toEqual(["fairy"]);
    for (const { glow } of all("fairy")) {
      expect(glow).toBeGreaterThan(0.6);
      expect(glow).toBeLessThanOrEqual(1);
    }
    const birds = all("birds"), sits = birds.filter(({ y }) => y === 0).length;
    expect(sits).toBeGreaterThan(birds.length / 2);
    expect(sits).toBeLessThan(birds.length);
  });

  it("is Fly in when the collage has no light any more", () => {
    const [one, other] = (["light", "fly-in"] as const).map((look) => movement(look, { ...collage, seconds: 8 })(1.5));
    expect(one).toEqual(other);
  });
});

describe("videoSize", () => {
  it("has the sizes that social apps use", () => {
    expect(videoSize({ width: 2000, height: 2000 })).toEqual({ width: 1080, height: 1080 });
    expect(videoSize({ width: 1080, height: 1350 })).toEqual({ width: 1080, height: 1350 });
    expect(videoSize({ width: 1080, height: 1920 })).toEqual({ width: 1080, height: 1920 });
    expect(videoSize({ width: 1080, height: 1920 }, 2 / 3)).toEqual({ width: 720, height: 1280 });
  });

  it.each([...Object.values(canvasSizes), { width: 300, height: 10_000 }, { width: 10_000, height: 300 }])("has even sides and few enough pixels for every phone at %j", (canvas) => {
    for (const share of [1, 2 / 3]) {
      const { width, height } = videoSize(canvas, share);
      expect([width % 2, height % 2]).toEqual([0, 0]);
      expect(Math.ceil(width / 16) * Math.ceil(height / 16)).toBeLessThanOrEqual(8160);
      expect(Math.max(width, height)).toBeLessThanOrEqual(3840);
      expect(Math.abs(width / height / (canvas.width / canvas.height) - 1)).toBeLessThan(0.05);
    }
  });
});
