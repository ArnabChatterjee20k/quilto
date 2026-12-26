import { describe, expect, it } from "vitest";
import { canvasSizes } from "../src/collage-choices.ts";
import { CHANGE_SECONDS, movement, STILL_SECONDS, videoSize, WHOLE_SECONDS } from "../src/video-looks.ts";

const canvas = { width: 1000, height: 1000 };
/** In rows of five. */
const inRows = (count: number) => Float32Array.from({ length: count }, (_, i) => i).reduce((all, i) => (all.set([(i % 5) * 200, Math.floor(i / 5) * 100, 200, 100], i * 4), all), new Float32Array(count * 4));

/** Those that are in their places. */
function inPlace(placements: Float32Array, at: { readonly placements: Float32Array; readonly angles: Float32Array }): number[] {
  return Array.from(at.angles, (_, i) => i).filter((i) => Math.abs(at.angles[i]!) < 0.01 && placements.subarray(i * 4, i * 4 + 4).every((value, side) => Math.abs(value - at.placements[i * 4 + side]!) < 0.01));
}

const begins = WHOLE_SECONDS + CHANGE_SECONDS;

describe("movement", () => {
  it.each([1, 2, 4, 15, 50])("begins with the whole collage, then with some photos, and ends with all in the last second, with %i photos", (count) => {
    const placements = inRows(count);
    for (const seconds of [5, 8, 12]) for (const hasTexts of [true, false]) {
      const at = movement({ canvas, placements, angles: undefined, seconds, hasTexts });
      for (const second of [0, 0.2, WHOLE_SECONDS]) expect(at(second).whole).toBe(1);
      const midway = at(WHOLE_SECONDS + CHANGE_SECONDS / 2);
      expect([midway.whole, midway.zoom]).toEqual([expect.closeTo(0.5), 1]); // In the same size, or the photos would show double.
      expect(at(begins).whole).toBe(0);
      expect(inPlace(placements, at(begins))).toEqual([0, 1, 2].slice(0, Math.ceil(count / 2)));
      for (const second of [seconds - STILL_SECONDS, seconds - 0.5, seconds]) {
        const still = at(second);
        expect(inPlace(placements, still)).toHaveLength(count);
        expect([still.zoom, still.textOpacity, still.whole]).toEqual([1, 1, 0]);
      }
    }
  });

  it("brings the photos in reading order, and the texts after all of them", () => {
    const placements = inRows(12);
    const at = movement({ canvas, placements, angles: undefined, seconds: 8, hasTexts: true });
    let [before, textsCame] = [3, false];
    for (let second = begins; second < 8; second += 0.05) {
      const still = at(second);
      const there = inPlace(placements, still);
      if (still.textOpacity === 0) {
        expect(there).toEqual(there.map((_, i) => i));
        expect(there.length).toBeGreaterThanOrEqual(before);
        before = there.length;
      } else {
        textsCame = true;
        expect(there).toHaveLength(12);
      }
    }
    expect(textsCame).toBe(true);
  });

  it("ends with the angles that the photos have, and leaves what it was given", () => {
    const [placements, angles] = [inRows(4), Float32Array.of(5, -5, 0, 90)];
    const at = movement({ canvas, placements, angles, seconds: 5, hasTexts: false });
    at(1);
    expect([...angles]).toEqual([5, -5, 0, 90]);
    expect(placements).toEqual(inRows(4));
    expect([...at(5).angles]).toEqual([5, -5, 0, 90]);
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
