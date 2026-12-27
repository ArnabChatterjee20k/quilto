import { describe, expect, it } from "vitest";
import { canvasSizes } from "../src/collage-choices.ts";
import { captionOpacity, cardColor } from "../src/video-frame.ts";
import { CHANGE_SECONDS, chooseStops, CLOSEST_AT, GO_CLOSE_SECONDS, MOST_WAIT_SECONDS, movement, notInShapes, STILL_SECONDS, videoSize, WHOLE_SECONDS } from "../src/video-looks.ts";
import { shadeGroups, shadeNames } from "../src/light-and-shadow.ts";
import type { ShadeKind } from "../src/light-and-shadow.ts";
import type { MovingCollage, VideoLook, VideoStill } from "../src/video-looks.ts";

const canvas = { width: 1000, height: 1000 };
const focus = { left: 700, right: 900, top: 100, bottom: 200 };
/** In rows of five. */
const inRows = (count: number) => Float32Array.from({ length: count }, (_, i) => i).reduce((all, i) => (all.set([(i % 5) * 200, Math.floor(i / 5) * 100, 200, 100], i * 4), all), new Float32Array(count * 4));

/** Those that are in their places. */
function inPlace(placements: Float32Array, at: { readonly placements: Float32Array; readonly angles: Float32Array }): number[] {
  return Array.from(at.angles, (_, i) => i).filter((i) => Math.abs(at.angles[i]!) < 0.01 && placements.subarray(i * 4, i * 4 + 4).every((value, side) => Math.abs(value - at.placements[i * 4 + side]!) < 0.01));
}

const looks: readonly VideoLook[] = ["fly-in", "one-by-one", "slow-zoom"];
const laterLooks: readonly VideoLook[] = ["dealt-out", "dropped", "from-the-middle", "from-both-sides", "turn-over", "tour", "close-ups", "on-the-beat", "trading-places", "gentle-float"];
const begins = WHOLE_SECONDS + CHANGE_SECONDS;
const beginOf = (look: VideoLook) => (look === "slow-zoom" ? WHOLE_SECONDS + GO_CLOSE_SECONDS : begins);

describe("movement", () => {
  it.each(looks.flatMap((look) => [1, 2, 4, 15, 50].map((count) => [look, count] as const)))("%s begins with the whole collage, then without the photos that come, and ends with all in the last second, with %i photos", (look, count) => {
    const placements = inRows(count);
    for (const seconds of [5, 8, 12]) for (const hasStickers of [true, false]) {
      const at = movement(look, { canvas, placements, angles: undefined, focus, seconds, hasTexts: hasStickers, hasStickers });
      for (const second of [0, 0.2, WHOLE_SECONDS]) expect(at(second).whole).toBe(1);
      const midway = at(WHOLE_SECONDS + CHANGE_SECONDS / 2);
      // In the same size, or the photos would show double.
      if (look !== "slow-zoom") expect([midway.whole, midway.zoom]).toEqual([expect.closeTo(0.5), 1]);
      else expect(at(WHOLE_SECONDS + 0.005)).toMatchObject({ whole: 0, zoom: expect.closeTo(1, 2), stickerOpacity: expect.closeTo(1, 2) });
      expect(at(beginOf(look)).whole).toBe(0);
      expect(inPlace(placements, at(beginOf(look)))).toEqual(look === "slow-zoom" ? [...Array(count).keys()] : []);
      expect(at(beginOf(look)).stickerOpacity).toBe(hasStickers ? 0 : 1);
      for (const second of [seconds - STILL_SECONDS, seconds - 0.5, seconds]) {
        const still = at(second);
        expect(inPlace(placements, still)).toHaveLength(count);
        expect(still.stickerOpacity).toBe(1);
        expect([still.zoom, still.whole]).toEqual([1, 0]);
        expect([...(still.sizes ?? [1])].every((size) => size === 1)).toBe(true);
      }
    }
  });

  it.each(["fly-in", "one-by-one"] as const)("%s brings the photos in reading order, and the stickers after all of them", (look) => {
    const placements = inRows(12);
    const at = movement(look, { canvas, placements, angles: undefined, focus, seconds: 8, hasTexts: true, hasStickers: true });
    let [before, stickersCame] = [0, false];
    for (let second = begins; second < 8; second += 0.05) {
      const still = at(second);
      const there = inPlace(placements, still);
      if (still.stickerOpacity === 0) {
        // In One by one, a photo passes its full size once before it rests there.
        if (look === "fly-in") expect(there).toEqual(there.map((_, i) => i));
        expect(there.length).toBeGreaterThanOrEqual(before - (look === "fly-in" ? 0 : 1));
        before = Math.max(before, there.length);
      } else {
        stickersCame = true;
        expect(there).toHaveLength(12);
      }
    }
    expect(stickersCame).toBe(true);
  });

  it.each(["fly-in", "one-by-one"] as const)("%s has the first photo on its way at once, and there within half a second", (look) => {
    const at = movement(look, { canvas, placements: inRows(12), angles: undefined, focus, seconds: 12, hasTexts: true, hasStickers: true });
    const { placements } = at(0);
    expect(placements[0]! < canvas.width && placements[1]! < canvas.height).toBe(true);
    expect(inPlace(inRows(12), at(begins + 0.51))).toContain(0);
  });

  it("grows each photo around its middle", () => {
    const placements = inRows(4);
    const at = movement("one-by-one", { canvas, placements, angles: undefined, focus, seconds: 5, hasTexts: false, hasStickers: false });
    const { placements: now, sizes } = at(0);
    const [x, y, width, height] = now.subarray(0, 4) as unknown as [number, number, number, number];
    expect(sizes![0]).toBeGreaterThan(0.05);
    expect(sizes![0]).toBeLessThan(0.95);
    expect([x + width / 2, y + height / 2, width / height]).toEqual([expect.closeTo(100, 2), expect.closeTo(50, 2), expect.closeTo(2, 3)]);
  });

  it.each([
    ["in the middle", { left: 400, right: 600, top: 400, bottom: 600 }], ["at a corner", { left: 900, right: 1000, top: 0, bottom: 60 }],
    ["as large as the collage", { left: 0, right: 1000, top: 0, bottom: 1000 }], ["without a size", { left: 500, right: 500, top: 500, bottom: 500 }],
  ])("slow-zoom begins close to a focus %s, goes out all the time and never shows what is beside the collage", (_, focus) => {
    const at = movement("slow-zoom", { canvas, placements: inRows(10), angles: undefined, focus, seconds: 8, hasTexts: true, hasStickers: true });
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

  it.each([5, 12])("slow-zoom shows no sticker while photos lie elsewhere than in the finished collage, in a video of %i seconds", (seconds) => {
    const at = movement("slow-zoom", { canvas, placements: inRows(10), angles: undefined, focus, seconds, hasTexts: true, hasStickers: true });
    const [seen, closest] = [new Set<string>(), at(CLOSEST_AT).zoom];
    for (let second = 0; second < seconds; second += 1 / 30) {
      const { zoom, stickerOpacity } = at(second);
      if (stickerOpacity > 0.02) expect(zoom).toBeLessThan(1.01);
      seen.add(stickerOpacity > 0.02 ? "stickers" : zoom > closest * 0.99 ? "close" : "between");
    }
    expect([...seen].sort()).toEqual(["between", "close", "stickers"]);
    expect([at(WHOLE_SECONDS).stickerOpacity, at(seconds - 1 / 30).stickerOpacity]).toEqual([1, 1]);
  });

  it.each(looks)("%s ends with the angles that the photos have, and leaves what it was given", (look) => {
    const [placements, angles] = [inRows(4), Float32Array.of(5, -5, 0, 90)];
    const at = movement(look, { canvas, placements, angles, focus, seconds: 5, hasTexts: false, hasStickers: false });
    at(1);
    expect([...angles]).toEqual([5, -5, 0, 90]);
    expect(placements).toEqual(inRows(4));
    expect([...at(5).angles]).toEqual([5, -5, 0, 90]);
  });
});

/** Where the middle of each photo is in the picture, with the zoom. */
const middles = ({ placements, zoom, fixed }: VideoStill) => Array.from({ length: placements.length / 4 }, (_, i) => {
  const [x, y, width, height] = placements.subarray(i * 4) as unknown as [number, number, number, number];
  return [fixed.x + (x + width / 2 - fixed.x) * zoom, fixed.y + (y + height / 2 - fixed.y) * zoom] as const;
});

describe("the later looks", () => {
  const each = laterLooks.flatMap((look) => [1, 2, 9, 30, 200].map((count) => [look, count] as const));
  /** In rows that fill the canvas. */
  const filling = (count: number) => {
    const columns = Math.ceil(Math.sqrt(count)), [width, height] = [1000 / columns, 1000 / Math.ceil(count / columns)];
    return Float32Array.from(Array.from({ length: count }, (_, i) => [(i % columns) * width, Math.floor(i / columns) * height, width, height]).flat());
  };
  const collageOf = (count: number, seconds: number, hasStickers: boolean): MovingCollage => ({ canvas, placements: filling(count), angles: undefined, focus, seconds, hasTexts: hasStickers, hasStickers });

  it.each(each)("%s begins and ends with the whole collage, is empty for less than half a second, and no photo jumps, with %i photos", (look, count) => {
    for (const seconds of [5, 8, 12]) for (const hasStickers of [true, false]) {
      const collage = collageOf(count, seconds, hasStickers), at = movement(look, collage);
      expect(at(WHOLE_SECONDS).whole).toBe(1);
      let before: ReturnType<typeof middles> | undefined;
      for (let second = begins + 0.05; second < seconds - STILL_SECONDS; second += 1 / 30) {
        const still = at(second), now = middles(still);
        expect(now.flat().every(Number.isFinite)).toBe(true);
        const isInPicture = ([x, y]: readonly [number, number]) => x > -100 && x < 1100 && y > -100 && y < 1100;
        if (second > begins + 0.4) expect(now.some(isInPicture) || (still.backs?.length ?? 0) > 0).toBe(true);
        now.forEach(([x, y], i) => {
          const old = before?.[i];
          if (old && isInPicture(old) && isInPicture([x, y])) expect(Math.hypot(x - old[0], y - old[1])).toBeLessThan(250);
        });
        before = now;
      }
      for (const second of [seconds - STILL_SECONDS + 0.001, seconds - 0.5, seconds]) {
        const still = at(second);
        expect(inPlace(collage.placements, still)).toHaveLength(count);
        expect([still.zoom, still.whole, still.stickerOpacity, still.order, still.backs?.length ?? 0]).toEqual([1, 0, 1, undefined, 0]);
        expect([...(still.sizes ?? [1])].every((size) => Math.abs(size - 1) < 1e-4)).toBe(true);
      }
    }
  });

  const arriving: readonly VideoLook[] = ["fly-in", "one-by-one", "dealt-out", "dropped", "from-the-middle", "from-both-sides", "turn-over", "on-the-beat"];
  it.each(arriving.flatMap((look) => [1, 2, 3, 6, 9, 40].map((count) => [look, count] as const)))("%s brings every one of %i photos, none long after the one before, and then rests", (look, count) => {
    for (const seconds of [5, 8, 15]) for (const hasStickers of [true, false]) {
      const collage = collageOf(count, seconds, hasStickers), at = movement(look, collage);
      expect(inPlace(collage.placements, at(begins + 0.001))).toEqual([]);
      const landsAt = new Array<number>(count).fill(0);
      let stickersFrom = seconds;
      for (let second = begins + 0.001; second < seconds; second += 1 / 60) {
        const still = at(second), there = new Set(inPlace(collage.placements, still));
        // On the beat all of them grow a little for a moment, also those that are there.
        landsAt.forEach((_, photo) => !there.has(photo) && !(look === "on-the-beat" && captionOpacity(photo, still, collage.placements) === 1) && (landsAt[photo] = second));
        if (still.stickerOpacity > 0) stickersFrom = Math.min(stickersFrom, second);
      }
      const inTurn = landsAt.sort((a, b) => a - b), last = inTurn.at(-1)!;
      expect(inTurn[0]).toBeLessThan(begins + 1);
      inTurn.slice(1).forEach((lands, i) => expect(lands - inTurn[i]!).toBeLessThan(MOST_WAIT_SECONDS + 0.1));
      expect(last).toBeLessThan(begins + 1.1 + (count - 1) * MOST_WAIT_SECONDS);
      expect(last).toBeLessThan((seconds * 2) / 3 + 0.05); // A third is left for the finished collage.
      if (count >= 6 && look !== "on-the-beat") expect(last).toBeGreaterThan(Math.min(seconds * 0.55, (count - 1) * 0.6));
      if (hasStickers) expect(Math.abs(stickersFrom - last)).toBeLessThan(0.3);
    }
  });

  it.each(arriving)("%s comes a little closer to few photos once all are there, slowly and from and to rest", (look) => {
    for (const count of [1, 2, 3, 4]) for (const seconds of [5, 8, 15]) {
      const collage = collageOf(count, seconds, true), at = movement(look, collage), sizes: number[] = [];
      for (let second = 0; second <= seconds; second += 1 / 30) {
        const still = at(second);
        sizes.push(still.wholeZoom ?? 1);
        if (still.wholeZoom) expect([inPlace(collage.placements, still).length, still.stickerOpacity, still.zoom]).toEqual([count, 1, 1]);
        if (second >= seconds - STILL_SECONDS) expect(still.wholeZoom).toBeUndefined();
      }
      for (let i = 1; i < sizes.length; i++) expect(Math.abs(sizes[i]! - sizes[i - 1]!)).toBeLessThan(0.0025);
      const most = Math.max(...sizes);
      if (count === 4 || look === "on-the-beat") expect(most).toBe(1);
      else if (seconds > 5) expect(most).toBeCloseTo(1.03, 3);
      else expect(most).toBeLessThanOrEqual(1.03);
    }
  });

  it("gives texts a shadow only while the camera is close", () => {
    for (const look of [...looks, ...laterLooks]) {
      const at = movement(look, { ...collageOf(9, 8, false), hasTexts: true }), isClose = ["slow-zoom", "tour", "close-ups"].includes(look);
      for (const second of [0, 7, 8]) if (at(second).whole < 1) expect(at(second).textShadow ?? 0).toBe(0);
      expect(at(CLOSEST_AT + 0.3).textShadow ?? 0).toBe(isClose ? 1 : 0);
    }
  });

  it("shows a caption only while its photo is in its place", () => {
    const collage = { ...collageOf(6, 8, false), hasTexts: true };
    const seen = (look: VideoLook, second: number) => Array.from({ length: 6 }, (_, photo) => captionOpacity(photo, movement(look, collage)(second), collage.placements));
    for (const look of [...looks, ...laterLooks]) expect(seen(look, 7.5)).toEqual(Array(6).fill(1));
    expect(seen("fly-in", begins + 0.6)).toEqual([1, 0, 0, 0, 0, 0]);
    expect(seen("tour", CLOSEST_AT + 0.05)).toEqual(Array(6).fill(0)); // Else a name would be under another person.
    const { placements } = collage, turned = { placements, angles: Float32Array.of(5, 0, 0, 0, 0, 0), zoom: 1, fixed: { x: 500, y: 500 } };
    expect(captionOpacity(0, turned, placements)).toBeCloseTo(0.5);
    expect(captionOpacity(0, turned, placements, turned.angles)).toBe(1);
  });

  it("shows no caption in close-ups while another photo is larger than in its place, and all of them in the last second", () => {
    for (const count of [1, 2, 3, 6, 9]) for (const seconds of [5, 8, 12]) {
      const collage = { ...collageOf(count, seconds, false), hasTexts: true }, at = movement("close-ups", collage);
      const opacities = (second: number) => Array.from({ length: count }, (_, photo) => captionOpacity(photo, at(second), collage.placements));
      let largeFor = 0;
      for (let second = begins; second < seconds; second += 0.03) {
        if (at(second).wholeZoom) expect(opacities(second)).toEqual(Array(count).fill(1)); // The whole picture has them all.
        if (!at(second).isCloseUp) continue;
        largeFor++;
        expect(Math.max(...opacities(second))).toBe(0);
      }
      expect(largeFor).toBeGreaterThan(50);
      expect(opacities(seconds - STILL_SECONDS + 0.001)).toEqual(Array(count).fill(1));
    }
  });

  it("moves no photo away under a sticker in Fly in", () => {
    const at = movement("fly-in", { ...collageOf(9, 8, true), hasTexts: false });
    for (let second = begins; second < 8; second += 0.1) expect(at(second).zoom).toBe(1);
  });

  it("turns the first card over at once, also far from the left edge", () => {
    const placements = Float32Array.of(700, 300, 200, 200), at = movement("turn-over", { ...collageOf(1, 12, false), placements });
    expect(inPlace(placements, at(begins + 1.05))).toEqual([0]);
  });

  it("goes to locked photos first, then to those with faces, then to the largest", () => {
    const placements = Float32Array.from([[0, 0, 100, 100], [100, 0, 300, 300], [400, 0, 100, 100], [500, 0, 200, 200], [700, 0, 100, 100]].flat());
    const face = { left: 410, right: 450, top: 10, bottom: 60 };
    const stops = chooseStops(placements, (photo) => photo === 4, (photo) => (photo === 2 ? [face] : []));
    expect(stops.map(({ photo }) => photo)).toEqual([4, 2, 1, 3, 0]);
    expect(stops[1]!.faces).toEqual(face);
  });

  it("on a tour, stops with all of a face in the picture, also when its photo nearly fills the collage", () => {
    const placements = Float32Array.from([[0, 0, 940, 1000], [940, 0, 60, 1000]].flat());
    const face = { left: 20, right: 900, top: 10, bottom: 500 };
    const at = movement("tour", { ...collageOf(2, 8, false), placements, stops: chooseStops(placements, () => false, (photo) => (photo === 0 ? [face] : [])) });
    const { zoom, fixed } = at(CLOSEST_AT + 0.05);
    const inPicture = (value: number, middle: number) => middle + (value - middle) * zoom;
    for (const side of [inPicture(face.left, fixed.x), inPicture(face.right, fixed.x), inPicture(face.top, fixed.y), inPicture(face.bottom, fixed.y)]) {
      expect(side).toBeGreaterThanOrEqual(-0.01);
      expect(side).toBeLessThanOrEqual(1000.01);
    }
  });

  it("shows two photos on a tour as short as it gets, also with a title", () => {
    const at = movement("tour", collageOf(9, 5, true));
    const looksAt = (second: number) => {
      const { zoom, fixed } = at(second);
      return fixed.x + (canvas.width / 2 - fixed.x) / zoom;
    };
    const [first, second] = [looksAt(CLOSEST_AT + 0.05), looksAt(CLOSEST_AT + 1)];
    expect(Math.abs(first - second)).toBeGreaterThan(200);
    expect(at(CLOSEST_AT + 1).zoom).toBeGreaterThan(2);
  });

  it("ends trading places where the photos are, also when they reach over the edge", () => {
    const placements = Float32Array.from([[-200, -100, 500, 400], [400, 700, 500, 400], [700, 0, 400, 300], [0, 500, 300, 300]].flat());
    const at = movement("trading-places", { ...collageOf(4, 8, false), placements });
    for (const second of [WHOLE_SECONDS + 0.01, 7.1, 8]) for (const [i, value] of at(second).placements.entries()) expect(value).toBeCloseTo(placements[i]!, 2);
  });

  it("brings the next close-up from below, not out of the middle of the one before", () => {
    const collage = collageOf(9, 8, false), at = movement("close-ups", collage);
    const arriving = new Set<number>();
    for (let second = begins; second < 5; second += 1 / 60) {
      const still = at(second);
      middles(still).forEach(([x, y], photo) => {
        if (still.order?.slice(-3).includes(photo) && Math.abs(x - 500) < 1 && y > 600 && y < 1500) {
          arriving.add(photo);
          expect(still.placements[photo * 4 + 2]).toBeGreaterThan(500);
        }
      });
    }
    expect(arriving.size).toBeGreaterThan(2);
  });

  it("deals out 1,000 photos without drawing much more than the collage has pixels", () => {
    const at = movement("dealt-out", collageOf(1000, 5, false));
    for (let second = begins; second < 5; second += 0.1) {
      const { placements } = at(second);
      let area = 0;
      for (let i = 0; i < placements.length; i += 4) if (placements[i]! < canvas.width) area += placements[i + 2]! * placements[i + 3]!;
      expect(area / canvas.width / canvas.height).toBeLessThan(5);
    }
  });

  it("changes the photos on the beat only twice a second", () => {
    const at = movement("on-the-beat", collageOf(30, 8, false));
    let [count, lastAt, changes] = [0, 0, 0];
    for (let second = begins + 0.01; second < 7; second += 1 / 60) {
      const there = middles(at(second)).filter(([x]) => x < 2500).length;
      if (there !== count && count > 0) {
        if (lastAt > 0) expect(second - lastAt).toBeGreaterThan(0.45);
        [lastAt, changes] = [second, changes + 1];
      }
      count = there;
    }
    expect(changes).toBeGreaterThan(6);
  });

  it("moves at most two pairs of 30 photos at once when they trade places", () => {
    const placements = filling(30), at = movement("trading-places", collageOf(30, 8, false));
    const away = Array.from({ length: 360 }, (_, i) => 30 - inPlace(placements, at(begins + i / 60)).length);
    const moving = Array.from({ length: 360 }, (_, i) => at(begins + i / 60).order?.length ?? 0);
    expect(Math.max(...away)).toBeGreaterThan(3);
    expect(Math.max(...moving)).toBe(30); // All are in the list, those that move at its end.
    for (let i = 1; i < 360; i++) {
      const [one, other] = [middles(at(begins + (i - 1) / 60)), middles(at(begins + i / 60))];
      expect(one.filter(([x, y], photo) => Math.hypot(x - other[photo]![0], y - other[photo]![1]) > 0.5).length).toBeLessThanOrEqual(4);
    }
  });

  it("brings the photos of a heart as Fly in does when a look would show them outside of it", () => {
    const collage = { ...collageOf(9, 8, false), isCut: true };
    for (const look of notInShapes) expect(movement(look, collage)(2)).toEqual(movement("fly-in", collage)(2));
  });

  it("gives cards a color that is seen on white, black and orange", () => {
    const lightness = (color: string) => color.match(/\d+/g)!.map(Number).reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i]!, 0);
    for (const [behind, from, to] of [[[255, 255, 255], -50, -20], [[0, 0, 0], 40, 80], [[255, 140, 60], -45, -12]] as const) {
      const difference = lightness(cardColor(behind)) - lightness(`${behind.join(" ")}`);
      expect(difference).toBeGreaterThan(from);
      expect(difference).toBeLessThan(to);
    }
  });
});

describe("the look of light", () => {
  const collage = { canvas, placements: inRows(6), angles: undefined, focus, hasTexts: true, hasStickers: true };
  const kinds = Object.keys(shadeNames) as ShadeKind[];

  it.each(kinds.flatMap((light) => [5, 8, 12].map((seconds) => [light, seconds] as const)))("moves only %s, softly from its place and back, in %i seconds", (light, seconds) => {
    const at = movement("light", { ...collage, seconds, light });
    const isFast = ["disco", "prism", "spotlight"].includes(light), isSmall = ["fairy", "birds", "water"].includes(light); // Hops and shimmers are small.
    let [before, furthest] = [{ x: 0, y: 0, turn: 0 }, 0];
    for (let i = 0; i <= seconds * 30; i++) {
      const second = i / 30, still = at(second), now = still.light ?? { x: 0, y: 0, turn: 0 };
      expect([still.placements, still.zoom, still.stickerOpacity, still.whole]).toEqual([collage.placements, 1, 1, second <= WHOLE_SECONDS ? 1 : 0]);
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
