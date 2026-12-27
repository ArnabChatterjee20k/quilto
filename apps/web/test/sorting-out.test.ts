import { expect, test } from "vitest";
import type { FaceBox } from "@quilto/engine";
import { doubtAmong, doubtText, groupsWith, kindsText, sortOut, sortText } from "../src/sorting-out.ts";
import type { MeasuredPhotos, SortGroup } from "../src/sorting-out.ts";

interface Known {
  /** The darkest and the lightest part. */
  readonly light?: number | readonly [number, number];
  readonly sharpness?: number;
  readonly faces?: number | "to come";
  /** The others that have other people in them, or aren't compared yet. */
  readonly others?: Readonly<Record<string, false | "to come">>;
  readonly date?: number;
  readonly isChosen?: boolean;
  readonly like?: readonly string[];
  readonly size?: readonly [number, number];
}

const face: FaceBox = { x: 0.4, y: 0.4, width: 0.2, height: 0.2 };

/** `like` is true in both ways, as in the page. */
function sorted(photos: Readonly<Record<string, Known>>) {
  const ids = Object.keys(photos);
  const measured: MeasuredPhotos = {
    pictureOf(id) {
      const { light = 120, sharpness, size: [width, height] = [4000, 3000] } = photos[id]!;
      const [dark, bright] = typeof light === "number" ? [light, light] : light;
      return { sample: { width: 2, height: 1, pixels: new Uint8ClampedArray([dark, dark, dark, 255, bright, bright, bright, 255]) }, width, height, ...(sharpness !== undefined && { sharpness }) };
    },
    facesOf(id) {
      const { faces } = photos[id]!;
      return typeof faces === "number" ? Array.from({ length: faces }, () => face) : faces;
    },
    showSamePeople: (id, other) => photos[id]!.others?.[other] ?? photos[other]!.others?.[id] ?? true,
    fileOf: (id) => ({ name: `${id}.jpg`, lastModified: photos[id]!.date ?? 0 }),
    isChosen: (id) => photos[id]!.isChosen ?? false,
    nearlySameAs: (id) => ids.filter((other) => photos[id]!.like?.includes(other) || photos[other]!.like?.includes(id)),
  };
  return sortOut(ids, measured);
}

const groupsOf = (photos: Readonly<Record<string, Known>>) => sorted(photos).map(({ kind, photoIds }) => `${kind} ${photoIds.join("")}`);

test("of alike photos, the best has everybody in it, then it is sharp, then not too bright", () => {
  expect(groupsOf({ a: { like: ["b", "c"] }, b: { like: ["c"] }, c: {} })).toEqual(["alike abc"]);
  expect(groupsOf({ a: { faces: 1, sharpness: 1, like: ["b"] }, b: { faces: 2, sharpness: 0.8 } })).toEqual(["alike ba"]);
  expect(groupsOf({ a: { sharpness: 0.7, like: ["b"] }, b: { sharpness: 0.95 } })).toEqual(["alike ba"]);
  expect(groupsOf({ a: { light: 255, sharpness: 1, like: ["b"] }, b: { sharpness: 0.8 } })).toEqual(["alike ba"]);
  expect(groupsOf({ a: { light: 5, faces: 1, like: ["b"] }, b: { faces: 0 } })).toEqual(["alike ba"]);
  expect(groupsOf({ a: { sharpness: 0.93, like: ["b"] }, b: { sharpness: 0.94 } })).toEqual(["alike ab"]); // Nobody sees that.
});

test("of equally sharp ones with the same faces, the best has good light and contrast, not the first place", () => {
  const [good, pale, dark] = [[30, 220], [150, 215], [15, 130]] as const;
  expect(groupsOf({ a: { light: pale, sharpness: 0.99, like: ["b", "c"] }, b: { light: good, sharpness: 0.93, like: ["c"] }, c: { light: dark, sharpness: 1 } })).toEqual(["alike bac"]);
  // A clear difference in sharpness counts more.
  expect(groupsOf({ a: { light: pale, sharpness: 0.95, like: ["b"] }, b: { light: good, sharpness: 0.75 } })).toEqual(["alike ab"]);
});

test("how sharp the photos are in another window doesn't change the best one", () => {
  const [good, dark] = [[30, 220], [25, 190]] as const;
  for (const [a, b] of [[0.94, 0.97], [0.97, 0.98], [0.95, 0.949], [0.99, 0.91]]) expect(groupsOf({ a: { light: dark, sharpness: a!, like: ["b"] }, b: { light: good, sharpness: b! } })).toEqual(["alike ba"]);
});

test("another order of the same photos gives the same groups with the same best ones", () => {
  const photos: Readonly<Record<string, Known>> = { a: { like: ["b", "c"] }, b: { like: ["c", "d"] }, c: { like: ["d"] }, d: { like: ["e"] }, e: { like: ["f"] }, f: {} };
  const groups = (names: readonly string[]) => groupsOf(Object.fromEntries(names.map((name) => [name, photos[name]!]))).map((group) => [...group].sort().join("") + group["alike ".length]!).sort();
  const usual = groups([..."abcdef"]);
  for (const order of ["fedcba", "cafebd", "dbfcae", "badcfe"]) expect(groups([...order]), order).toEqual(usual);
});

test("between equal ones, the older is the best, then the first by name", () => {
  expect(groupsOf({ a: { date: 2, like: ["b", "c"] }, b: { date: 1, like: ["c"] }, c: { date: 1 } })).toEqual(["alike bac"]);
});

test("a photo that the person chose is the best, however it looks", () => {
  expect(groupsOf({ a: { light: [30, 220], sharpness: 1, faces: 3, like: ["b"] }, b: { light: 5, sharpness: 0.3, faces: 0, isChosen: true } })).toEqual(["alike ba"]);
  // Of several, the one that is best otherwise.
  expect(groupsOf({ a: { sharpness: 1, like: ["b", "c"] }, b: { sharpness: 0.7, isChosen: true, like: ["c"] }, c: { sharpness: 0.9, isChosen: true } })).toEqual(["alike cab"]);
  // It gathers those that look like it, also when another one looks like more.
  expect(groupsOf({ a: { like: ["b"], isChosen: true }, b: { like: ["c"] }, c: { like: ["d"] }, d: {} })).toEqual(["alike ab", "alike cd"]);
});

test("a photo that nobody measured is never the sharpest", () => {
  expect(groupsOf({ a: { light: [30, 220], like: ["b"] }, b: { light: [60, 180], sharpness: 0.7 } })).toEqual(["alike ba"]);
  expect(groupsOf({ a: { light: [30, 220], like: ["b"] }, b: { light: [60, 180], sharpness: 0.95 } })).toEqual(["alike ba"]);
  expect(groupsOf({ a: { light: [60, 180], sharpness: 0.4, like: ["b"] }, b: { light: [60, 180] } })).toEqual(["alike ba"]);
});

test("faces say nothing while one of the photos is still to be looked at", () => {
  expect(groupsOf({ a: { light: [30, 220], faces: "to come", like: ["b"] }, b: { light: [60, 180], faces: 3 } })).toEqual(["alike ab"]);
  expect(groupsOf({ a: { light: [30, 220], faces: 2, like: ["b"] }, b: { light: [60, 180], faces: 3 } })).toEqual(["alike ba"]);
});

test("all of a group look like the best one, so a long series falls apart instead of joining strangers", () => {
  expect(groupsOf({ a: { like: ["b"] }, b: { like: ["c"] }, c: { like: ["d"] }, d: { like: ["e"] }, e: {} })).toEqual(["alike bac", "alike de"]);
});

test("a photo that was cut or turned is another picture", () => {
  expect(groupsOf({ a: { like: ["b"] }, b: { size: [3000, 4000] } })).toEqual([]);
  expect(groupsOf({ a: { like: ["b"] }, b: { size: [4032, 3024] } })).toEqual(["alike ab"]);
});

test("each photo is in one group: alike, or else very dark, or else blurry", () => {
  expect(groupsOf({ a: { sharpness: 0.4 }, b: { light: 5, sharpness: 0.3 }, c: { sharpness: 0.4, like: ["d"] }, d: {}, e: {}, f: { sharpness: 0.5 } })).toEqual(["alike dc", "blurry af", "dark b"]);
  expect(groupsOf({ a: {}, b: { sharpness: 1 } })).toEqual([]); // Not measured is not blurry.
  expect(groupsOf({})).toEqual([]);
});

test("the line says what is there", () => {
  const [alike, blurry, dark] = [{ kind: "alike", photoIds: ["a", "b"] }, { kind: "blurry", photoIds: ["c"] }, { kind: "dark", photoIds: ["d"] }] as const;
  const none = () => false;
  // The best ones stay, and so does what the person did something with, so they aren't counted.
  expect(sortText([{ ...alike, page: 1 }, { ...alike, page: 1 }, { ...blurry, page: 2 }], none)).toBe("2 photos look like others and could go.");
  expect(sortText([{ ...alike, page: 1 }, { ...alike, page: 3 }], none)).toBe("2 photos on 2 pages look like others and could go.");
  expect(sortText([alike], none)).toBe("1 photo looks like another one and could go.");
  // Without a number, nothing sounds worse than it is.
  expect(sortText([alike, blurry], () => true)).toBe("Some photos look alike or blurry.");
  expect(sortText([{ ...alike, doubt: "different people", doubtfulIds: alike.photoIds.slice(1) }, dark], none)).toBe("Some photos look alike or dark.");
  expect(kindsText([alike, blurry, dark])).toBe("alike, blurry or dark");
  expect(groupsWith(new Set(["a", "c"]), [alike, blurry, dark])).toEqual([blurry]);
});

test("a group is in doubt when its photos may have other people, or as long as nobody knows", () => {
  const doubtOf = (photos: Readonly<Record<string, Known>>) => sorted(photos)[0]!.doubt;
  expect(doubtOf({ a: { faces: 2, like: ["b", "c"] }, b: { faces: 2, like: ["c"] }, c: { faces: 2 } })).toBeUndefined();
  // One is enough. They are compared with the best one.
  expect(doubtOf({ a: { faces: 2, sharpness: 0.7, like: ["b", "c"] }, b: { faces: 2, sharpness: 1, like: ["c"], others: { c: false } }, c: { faces: 2, sharpness: 0.7 } })).toBe("different people");
  expect(doubtOf({ a: { faces: 0, like: ["b"], others: { b: false } }, b: { faces: 0, others: { a: false } } })).toBe("different picture"); // Nobody was found there.
  expect(doubtOf({ a: { faces: 2, like: ["b", "c"], others: { b: "to come" } }, b: { faces: 2, like: ["c"] }, c: { faces: 2 } })).toBe("faces to come");
  expect(doubtOf({ a: { faces: 2, like: ["b"] }, b: { faces: "to come" } })).toBe("faces to come");
  expect(doubtOf({ a: { like: ["b"] }, b: { faces: "to come" } })).toBe("faces to come");
  expect(doubtOf({ a: { faces: 0, like: ["b"] }, b: {} })).toBe("faces unknown");
});

test("a doubt is about single photos, each compared with the best one", () => {
  const cup = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [`cup-${i}`, { faces: 0, like: Array.from({ length: 18 }, (_, j) => `cup-${j}`).filter((id) => id !== `cup-${i}`) }]));
  expect(sorted({ ...cup, "cup-7": { ...cup["cup-7"], others: { "cup-0": false } } })[0]).toMatchObject({ photoIds: { 0: "cup-0" }, doubt: "different picture", doubtfulIds: ["cup-7"] });
  const [people] = sorted({ a: { faces: 1, like: ["b", "c", "d"] }, b: { faces: 1, like: ["c", "d"], others: { a: false } }, c: { faces: 1, like: ["d"] }, d: {} });
  expect(people).toEqual({ kind: "alike", photoIds: ["a", "b", "c", "d"], doubt: "different people", doubtfulIds: ["b", "c", "d"] }); // Two people of a team can look the same.
  // Nothing could be compared with one whose faces nobody knows, however good it is.
  expect(sorted({ a: { sharpness: 1, light: 160, like: ["b", "c"] }, b: { faces: 0, sharpness: 0.7, like: ["c"] }, c: { faces: 0, sharpness: 0.7 } })).toEqual([{ kind: "alike", photoIds: ["b", "a", "c"], doubt: "faces unknown", doubtfulIds: ["a"] }]);
});

test("a doubt goes with the photos that it is about", () => {
  const group = { kind: "alike", photoIds: ["a", "b", "c"], doubt: "different people", doubtfulIds: ["b"] } as const;
  expect(groupsWith(new Set(["a", "b"]), [group])).toEqual([{ kind: "alike", photoIds: ["a", "b"], doubt: "different people", doubtfulIds: ["b"] }]);
  expect(groupsWith(new Set(["a", "c"]), [group])).toEqual([{ kind: "alike", photoIds: ["a", "c"] }]);
});

test("the same view with and without somebody are two groups, and each has a best photo", () => {
  const ids = ["sea-1", "sea-2", "sea-3", "anna-1", "anna-2"], others = Object.fromEntries(ids.slice(3).map((id) => [id, false] as const));
  const photos = Object.fromEntries(ids.map((id) => [id, { faces: id.startsWith("anna") ? 1 : 0, sharpness: id === "sea-2" ? 1 : 0.7, like: ids.filter((other) => other !== id), ...(id.startsWith("sea") && { others }) }]));
  const groups = sorted(photos);
  expect(groups.map(({ photoIds }) => [...photoIds].sort())).toEqual([["sea-1", "sea-2", "sea-3"], ["anna-1", "anna-2"]]);
  expect(groups.map(({ doubt }) => doubt)).toEqual([undefined, undefined]);
});

test("a group says that nothing is ticked only while nothing in it is", () => {
  const all: SortGroup = { kind: "alike", photoIds: ["a", "b", "c"], doubt: "different people", doubtfulIds: ["b", "c"] }, some: SortGroup = { ...all, doubtfulIds: ["c"] };
  const text = (group: SortGroup, ...ticked: string[]) => doubtText(group, (id) => ticked.includes(id));
  expect(text(all)).toBe("Maybe different people, so nothing is ticked");
  expect(text(all, "b", "c")).toBe("Maybe different people");
  expect(text(some, "b")).toBe("Maybe different people where nothing is ticked");
  expect(text(some, "b", "c")).toBe("Maybe different people");
  expect(text(some)).toBe("Maybe different people, so nothing is ticked");
  expect(text({ ...all, doubt: "faces to come" })).toBe("Still comparing, nothing is ticked yet");
  expect(text({ ...all, doubt: "faces to come" }, "b")).toBe("Still comparing");
  expect(text({ kind: "blurry", photoIds: ["a"] })).toBeUndefined();
});

test("photos that stay together after others were found in some keep a doubt that names those", () => {
  const views: SortGroup = { kind: "alike", photoIds: ["a", "b", "c"] };
  expect(doubtAmong(["a", "b", "c", "anna"], "a", [views])).toEqual({ doubt: "different people", doubtfulIds: ["anna"] });
  expect(doubtAmong(["a", "b", "c", "anna"], "anna", [views])).toEqual({ doubt: "different people", doubtfulIds: ["a", "b", "c"] });
  expect(doubtAmong(["a", "b", "c"], "a", [views])).toEqual({});
  expect(doubtAmong(["a", "b", "c"], "a", [{ ...views, doubt: "faces unknown", doubtfulIds: ["c"] }])).toEqual({ doubt: "faces unknown", doubtfulIds: ["c"] });
  expect(doubtAmong(["a", "b"], "a", [])).toEqual({ doubt: "different people", doubtfulIds: ["b"] });
});
