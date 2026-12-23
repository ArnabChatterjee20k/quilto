import type { Photo } from "@quilto/engine";
import { THUMBNAIL_SIZE } from "@quilto/renderer";
import type { Renderer } from "@quilto/renderer";
import type { PhotoDecoder } from "./photo-decoder.ts";
import type { DecodedPhoto } from "./photo-worker.ts";

/** Main-thread time spent copying new thumbnails to the GPU in one frame, so input stays quick. */
const UPLOAD_BUDGET_MS = 4;
/** Thumbnails kept for photos that were removed, so undo brings them back at once. More are decoded again. */
const MOST_SPARE_THUMBNAILS = 1000;

export interface FinishedImport {
  readonly openedCount: number;
  /** Names of the files that could not be opened, in collage order. */
  readonly unreadable: readonly string[];
}

/** Every photo the person added, also while removed from the collage, until undo can no longer reach it. */
export interface PhotoLibrary {
  /** Returns the new photos' ids. An id is never used again. */
  add(files: readonly File[]): string[];
  /** Makes sure these photos have thumbnails or are getting them. Others stop loading. */
  show(photoIds: readonly string[]): void;
  /** Drops every photo that is not in here. */
  keepOnly(photoIds: ReadonlySet<string>): void;
  /** The photos that can be shown: all but the ones that could not be opened. Until one is decoded its size is a guess. */
  photosOf(photoIds: readonly string[]): Photo[];
  fileOf(photoId: string): File;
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
}

export function createPhotoLibrary(renderer: Renderer, decoder: PhotoDecoder, onArrival: () => void): PhotoLibrary {
  const library = new Map<string, LibraryPhoto>();
  const withThumbnail = new Set<string>();
  /** Shown photos that are still on their way. `importIds` has them and the ones that arrived with them. */
  const loading = new Set<string>();
  /** Decoded, waiting to be copied to the GPU. */
  const arrivals: DecodedPhoto[] = [];
  let importIds: string[] = [];
  let everAdded = 0;

  function receive(decoded: DecodedPhoto): void {
    arrivals.push(decoded);
    onArrival();
  }

  function freeThumbnail(photoId: string): void {
    renderer.removeThumbnail(photoId);
    withThumbnail.delete(photoId);
  }

  return {
    add(files) {
      return files.map((file) => {
        const id = `photo-${everAdded++}`;
        library.set(id, { file, photo: { id, width: THUMBNAIL_SIZE, height: THUMBNAIL_SIZE }, unreadable: false });
        return id;
      });
    },
    show(photoIds) {
      const shown = new Set(photoIds);
      for (const id of loading) if (!shown.has(id)) loading.delete(id);
      importIds = importIds.filter((id) => shown.has(id));
      const missing = photoIds.filter((id) => !withThumbnail.has(id) && !library.get(id)!.unreadable);
      const isNew = missing.filter((id) => !loading.has(id));
      if (importIds.length === 0 && isNew.length > 0) performance.mark("import-started");
      for (const id of isNew) {
        loading.add(id);
        importIds.push(id);
        // Decoding a video as a photo would read all of it into memory first.
        const { type } = library.get(id)!.file;
        if (type !== "" && !type.startsWith("image/")) arrivals.push({ photoId: id, bitmap: null });
      }
      const refused = new Set(arrivals.map((result) => result.photoId));
      decoder.makeThumbnails(missing.filter((id) => !refused.has(id)).map((photoId) => ({ photoId, file: library.get(photoId)!.file })), receive);

      const spare = [...withThumbnail].filter((id) => !shown.has(id));
      for (const id of spare.slice(0, Math.max(0, spare.length - MOST_SPARE_THUMBNAILS))) freeThumbnail(id);
    },
    keepOnly(photoIds) {
      for (const id of library.keys()) {
        if (photoIds.has(id)) continue;
        freeThumbnail(id);
        library.delete(id);
      }
    },
    photosOf: (photoIds) => photoIds.map((id) => library.get(id)!).filter((entry) => !entry.unreadable).map((entry) => entry.photo),
    fileOf: (photoId) => library.get(photoId)!.file,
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
      }
      arrivals.splice(0, taken);
      // Taking the last loading photos out of the collage completes an import too.
      if (importIds.length === 0 || loading.size > 0) return undefined;
      performance.mark("import-finished");
      const unreadable = importIds.filter((id) => library.get(id)!.unreadable).map((id) => library.get(id)!.file.name);
      const openedCount = importIds.length - unreadable.length;
      importIds = [];
      return { openedCount, unreadable };
    },
  };
}
