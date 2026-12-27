import { areaForPhotos, cellColors, cellTint, coverCrop, FLOATS_PER_TINT, isSame, maxUndoSteps, photomosaicGrid, placePhotomosaic } from "@quilto/engine";
import type { CanvasSize, FaceBox, Photo, PhotoCrop, PhotomosaicGrid, PhotomosaicLayout, Rgb, Thumbnail, TilePlacements } from "@quilto/engine";
import { collageFrom, photomosaicIn, turnedSize } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { AlikePhotos } from "./alike-photos.ts";
import { whenReadable } from "./kept-originals.ts";
import { noteFailures } from "./new-version.ts";
import { photomosaicWorker } from "./parts.ts";
import type { PhotomosaicAnswer, PhotomosaicRequest, ShownPart } from "./photomosaic-worker.ts";
import { loadedFileCount } from "./text-fonts.ts";

/** What is kept of one, so that the same photos stay in the same cells. `cells` has the place in the collage's `photoIds` of the photo in each cell, or -1 where it is gone. */
export interface KeptCells extends PhotomosaicGrid {
  readonly cells: readonly number[];
  /** See `Mosaic`. */
  readonly shown?: ShownPart;
}

/** Which photo is in each cell. The order of the photos doesn't count, and adding or removing a few leaves the others where they are. That takes a moment, in a worker, so until it is known the last mosaic has to do. */
export interface Photomosaics {
  /** Whether the mosaic of these photos is ready. If not, it is made, and `onMade` runs then. Only the latest one asked for is. */
  make(photos: readonly Photo[], choices: CollageChoices): boolean;
  /** The last one failed because a file of Quilto couldn't be loaded. */
  readonly missesPart: boolean;
  /** Whether the worker failed. Then its photos have no colors of the picture. For one that `make` called ready. */
  hasFailed(photos: readonly Photo[], choices: CollageChoices): boolean;
  /** The mosaic, or until it is made one that looks like the last one. Undefined when there was none. */
  place(photos: readonly Photo[], choices: CollageChoices): TilePlacements | undefined;
  /** The cell of a locked photo. Undefined when it was locked elsewhere, or two were in one cell on another canvas. */
  lockedCell(photos: readonly Photo[], choices: CollageChoices, photoId: string): number | undefined;
  /** What `known` is in the photomosaic of these choices when the person chooses it now: that of the one made last if it knew as much, or else another number, so another is made. */
  knownFor(photos: readonly Photo[], choices: CollageChoices): number;
  open(choices: CollageChoices, kept: KeptCells): void;
  toKeep(photos: readonly Photo[], choices: CollageChoices): KeptCells | undefined;
  /** Goes up with each one that is made. */
  readonly madeCount: number;
}

/** What it needs to know about the photos in the collage. */
export interface MosaicPhotos {
  fileOf(photoId: string): File;
  pictureOf(photoId: string): { readonly sample: Thumbnail } | undefined;
  facesOf(photoId: string): readonly FaceBox[] | undefined;
  findFacesFirst(photoId: string): Promise<void> | undefined;
}

interface Mosaic extends PhotomosaicGrid {
  /** All that decides which photo goes where. Locks are apart, because locking a photo where it is changes nothing. */
  readonly madeFor: string;
  /** From `pictureOf`. With `known`, the part of it that has to be the same for mending one instead of making another. */
  readonly picture: string;
  /** As in the layout. */
  readonly known: number;
  /** How much was known when it was matched, in the same number as `known`, or `FAILED`. */
  readonly knew: number;
  /** The part of the formed photo that it shows. Missing in one that an older Quilto kept. */
  readonly shown?: ShownPart | undefined;
  readonly locks: string;
  /** Sorted. */
  readonly photoIds: readonly string[];
  /** The place in `photoIds` of the photo in each. */
  readonly cells: Int32Array;
  /** It couldn't be made, and the photos are in their order. */
  readonly isInOrder?: boolean;
  /** Missing when it couldn't be made. */
  readonly colors?: Pick<PhotomosaicAnswer, "photoColors" | "cellColors">;
}

/** Less than anything known, so choosing the photo again makes another. */
const FAILED = -1;
/** Undo and redo bring them back at once. Each takes under 100 KB. Of earlier ones only the photos in their cells are kept, about 10 KB, and their colors are found again. */
const MOST_WITH_COLORS = 20;
/** If more of the photos are new or gone than this part, all are matched anew. */
const MOST_MENDED = 0.25;
/** For the faces in the formed photo, in milliseconds. The first search has to be loaded, and once photos are there, they don't move for a face. */
const LONGEST_WAIT = 10_000;
/** After it took longer once. */
const NEXT_WAITS = 2000;
/** The area's shape counts in steps of so much, so that its margin can follow a slider. The picture is stretched by half of it at most. */
const SHAPE_STEP = Math.log(1.03);
/** The hair and the chin make a face too. As a part of its width and height, on each side. */
const AROUND_FACE = 0.3;

/** A photo that loses more of itself to the shape of the collage is hard to recognize. */
const MUCH_CUT = 1 / 3;
/** Turning the collage has to show at least so much more of it. */
const MUCH_MORE = 0.1;

/** The part of the formed photo that is cut off, when turning the collage would show clearly more of it. Undefined when little is cut off, or turning doesn't help. */
export function cutByShape({ width, height }: Pick<Photo, "width" | "height">, crop: PhotoCrop | undefined, choices: CollageChoices, photoCount: number): number | undefined {
  const cutIn = (size: CollageChoices["size"]) => {
    const area = areaForPhotos(collageFrom({ ...choices, size }, photoCount));
    const [, , shownWidth, shownHeight] = coverCrop(width, height, area.width, area.height, crop, "rectangle");
    return 1 - (shownWidth * shownHeight) / (width * height);
  };
  const cut = cutIn(choices.size);
  return cut > MUCH_CUT && cutIn(turnedSize(choices.size)) <= cut - MUCH_MORE ? cut : undefined;
}

/** Of a face, on each side, so that the hair is there as well. */
const FACE_ROOM = 0.25;

/** Whether the largest face in the photo is there from the hair to the chin when it is formed. Not without a face. */
export function showsFaceWhole({ width, height }: Pick<Photo, "width" | "height">, faces: readonly FaceBox[] | undefined, crop: PhotoCrop | undefined, choices: CollageChoices, photoCount: number): boolean {
  if (!faces?.length) return false;
  const face = faces.reduce((largest, face) => (face.width * face.height > largest.width * largest.height ? face : largest));
  const area = areaForPhotos(collageFrom(choices, photoCount));
  const [left, top, shownWidth, shownHeight] = coverCrop(width, height, area.width, area.height, crop, "rectangle");
  const isIn = (at: number, length: number, from: number, shown: number, whole: number) => Math.max(0, at - length * FACE_ROOM) * whole >= from - 1 && Math.min(1, at + length * (1 + FACE_ROOM)) * whole <= from + shown + 1;
  return isIn(face.x, face.width, left, shownWidth, width) && isIn(face.y, face.height, top, shownHeight, height);
}

/** `cropOf` gives which part of the formed photo shows. The small ones all count with their usual part, so finding a face or cropping one doesn't move the others. `alikeTo` counts as far as it is known when a mosaic is made: knowing more later moves nothing. Neither does a face that is found later, until the person chooses the photo again. */
export function createPhotomosaics(photosOf: MosaicPhotos, cropOf: (photoId: string) => PhotoCrop | undefined, alikeTo: AlikePhotos["to"], onMade: () => void): Photomosaics {
  /** The latest is the last one. */
  let made: Mosaic[] = [];
  /** Those before, without their colors. */
  let earlier: Mosaic[] = [];
  let opened: { readonly choices: CollageChoices; readonly kept: KeptCells } | undefined;
  let madeCount = 0;
  let worker: Worker | undefined;
  /** Of the samples that the worker has. */
  let sentIds: ReadonlySet<string> = new Set();
  let underway: Mosaic | undefined;
  let next: { readonly photos: readonly Photo[]; readonly choices: CollageChoices } | undefined;

  /** Asked for by every locked photo in every frame. */
  let lastPlan: { readonly photos: readonly Photo[]; readonly choices: CollageChoices; readonly fileCount: number; readonly plan: Plan } | undefined;
  function planFor(photos: readonly Photo[], choices: CollageChoices): Plan {
    const fileCount = loadedFileCount(); // The title can need other room then.
    if (lastPlan && lastPlan.fileCount === fileCount && lastPlan.photos === photos && lastPlan.choices === choices && isSame(cropOf(lastPlan.plan.formedId), lastPlan.plan.crop)) return lastPlan.plan;
    lastPlan = { photos, choices, fileCount, plan: makePlan(photos, choices) };
    return lastPlan.plan;
  }

  function makePlan(photos: readonly Photo[], choices: CollageChoices) {
    const layout = photomosaicIn(choices)!;
    const collage = collageFrom(choices, photos.length);
    const area = areaForPhotos(collage);
    const shape = Math.exp(Math.round(Math.log(area.width / area.height || 1) / SHAPE_STEP) * SHAPE_STEP);
    const shaped: CanvasSize = { width: 1000 * shape, height: 1000 };
    const grid = photomosaicGrid(photos.length, shaped);
    const sorted = photos.map(({ id }) => id).sort();
    // One list for all mosaics of the same photos.
    const photoIds: readonly string[] = [lastPlan?.plan, ...made].find((known) => known && isSame(known.photoIds, sorted))?.photoIds ?? sorted;
    const formedId = formedPhotoId(photoIds, layout)!;
    const crop = cropOf(formedId);
    const { width, height } = photos.find(({ id }) => id === formedId)!;
    const [picture, known] = [pictureOf(photoIds, choices, grid), layout.known ?? 0];
    const wanted: ShownPart = coverCrop(width, height, shaped.width, shaped.height, crop, "rectangle").map((length) => Math.round(length * 100) / 100) as [number, number, number, number];
    const former = formerOf({ picture, known, photoIds });
    // With another part, the photos would form the wrong one, or have to jump.
    const shown = former?.shown ?? wanted;
    const lockedCells = lockedCellsIn(photoIds, choices, layout, grid);
    return { layout, collage, area, shaped, grid, formedId, crop, photoIds, lockedCells, picture, known, former, shown, madeFor: JSON.stringify([picture, known, shown, shaped]), locks: JSON.stringify([...lockedCells]) };
  }
  type Plan = ReturnType<typeof makePlan>;

  function remember(mosaic: Mosaic): void {
    if (mosaic === made.at(-1)) return;
    const isOther = (one: Mosaic) => !isFor(one, mosaic) || one.locks !== mosaic.locks;
    made = [...made.filter(isOther), mosaic];
    earlier = earlier.filter(isOther);
    const { colors, ...first } = made[0]!;
    if (made.length <= MOST_WITH_COLORS) return;
    made = made.slice(1);
    if (colors) earlier = [...earlier, first].slice(-maxUndoSteps);
  }

  function find(plan: Plan): Mosaic | undefined {
    const { locks, lockedCells } = plan;
    const same = made.filter((mosaic) => isFor(mosaic, plan));
    const exact = same.find((mosaic) => mosaic.locks === locks);
    if (exact) {
      remember(exact); // As the last one.
      return exact;
    }
    const last = same.at(-1);
    if (!last || last !== made.at(-1) || [...lockedCells].some(([photo, cell]) => last.cells[cell] !== photo)) return undefined;
    const locked = { ...last, locks };
    remember(locked);
    return locked;
  }

  /** The last one of the same picture with these photos, or else with most of them. Not only the very last: Undo leads to an earlier one. */
  function formerOf({ picture, known, photoIds }: Pick<Mosaic, "picture" | "known" | "photoIds">): Mosaic | undefined {
    const all = [openedMosaic(photoIds), ...earlier, ...made.filter(({ colors }) => colors)].filter((one) => one?.picture === picture && one.known === known) as Mosaic[];
    return all.findLast((one) => isSame(one.photoIds, photoIds)) ?? all.findLast((one) => hasMostOf(one, photoIds));
  }

  /** The kept one. At first, a title without its font can need another grid than this one has. */
  const openedMosaic = (photoIds: readonly string[]) => opened && mosaicOf(opened.choices, opened.kept, photoIds);

  function keptFor({ picture, known, photoIds }: Plan): Mosaic | undefined {
    const kept = openedMosaic(photoIds);
    return kept?.picture === picture && kept.known === known ? kept : undefined;
  }

  /** How much is known about these photos now. */
  const knownNow = (photoIds: readonly string[], formedId: string) =>
    photoIds.reduce((sum, id) => sum + (alikeTo(id)?.size ?? 0), photosOf.facesOf(formedId)?.length ? 1 : 0);

  /** Where the photos of now were in the former one. */
  function cellsBefore({ former, photoIds }: Plan): Int32Array | undefined {
    if (!former || former.photoIds === photoIds) return former?.cells;
    const places = new Map(photoIds.map((id, i) => [id, i]));
    return former.cells.map((photo) => places.get(former.photoIds[photo]!) ?? -1);
  }

  /** The formed photo whose faces are awaited. */
  let waitingFor: string | undefined;
  const waitedInVain = new Set<string>();
  let isSlow = false;
  /** Most faces are found long after the import. Those in the formed photo should be there before, because they decide which part of it shows. */
  function isWaitingForFaces(formedId: string): boolean {
    if (waitingFor === formedId) return true;
    waitingFor = undefined;
    const searched = waitedInVain.has(formedId) ? undefined : photosOf.findFacesFirst(formedId);
    if (!searched) return false;
    waitingFor = formedId;
    const goOn = () => {
      if (waitingFor !== formedId) return;
      waitingFor = undefined;
      start();
    };
    const timer = setTimeout(() => {
      waitedInVain.add(formedId);
      isSlow = true;
      goOn();
    }, isSlow ? NEXT_WAITS : LONGEST_WAIT);
    void searched.then(() => {
      clearTimeout(timer);
      isSlow = false;
      goOn();
    });
    return true;
  }

  let isLoading = false;
  /** Known for the next one, which can't be made then. */
  let isPartMissing = false;
  let missesPart = false;
  function loadWorker(): void {
    if (isLoading) return;
    isLoading = true;
    void photomosaicWorker.load().catch(() => void (isPartMissing = true)).then(() => {
      isLoading = false;
      start();
      isPartMissing = false; // Nobody may want one any more.
    });
  }

  function start(): void {
    if (underway || !next) return;
    const { photos, choices } = next;
    const { formedId: waitsFor, former: isThere } = planFor(photos, choices);
    if (!choices.crops[waitsFor] && !isThere && isWaitingForFaces(waitsFor)) return;
    if (!worker && !photomosaicWorker.url && !isPartMissing) return loadWorker();
    next = undefined;
    const plan = planFor(photos, choices);
    const { photoIds, formedId, former, grid, shaped, lockedCells, madeFor, picture, known, shown, locks, layout } = plan;
    const places = new Map(photoIds.map((id, i) => [id, i]));
    const alike = photoIds.map((id) => {
      const others = alikeTo(id);
      return others && new Set([...others].flatMap((other) => places.get(other) ?? []));
    });
    const formed = photos.find(({ id }) => id === formedId)!;
    const same = earlier.find((mosaic) => isFor(mosaic, plan) && mosaic.locks === locks);
    const request: PhotomosaicRequest = {
      photoIds, grid, area: shaped, lockedCells, seed: layout.seed, alike, clearCells: cellsOfFaces(photosOf.facesOf(formedId) ?? [], formed, plan), before: same?.cells ?? cellsBefore(plan), formed: { photoId: formedId, file: photosOf.fileOf(formedId), size: { width: formed.width, height: formed.height }, shown },
      newSamples: new Map(photoIds.flatMap((id) => {
        const sample = sentIds.has(id) ? undefined : photosOf.pictureOf(id)?.sample;
        return sample ? [[id, sample] as const] : [];
      })),
    };
    sentIds = new Set(photoIds.filter((id) => sentIds.has(id) || request.newSamples.has(id)));
    underway = {
      madeFor, picture, known, shown, locks, photoIds, ...grid,
      knew: (same ?? former)?.knew ?? knownNow(photoIds, formedId), cells: same?.cells ?? new Int32Array(),
    };
    missesPart = isPartMissing;
    if (isPartMissing) {
      isPartMissing = false;
      sentIds = new Set();
      finish({});
      return;
    }
    const asked = worker ??= startWorker(photomosaicWorker.url!);
    whenReadable(request.formed.file, (file) => asked.postMessage({ ...request, formed: { ...request.formed, file } } satisfies PhotomosaicRequest));
  }

  /** Without an answer it failed. */
  function finish({ cells, ...colors }: Partial<PhotomosaicAnswer>): void {
    const { photoIds, columns, rows, cells: before } = underway!;
    // A face was found just now. Nobody has seen this one yet, so the one with the face can take its place.
    const after = next && planFor(next.photos, next.choices);
    if (after && after.picture === underway!.picture && after.known === underway!.known && !after.former && knownNow(after.photoIds, after.formedId) > underway!.knew) {
      underway = undefined;
      return start();
    }
    // Without an answer the photos are in their order, which is no mosaic but can still be used and saved.
    lastPlan = undefined; // It didn't know of this one.
    remember({ ...underway!, ...(!cells && { knew: FAILED, isInOrder: before.length === 0 }), cells: before.length > 0 ? before : cells ?? inOrder(photoIds.length, { columns, rows }), ...(cells && { colors: colors as PhotomosaicAnswer }) });
    underway = undefined;
    madeCount++;
    start();
    onMade();
  }

  function startWorker(url: string): Worker {
    const started = noteFailures(new Worker(url, { type: "module", name: "photomosaic-worker" }));
    started.onmessage = ({ data }: MessageEvent<PhotomosaicAnswer | null>) => finish(data ?? {});
    started.onerror = (event) => {
      console.warn("The photomosaic can’t be made:", event.message);
      started.terminate();
      worker = undefined;
      sentIds = new Set();
      if (underway) finish({});
    };
    return started;
  }

  function lastOne(photoIds: readonly string[]): Mosaic | undefined {
    const last = made.at(-1);
    if (last || !opened) return last;
    return opened.choices.photoIds.some((id) => photoIds.includes(id)) ? openedMosaic(photoIds) : undefined;
  }

  return {
    make(photos, choices) {
      const plan = planFor(photos, choices);
      if (find(plan)) {
        next = undefined;
        return true;
      }
      const isUnderway = underway !== undefined && isFor(underway, plan) && underway.locks === plan.locks;
      next = isUnderway ? undefined : { photos, choices };
      start();
      return false;
    },
    get missesPart() {
      return missesPart;
    },
    hasFailed: (photos, choices) => find(planFor(photos, choices))?.colors === undefined,
    place(photos, choices) {
      const plan = planFor(photos, choices);
      const { area, grid, layout, collage } = plan;
      const mosaic = find(plan) ?? lastOne(plan.photoIds);
      if (!mosaic) return undefined;
      const cells = cellsLike(mosaic, plan.photoIds, grid);
      const tiles = placePhotomosaic(mosaic.photoIds.concat(plan.photoIds), cells.photos, grid, area, collage.gap);
      return mosaic.colors ? { ...tiles, tints: tintsFor(mosaic.colors, cells.photos, cells.from, layout.likeness) } : tiles;
    },
    lockedCell(photos, choices, photoId) {
      const plan = planFor(photos, choices);
      const photo = plan.photoIds.indexOf(photoId);
      const cell = plan.lockedCells.get(photo);
      return cell !== undefined && find(plan)?.cells[cell] === photo ? cell : undefined;
    },
    knownFor(photos, choices) {
      const { photoIds, picture, formedId } = makePlan(photos, choices);
      const now = knownNow(photoIds, formedId);
      const mosaics = [openedMosaic(photoIds), ...earlier, ...made];
      const same = mosaics.filter((one) => one?.picture === picture) as Mosaic[];
      let another = now;
      while (same.some(({ known, knew }) => known === another && knew < now)) another++;
      return same.findLast(({ knew }) => knew >= now)?.known ?? another;
    },
    open: (choices, kept) => (opened = { choices, kept }),
    toKeep(photos, choices) {
      const plan = planFor(photos, choices);
      const found = find(plan);
      const mosaic = found?.isInOrder ? keptFor(plan) : found ?? keptFor(plan); // The next visit tries again.
      if (!mosaic || !isSame(mosaic.photoIds, plan.photoIds)) return undefined;
      const places = new Map(choices.photoIds.map((id, i) => [id, i]));
      return { ...plan.grid, cells: Array.from(mosaic.cells, (photo) => places.get(mosaic.photoIds[photo]!) ?? -1), ...(mosaic.shown && { shown: mosaic.shown }) };
    },
    get madeCount() {
      return madeCount;
    },
  };
}

const isFor = (one: Pick<Mosaic, "madeFor" | "photoIds">, other: Pick<Mosaic, "madeFor" | "photoIds">) =>
  one.madeFor === other.madeFor && (one.photoIds === other.photoIds || isSame(one.photoIds, other.photoIds));

/** If more of the photos are new or gone, all are matched anew. */
function hasMostOf(former: Mosaic, photoIds: readonly string[]): boolean {
  if (former.photoIds === photoIds) return true;
  const now = new Set(photoIds);
  const staying = former.photoIds.filter((id) => now.has(id)).length;
  return former.photoIds.length + photoIds.length - 2 * staying <= Math.max(1, photoIds.length * MOST_MENDED);
}

function cellsOfFaces(faces: readonly FaceBox[], photo: Photo, { shown, grid: { columns, rows } }: { readonly shown: readonly number[]; readonly grid: PhotomosaicGrid }): Set<number> {
  const [left, top, width, height] = shown as [number, number, number, number];
  const cells = new Set<number>();
  for (let cell = 0; cell < columns * rows; cell++) {
    const x = (left + (((cell % columns) + 0.5) / columns) * width) / photo.width;
    const y = (top + ((Math.floor(cell / columns) + 0.5) / rows) * height) / photo.height;
    const isIn = (at: number, start: number, length: number) => at > start - length * AROUND_FACE && at < start + length * (1 + AROUND_FACE);
    if (faces.some((face) => isIn(x, face.x, face.width) && isIn(y, face.y, face.height))) cells.add(cell);
  }
  return cells;
}

/** From an earlier visit. `photoIds` are the photos of now. */
function mosaicOf(choices: CollageChoices, { cells, shown, ...grid }: KeptCells, photoIds: readonly string[]): Mosaic {
  const sorted = [...choices.photoIds].sort();
  const places = new Map(sorted.map((id, i) => [id, i]));
  const known = photomosaicIn(choices)!.known ?? 0;
  return {
    madeFor: "", locks: "", picture: pictureOf(photoIds, choices, grid), known, knew: known, photoIds: sorted, ...grid, shown,
    cells: Int32Array.from(cells, (photo) => places.get(choices.photoIds[photo]!) ?? -1),
  };
}

function pictureOf(photoIds: readonly string[], choices: CollageChoices, { columns, rows }: PhotomosaicGrid): string {
  const layout = photomosaicIn(choices)!;
  const formedId = formedPhotoId(photoIds, layout)!;
  return JSON.stringify([formedId, choices.crops[formedId], layout.seed, columns, rows]);
}

/** The photo that the others form: the chosen one, or after that is gone the one that sorts first, wherever it is in the collage. */
export function formedPhotoId(photoIds: readonly string[], { photoId }: PhotomosaicLayout): string | undefined {
  return photoIds.includes(photoId) ? photoId : [...photoIds].sort()[0];
}

const inOrder = (photoCount: number, { columns, rows }: PhotomosaicGrid) => Int32Array.from({ length: columns * rows }, (_, cell) => cell % photoCount);

function lockedCellsIn(photoIds: readonly string[], { lockedPhotoIds }: CollageChoices, { lockedAt }: PhotomosaicLayout, { columns, rows }: PhotomosaicGrid): Map<number, number> {
  const cellAt = (part: number, count: number) => Math.min(count - 1, Math.max(0, Math.floor(part * count)));
  const locked = new Map<number, number>();
  for (const id of lockedPhotoIds) {
    const [photo, at] = [photoIds.indexOf(id), lockedAt[id]];
    if (photo >= 0 && at) locked.set(photo, cellAt(at.y, rows) * columns + cellAt(at.x, columns));
  }
  return locked;
}

/**
 * The mosaic on another grid or with other photos: what was in the same part of the area. The photos of now come after the
 * mosaic's own, and take the place of those that are gone. `from` has the mosaic's cell for each.
 */
function cellsLike(mosaic: Mosaic, photoIds: readonly string[], { columns, rows }: PhotomosaicGrid): { photos: Int32Array; from: Int32Array } {
  if (mosaic.columns === columns && mosaic.rows === rows && mosaic.photoIds === photoIds) return { photos: mosaic.cells, from: Int32Array.from(mosaic.cells, (_, cell) => cell) };
  const now = new Set(photoIds);
  const isThere = mosaic.photoIds.map((id) => now.has(id));
  const from = Int32Array.from({ length: columns * rows }, (_, cell) =>
    Math.floor(((Math.floor(cell / columns) + 0.5) / rows) * mosaic.rows) * mosaic.columns + Math.floor((((cell % columns) + 0.5) / columns) * mosaic.columns));
  return { from, photos: from.map((at, cell) => (isThere[mosaic.cells[at]!] ? mosaic.cells[at]! : mosaic.photoIds.length + (cell % photoIds.length))) };
}

/** A photo that is only there for now has no color yet, and stays as it is. */
function tintsFor({ photoColors, cellColors }: NonNullable<Mosaic["colors"]>, photos: Int32Array, from: Int32Array, likeness: number): Float32Array {
  const tints = new Float32Array(photos.length * FLOATS_PER_TINT);
  const colorAt = (colors: Float32Array, at: number) => [colors[at * 3]!, colors[at * 3 + 1]!, colors[at * 3 + 2]!] as unknown as Rgb;
  photos.forEach((photo, i) => {
    const isKnown = photo * 3 < photoColors.length;
    const { multiply, screen } = isKnown ? cellTint(colorAt(photoColors, photo), colorAt(cellColors, from[i]!), likeness) : { multiply: [1, 1, 1], screen: [0, 0, 0] };
    tints.set(multiply, i * FLOATS_PER_TINT);
    tints.set(screen, i * FLOATS_PER_TINT + 3);
  });
  return tints;
}

/** Looking at more would hold up the page. */
const MOST_LOOKED_AT = 200;

/** The photo to propose: one with a large face, if possible one that `isWhole`, or else one whose middle stands out most from all four corners. */
export function photoToForm(photoIds: readonly string[], facesOf: (photoId: string) => readonly FaceBox[] | undefined, sampleOf: (photoId: string) => Thumbnail | undefined, isWhole: (photoId: string) => boolean = () => true): string | undefined {
  const faceIn = (id: string) => Math.max(0, ...(facesOf(id) ?? []).map(({ width, height }) => width * height));
  const withFace = photoIds.map((id) => ({ id, face: faceIn(id) })).filter(({ face }) => face > SMALLEST_FACE).sort((one, other) => other.face - one.face);
  if (withFace[0]) return (withFace.find(({ id }) => isWhole(id)) ?? withFace[0]).id;
  let best: { id: string | undefined; clear: number } = { id: photoIds[0], clear: 0 };
  for (const id of photoIds.slice(0, MOST_LOOKED_AT)) {
    const sample = sampleOf(id);
    const clear = sample ? clearness(sample) : 0;
    if (clear > best.clear) best = { id, clear };
  }
  return best.id;
}

/** Of the photo. Smaller ones wouldn't be recognised in a mosaic. */
const SMALLEST_FACE = 0.03;
const MIDDLE = 4;
const CORNERS = [0, 2, 6, 8];

/** How far the color of the middle is from the corner that is most like it. */
function clearness(sample: Thumbnail): number {
  const colors = cellColors(sample, [0, 0, sample.width, sample.height], { columns: 1, rows: 1 });
  return Math.min(...CORNERS.map((corner) => Math.hypot(...[0, 1, 2].map((channel) => colors[MIDDLE * 3 + channel]! - colors[corner * 3 + channel]!))));
}
