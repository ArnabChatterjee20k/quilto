import type { Renderer } from "@quilto/renderer";
import { afterEach, beforeEach, describe, expect, it, test, vi } from "vitest";
import type { FaceRequest, FacesOfPhoto } from "../src/face-worker.ts";
import type { FileChecks } from "../src/silent-files.ts";
import type { PhotoDecoder } from "../src/photo-decoder.ts";
import type { DecodedPhoto } from "../src/photo-worker.ts";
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
  answerOf = () => true;
  isAnyUnanswered = false;
  unanswered = [];
  searched = [];
  msPerFile = now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("Worker", class {
    addEventListener() {}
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

/** The files answer at once, unless a test says something else. */
let answerOf: FileChecks["check"];
let onNews = () => {};
let isAnyUnanswered = false;
vi.mock("../src/silent-files.ts", () => ({
  LONGEST_MS: 30_000,
  isAnyUnanswered: () => isAnyUnanswered,
  readableOnes: async (files: File[]) => ({ readable: new Set(files.filter((file) => answerOf(file) === true)) }),
  createFileChecks: (tell: () => void) => (onNews = tell, { check: (file: Blob) => answerOf(file), isHeldUp: () => false }),
}));
const tellNews = () => (onNews(), vi.advanceTimersByTime(1));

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
    vi.advanceTimersByTime(1);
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

test("faces that are known already aren't looked for, count at once in a photo that isn't there yet, and never replace others", () => {
  const onSearched = vi.fn();
  const decoder = { makeThumbnails: () => {} } as unknown as PhotoDecoder;
  const library = createPhotoLibrary({} as Renderer, decoder, () => {}, () => {}, () => {}, onSearched, () => false);
  const [coming, later, found] = library.add(files(3)) as [string, string, string];
  vi.runAllTimers();
  const face = { x: 0, y: 0, width: 1, height: 1 };
  library.findFacesIn(found, new Blob());
  answer({ photoId: found, faces: [face] });
  library.takeFaces();
  onSearched.mockClear();
  library.show([coming], undefined);
  expect(library.knowFaces(coming, [face])).toBe("now");
  expect(library.facesOf(coming)).toEqual([face]);
  // It is on screen, so it moves together with the others.
  expect(library.knowFaces(later, [face])).toBe("later");
  expect(library.facesOf(later)).toBeUndefined();
  expect(onSearched).toHaveBeenCalledTimes(1);
  expect(library.takeFaces()).toEqual([later]);
  for (const id of [coming, later, found]) {
    expect(library.knowFaces(id, [])).toBeUndefined();
    library.findFacesIn(id, new Blob());
    expect(library.facesOf(id)).toEqual([face]);
  }
  expect(searched).toEqual([found]);
});

test("whoever waits for the faces of a photo gets the ones that are known already", async () => {
  const library = createPhotoLibrary({} as Renderer, {} as PhotoDecoder, () => {}, () => {}, () => {}, () => {}, () => false);
  const [id] = library.add(files(1)) as [string];
  const searching = library.findFacesFirst(id);
  library.knowFaces(id, []);
  await searching;
  expect(library.facesOf(id)).toEqual([]);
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

/** A library whose renderer has room for `room` thumbnails, and what it was asked for. */
function withRenderer(room = Infinity, onAnswered = () => {}) {
  const onGpu = new Set<string>();
  const asked: string[][] = [];
  let hasSmallCopies = true;
  let waiting: { ids: string[]; onDecoded: (decoded: DecodedPhoto) => void } = { ids: [], onDecoded() {} };
  const renderer = {
    setThumbnail: (id: string) => onGpu.has(id) || (onGpu.size < room && onGpu.add(id) !== undefined),
    removeThumbnail: (id: string) => onGpu.delete(id),
  } as unknown as Renderer;
  const decoder: Pick<PhotoDecoder, "makeThumbnails"> = {
    makeThumbnails: (requests, onDecoded) => void (waiting = { ids: requests.map(({ photoId }) => photoId), onDecoded }),
  };
  const library = createPhotoLibrary(renderer, decoder as PhotoDecoder, () => {}, () => {}, () => {}, () => {}, () => false, (ids) => {
    if (hasSmallCopies) asked.push([...ids]);
    return hasSmallCopies;
  }, onAnswered);
  const bitmap = () => ({ close() {} }) as ImageBitmap;
  return {
    library, onGpu, asked,
    noSmallCopies: () => (hasSmallCopies = false),
    waitingForDecode: () => waiting.ids,
    /** All that wait now. */
    decode(isReadable = true, ids: readonly string[] = waiting.ids) {
      const { onDecoded } = waiting;
      waiting = { ids: waiting.ids.filter((id) => !ids.includes(id)), onDecoded };
      const sample = { width: 1, height: 1, pixels: new Uint8ClampedArray(4) };
      for (const photoId of ids) onDecoded(isReadable ? { photoId, bitmap: bitmap(), width: 30, height: 20, sample } : { photoId, bitmap: null });
      return library.takeArrivals(false);
    },
    /** One that a worker had before others were asked for. */
    decodeUnderway: (photoId: string) => waiting.onDecoded({ photoId, bitmap: bitmap(), width: 30, height: 20, sample: undefined } as unknown as DecodedPhoto),
    answer(ids: readonly string[]) {
      for (const id of ids) library.takeThumbnail(id, bitmap());
      return library.takeArrivals(false);
    },
  };
}

test("silent files hold up nothing, and their photos come once they answer", () => {
  const answers = new Map<Blob, boolean | "silent">();
  const onAnswered = vi.fn();
  answerOf = (file) => answers.get(file);
  const { library, onGpu, decode, waitingForDecode } = withRenderer(100, onAnswered);
  const ids = library.add(files(5)) as [string, string, string, string, string];
  const answer = (id: string, how: boolean | "silent") => void answers.set(library.fileOf(id), how);
  library.show(ids);
  expect(waitingForDecode()).toEqual([]);
  answer(ids[2], true);
  answer(ids[4], false); // The decoder finds out why.
  tellNews();
  expect(waitingForDecode()).toEqual([ids[2], ids[4]]);
  expect(decode()).toBeUndefined();
  expect(library.progress).toEqual({ done: 2, total: 5 });

  for (const id of [ids[0], ids[1], ids[3]]) answer(id, "silent");
  tellNews();
  expect(library.takeArrivals(false)).toEqual({ openedIds: [ids[2], ids[4]], unreadableIds: [], untriedIds: [], keptIds: [], silentIds: [ids[0], ids[1], ids[3]] });
  expect([library.isImporting, library.silentIds.length, library.photosOf(ids).length]).toEqual([false, 3, 2]);
  library.show(ids); // Nothing begins again.
  expect([library.isImporting, onAnswered.mock.calls.length]).toEqual([false, 0]);
  library.show(ids.slice(1)); // Undo.
  expect(library.silentIds).toEqual([ids[1], ids[3]]);

  answer(ids[1], true);
  answer(ids[3], false);
  tellNews();
  expect(onAnswered).toHaveBeenCalledTimes(1);
  library.show(ids);
  expect(library.progress).toEqual({ done: 0, total: 2 });
  expect(waitingForDecode()).toEqual([ids[1], ids[3]]);
  expect(decode()).toEqual({ openedIds: [ids[1], ids[3]], unreadableIds: [], untriedIds: [], keptIds: [], silentIds: [] });
  expect(library.silentIds).toEqual([ids[0]]);
  library.keepOnly(new Set(ids.slice(1)));
  answers.clear();
  tellNews(); // Nobody waits for the first one any more.
  expect(onGpu.size).toBe(4);
});

test("photos that answered, but can't be read before a silent one, are given up too, and come with the first that is read", () => {
  const onAnswered = vi.fn(() => library.show(ids.slice(0, 3)));
  const { library, decode, decodeUnderway } = withRenderer(100, onAnswered);
  const ids: readonly string[] = library.add(files(4));
  library.show(ids);
  vi.advanceTimersByTime(29_000);
  expect(decode(true, [ids[0]!])).toBeUndefined();
  vi.advanceTimersByTime(29_000); // Counted from the last one that was read.
  expect(library.silentIds).toEqual([]);
  vi.advanceTimersByTime(60_000); // Nothing is silent, so they are only slow.
  expect(library.silentIds).toEqual([]);
  isAnyUnanswered = true;
  vi.advanceTimersByTime(30_000);
  expect(library.takeArrivals(false)).toMatchObject({ openedIds: [ids[0]], silentIds: ids.slice(1), unreadableIds: [] });
  tellNews(); // Their files answered long ago, so that says nothing.
  expect(library.silentIds).toEqual(ids.slice(1));

  isAnyUnanswered = false;
  library.keepOnly(new Set(ids.slice(0, 3)));
  library.show(ids.slice(0, 3));
  expect(onAnswered).not.toHaveBeenCalled();
  decodeUnderway(ids[1]!);
  expect(onAnswered).toHaveBeenCalledTimes(1);
  expect(library.silentIds).toEqual([]);
  expect(decode()).toMatchObject({ openedIds: [ids[1], ids[2]], silentIds: [] });
});

test.each(["answers", "is added again"])("a photo is not lost when its silent file %s before the next frame", (how) => {
  let isBack = false;
  const same = new File([], "0.jpg", { lastModified: 1 });
  answerOf = (file) => isBack || file === same || "silent";
  const { library, decode } = withRenderer();
  const ids = library.add([new File([], "0.jpg", { lastModified: 1 })]);
  library.show(ids);
  expect(library.silentIds).toEqual(ids);
  if (how === "answers") {
    isBack = true;
    tellNews();
  } else library.complete([same], ids, new Map());
  library.show(ids);
  expect(decode()).toEqual({ openedIds: ids, unreadableIds: [], untriedIds: [], keptIds: [], silentIds: [] });
});

test("a replacement whose file answers last is decoded first", () => {
  const answered = new Set<Blob>();
  answerOf = (file) => answered.has(file) || undefined;
  const { library, waitingForDecode } = withRenderer();
  const ids = library.add(files(3));
  library.show(ids);
  const [newId] = library.add(files(1)) as [string];
  library.show([newId, ...ids]);
  for (const id of [...ids, newId]) answered.add(library.fileOf(id));
  tellNews();
  expect(waitingForDecode()).toEqual([newId, ...ids]);
});

test("a photo whose file is silent takes the same file when it is added again", () => {
  answerOf = () => "silent";
  const { library } = withRenderer();
  const ids = library.add([new File([], "a.jpg", { lastModified: 1 })]);
  library.show(ids);
  expect(library.takeArrivals(false)?.silentIds).toEqual(ids);
  const same = new File([], "a.jpg", { lastModified: 1 });
  answerOf = (file) => file === same || "silent";
  expect(library.complete([same], ids, new Map())).toEqual({ completedIds: ids, others: [] });
  expect(library.silentIds).toEqual([]);
  library.show(ids);
  expect(library.isImporting).toBe(true);
});

test("the layout doesn't wait for shapes that never come", () => {
  const onShapes = vi.fn();
  const library = createPhotoLibrary({} as Renderer, { makeThumbnails() {} } as unknown as PhotoDecoder, () => {}, onShapes, () => {}, () => {}, () => false);
  const answered = new Set<Blob>();
  answerOf = (file) => answered.has(file) || undefined;
  const ids = library.add(files(3));
  for (const id of ids.slice(1)) answered.add(library.fileOf(id));
  expect(unanswered).toEqual([]);
  tellNews();
  answerFirst();
  vi.advanceTimersByTime(900);
  answerFirst();
  vi.advanceTimersByTime(900);
  expect(onShapes).not.toHaveBeenCalled();
  vi.advanceTimersByTime(200);
  expect(onShapes).toHaveBeenCalledTimes(1);
});

test("after the graphics stopped, thumbnails come again from the small copies, first those of the shown photos", () => {
  const { library, onGpu, asked, decode, answer } = withRenderer();
  const ids = library.add(files(5));
  library.show(ids);
  decode();
  library.show(ids.slice(2)); // The others stay for undo.
  onGpu.clear();
  library.bringBackThumbnails();
  expect(asked).toEqual([[...ids.slice(2), ...ids.slice(0, 2)]]);
  library.show(ids); // An undo meanwhile decodes nothing again.
  expect([library.isImporting, library.isBringingBack, library.hasThumbnail(ids[0]!)]).toEqual([false, true, false]);
  expect(answer(asked[0]!)).toBeUndefined(); // It is no import.
  expect(library.isBringingBack).toBe(false);
  expect(onGpu).toEqual(new Set(ids));
});

test("graphics that stop during an import and again soon after leave no photo out", () => {
  const { library, onGpu, asked, decode, answer } = withRenderer();
  const ids = library.add(files(3));
  library.show(ids);
  decode();
  const more = library.add(files(2));
  library.show([...ids, ...more]);
  onGpu.clear();
  library.bringBackThumbnails();
  library.takeThumbnail(ids[0]!, { close() {} } as ImageBitmap);
  onGpu.clear();
  library.bringBackThumbnails();
  decode();
  answer(asked.flat());
  expect(onGpu).toEqual(new Set([...ids, ...more]));
  expect([library.isImporting, library.isBringingBack]).toEqual([false, false]);
});

test.each([["a small copy is broken", true], ["there are none", false]])("when %s, the photo is decoded again beside an import", (_, hasOthers) => {
  const { library, onGpu, noSmallCopies, waitingForDecode, decode } = withRenderer();
  const ids = library.add(files(2));
  library.show(ids);
  decode();
  const more = library.add(files(1));
  library.show([...ids, ...more]);
  onGpu.clear();
  if (!hasOthers) noSmallCopies();
  library.bringBackThumbnails();
  if (hasOthers) for (const id of ids) library.takeThumbnail(id, null);
  expect(waitingForDecode()).toEqual([...more, ...ids]);
  library.show([...ids, ...more]);
  expect(waitingForDecode()).toEqual([...more, ...ids]);
  decode();
  expect(onGpu).toEqual(new Set([...ids, ...more]));
});

test("a photo that can't be read any more when the graphics are back shows its very small copy", () => {
  vi.stubGlobal("ImageData", class {});
  vi.stubGlobal("OffscreenCanvas", class {
    getContext = () => ({ putImageData() {} });
    transferToImageBitmap = () => ({ close() {} });
  });
  const { library, onGpu, noSmallCopies, decode } = withRenderer();
  const ids = library.add(files(1));
  library.show(ids);
  decode();
  onGpu.clear();
  noSmallCopies();
  library.bringBackThumbnails();
  expect(decode(false)).toBeUndefined(); // It isn't named as unreadable.
  library.show(ids);
  expect([library.isImporting, library.isBringingBack, onGpu]).toEqual([false, false, new Set(ids)]);
  vi.unstubAllGlobals();
});

test("without graphics memory for all, photos in the collage come before those for undo, and others get what is freed", () => {
  const { library, onGpu, asked, decode, answer } = withRenderer(4);
  const old = library.add(files(3));
  library.show(old);
  decode();
  const ids = library.add(files(6));
  library.show(ids);
  const finished = decode();
  expect(finished?.unreadableIds).toEqual([]);
  expect(onGpu).toEqual(new Set(ids.slice(0, 4)));
  expect(library.withoutRoomCount).toBe(2);
  library.show(ids);
  expect([library.isImporting, library.withoutRoomCount]).toEqual([false, 2]); // It doesn't try for ever.

  library.show(ids.slice(1));
  expect(asked).toEqual([[ids[4]]]);
  answer(asked[0]!);
  expect(onGpu).toEqual(new Set(ids.slice(1, 5)));
  library.keepOnly(new Set(ids.slice(3)));
  answer(asked[1]!);
  expect(onGpu).toEqual(new Set(ids.slice(3)));
  expect(library.withoutRoomCount).toBe(0);
});

test("photos whose date was once stored as 0 are recognized by name and size, but never twice and never before one with its date", () => {
  const library = createPhotoLibrary({} as Renderer, {} as PhotoDecoder, () => {}, () => {}, () => {}, () => {}, () => false);
  const photo = (name: string, size: number, lastModified: number) => new File([new Uint8Array(size)], name, { lastModified });
  library.restore([
    { id: "photo-0", name: "a.jpg", fileSize: 5, fileDate: 0, small: false, width: 3, height: 2 }, // Only a small copy is left.
    { id: "photo-1", name: "a.jpg", fileSize: 5, fileDate: 70_000, small: false, width: 3, height: 2 },
    { id: "photo-2", name: "b.jpg", file: photo("b.jpg", 5, 0), small: false, width: 3, height: 2 },
  ]);
  const ids = ["photo-0", "photo-1", "photo-2"];
  const [b, larger, dated, a, again] = [photo("b.jpg", 5, 80_000), photo("a.jpg", 6, 90_000), photo("a.jpg", 5, 70_000), photo("a.jpg", 5, 90_000), photo("a.jpg", 5, 91_000)];
  expect(library.complete([b, larger, dated, a, again], ids, new Map())).toEqual({ completedIds: ["photo-1", "photo-0"], others: [larger, again] });
});

describe("a photo whose file has another date", () => {
  const photo = (lastModified: number, name = "a.jpg") => new File(["12345"], name, { lastModified });
  /** Which of the files complete photos kept with these dates. The others go in as photos of their own. */
  const completed = (kept: readonly number[], files: readonly File[]) => {
    const library = createPhotoLibrary({} as Renderer, {} as PhotoDecoder, () => {}, () => {}, () => {}, () => {}, () => false);
    const ids = kept.map((_, i) => `photo-${i}`);
    library.restore(kept.map((fileDate, i) => ({ id: ids[i]!, name: "a.jpg", fileSize: 5, fileDate, small: false, width: 3, height: 2 })));
    const { completedIds, others } = library.complete(files, ids, new Map());
    expect(completedIds.length + others.length).toBe(files.length);
    return Object.fromEntries(completedIds.map((id) => [id, files.indexOf(library.fileOf(id))]));
  };

  it("is recognized when one browser gives only whole seconds", () => {
    expect(completed([7004.56], [photo(7000)])).toEqual({ "photo-0": 0 }); // Kept by Chromium, added in WebKit.
    expect(completed([7000], [photo(7999)])).toEqual({ "photo-0": 0 }); // The other way round.
    expect(completed([7000, 9000], [photo(9100), photo(7200)])).toEqual({ "photo-0": 1, "photo-1": 0 });
  });

  it("is another photo when both dates are exact or it is another second", () => {
    expect(completed([7100], [photo(7900)])).toEqual({});
    expect(completed([7000], [photo(8000)])).toEqual({});
    expect(completed([7000], [photo(7100, "b.jpg")])).toEqual({});
  });

  it("goes to the exact match first, in any order", () => {
    expect(completed([7000, 7800], [photo(7800)])).toEqual({ "photo-1": 0 });
    expect(completed([7000], [photo(7800), photo(7000)])).toEqual({ "photo-0": 1 });
    expect(completed([7000, 7800], [photo(7100), photo(7800)])).toEqual({ "photo-0": 0, "photo-1": 1 });
  });

  it("isn't guessed when more than one fits", () => {
    expect(completed([7000], [photo(7100), photo(7800)])).toEqual({});
    expect(completed([7100, 7800], [photo(7000)])).toEqual({});
    expect(completed([7100, 7100], [photo(7100), photo(7100)])).toEqual({ "photo-0": 0, "photo-1": 1 }); // Two exact ones.
  });
});

describe("photos with the same name, size and second", () => {
  const photo = (content: string, lastModified = 7000) => new File([content], "a.jpg", { lastModified });
  /** Undefined in place of a photo whose original is missing. Which file each of those got, and which files are left. */
  const completed = async (kept: readonly (File | undefined)[], files: readonly File[]) => {
    const library = createPhotoLibrary({} as Renderer, {} as PhotoDecoder, () => {}, () => {}, () => {}, () => {}, () => false);
    const ids = kept.map((_, i) => `photo-${i}`);
    library.restore(kept.map((file, i) => ({ id: ids[i]!, name: "a.jpg", fileSize: 5, fileDate: files[0]!.lastModified, small: false, width: 3, height: 2, ...(file && { file }) })));
    const { completedIds, others } = library.complete(files, ids, await library.marksOfTwins(files, ids));
    return [Object.fromEntries(completedIds.map((id) => [id, files.indexOf(library.fileOf(id))])), others.map((file) => files.indexOf(file))];
  };

  it("get their own originals, not the one of the other", async () => {
    const [one, other] = [photo("11111"), photo("22222")];
    expect(await completed([undefined, one], [photo("11111")])).toEqual([{}, [0]]);
    expect(await completed([undefined, one], [other])).toEqual([{ "photo-0": 0 }, []]);
    expect(await completed([undefined, one], [photo("11111"), other])).toEqual([{ "photo-0": 1 }, []]);
    expect(await completed([one, undefined], [other, photo("11111")])).toEqual([{ "photo-1": 0 }, []]);
  });

  it("get none when it can't be told whose it is", async () => {
    const [one, other] = [photo("11111"), photo("22222")];
    expect(await completed([undefined, undefined], [other, one])).toEqual([{}, [0, 1]]);
    expect(await completed([undefined, undefined], [one])).toEqual([{}, [0]]);
    expect(await completed([undefined], [other, one])).toEqual([{}, [0, 1]]);
    const unreadable = photo("11111");
    unreadable.slice = () => {
      throw new Error("It can’t be read");
    };
    expect(await completed([undefined, one], [unreadable])).toEqual([{}, [0]]);
  });

  it("hold up nothing when one of them is silent", async () => {
    const [one, silent] = [photo("11111"), photo("22222")];
    silent.slice = () => {
      throw new Error("Nobody should read it");
    };
    answerOf = (file) => file !== silent || "silent";
    expect(await completed([undefined, one], [silent])).toEqual([{}, [0]]);
    const read = vi.spyOn(silent, "slice");
    await completed([undefined, one], [silent]);
    expect(read).not.toHaveBeenCalled();
  });

  it("are completed as ever when it is the same file twice, or the dates are exact", async () => {
    expect(await completed([undefined], [photo("11111"), photo("11111")])).toEqual([{ "photo-0": 0 }, [1]]);
    expect(await completed([undefined, undefined], [photo("11111", 7004), photo("11111", 7004)])).toEqual([{ "photo-0": 0, "photo-1": 1 }, []]);
  });
});

test("a photo that somebody waits for is searched next, also while the page is in use, and its faces count at once", async () => {
  let isInUse = false;
  const library = createPhotoLibrary({} as Renderer, {} as PhotoDecoder, () => {}, () => {}, () => {}, () => {}, () => isInUse);
  const ids = library.add(files(5));
  vi.runAllTimers();
  const find = (faces: FacesOfPhoto["faces"]) => answer({ photoId: searched.at(-1)!, faces });
  const face = { x: 0, y: 0, width: 1, height: 1 };
  for (const id of ids.slice(0, 4)) library.findFacesIn(id, new Blob());
  isInUse = true;
  const later = library.findFacesFirst(ids[3]!);
  find([face]); // The one before has to be done.
  expect(searched).toEqual([ids[0], ids[3]]);
  find([face]);
  await later;
  expect(library.facesOf(ids[3]!)).toEqual([face]);
  expect(library.findFacesFirst(ids[3]!)).toBeUndefined();
  expect(library.findFacesFirst(ids[0]!)).toBeUndefined(); // Found, but not taken yet.
  expect(library.facesOf(ids[0]!)).toEqual([face]);
  expect(library.takeFaces()).toEqual([ids[0], ids[3]]);
  const copyIsMissing = library.findFacesFirst(ids[4]!);
  expect(searched).toHaveLength(2);
  library.findFacesIn(ids[4]!, new Blob());
  find(undefined);
  await copyIsMissing;
  expect(library.findFacesFirst(ids[4]!)).toBeUndefined(); // It would fail again.
});
