import type { Renderer } from "@quilto/renderer";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { FaceRequest, FacesOfPhoto } from "../src/face-worker.ts";
import type { PhotoDecoder } from "../src/photo-decoder.ts";
import { createPhotoLibrary } from "../src/photo-library.ts";
import type { ShapeRequest, ShapeResult } from "../src/shape-worker.ts";

const files = (count: number) => Array.from({ length: count }, (_, i) => new File([], `${i}.jpg`));

/** Messages with files that the shape worker has not answered yet. */
let unanswered: (readonly ShapeRequest[])[] = [];
/** How long the page waits for the browser with each file. */
let msPerFile = 0;
let now = 0;
/** Photos that the face worker got. */
let searched: string[] = [];
let answer: (data: readonly ShapeResult[] | FacesOfPhoto) => void;

beforeEach(() => {
  vi.useFakeTimers();
  unanswered = [];
  searched = [];
  msPerFile = now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("Worker", class {
    onmessage?: (event: { data: readonly ShapeResult[] | FacesOfPhoto }) => void;
    constructor() {
      answer = (data) => this.onmessage!({ data });
    }
    postMessage(request: readonly ShapeRequest[] | FaceRequest) {
      if ("photoId" in request) searched.push(request.photoId);
      else {
        unanswered.push(request);
        now += request.length * msPerFile;
      }
    }
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function answerFirst(): void {
  answer(unanswered.shift()!.map(({ photoId }) => ({ photoId, width: 300, height: 200 })));
}

test.each([[3, 3], [20, 1]])("when handing over a file takes %i ms, each task hands over %i", (ms, filesPerTask) => {
  msPerFile = ms;
  const library = createPhotoLibrary({} as Renderer, {} as PhotoDecoder, () => {}, () => {}, () => {}, () => {}, () => false);
  library.add(files(1000));
  expect(unanswered.flat()).toHaveLength(filesPerTask);
  vi.advanceTimersToNextTimer();
  expect(unanswered.flat()).toHaveLength(2 * filesPerTask);
  answerFirst(); // An answer is a task too.
  expect(unanswered.flat()).toHaveLength(3 * filesPerTask - 1);
});

test("files go to the shape worker without waiting for each answer, but not all at once", () => {
  const library = createPhotoLibrary({} as Renderer, {} as PhotoDecoder, () => {}, () => {}, () => {}, () => {}, () => false);
  library.add(files(1000));
  vi.runAllTimers();
  const before = unanswered.flat().length;
  expect(before).toBeGreaterThan(30);
  expect(before).toBeLessThan(200);
  answerFirst();
  vi.runAllTimers();
  expect(unanswered.flat()).toHaveLength(before);
});

test("the layout changes once, when the shapes of all photos are known, also of ones added meanwhile", () => {
  const onShapes = vi.fn();
  const library = createPhotoLibrary({} as Renderer, {} as PhotoDecoder, () => {}, onShapes, () => {}, () => {}, () => false);
  const ids = library.add(files(300));
  vi.runAllTimers();
  answerFirst();
  ids.push(...library.add(files(50)));
  while (unanswered.length > 0) {
    expect(onShapes).not.toHaveBeenCalled();
    answerFirst();
    vi.runAllTimers();
  }
  expect(onShapes).toHaveBeenCalledTimes(1);
  expect(library.photosOf(ids).every(({ width, height }) => width === 300 && height === 200)).toBe(true);

  library.add(files(1));
  answerFirst();
  expect(onShapes).toHaveBeenCalledTimes(2);
});

test("photos are searched one at a time, and their faces are used when the page takes them", () => {
  const [onArrival, onSearched] = [vi.fn(), vi.fn()];
  const library = createPhotoLibrary({} as Renderer, {} as PhotoDecoder, onArrival, () => {}, () => {}, onSearched, () => false);
  const ids = library.add(files(4));
  vi.runAllTimers();
  const face = { x: 0, y: 0, width: 1, height: 1 };
  const find = (faces: FacesOfPhoto["faces"]) => answer({ photoId: searched.at(-1)!, faces }); // The face worker is the newest one.
  for (const id of ids) library.findFacesIn(id, new Blob());
  expect(searched).toEqual(ids.slice(0, 1));
  find([face]);
  find([]);
  expect(library.facesOf(ids[0]!)).toBeUndefined();
  expect(library.takeFaces()).toEqual([ids[0]]);
  expect(library.takeFaces()).toEqual([]);
  expect(ids.map((id) => library.facesOf(id)?.length)).toEqual([1, 0, undefined, undefined]);
  find(undefined); // It failed.
  expect(onSearched).not.toHaveBeenCalled();
  find([face, face]);
  expect(onSearched).toHaveBeenCalledTimes(1);
  expect(library.takeFaces()).toEqual([ids[3]]);
  expect(onArrival).not.toHaveBeenCalled();
});

test("no photo is searched while the page is in use, and all others are afterwards", () => {
  let isInUse = true;
  const onSearched = vi.fn();
  const library = createPhotoLibrary({} as Renderer, {} as PhotoDecoder, () => {}, () => {}, () => {}, onSearched, () => isInUse);
  const ids = library.add(files(5));
  vi.runAllTimers();
  const find = () => answer({ photoId: searched.at(-1)!, faces: [{ x: 0, y: 0, width: 1, height: 1 }] });
  for (const id of ids) library.findFacesIn(id, new Blob());
  library.goOnFindingFaces();
  expect(searched).toEqual([]);
  isInUse = false;
  library.goOnFindingFaces();
  library.goOnFindingFaces();
  expect(searched).toEqual(ids.slice(0, 1));
  find();
  isInUse = true;
  find(); // The one it was on.
  expect(searched).toEqual(ids.slice(0, 2));
  expect(onSearched).not.toHaveBeenCalled();
  isInUse = false;
  library.goOnFindingFaces();
  while (searched.length < 5) find();
  find();
  expect(searched).toEqual(ids);
  expect(onSearched).toHaveBeenCalledTimes(1);
  expect(library.takeFaces()).toEqual(ids);
});

test("photos whose date was once stored as 0 are recognized by name and size, but never twice and never before one with its date", () => {
  const library = createPhotoLibrary({} as Renderer, {} as PhotoDecoder, () => {}, () => {}, () => {}, () => {}, () => false);
  const photo = (name: string, size: number, lastModified: number) => new File([new Uint8Array(size)], name, { lastModified });
  library.restore([
    { id: "photo-0", name: "a.jpg", fileSize: 5, fileDate: 0, small: undefined, width: 3, height: 2 }, // Only a small copy is left.
    { id: "photo-1", name: "a.jpg", fileSize: 5, fileDate: 70, small: undefined, width: 3, height: 2 },
    { id: "photo-2", name: "b.jpg", file: photo("b.jpg", 5, 0), small: undefined, width: 3, height: 2 },
  ]);
  const ids = ["photo-0", "photo-1", "photo-2"];
  const [b, larger, dated, a, again] = [photo("b.jpg", 5, 80), photo("a.jpg", 6, 90), photo("a.jpg", 5, 70), photo("a.jpg", 5, 90), photo("a.jpg", 5, 91)];
  expect(library.complete([b, larger, dated, a, again], ids)).toEqual({ completedIds: ["photo-1", "photo-0"], others: [larger, again] });
});
