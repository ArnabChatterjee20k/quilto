import type { FaceBox, PhotoMatchAtFull, Thumbnail } from "@quilto/engine";
import { expect, test, vi } from "vitest";
import type { MatchRequest } from "../src/face-worker.ts";
import { createMatchedPhotos } from "../src/photo-matching.ts";

const sample = (): Thumbnail => ({ width: 1, height: 1, pixels: new Uint8ClampedArray(4) });
const on = { strength: 60, photoId: null };

function start() {
  const photos = new Map(["a", "b"].map((id) => [id, { sample: sample(), faces: undefined as readonly FaceBox[] | undefined }]));
  const requests: MatchRequest[] = [];
  const answers: ((matches: ReadonlyMap<string, PhotoMatchAtFull> | undefined) => void)[] = [];
  const library = {
    isImporting: false,
    pictureOf: (id: string) => ({ width: 1, height: 1, sample: photos.get(id)!.sample }),
    facesOf: (id: string) => photos.get(id)!.faces,
    matchPhotos: (request: MatchRequest) => {
      requests.push(request);
      return new Promise<ReadonlyMap<string, PhotoMatchAtFull> | undefined>((resolve) => answers.push(resolve));
    },
  };
  const onMatches = vi.fn();
  const answer = async () => {
    answers.shift()!(new Map(requests.at(-1)!.toMatch.map(({ photoId }) => [photoId, { warmth: 0.1, tint: 0, curve: [0, 0, 0, 0] as const }])));
    await Promise.resolve();
  };
  const fail = async () => {
    answers.shift()!(undefined);
    await Promise.resolve();
  };
  return { photos, requests, library, onMatches, answer, fail, matched: createMatchedPhotos(library, onMatches) };
}

test("measures nothing until the photos should match, and then all at once", async () => {
  const { requests, matched, answer, onMatches } = start();
  matched.follow(["a", "b"], { strength: 0, photoId: null });
  expect(requests).toEqual([]);
  matched.follow(["a", "b"], on);
  matched.follow(["a", "b"], on);
  expect(requests).toHaveLength(1);
  expect(matched.matchOf("a")).toBeUndefined();
  await answer();
  expect(onMatches).toHaveBeenCalledOnce();
  expect(matched.matchOf("a")).toMatchObject({ warmth: 0.1, strength: 0.6 });
});

test("a slider only changes the strength, and off is off at once", async () => {
  const { requests, matched, answer } = start();
  matched.follow(["a", "b"], on);
  await answer();
  matched.follow(["a", "b"], { ...on, strength: 100 });
  expect(matched.matchOf("a")!.strength).toBe(1);
  matched.follow(["a", "b"], { ...on, strength: 0 });
  expect(matched.matchOf("a")).toBeUndefined();
  expect(requests).toHaveLength(1);
});

test("measures again only the photos whose faces were found, and asks again when a photo goes or another is the one to match", async () => {
  const { photos, requests, matched, answer } = start();
  matched.follow(["a", "b"], on);
  await answer();
  photos.get("b")!.faces = [{ x: 0, y: 0, width: 1, height: 1 }];
  matched.follow(["a", "b"], on);
  expect(requests.at(-1)!.toMatch.map(({ photoId, sample }) => [photoId, sample !== undefined])).toEqual([["a", false], ["b", true]]);
  await answer();
  matched.follow(["a", "b"], { ...on, photoId: "b" });
  expect(requests.at(-1)).toEqual({ toMatch: [{ photoId: "a" }, { photoId: "b" }], aimId: "b" });
  await answer();
  matched.follow(["a"], on);
  expect(requests.at(-1)).toEqual({ toMatch: [{ photoId: "a" }], aimId: null });
});

test("what changes while it measures is asked for afterwards, and an import only at its end", async () => {
  const { requests, library, matched, answer } = start();
  library.isImporting = true;
  matched.follow(["a"], on);
  expect(requests).toEqual([]);
  library.isImporting = false;
  matched.follow(["a"], on);
  matched.follow(["a", "b"], on);
  expect(requests).toHaveLength(1);
  await answer();
  matched.follow(["a", "b"], on);
  expect(requests).toHaveLength(2);
});

test("a picture can wait until all match, also what changes meanwhile and without any frame", async () => {
  const { photos, requests, matched, answer } = start();
  const chosen = { photoIds: ["a", "b"], matching: { strength: 0, photoId: null } };
  expect(matched.isDue(chosen.photoIds, chosen.matching)).toBe(false);
  chosen.matching = on;
  expect(matched.isDue(chosen.photoIds, chosen.matching)).toBe(true);
  let isDone = false;
  void matched.allMatched(() => chosen).then(() => (isDone = true));
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  expect(requests).toHaveLength(1);
  photos.get("b")!.faces = [{ x: 0, y: 0, width: 1, height: 1 }];
  await answer();
  await settle();
  expect([requests.length, isDone]).toEqual([2, false]);
  await answer();
  await settle();
  expect(isDone).toBe(true);
  expect(matched.matchOf("a")).toMatchObject({ strength: 0.6 });
  expect(matched.isDue(chosen.photoIds, chosen.matching)).toBe(false);
});

test("a worker that fails leaves the photos as they are and holds up nothing, and the next time all are measured again", async () => {
  const { requests, matched, answer, fail, onMatches } = start();
  matched.follow(["a", "b"], on);
  await answer();
  matched.follow(["a", "b"], { ...on, photoId: "a" });
  await fail();
  expect(matched.matchOf("a")).toBeUndefined();
  expect(onMatches).toHaveBeenCalledTimes(2);
  expect(matched.isDue(["a", "b"], { ...on, photoId: "a" })).toBe(false);
  matched.follow(["a", "b"], on);
  expect(requests.at(-1)!.toMatch.every(({ sample }) => sample !== undefined)).toBe(true);
});

test("an answer that changes nothing makes no picture outdated", async () => {
  const { photos, matched, answer, onMatches } = start();
  matched.follow(["a", "b"], on);
  await answer();
  photos.get("b")!.faces = [];
  matched.follow(["a", "b"], on);
  await answer();
  expect(onMatches).toHaveBeenCalledOnce();
});
