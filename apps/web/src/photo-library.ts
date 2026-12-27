import type { FaceBox, Photo, Thumbnail } from "@quilto/engine";
import { THUMBNAIL_SIZE } from "@quilto/renderer";
import type { Renderer } from "@quilto/renderer";
import { markOf } from "./file-mark.ts";
import type { FaceRequest, FacesOfPhoto, MatchRequest, PhotoMatches } from "./face-worker.ts";
import type { OpenedPicture } from "./keeping-worker.ts";
import { isStandIn, isWholeSecond, likenessOf, pairedBySecond, standInFor, undated } from "./missing-originals.ts";
import type { FileTraits } from "./missing-originals.ts";
import { noteFailures } from "./new-version.ts";
import { bitmapOf } from "./photo-sample.ts";
import { createFileChecks, isAnyUnanswered, LONGEST_MS, readableOnes } from "./silent-files.ts";
import type { SwatchPicture } from "./swatch-drawing.ts";
import type { PhotoDecoder } from "./photo-decoder.ts";
import type { DecodedPhoto } from "./photo-worker.ts";
import type { ShapeRequest, ShapeResult } from "./shape-worker.ts";

/** Main-thread time spent copying new thumbnails to the GPU in one frame, so input stays quick. */
const UPLOAD_BUDGET_MS = 4;
/** While a collage comes back, nothing else is going on, and people wait for it. */
const COMING_BACK_BUDGET_MS = 12;
/** Between frames, while the collage has holes and nobody does anything. */
const BRINGING_BACK_BUDGET_MS = 25;
/** Thumbnails kept for photos that were removed, so undo brings them back at once. More are decoded again. */
const MOST_SPARE_THUMBNAILS = 1000;
/** The page waits for the browser whenever it hands over a file, longer on a busy machine. After this time, input can come between. */
const HANDOVER_BUDGET_MS = 8;
/** Waiting for each answer would cost a round trip through the busy page for every file. */
const FILES_UNDERWAY = 64;
/** Once no shape came for so long, the layout uses the ones that are known. Some files may never answer. */
const SHAPES_QUIET_MS = 1000;

export interface FinishedImport {
  /** Without those of an earlier visit, which can have opened with them. */
  readonly openedIds: readonly string[];
  /** Photos whose file could not be opened, in collage order. */
  readonly unreadableIds: readonly string[];
  /** Photos that were not even tried, because a part of the page couldn't be loaded. */
  readonly untriedIds: readonly string[];
  /** Those of an earlier visit. They were fine then, so they stay in the collage, and the next visit tries again. */
  readonly keptIds: readonly string[];
  /** Photos whose files don't answer. They stay in the collage, are hidden like unreadable ones, and are added once they do. */
  readonly silentIds: readonly string[];
}

/** Every photo the person added, also while removed from the collage, until undo can no longer reach it. */
export interface PhotoLibrary {
  /** Returns the new photos' ids. An id is never used again. */
  add(files: readonly File[]): string[];
  /** Brings back photos under the ids they had. Add none before this. */
  restore(photos: readonly OpenedPicture[]): void;
  /** New ids count from here at least. */
  countFrom(number: number): void;
  /** Takes the thumbnail of a photo that was brought back. Null when it is broken, so it is made again. */
  takeThumbnail(photoId: string, bitmap: ImageBitmap | null): void;
  /** Makes sure these photos have thumbnails or are getting them. Others stop loading. The photo behind the collage keeps its own. */
  show(photoIds: readonly string[], backgroundPhotoId?: string): void;
  /** Drops every photo that is not in here. */
  keepOnly(photoIds: ReadonlySet<string>): void;
  /**
   * The photos that can be shown: all but the ones that could not be opened. Until its shape is known, a photo is square.
   * It is the same list every time until something changes.
   */
  photosOf(photoIds: readonly string[]): readonly Photo[];
  /** For `complete`: what tells photos apart that have the same name, size and second. Usually nothing has to be read. */
  marksOfTwins(files: readonly File[], photoIds: readonly string[]): Promise<ReadonlyMap<File, string>>;
  /**
   * Gives photos that were brought back without their originals, or that can't be read, the files that are most likely theirs. If there are any,
   * files that these photos already have are left out too: the person added everything once more. Returns the rest.
   */
  complete(files: readonly File[], photoIds: readonly string[], marks: ReadonlyMap<File, string>): { readonly completedIds: readonly string[]; readonly others: readonly File[] };
  has(photoId: string): boolean;
  /** Photos in the collage, or on their way to it, whose files don't answer. In collage order. */
  readonly silentIds: readonly string[];
  /** Only its place is here, because its file never arrived. */
  isAbsent(photoId: string): boolean;
  /** Empty when the original of a photo from an earlier visit is gone. */
  fileOf(photoId: string): File;
  /** A very small copy and the original's size, once the photo is decoded. Undefined for a dropped photo too. */
  pictureOf(photoId: string): SwatchPicture | undefined;
  /** Of its original, also when that is gone. The browser may have to ask the disk. */
  traitsOf(photoId: string): FileTraits;
  /** Or it can't have one, because the graphics memory is full. */
  hasThumbnail(photoId: string): boolean;
  /** Call it when the renderer lost all thumbnails. They come again beside everything else, those of the shown photos first. */
  bringBackThumbnails(): void;
  readonly isBringingBack: boolean;
  /** Asks again for the thumbnails that `askForThumbnails` still owes, because who should send them began anew. */
  askAgain(): void;
  /** Shown photos that stay grey because the graphics memory is full. */
  readonly withoutRoomCount: number;
  /** Looks for faces in this copy of the photo, or later when an import is going on. Not when that was done already. */
  findFacesIn(photoId: string, picture: Blob): void;
  /**
   * For faces that an earlier import found, instead of looking for them. "now" when they count at once, because the photo isn't on
   * screen yet, "later" when `takeFaces` has them. Undefined when it has some already: those stay.
   */
  knowFaces(photoId: string, faces: readonly FaceBox[]): "now" | "later" | undefined;
  /** Measures light and colors of photos and tells what brings them closer together. One at a time. */
  /** Undefined when the worker failed. */
  matchPhotos(request: MatchRequest): Promise<PhotoMatches["matches"] | undefined>;
  /** Call it when the page is no longer in use. */
  goOnFindingFaces(): void;
  /** Looks for faces in these photos before the others, once the page isn't in use. */
  findFacesSooner(photoIds: readonly string[]): void;
  /** Also those that `takeFaces` hasn't taken yet. "to come" while they are still to be looked for. */
  foundFacesOf(photoId: string): readonly FaceBox[] | "to come" | undefined;
  /** Looks for faces in this photo next, also while the page is in use, and they count at once. Undefined when nothing is left to wait for. */
  findFacesFirst(photoId: string): Promise<void> | undefined;
  /** The largest first. Undefined until they were looked for. */
  facesOf(photoId: string): readonly FaceBox[] | undefined;
  /** Uses the faces that were found since the last time, so call it when photos may move in their frames. Returns the photos that have some now. */
  takeFaces(): readonly string[];
  readonly progress: { readonly done: number; readonly total: number };
  readonly isImporting: boolean;
  readonly hasArrivals: boolean;
  /** Copies decoded thumbnails to the GPU, for a few milliseconds, or some more when a collage `isComingBack`. Returns what an import brought when it is complete. */
  takeArrivals(isComingBack: boolean): FinishedImport | undefined;
}

interface LibraryPhoto {
  file: File;
  /** What its original was like, when that isn't here or may not be readable. WebKit asks the disk for the size of a file, which can be gone. */
  traits: FileTraits | undefined;
  photo: Photo;
  unreadable: boolean;
  /** Only while it is `unreadable`. */
  isUntried: boolean;
  /** It is from an earlier visit. */
  readonly isKept: boolean;
  /** It hadn't arrived when its collage was saved as a file. */
  isAbsent: boolean;
  /** An import told that it is unreadable. */
  isNamed: boolean;
  /** Its size is known for certain. */
  isDecoded: boolean;
  sample: Thumbnail | undefined;
  sharpness: number | undefined;
  faces: readonly FaceBox[] | undefined;
}

/**
 * `onShapes` runs when photos on their way turn out to have another shape than the guess, `onFaces` after looking for faces, also when there are none, and `onSearched` when no photo is left to look at. While the page `isInUse`, no new photo is looked at.
 * `onAnswered` runs when silent files can be read or not after all. Then `show` loads their photos.
 * `askForThumbnails` has them made from the small copies that are kept, and answers with `takeThumbnail`. False when there are none.
 */
export function createPhotoLibrary(
  renderer: Renderer, decoder: PhotoDecoder, onArrival: () => void, onShapes: () => void, onFaces: (photoId: string, faces: readonly FaceBox[]) => void,
  onSearched: () => void, isInUse: () => boolean, askForThumbnails: (photoIds: readonly string[]) => boolean = () => false,
  onAnswered: () => void = () => {},
): PhotoLibrary {
  const library = new Map<string, LibraryPhoto>();
  const withThumbnail = new Set<string>();
  /** Shown photos that are still on their way. `importIds` has them and the ones that arrived with them. */
  const loading = new Set<string>();
  /** Their thumbnails come from an earlier visit. */
  const broughtBack = new Set<string>();
  /** The renderer lost their thumbnails, or had no room for them before. */
  const bringingBack = new Set<string>();
  /** Those of them without a small copy. */
  const toDecodeAgain = new Set<string>();
  const withoutRoom = new Set<string>();
  /** As in the last `show`. */
  let shown: ReadonlySet<string> = new Set();
  let backgroundPhotoId: string | undefined;
  /** Decoded, waiting to be copied to the GPU. */
  const arrivals: DecodedPhoto[] = [];
  let importIds: string[] = [];
  /** The answers of `photosOf`. */
  let listed = new WeakMap<readonly string[], readonly Photo[]>();
  let everAdded = 0;
  /** Of photos, not only of those in the collage. */
  const silent = new Set<string>();
  /** A silent file would hold up its worker, and one of the browser's few places for reading, for good. So only those that answered are read. */
  const checks = createFileChecks(noteAnswers);
  let isNotingAnswers = false;
  /** Of the silent ones, those whose files answered. Reading them waits for another file, and they come as soon as that goes on. */
  const heldUp = new Set<string>();
  let heldUpTimer: ReturnType<typeof setTimeout> | undefined;

  /** Called with every sign that reading goes on. */
  function waitForHeldUp(): void {
    clearTimeout(heldUpTimer);
    heldUpTimer = loading.size === 0 ? undefined : setTimeout(noteHeldUp, LONGEST_MS);
  }

  function noteHeldUp(): void {
    if (!isAnyUnanswered()) return waitForHeldUp(); // Only slow.
    for (const id of loading) {
      if (silent.has(id) || broughtBack.has(id) || checks.check(library.get(id)!.file) !== true) continue;
      heldUp.add(id);
      noteSilent(id);
    }
    waitForHeldUp();
  }

  function takeDecoded(decoded: DecodedPhoto): void {
    if (heldUp.has(decoded.photoId)) bringBackSilent([...heldUp]);
    receive(decoded);
    waitForHeldUp();
  }

  function bringBackSilent(photoIds: readonly string[]): void {
    for (const id of photoIds) {
      heldUp.delete(id);
      noLongerSilent(id);
      library.get(id)!.unreadable = false;
    }
    listed = new WeakMap();
    onAnswered();
  }

  function receive(decoded: DecodedPhoto): void {
    toDecodeAgain.delete(decoded.photoId);
    arrivals.push(decoded);
    onArrival();
  }

  /** The ones being imported first, in this order. */
  function decode(imported: Iterable<string>): void {
    const arrived = new Set(arrivals.map(({ photoId }) => photoId));
    const next = [...imported].filter((id) => !arrived.has(id) && !broughtBack.has(id));
    const waiting = [...next, ...toDecodeAgain];
    const fileOf = (id: string) => library.get(id)!.file;
    const answers = new Map(inAskingOrder(waiting).map((id) => [id, checks.check(fileOf(id))]));
    // Known only once all were asked that can be.
    for (const id of waiting) if (answers.get(id) === "silent" || (answers.get(id) === undefined && checks.isHeldUp(fileOf(id)))) noteSilent(id);
    decoder.makeThumbnails(waiting.filter((id) => typeof answers.get(id) === "boolean").map((photoId) => ({ photoId, file: fileOf(photoId) })), takeDecoded);
    if (heldUpTimer === undefined) waitForHeldUp();
  }

  /** Behind many silent files, the newest are most likely to be from another place. */
  function inAskingOrder(photoIds: Iterable<string>): string[] {
    return checks.areManySilent ? [...photoIds].reverse() : [...photoIds];
  }

  function noteSilent(photoId: string): void {
    if (loading.has(photoId)) silent.add(photoId);
    receive({ photoId, bitmap: null });
  }

  /** While no frames are drawn, nobody has taken yet that it was silent. */
  function noLongerSilent(photoId: string): void {
    silent.delete(photoId);
    const told = arrivals.findIndex((arrival) => arrival.photoId === photoId && arrival.bitmap === null);
    if (told >= 0) arrivals.splice(told, 1);
  }

  /** Several can come at once. */
  function noteAnswers(): void {
    if (isNotingAnswers) return;
    isNotingAnswers = true;
    setTimeout(() => {
      isNotingAnswers = false;
      // The only question that is left goes to the newest of all, not to an older silent one.
      if (checks.areManySilent) for (const id of inAskingOrder(library.keys())) if (silent.has(id) || (loading.has(id) && !broughtBack.has(id))) checks.check(library.get(id)!.file);
      const back = inAskingOrder(silent).filter((id) => !heldUp.has(id) && typeof checks.check(library.get(id)!.file) === "boolean");
      for (const id of back) {
        noLongerSilent(id);
        library.get(id)!.unreadable = false;
      }
      if (back.length > 0) listed = new WeakMap();
      askForShapes();
      decode([...shown].filter((id) => loading.has(id))); // A replacement comes first.
      if (back.length > 0) onAnswered();
    });
  }

  function bringBack(photoIds: readonly string[]): void {
    if (photoIds.length === 0) return;
    for (const id of photoIds) {
      withThumbnail.delete(id);
      withoutRoom.delete(id);
      bringingBack.add(id);
    }
    if (askForThumbnails(photoIds)) return;
    for (const id of photoIds) toDecodeAgain.add(id);
    decode(loading);
  }

  /** Thumbnails that only undo needs. The oldest first. */
  function spares(): string[] {
    return [...withThumbnail].filter((id) => !shown.has(id) && id !== backgroundPhotoId);
  }

  function giveThumbnail(photoId: string, bitmap: ImageBitmap, size: { readonly width: number; readonly height: number }): void {
    const sample = library.get(photoId)?.sample;
    let hasRoom = renderer.setThumbnail(photoId, bitmap, size, sample);
    const unneeded = hasRoom ? [] : spares();
    if (unneeded.length > 0) {
      for (const id of unneeded) freeThumbnail(id);
      hasRoom = renderer.setThumbnail(photoId, bitmap, size, sample);
    }
    (hasRoom ? withThumbnail : withoutRoom).add(photoId);
  }

  /** As many as now have room for certain. */
  function useFreedRoom(count: number): void {
    if (count > 0) bringBack([...withoutRoom].slice(0, count));
  }

  /** Photos that faces are still to be looked for in, and what to look at. */
  const unsearched = new Map<string, Blob>();
  /** Photos with faces that `takeFaces` hasn't taken yet. */
  let foundFaces: { readonly photoId: string; readonly faces: readonly FaceBox[] }[] = [];
  /** Starts with the first photo. When it can't, photos are shown as if nobody was in them. */
  let faceWorker: Worker | undefined;
  let isFindingFaces = false;
  let searchedNow: string | undefined;
  /** The photo that somebody waits for. */
  let first: { readonly photoId: string; readonly noteSearched: () => void } | undefined;
  const failedToSearch = new Set<string>();

  /** Goes on with the next photo. An import comes first: looking for faces beside it takes half as long again. So does the person, because it slows down every frame. */
  function findFaces(): void {
    const firstPicture = first && unsearched.get(first.photoId);
    if (isFindingFaces || (!firstPicture && (loading.size > 0 || isInUse()))) return;
    const next = firstPicture ? [first!.photoId, firstPicture] as const : unsearched.entries().next().value;
    if (!next) return;
    const [photoId, picture] = next;
    unsearched.delete(photoId);
    isFindingFaces = true;
    searchedNow = photoId;
    console.log("NOTE", Math.round(performance.now()), "search", library.get(photoId)?.file.name, picture.size);
    startedFaceWorker().postMessage({ photoId, picture } satisfies FaceRequest);
  }

  function startedFaceWorker(): Worker {
    if (faceWorker) return faceWorker;
    faceWorker = noteFailures(new Worker(new URL("./face-worker.ts", import.meta.url), { type: "module" }));
    let hasAnswered = false;
    faceWorker.onmessage = ({ data }: MessageEvent<FacesOfPhoto | PhotoMatches>) => {
      hasAnswered = true;
      if ("matches" in data) return noteMatches?.(data.matches);
      isFindingFaces = false;
      searchedNow = undefined;
      noteFaces(data);
      findFaces();
      if (!isFindingFaces && unsearched.size === 0) onSearched();
    };
    faceWorker.addEventListener("error", () => {
      if (!noteMatches && hasAnswered) return; // It goes on, and still has what it measured.
      faceWorker = undefined; // The next request gets another one. This one would never answer, also when it failed before anything was to match.
      noteMatches?.(undefined);
    });
    return faceWorker;
  }

  /** While it is asked. */
  let noteMatches: ((matches: PhotoMatches["matches"] | undefined) => void) | undefined;

  /** Also when `takeFaces` hasn't taken them yet. */
  function hasFaces(photoId: string): boolean {
    return library.get(photoId)?.faces !== undefined || foundFaces.some((found) => found.photoId === photoId);
  }

  function noteFaces({ photoId, faces }: FacesOfPhoto): void {
    console.log("NOTE", Math.round(performance.now()), "answer", library.get(photoId)?.file.name, String(faces?.length), "has already", hasFaces(photoId), "left", unsearched.size);
    const entry = library.get(photoId);
    const isKnown = hasFaces(photoId); // Since this search began.
    if (!faces) failedToSearch.add(photoId);
    if (first?.photoId === photoId) {
      if (entry && faces) entry.faces ??= faces;
      first.noteSearched();
      first = undefined;
    }
    if (!entry || !faces || isKnown) return;
    if (faces.length > 0) foundFaces.push({ photoId, faces });
    else entry.faces = faces;
    onFaces(photoId, faces);
  }

  /** Photos whose shape is still to be read. The layout changes once, when all are. */
  const shapeless: ShapeRequest[] = [];
  /** Those of them whose files haven't answered yet, by photo id. */
  const unanswered = new Map<string, File>();
  let filesUnderway = 0;
  let shapesTimer: ReturnType<typeof setTimeout> | undefined;
  const shapeWorker = noteFailures(new Worker(new URL("./shape-worker.ts", import.meta.url), { type: "module" }));
  shapeWorker.onmessage = ({ data }: MessageEvent<readonly ShapeResult[]>) => {
    listed = new WeakMap();
    for (const { photoId, width, height } of data) {
      const entry = library.get(photoId);
      if (entry && !entry.isDecoded) entry.photo = { id: photoId, width, height };
    }
    filesUnderway--;
    clearTimeout(shapesTimer);
    if (shapeless.length > 0) readNextShapes();
    else if (filesUnderway + unanswered.size === 0) return onShapes();
    shapesTimer = setTimeout(onShapes, SHAPES_QUIET_MS);
  };

  function askForShapes(): void {
    for (const photoId of inAskingOrder(unanswered.keys())) {
      const file = unanswered.get(photoId)!;
      const answer = checks.check(file);
      if (answer === undefined) continue;
      unanswered.delete(photoId);
      if (answer !== "silent") shapeless.push({ photoId, file }); // Decoding tells it later.
    }
    readNextShapes();
  }

  function readNextShapes(): void {
    const start = performance.now();
    while (shapeless.length > 0 && filesUnderway < FILES_UNDERWAY) {
      filesUnderway++;
      shapeWorker.postMessage(shapeless.splice(0, 1));
      if (performance.now() - start < HANDOVER_BUDGET_MS) continue;
      setTimeout(readNextShapes);
      return;
    }
  }

  function freeThumbnail(photoId: string): void {
    renderer.removeThumbnail(photoId);
    withThumbnail.delete(photoId);
  }

  const isIncomplete = (id: string) => isStandIn(library.get(id)!.file) || library.get(id)!.unreadable || silent.has(id);

  /**
   * Different photos can have the same name, size and whole second. Gives the files and photos of which the bytes have to tell whose
   * original a file is, and only if one is missing.
   */
  function twinsOf(files: readonly File[], photoIds: readonly string[]): readonly { ids: string[]; twins: File[] }[] {
    const groups = new Map<string, { ids: string[]; twins: File[] }>();
    const missing = new Set(photoIds.filter(isIncomplete).map((id) => likenessOf(traitsOf(id))));
    if (missing.size === 0) return [];
    for (const id of photoIds) {
      const key = likenessOf(traitsOf(id));
      if (!missing.has(key) || !isWholeSecond(traitsOf(id)) || traitsOf(id).lastModified === 0) continue;
      const group = groups.get(key);
      if (group) group.ids.push(id);
      else groups.set(key, { ids: [id], twins: [] });
    }
    const names = new Set([...missing].map((key) => key.split(" ").slice(2).join(" ")));
    for (const file of files) if (names.has(file.name)) groups.get(likenessOf(file))?.twins.push(file);
    return [...groups.values()].filter(({ ids, twins }) => twins.length > 0 && ids.length + twins.length > 2);
  }

  const traitsOf = (photoId: string) => {
    const { file, traits } = library.get(photoId)!;
    return traits ?? file;
  };

  return {
    add(files) {
      const added = files.map((file): ShapeRequest => ({ photoId: `photo-${everAdded++}`, file }));
      for (const { photoId: id, file } of added)
        library.set(id, { file, traits: undefined, photo: { id, width: THUMBNAIL_SIZE, height: THUMBNAIL_SIZE }, unreadable: false, isUntried: false, isKept: false, isAbsent: false, isNamed: false, isDecoded: false, sample: undefined, sharpness: undefined, faces: undefined });
      for (const { photoId, file } of added) unanswered.set(photoId, file);
      askForShapes();
      return added.map(({ photoId }) => photoId);
    },
    countFrom: (number) => void (everAdded = Math.max(everAdded, number)),
    restore(photos) {
      for (const { id, name, file = standInFor(name), fileSize: size = -1, fileDate: lastModified = 0, small, width, height, sample, sharpness, faces, isUnreadable = false, isAbsent = false } of photos) {
        const isKnown = width !== undefined && height !== undefined;
        const photo = isKnown ? { id, width, height } : { id, width: THUMBNAIL_SIZE, height: THUMBNAIL_SIZE };
        if (small) broughtBack.add(id);
        library.set(id, { file, traits: isStandIn(file) || (!isKnown && size >= 0) ? { name, size, lastModified } : undefined, photo, unreadable: isUnreadable || isAbsent, isUntried: false, isKept: true, isAbsent, isNamed: isAbsent, isDecoded: isKnown, sample, sharpness, faces });
        if (!faces && !isStandIn(file) && !isUnreadable) unsearched.set(id, file);
        if (!isKnown && !isUnreadable && !isAbsent) unanswered.set(id, file);
      }
      askForShapes();
    },
    async marksOfTwins(files, photoIds) {
      const marks = new Map<File, string>();
      const wanted = twinsOf(files, photoIds).flatMap(({ ids, twins }) => [...ids.filter((id) => !isIncomplete(id)).map((id) => library.get(id)!.file), ...twins]);
      const { readable } = await readableOnes(wanted, { hurries: true }); // A silent one would hold up everything that was chosen.
      await Promise.all([...readable].map((file) => markOf(file).then((mark) => marks.set(file, mark), () => undefined)));
      return marks;
    },
    complete(files, photoIds, marks) {
      if (!photoIds.some(isIncomplete)) return { completedIds: [], others: files };
      const waiting = new Map<string, string[]>();
      const names = new Set(photoIds.map((id) => library.get(id)!.file.name));
      for (const id of photoIds) {
        const key = likenessOf(traitsOf(id));
        waiting.set(key, [...(waiting.get(key) ?? []), id]);
      }
      const idOf = new Map<File, string>();
      const match = (file: File, id: string | undefined) => void (id !== undefined && idOf.set(file, id));
      // The browser reads the size and date from the disk, which adds up with 1,000 files.
      const known = files.filter((file) => names.has(file.name));
      const isTwin = new Set<File>();
      for (const { ids, twins } of twinsOf(files, photoIds)) {
        waiting.delete(likenessOf(twins[0]!));
        for (const file of twins) isTwin.add(file);
        const ofWhole = new Map(ids.filter((id) => !isIncomplete(id)).map((id) => [marks.get(library.get(id)!.file), id]));
        const incompleteIds = ids.filter(isIncomplete);
        const unknown = twins.filter((file) => !ofWhole.has(marks.get(file)));
        const canTell = !ofWhole.has(undefined) && twins.every((file) => marks.has(file));
        if (!canTell) continue;
        for (const file of twins) match(file, ofWhole.get(marks.get(file)));
        if (incompleteIds.length === 1 && new Set(unknown.map((file) => marks.get(file))).size === 1) match(unknown[0]!, incompleteIds[0]);
      }
      const named = known.filter((file) => !isTwin.has(file));
      for (const file of named) match(file, waiting.get(likenessOf(file))?.shift());
      const unmatched = () => named.filter((file) => !idOf.has(file));
      const left = [...waiting.values()].flat().map((id) => [id, traitsOf(id)] as const);
      for (const [file, id] of pairedBySecond(unmatched().map((file) => [file, file] as const), left)) {
        match(file, id);
        const same = waiting.get(likenessOf(traitsOf(id)))!;
        same.splice(same.indexOf(id), 1);
      }
      for (const file of unmatched()) match(file, waiting.get(likenessOf(undated(file)))?.shift());
      const completedIds: string[] = [];
      const others = files.filter((file) => {
        const id = idOf.get(file);
        if (id === undefined) return true;
        const entry = library.get(id)!;
        if (isIncomplete(id)) {
          entry.file = file;
          entry.traits = undefined;
          entry.unreadable = entry.isAbsent = entry.isNamed = false;
          heldUp.delete(id);
          if (silent.has(id)) noLongerSilent(id);
          listed = new WeakMap();
          if (!entry.faces) unsearched.set(id, file);
          completedIds.push(id);
        }
        return false;
      });
      return { completedIds, others: completedIds.length > 0 ? others : files };
    },
    takeThumbnail(photoId, bitmap) {
      broughtBack.delete(photoId);
      const entry = library.get(photoId);
      if (entry && bitmap) return receive({ photoId, bitmap, ...entry.photo });
      bitmap?.close();
      if (entry && bringingBack.has(photoId)) toDecodeAgain.add(photoId);
      else if (!entry || !loading.has(photoId)) return;
      decode(loading);
    },
    show(photoIds, nextBackgroundPhotoId) {
      shown = new Set(photoIds);
      backgroundPhotoId = nextBackgroundPhotoId;
      for (const id of withoutRoom) if (!shown.has(id)) withoutRoom.delete(id);
      for (const id of loading) if (!shown.has(id)) loading.delete(id);
      importIds = importIds.filter((id) => shown.has(id));
      const missing = photoIds.filter((id) => !withThumbnail.has(id) && !bringingBack.has(id) && !withoutRoom.has(id) && !library.get(id)!.unreadable);
      const isNew = missing.filter((id) => !loading.has(id));
      // These failed in an import that was undone before it could name them, so this one does.
      const inImport = new Set(importIds);
      importIds.push(...photoIds.filter((id) => library.get(id)!.unreadable && !library.get(id)!.isNamed && !silent.has(id) && !inImport.has(id)));
      if (inImport.size === 0 && isNew.length > 0) performance.mark("import-started");
      for (const id of isNew) {
        loading.add(id);
        importIds.push(id);
      }
      decode(missing);

      const spare = spares();
      const unneeded = spare.slice(0, withoutRoom.size > 0 ? spare.length : Math.max(0, spare.length - MOST_SPARE_THUMBNAILS));
      for (const id of unneeded) freeThumbnail(id);
      useFreedRoom(unneeded.length);
    },
    keepOnly(photoIds) {
      let freed = 0;
      for (const id of library.keys()) {
        if (photoIds.has(id)) continue;
        if (withThumbnail.has(id)) freed++;
        freeThumbnail(id);
        for (const waiting of [bringingBack, toDecodeAgain, withoutRoom]) waiting.delete(id);
        library.delete(id);
        silent.delete(id);
        heldUp.delete(id);
        unanswered.delete(id);
        unsearched.delete(id);
      }
      useFreedRoom(freed);
    },
    photosOf(photoIds) {
      if (!listed.has(photoIds)) listed.set(photoIds, photoIds.map((id) => library.get(id)!).filter((entry) => !entry.unreadable).map((entry) => entry.photo));
      return listed.get(photoIds)!;
    },
    has: (photoId) => library.has(photoId),
    get silentIds() {
      return silent.size === 0 ? [] : [...shown].filter((id) => silent.has(id));
    },
    isAbsent: (photoId) => library.get(photoId)!.isAbsent || (silent.has(photoId) && !library.get(photoId)!.sample),
    fileOf: (photoId) => library.get(photoId)!.file,
    pictureOf(photoId) {
      const entry = library.get(photoId);
      return entry?.sample && { sample: entry.sample, width: entry.photo.width, height: entry.photo.height, ...(entry.sharpness !== undefined && { sharpness: entry.sharpness }) };
    },
    traitsOf,
    hasThumbnail: (photoId) => withThumbnail.has(photoId) || withoutRoom.has(photoId),
    bringBackThumbnails() {
      const lost = new Set([...withThumbnail, ...withoutRoom, ...bringingBack]);
      bringBack([...[...shown].filter((id) => lost.has(id)), ...[...lost].filter((id) => !shown.has(id))]);
    },
    askAgain() {
      const owed = [...broughtBack, ...[...bringingBack].filter((id) => !toDecodeAgain.has(id))];
      if (owed.length > 0) askForThumbnails(owed);
    },
    get isBringingBack() {
      return bringingBack.size > 0;
    },
    get withoutRoomCount() {
      return withoutRoom.size;
    },
    findFacesIn(photoId, picture) {
      console.log("NOTE", Math.round(performance.now()), "findFacesIn", library.get(photoId)?.file.name, hasFaces(photoId));
      if (!library.has(photoId) || hasFaces(photoId)) return;
      unsearched.set(photoId, picture);
      findFaces();
    },
    knowFaces(photoId, faces) {
      const entry = library.get(photoId);
      if (!entry || hasFaces(photoId)) return undefined;
      unsearched.delete(photoId);
      const isAwaited = first?.photoId === photoId;
      if (loading.has(photoId) || faces.length === 0 || isAwaited) {
        entry.faces = faces;
        if (isAwaited) {
          first!.noteSearched();
          first = undefined;
        }
        return "now";
      }
      foundFaces.push({ photoId, faces });
      if (!isFindingFaces && unsearched.size === 0) onSearched();
      return "later";
    },
    matchPhotos: (request) => new Promise((resolve) => {
      noteMatches = (matches) => {
        noteMatches = undefined;
        resolve(matches);
      };
      startedFaceWorker().postMessage(request);
    }),
    goOnFindingFaces: findFaces,
    findFacesSooner(photoIds) {
      const sooner = photoIds.flatMap((id) => (unsearched.has(id) ? [[id, unsearched.get(id)!] as const] : []));
      const others = [...unsearched].filter(([id]) => !photoIds.includes(id));
      unsearched.clear();
      for (const [id, picture] of [...sooner, ...others]) unsearched.set(id, picture);
      findFaces();
    },
    foundFacesOf(photoId) {
      const faces = library.get(photoId)?.faces ?? foundFaces.find((found) => found.photoId === photoId)?.faces;
      return faces ?? (unsearched.has(photoId) || searchedNow === photoId ? "to come" : undefined);
    },
    findFacesFirst(photoId) {
      const entry = library.get(photoId);
      if (!entry || entry.faces || entry.unreadable || isStandIn(entry.file) || failedToSearch.has(photoId)) return undefined;
      const found = foundFaces.find((one) => one.photoId === photoId);
      if (found) {
        entry.faces = found.faces;
        return undefined;
      }
      return new Promise((noteSearched) => {
        first = { photoId, noteSearched };
        findFaces();
      });
    },
    facesOf: (photoId) => library.get(photoId)?.faces,
    takeFaces() {
      const taken = foundFaces;
      foundFaces = [];
      for (const { photoId, faces } of taken) {
        const entry = library.get(photoId);
        if (entry) entry.faces = faces;
      }
      return taken.map(({ photoId }) => photoId);
    },
    get progress() {
      return { done: importIds.length - loading.size, total: importIds.length };
    },
    get isImporting() {
      return loading.size > 0;
    },
    get hasArrivals() {
      return arrivals.length > 0;
    },
    takeArrivals(isComingBack) {
      const budget = bringingBack.size > 0 && !isInUse() ? BRINGING_BACK_BUDGET_MS : isComingBack ? COMING_BACK_BUDGET_MS : UPLOAD_BUDGET_MS;
      const started = performance.now();
      let taken = 0;
      if (arrivals.length > 0) listed = new WeakMap();
      while (taken < arrivals.length && (taken === 0 || performance.now() - started < budget)) {
        const result = arrivals[taken++]!;
        const entry = library.get(result.photoId);
        if (entry && bringingBack.delete(result.photoId)) {
          // A file that can't be read any more could be read before, and its very small copy is still here.
          const bitmap = result.bitmap ?? (entry.sample && bitmapOf(entry.sample));
          if (bitmap) giveThumbnail(result.photoId, bitmap, entry.photo);
          bitmap?.close();
          continue;
        }
        // Removed while it was being decoded. If undo brings it back, it is decoded again.
        if (!entry || !loading.delete(result.photoId)) {
          result.bitmap?.close();
          continue;
        }
        if (result.bitmap === null) {
          entry.unreadable = true;
          if (silent.has(result.photoId)) unsearched.delete(result.photoId); // Its original would hold up the others.
          entry.isUntried = result.isUntried === true;
          continue;
        }
        if (withThumbnail.size === 0) performance.mark("first-thumbnail");
        const { width, height } = result;
        entry.sample = result.sample ?? entry.sample;
        entry.sharpness = result.sharpness ?? entry.sharpness;
        giveThumbnail(result.photoId, result.bitmap, { width, height });
        result.bitmap.close();
        entry.photo = { id: result.photoId, width, height };
        entry.isDecoded = true;
      }
      arrivals.splice(0, taken);
      findFaces();
      // Taking the last loading photos out of the collage completes an import too.
      if (importIds.length === 0 || loading.size > 0) return undefined;
      performance.mark("import-finished");
      const failedIds = importIds.filter((id) => library.get(id)!.unreadable && !silent.has(id));
      const silentIds = importIds.filter((id) => silent.has(id));
      const openedIds = importIds.filter((id) => !library.get(id)!.unreadable && !library.get(id)!.isKept);
      importIds = [];
      const keptIds = failedIds.filter((id) => library.get(id)!.isKept);
      for (const id of keptIds) library.get(id)!.isNamed = true;
      const newIds = failedIds.filter((id) => !library.get(id)!.isKept);
      const isUntried = (id: string) => library.get(id)!.isUntried;
      return { openedIds, unreadableIds: newIds.filter((id) => !isUntried(id)), untriedIds: newIds.filter(isUntried), keptIds, silentIds };
    },
  };
}
