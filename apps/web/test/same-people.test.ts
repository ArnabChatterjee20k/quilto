import { expect, test } from "vitest";
import type { FaceBox } from "@quilto/engine";
import { createPeopleComparison } from "../src/people-comparison.ts";
import { peopleIn, showSamePeople } from "../src/same-people.ts";

type Rgb = readonly [number, number, number];
interface Person {
  /** The middle of the face, in pixels. */
  readonly x: number;
  readonly y: number;
  readonly hair: Rgb;
  readonly skin: Rgb;
  readonly clothes: Rgb;
  /** Half the height of the face. */
  readonly size?: number;
  readonly hasBeard?: boolean;
}

const [WIDTH, HEIGHT] = [256, 192];
const brown: Rgb = [90, 55, 35], blond: Rgb = [220, 190, 120], pale: Rgb = [235, 200, 175], dark: Rgb = [120, 80, 60], red: Rgb = [190, 40, 50], blue: Rgb = [50, 80, 160];
const mia: Person = { x: 90, y: 80, hair: brown, skin: pale, clothes: red };

/** Simple people before a wall that gets darker to one side. */
function photoOf(people: readonly Person[], brighter = 1) {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      let color: Rgb = [170 - x / 4, 175 - x / 4, 165 - y / 4];
      for (const { x: middle, y: height, hair, skin, clothes, size = 16, hasBeard = false } of people) {
        const [u, v] = [(x - middle) / size, (y - height) / size], isIn = (across: number, down: number, a: number, b: number) => ((u - across) / a) ** 2 + ((v - down) / b) ** 2 < 1;
        if (isIn(0, 3.6, 1.7, 2.3)) color = clothes;
        if (isIn(0, -0.3, 1, 1.2)) color = hair;
        if (isIn(0, 0.1, 0.72, 0.95)) color = hasBeard && v > 0.35 ? hair : skin;
        if (isIn(-0.3, -0.1, 0.14, 0.1) || isIn(0.3, -0.1, 0.14, 0.1)) color = [30, 25, 25];
        if (isIn(0, 0.55, 0.3, 0.08)) color = [150, 50, 50];
      }
      data.set([...color.map((value) => value * brighter), 255], (y * WIDTH + x) * 4);
    }
  }
  const faces = people.map(({ x, y, size = 16 }): FaceBox => ({ x: (x - size * 0.75) / WIDTH, y: (y - size) / HEIGHT, width: (size * 1.5) / WIDTH, height: (size * 2) / HEIGHT }));
  return { picture: { data, width: WIDTH, height: HEIGHT }, faces };
}
const inPhoto = (people: readonly Person[], brighter?: number) => {
  const { picture, faces } = photoOf(people, brighter);
  return peopleIn(picture, faces);
};
const isSame = (one: readonly Person[], other: readonly Person[], brighter?: number) => showSamePeople(inPhoto(one), inPhoto(other, brighter));

test("somebody who moved a little in other light is the same", () => {
  expect(isSame([mia], [mia])).toBe(true);
  expect(isSame([mia], [{ ...mia, x: 94, y: 78, size: 17 }], 0.85)).toBe(true);
  const ben: Person = { x: 180, y: 76, hair: blond, skin: dark, clothes: blue };
  expect(isSame([mia, ben], [{ ...ben, x: 184 }, { ...mia, x: 95 }])).toBe(true);
});

test("somebody else in the same place isn't, not even with only the hair, the clothes or a beard as another one", () => {
  for (const other of [{ hair: blond }, { skin: dark }, { clothes: blue }, { hasBeard: true }, { hair: blond, skin: dark, clothes: blue }]) expect(isSame([mia], [{ ...mia, ...other }]), JSON.stringify(other)).toBe(false);
});

test("other people, places and sizes are another picture, and what can't be seen is in doubt", () => {
  const ben: Person = { ...mia, x: 180 };
  expect(isSame([mia, ben], [mia])).toBe(false);
  expect(isSame([mia], [ben])).toBe(false);
  expect(isSame([mia, ben], [mia, { ...ben, y: 110 }])).toBe(false); // A child took that place.
  expect(isSame([mia, ben], [mia, { ...ben, size: 26 }])).toBe(false);
  expect(isSame([], [])).toBe(true);
  expect(isSame([{ ...mia, size: 3 }], [{ ...mia, size: 3 }])).toBe(false);
  const crowd = Array.from({ length: 13 }, (_, i) => ({ ...mia, x: 10 + i * 18, size: 8 }));
  expect(isSame(crowd, crowd)).toBe(false);
});

test("each pair is compared once, also without faces, and only when their number doesn't tell already", async () => {
  const photos: Record<string, ReturnType<typeof photoOf>> = { a: photoOf([mia]), b: photoOf([{ ...mia, x: 93 }]), c: photoOf([{ ...mia, hair: blond }]), d: photoOf([]), e: photoOf([]), f: { ...photoOf([{ ...mia, size: 6 }]), faces: [] } };
  const read: string[] = [];
  let noteDone = () => {};
  const done = new Promise<void>((resolve) => (noteDone = resolve));
  const people = createPeopleComparison((id) => photos[id]!.faces, async (id) => {
    read.push(id);
    if (id === "gone") throw new Error("Not there");
    return photos[id]!.picture;
  }, noteDone);
  photos.gone = photos.a!;
  expect([people.showSame("a", "a"), people.showSame("a", "d"), people.isUnderway(["a", "d"])]).toEqual([true, false, false]);
  expect([people.showSame("a", "b"), people.showSame("a", "c"), people.showSame("a", "gone"), people.isUnderway(["c"]), people.isUnderway(["d"])]).toEqual(["to come", "to come", "to come", true, false]);
  expect([people.showSame("d", "e"), people.showSame("d", "f")]).toEqual(["to come", "to come"]);
  await done;
  expect([people.showSame("d", "e"), people.showSame("d", "f")]).toEqual([true, false]);
  expect([people.showSame("a", "b"), people.showSame("a", "c"), people.showSame("a", "gone"), people.isUnderway(["a"])]).toEqual([true, false, false, false]);
  expect(read).toEqual(["a", "b", "c", "gone", "d", "e", "f"]);
});
