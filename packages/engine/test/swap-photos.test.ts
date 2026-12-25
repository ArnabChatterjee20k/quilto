import { expect, it } from "vitest";
import { placeLayout } from "../src/index.ts";
import type { CanvasSize, Collage, Layout, Photo } from "../src/index.ts";
import { partOfAllowedTime } from "./timing.ts";

const layouts: readonly Layout[] = [
  { kind: "grid", columns: "auto" }, { kind: "justified", rows: "auto" }, { kind: "masonry", columns: "auto" }, { kind: "masonry", columns: 3 },
  { kind: "mosaic", seed: 3 }, { kind: "feature", at: "corner" }, { kind: "feature", at: "center" }, { kind: "feature", at: "spread", large: 3, size: 60 }, { kind: "feature", at: "spread", large: 3, size: 100 }, { kind: "scatter" },
];
const canvases = [{ width: 2400, height: 1600 }, { width: 2160, height: 2160 }, { width: 1080, height: 1920 }];
const shapes = [4 / 3, 3 / 4, 3 / 2, 2 / 3, 1, 3 / 4, 4 / 3, 16 / 9, 9 / 16];

const collage = (layout: Layout, canvas: CanvasSize = canvases[0]!, margin = 60): Collage => ({
  canvas, layout, gap: 20, margin, cornerRadius: 0, background: [1, 1, 1, 1],
});

const photos = (count: number, seed = 1): Photo[] =>
  Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: 3000 * shapes[(i * i * 7 + i * seed) % shapes.length]!, height: 3000 }));

/** The photos with two of them in each other's place. */
function swapPhotos(input: readonly Photo[], first: string, second: string): Photo[] {
  const one = input.find(({ id }) => id === first)!, other = input.find(({ id }) => id === second)!;
  const inPlaceOf = (photo: Photo, place: Photo) => ({ ...photo, placeShape: place.placeShape ?? place.width / place.height });
  return input.map((photo) => (photo === one ? inPlaceOf(other, one) : photo === other ? inPlaceOf(one, other) : photo));
}

/** The middle and size of each photo's frame, by photo. */
function frames(input: readonly Photo[], on: Collage) {
  const { placements } = placeLayout(input, on);
  return new Map(input.map(({ id }, i) => {
    const [x, y, width, height] = placements.slice(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
    return [id, { x: x + width / 2, y: y + height / 2, width, height }] as const;
  }));
}

type Frame = { x: number; y: number; width: number; height: number };
/** How far a frame is from where another one was, as a part of that one's size. */
const distance = (now: Frame, before: Frame) => Math.max(Math.abs(now.x - before.x) / before.width, Math.abs(now.y - before.y) / before.height);

it("puts two photos in each other's place and leaves the others where they are, in every layout", () => {
  for (const layout of layouts) {
    let swaps = 0, beside = 0, others = 0, jumped = 0;
    for (const canvas of canvases)
      for (const count of [2, 4, 7, 9, 15, 24])
        for (let seed = 1; seed <= 3; seed++) {
          const input = photos(count, seed);
          const on = collage(layout, canvas);
          const [first, second] = [`${(seed * 5) % count}`, `${(seed * 5 + 1 + ((seed * 3) % (count - 1))) % count}`];
          const before = frames(input, on);
          const after = frames(swapPhotos(input, first, second), on);
          const label = `${JSON.stringify(layout)}, ${first} and ${second} of ${count}, ${canvas.width}x${canvas.height}`;
          for (const [photo, place] of [[first, second], [second, first]] as const) {
            const off = distance(after.get(photo)!, before.get(place)!);
            expect(off, label).toBeLessThan(0.8);
            swaps++;
            if (off > 0.5) beside++;
          }
          for (const { id } of input)
            if (id !== first && id !== second) {
              others++;
              if (distance(after.get(id)!, before.get(id)!) > 0.5) jumped++;
            }
        }
    expect(beside / swaps, JSON.stringify(layout)).toBeLessThan(0.06);
    expect(jumped / others, JSON.stringify(layout)).toBeLessThan(0.03);
  }
});

it("fits the cells to the photos, so that a swap cuts little more than usual", () => {
  // A set number of columns can crop any photo a lot, swapped or not.
  for (const layout of layouts.filter((layout) => layout.kind !== "grid" && !("columns" in layout && layout.columns === 3))) {
    const cropped: number[] = [];
    for (const canvas of canvases)
      for (const count of [6, 9, 15, 24])
        for (let seed = 1; seed <= 3; seed++) {
          const input = photos(count, seed);
          const one = input.find(({ width, height }) => width > height * 1.3)!, other = input.find(({ width, height }) => width < height * 0.8)!;
          const after = frames(swapPhotos(input, one.id, other.id), collage(layout, canvas));
          for (const { id, width, height } of [one, other]) {
            const cell = after.get(id)!;
            const stretch = (cell.width / cell.height) / (width / height);
            cropped.push(1 - Math.min(stretch, 1 / stretch));
          }
        }
    cropped.sort((a, b) => a - b);
    // Large photos of another size are fitted a little less, so that they don't push small ones away.
    const hasOtherSize = layout.kind === "feature" && layout.size !== undefined;
    expect(cropped[cropped.length >> 1], JSON.stringify(layout)).toBeLessThan(hasOtherSize ? 0.35 : 0.33);
  }
});

it("keeps the swap when a slider moves later", () => {
  const input = photos(20);
  const swapped = swapPhotos(input, "2", "11");
  for (const layout of layouts)
    for (const margin of [0, 60, 110]) {
      const on = collage(layout, canvases[1]!, margin);
      const plain = frames(input, on), now = frames(swapped, on);
      for (const { id } of input) expect(distance(now.get(id)!, plain.get(id === "2" ? "11" : id === "11" ? "2" : id)!)).toBeLessThan(0.8);
    }
});

it("still covers everything with whatever shapes were swapped", () => {
  const broken = [{ id: "a", width: 0, height: 5 }, { id: "b", width: NaN, height: 5 }, { id: "c", width: 50000, height: 1 }, { id: "d", width: 1, height: 5000 }, ...photos(3)];
  let input: readonly Photo[] = broken;
  for (const [first, second] of [["a", "c"], ["d", "0"], ["b", "d"], ["1", "a"]] as const) input = swapPhotos(input, first, second);
  for (const damaged of [input, input.map((photo) => ({ ...photo, placeShape: NaN })), input.map((photo) => ({ ...photo, placeShape: -1 })), input.map((photo) => ({ ...photo, placeShape: Infinity }))])
    for (const layout of layouts.filter(({ kind }) => kind !== "scatter")) {
      const { placements } = placeLayout(damaged, { ...collage(layout, canvases[0]!, 0), gap: 0 });
      let area = 0;
      for (let i = 0; i < placements.length; i += 4) {
        expect(placements[i + 2]).toBeGreaterThan(0);
        area += placements[i + 2]! * placements[i + 3]!;
      }
      expect(area / (2400 * 1600)).toBeCloseTo(1, 4);
    }
});

it("places 1,000 photos with many swaps as fast as without", () => {
  let input: readonly Photo[] = photos(1000);
  for (let i = 0; i < 100; i++) input = swapPhotos(input, `${i}`, `${999 - i}`);
  // The quick layouts several times in one go, so that the compiler has seen them and ten times slower would be over the limit.
  for (const [layout, times, allowedMs] of [[layouts[0]!, 10, 5], [layouts[1]!, 5, 10], [layouts[4]!, 1, 20], [layouts[7]!, 1, 10]] as const) {
    const part = partOfAllowedTime(allowedMs, 10, (run) => {
      for (let i = 0; i < times; i++) placeLayout(input, collage(layout, canvases[0]!, run));
    });
    expect(part, layout.kind).toBeLessThan(1);
  }
});
