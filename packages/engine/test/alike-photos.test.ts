import { expect, test } from "vitest";
import { alikePhotos, NEARLY_SAME } from "../src/index.ts";
import type { Thumbnail } from "../src/index.ts";
import { randomFrom } from "./random.ts";

interface Shot {
  /** The middle of what it shows, and how wide, as parts of the scene. */
  readonly at?: readonly [x: number, y: number];
  readonly width?: number;
  readonly size?: readonly [number, number];
  readonly light?: number;
  readonly turned?: number;
}

/** A photo of a made-up place: things of many sizes in a few colors. The same `seed` is the same place. */
function photoOf(seed: number, { at = [0.5, 0.5], width: shown = 0.7, size: [width, height] = [48, 36], light = 1, turned = 0 }: Shot = {}, palette = seed): Thumbnail {
  const [random, colorRandom, noise] = [randomFrom(seed * 7919), randomFrom(palette * 6271 + 1000), randomFrom(seed * 104729 + width + Math.round(at[0] * 1000))];
  const colors = Array.from({ length: 5 }, () => [0, 1, 2].map(() => 30 + colorRandom() * 200));
  const things = Array.from({ length: 40 }, (_, i) => ({ x: random(), y: random(), radius: 0.35 / Math.sqrt(i + 1), color: colors[Math.floor(random() * colors.length)]! }));
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [right, down] = [((x + 0.5) / width - 0.5) * shown, (((y + 0.5) / height - 0.5) * shown * height) / width];
      const [sceneX, sceneY] = [at[0] + right * Math.cos(turned) - down * Math.sin(turned), at[1] + right * Math.sin(turned) + down * Math.cos(turned)];
      const thing = things.findLast((one) => Math.hypot(one.x - sceneX, one.y - sceneY) < one.radius);
      (thing?.color ?? colors[0]!).forEach((value, i) => (pixels[(y * width + x) * 4 + i] = value * light + (noise() - 0.5) * 12));
      pixels[(y * width + x) * 4 + 3] = 255;
    }
  }
  return { width, height, pixels };
}

const othersIn = (photos: readonly Thumbnail[], knownCount?: number) => [...alikePhotos(photos, knownCount)].map((others) => others.map(({ other }) => other));
const pairsIn = (photos: readonly Thumbnail[]) => [...alikePhotos(photos)].flatMap((others, i) => others.map(({ other }) => [other, i]));

test("the next moments of the same thing look alike", () => {
  const places = [1, 2, 3, 4, 5, 6];
  const others: Shot[] = [
    { at: [0.54, 0.47] }, { width: 0.5 }, { at: [0.45, 0.5], light: 0.75 }, { size: [36, 48], width: 0.5 }, { size: [48, 48], width: 0.6 }, { at: [0.48, 0.52], turned: 0.05 },
  ];
  for (const other of others) {
    const found = places.filter((place) => pairsIn([photoOf(place), photoOf(place, other)]).length === 1);
    expect(found.length, JSON.stringify(other)).toBeGreaterThanOrEqual(5);
  }
});

test("the next moment is nearly the same picture, and other things in the same colors never are", () => {
  const mostOf = (one: Thumbnail, other: Thumbnail) => Math.max(0, ...[...alikePhotos([one, other])].flat().map(({ likeness }) => likeness));
  const places = [1, 2, 3, 4, 5, 6];
  expect(places.filter((place) => mostOf(photoOf(place), photoOf(place, { at: [0.51, 0.49], light: 0.93 })) >= NEARLY_SAME).length).toBeGreaterThanOrEqual(5);
  for (const one of places) for (const other of places) if (one !== other) expect(mostOf(photoOf(one, {}, 1), photoOf(other, {}, 1)), `${one} ${other}`).toBeLessThan(NEARLY_SAME);
});

test("photos of other things count as different, also in the same colors", () => {
  const photos = Array.from({ length: 30 }, (_, i) => photoOf(i + 1, {}, i % 3));
  expect(pairsIn(photos).length).toBeLessThanOrEqual(4); // Of 435.
});

/** Something dark with a few windows before a bright sky, like a tower, a roof or a hill. */
function beforeTheSky(seed: number, moved = 0, closer = 1): Thumbnail {
  const random = randomFrom(seed * 7919);
  const [middle, wide, high, ground] = [0.35 + random() * 0.3, 0.1 + random() * 0.2, 0.15 + random() * 0.35, 0.6 + random() * 0.2];
  const windows = Array.from({ length: 40 }, () => ({ x: random(), y: 0.35 + random() * 0.65, radius: 0.02 + random() * 0.05, light: random() * 160 }));
  const [width, height] = [48, 36];
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [sceneX, sceneY] = [0.5 + ((x + 0.5) / width - 0.5) / closer + moved, 0.5 + ((y + 0.5) / height - 0.5) / closer];
      const isDark = sceneY > ground || (sceneY > high && Math.abs(sceneX - middle) < wide);
      const light = isDark ? (windows.find((one) => Math.hypot(one.x - sceneX, one.y - sceneY) < one.radius)?.light ?? 50) : 225;
      pixels.set([light, light, light * (isDark ? 0.8 : 1.1)], (y * width + x) * 4);
    }
  }
  return { width, height, pixels };
}

test("most things that only have a bright sky and a dark ground in common count as different", () => {
  const seeds = Array.from({ length: 14 }, (_, i) => i + 1);
  expect(pairsIn(seeds.map((seed) => beforeTheSky(seed))).length).toBeLessThanOrEqual(25); // Of 91. By the sky and the ground alone, it would be 81.
  for (const [moved, closer] of [[0.03, 1], [0, 1.15], [-0.04, 1.1]]) {
    const found = seeds.filter((seed) => pairsIn([beforeTheSky(seed), beforeTheSky(seed, moved, closer)]).length === 1);
    expect(found.length, `${moved} ${closer}`).toBeGreaterThanOrEqual(12);
  }
});

test("photos with hardly anything in them don't look like anything", () => {
  const sky = (brightest: number): Thumbnail => ({ width: 48, height: 32, pixels: Uint8ClampedArray.from({ length: 48 * 32 * 4 }, (_, i) => brightest - i / 300 - (i % 4 === 0 ? 60 : 0)) });
  expect(pairsIn([sky(220), sky(230), sky(200)])).toEqual([]);
  const plain = (value: number): Thumbnail => ({ width: 48, height: 32, pixels: new Uint8ClampedArray(48 * 32 * 4).fill(value) });
  expect(pairsIn([plain(200), plain(200), plain(210), { width: 1, height: 1, pixels: new Uint8ClampedArray(4) }, { width: 48, height: 1, pixels: new Uint8ClampedArray(192) }])).toEqual([]);
});

test("photos that were compared before aren't compared again", () => {
  const photos = [photoOf(1), photoOf(1, { width: 0.6 }), photoOf(2), photoOf(1, { width: 0.65 })];
  expect(othersIn(photos)).toEqual([[], [0], [], expect.arrayContaining([0, 1])]);
  expect(othersIn(photos, 3)).toEqual([expect.arrayContaining([0, 1])]);
  expect(othersIn(photos, 4)).toEqual([]);
});
