import type { FaceBox, Photo, Thumbnail } from "@quilto/engine";
import { THUMBNAIL_SIZE } from "@quilto/renderer";
import type { Renderer } from "@quilto/renderer";
import type { SwatchPicture } from "./background-worker.ts";
import type { FaceRequest, FacesOfPhoto } from "./face-worker.ts";
import type { PhotoDecoder } from "./photo-decoder.ts";
import type { DecodedPhoto } from "./photo-worker.ts";
import type { ShapeRequest, ShapeResult } from "./shape-worker.ts";

/** Main-thread time spent copying new thumbnails to the GPU in one frame, so input stays quick. */
const UPLOAD_BUDGET_MS = 4;
/** Thumbnails kept for photos that were removed, so undo brings them back at once. More are decoded again. */
const MOST_SPARE_THUMBNAILS = 1000;
/** Handing over 1,000 files at once would hold up the page for about 40 ms. */
const FILES_PER_MESSAGE = 100;
/** With many photos, faces are used in batches. Each one draws the collage again and holds up the sharper copies. */
const FACE_BATCH_MS = 1000;

export interface FinishedImport {
  readonly openedCount: number;
  /** Photos whose file could not be opened, in collage order. */
  readonly unreadableIds: readonly string[];
}

/** Every photo the person added, also while removed from the collage, until undo can no longer reach it. */
export interface PhotoLibrary {
  /** Returns the new photos' ids. An id is never used again. */
  add(files: readonly File[]): string[];
  /** Makes sure these photos have thumbnails or are getting them. Others stop loading. The photo behind the collage keeps its own. */
  show(photoIds: readonly string[], backgroundPhotoId?: string): void;
  /** Drops every photo that is not in here. */
  keepOnly(photoIds: ReadonlySet<string>): void;
  /**
   * The photos that can be shown: all but the ones that could not be opened. Until its shape is known, a photo is square.
   * It is the same list every time until something changes.
   */
  photosOf(photoIds: readonly string[]): readonly Photo[];
  fileOf(photoId: string): File;
  /** A very small copy and the original's size, once the photo is decoded. Undefined for a dropped photo too. */
  pictureOf(photoId: string): SwatchPicture | undefined;
  /** The largest first. Undefined until they are found, and when there are none. */
  facesOf(photoId: string): readonly FaceBox[] | undefined;
  /** Uses the faces that were found since the last time, so call it when photos may move in their frames. Returns whether there were any. */
  takeFaces(): boolean;
  readonly progress: { readonly done: number; readonly total: number };
  readonly isImporting: boolean;
  readonly hasArrivals: boolean;
  /** Copies decoded thumbnails to the GPU, for a few milliseconds. Returns what an import brought when it is complete. */
  takeArrivals(): FinishedImport | undefined;
}

interface LibraryPhoto {
  readonly file: File;
  photo: Photo;
  unreadable: boolean;
  /** Its size is known for certain. */
  isDecoded: boolean;
  sample: Thumbnail | undefined;
  faces: readonly FaceBox[] | undefined;
  /** Faces were looked for, or will be. */
  isSearched: boolean;
}

/** `onShapes` runs when photos on their way turn out to have another shape than the guess. */
export function createPhotoLibrary(renderer: Renderer, decoder: PhotoDecoder, onArrival: () => void, onShapes: () => void): PhotoLibrary {
  const library = new Map<string, LibraryPhoto>();
  const withThumbnail = new Set<string>();
  /** Shown photos that are still on their way. `importIds` has them and the ones that arrived with them. */
  const loading = new Set<string>();
  /** Decoded, waiting to be copied to the GPU. */
  const arrivals: DecodedPhoto[] = [];
  let importIds: string[] = [];
  /** The last answer of `photosOf`. */
  let listed: { photoIds: readonly string[]; photos: readonly Photo[] } | undefined;
  let everAdded = 0;

  /** Small copies of photos that faces are still to be looked for in. */
  const unsearched = new Map<string, Blob>();
  /** Photos with faces that `takeFaces` hasn't taken yet. */
  let foundFaces: FacesOfPhoto[] = [];
  /** Starts with the first photo. When it can't, photos are shown as if nobody was in them. */
  let faceWorker: Worker | undefined;
  let isFindingFaces = false;
  let facesTakenAt = 0;

  function receive(decoded: DecodedPhoto): void {
    arrivals.push(decoded);
    onArrival();
  }

  /** Goes on with the next photo. An import waits for nothing, so it comes first: looking for faces beside it takes half as long again. */
  function findFaces(): void {
    if (loading.size > 0 || isFindingFaces) return;
    const next = unsearched.entries().next().value;
    if (!next) return;
    const [photoId, picture] = next;
    unsearched.delete(photoId);
    if (!faceWorker) {
      faceWorker = new Worker(new URL("./face-worker.ts", import.meta.url), { type: "module" });
      faceWorker.onmessage = ({ data }: MessageEvent<FacesOfPhoto>) => {
        isFindingFaces = false;
        if (data.faces.length > 0) foundFaces.push(data);
        findFaces();
        if (foundFaces.length > 0) onArrival();
      };
    }
    isFindingFaces = true;
    faceWorker.postMessage({ photoId, picture } satisfies FaceRequest);
  }

  /** Photos whose shape is still to be read. The layout changes once, when all are. */
  const shapeless: ShapeRequest[] = [];
  let isReadingShapes = false;
  const shapeWorker = new Worker(new URL("./shape-worker.ts", import.meta.url), { type: "module" });
  shapeWorker.onmessage = ({ data }: MessageEvent<readonly ShapeResult[]>) => {
    listed = undefined;
    for (const { photoId, width, height } of data) {
      const entry = library.get(photoId);
      if (entry && !entry.isDecoded) entry.photo = { id: photoId, width, height };
    }
    if (shapeless.length > 0) readNextShapes();
    else {
      isReadingShapes = false;
      onShapes();
    }
  };

  function readNextShapes(): void {
    isReadingShapes = true;
    shapeWorker.postMessage(shapeless.splice(0, FILES_PER_MESSAGE));
  }

  function freeThumbnail(photoId: string): void {
    renderer.removeThumbnail(photoId);
    withThumbnail.delete(photoId);
  }

  return {
    add(files) {
      const added = files.map((file): ShapeRequest => ({ photoId: `photo-${everAdded++}`, file }));
      for (const { photoId: id, file } of added)
        library.set(id, { file, photo: { id, width: THUMBNAIL_SIZE, height: THUMBNAIL_SIZE }, unreadable: false, isDecoded: false, sample: undefined, faces: undefined, isSearched: false });
      shapeless.push(...added);
      if (!isReadingShapes) readNextShapes();
      return added.map(({ photoId }) => photoId);
    },
    show(photoIds, backgroundPhotoId) {
      const shown = new Set(photoIds);
      for (const id of loading) if (!shown.has(id)) loading.delete(id);
      importIds = importIds.filter((id) => shown.has(id));
      const missing = photoIds.filter((id) => !withThumbnail.has(id) && !library.get(id)!.unreadable);
      const isNew = missing.filter((id) => !loading.has(id));
      // These failed in an import that was undone before it could name them, so this one does.
      const inImport = new Set(importIds);
      importIds.push(...photoIds.filter((id) => library.get(id)!.unreadable && !inImport.has(id)));
      if (inImport.size === 0 && isNew.length > 0) performance.mark("import-started");
      for (const id of isNew) {
        loading.add(id);
        importIds.push(id);
        // Decoding a video as a photo would read all of it into memory first.
        const { type } = library.get(id)!.file;
        if (type !== "" && !type.startsWith("image/")) arrivals.push({ photoId: id, bitmap: null });
      }
      const refused = new Set(arrivals.map((result) => result.photoId));
      decoder.makeThumbnails(missing.filter((id) => !refused.has(id)).map((photoId) => ({ photoId, file: library.get(photoId)!.file })), receive);

      const spare = [...withThumbnail].filter((id) => !shown.has(id) && id !== backgroundPhotoId);
      for (const id of spare.slice(0, Math.max(0, spare.length - MOST_SPARE_THUMBNAILS))) freeThumbnail(id);
    },
    keepOnly(photoIds) {
      for (const id of library.keys()) {
        if (photoIds.has(id)) continue;
        freeThumbnail(id);
        library.delete(id);
        unsearched.delete(id);
      }
    },
    photosOf(photoIds) {
      if (listed?.photoIds !== photoIds)
        listed = { photoIds, photos: photoIds.map((id) => library.get(id)!).filter((entry) => !entry.unreadable).map((entry) => entry.photo) };
      return listed.photos;
    },
    fileOf: (photoId) => library.get(photoId)!.file,
    pictureOf(photoId) {
      const entry = library.get(photoId);
      return entry?.sample && { sample: entry.sample, width: entry.photo.width, height: entry.photo.height };
    },
    facesOf: (photoId) => library.get(photoId)?.faces,
    takeFaces() {
      if (foundFaces.length === 0 || (isFindingFaces && performance.now() - facesTakenAt < FACE_BATCH_MS)) return false;
      facesTakenAt = performance.now();
      const taken = foundFaces;
      foundFaces = [];
      for (const { photoId, faces } of taken) {
        const entry = library.get(photoId);
        if (entry) entry.faces = faces;
      }
      return true;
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
    takeArrivals() {
      const started = performance.now();
      let taken = 0;
      if (arrivals.length > 0) listed = undefined;
      while (taken < arrivals.length && (taken === 0 || performance.now() - started < UPLOAD_BUDGET_MS)) {
        const result = arrivals[taken++]!;
        const entry = library.get(result.photoId);
        // Removed while it was being decoded. If undo brings it back, it is decoded again.
        if (!entry || !loading.delete(result.photoId)) {
          result.bitmap?.close();
          continue;
        }
        if (result.bitmap === null) {
          entry.unreadable = true;
          continue;
        }
        if (withThumbnail.size === 0) performance.mark("first-thumbnail");
        const { width, height } = result;
        renderer.setThumbnail(result.photoId, result.bitmap, { width, height });
        result.bitmap.close();
        withThumbnail.add(result.photoId);
        entry.photo = { id: result.photoId, width, height };
        entry.isDecoded = true;
        entry.sample = result.sample;
        if (result.facePicture && !entry.isSearched) unsearched.set(result.photoId, result.facePicture);
        entry.isSearched = true;
      }
      arrivals.splice(0, taken);
      findFaces();
      // Taking the last loading photos out of the collage completes an import too.
      if (importIds.length === 0 || loading.size > 0) return undefined;
      performance.mark("import-finished");
      const unreadableIds = importIds.filter((id) => library.get(id)!.unreadable);
      const openedCount = importIds.length - unreadableIds.length;
      importIds = [];
      return { openedCount, unreadableIds };
    },
  };
}
