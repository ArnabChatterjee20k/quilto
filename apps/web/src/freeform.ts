import { arrangedAnew, arrangementFrom, matchPhotos, moveTile, isSame, outlineOf, placeTiles, resizeTile, restackTile, setTileShape, startTileDrag, turnTile } from "@quilto/engine";
import type { Arrangement, CanvasSize, Collage, Photo, Point, SnapGuide, Tile, TileDrag, View } from "@quilto/engine";
import { collageFrom, inLookOf, insideOf, marginFor, paperUnder, titlesIn } from "./collage-choices.ts";
import type { CollageChoices, Page } from "./collage-choices.ts";
import { MOST_FIRSTS, withFirsts } from "./first-arrangements.ts";
import type { Editing } from "./editing.ts";
import { createLayoutPlaces } from "./layout-places.ts";
import type { LayoutPlaces } from "./layout-places.ts";
import { loadedFileCount } from "./text-fonts.ts";
import { directionFrom } from "./tile-frame.ts";
import type { FrameHandle } from "./tile-frame.ts";
import { withEarlyRooms } from "./title-strip.ts";

/** CSS pixels within which a photo jumps to a line. */
const SNAP_DISTANCE = 7;
const SNAP_DEGREES = 4;
/** Part of the canvas width that an arrow key moves or resizes by, or of the window's when zoomed in, which is finer. */
const KEY_STEP = 0.01;
/** On a canvas of which an arrangement would fill a smaller part than this, the photos are arranged anew. */
const FILLS = 0.78;
/** With more photos, arranging them anew takes longer than the page may be busy at once. */
const MOST_ANEW = 200;

/** The collage as it is now. */
export interface ArrangedCollage {
  readonly photos: readonly Photo[];
  /** In their places with other choices, such as those of an undo step. */
  photosOf(choices: CollageChoices): readonly Photo[];
  /** Which photos don't show everybody in them, where this arrangement has them. */
  missingIn(choices: CollageChoices, arrangement: Arrangement): readonly string[];
  readonly collage: Collage;
  readonly view: View;
  readonly windowWidth: number;
}

/** Lengths are parts of the canvas, and the angle is in clockwise degrees. */
export interface TileShape {
  readonly width: number;
  readonly height: number;
  readonly angle: number;
}

/** `x` and `y` are the photo's middle as it is shown. */
export interface TilePlace extends TileShape {
  readonly x: number;
  readonly y: number;
}

/** The layout in which the person puts each photo where they want it. Drags change `editing`, so undo has each as one step. */
export interface Freeform {
  readonly isOn: boolean;
  /** Where every photo is now, the bottom one first. Until something is changed by hand, that is where the layout has them. */
  readonly arrangement: Arrangement;
  /** `after` is `before` with a title whose font has arrived. If that needs other room, photos that nobody moved stay where they were, written down. */
  withPlacesFrom(before: CollageChoices, after: CollageChoices): CollageChoices;
  /** `after` with the photos where they were on the notebook of `before`, written down, on each page in Freeform where nobody has moved one. The layout would go by the new background. */
  withPlacesOnPaper(after: CollageChoices, before: CollageChoices): CollageChoices;
  /**
   * What was placed by hand, for a collage that gets another size. If that would leave wide empty bands, it is arranged anew, with what
   * was done by hand done again. Until something else is changed, every size goes by the first one, so coming back gives exactly what was there,
   * also in a later visit.
   */
  arrangementIn(before: CollageChoices, after: CollageChoices): Arrangement | null;
  /** The photos that aren't where the layout had them that Freeform started from. All, when nobody knows that any more. */
  readonly movedIds: ReadonlySet<string>;
  /** What this one was made from in another size, or itself. */
  firstOf(arrangement: Arrangement | null): Arrangement | null;
  /** What to write down when photos come or go, so the others stay where they are. Null if nothing was changed by hand. */
  readonly kept: Arrangement | null;
  /** The lines that the dragged photo is snapped to. */
  readonly guides: readonly SnapGuide[];
  snaps: boolean;
  /** Photos start where they are, or where the person put them the last time. */
  start(): void;
  /** Puts all photos back where the layout before Freeform has them. */
  startAgain(): void;
  placeOf(photoId: string): TilePlace | undefined;
  /** Without a handle, dragging moves the photo. */
  startDrag(photoId: string, at: Point, handle?: FrameHandle): void;
  dragTo(at: Point): void;
  drop(): void;
  /** Takes the drag back. */
  putBack(): void;
  /** For arrow keys. `direction` is one step right, left, down or up. */
  nudge(photoId: string, direction: Point, resizes: boolean): void;
  /** Whether the photo overlaps one that it could pass over or under. */
  canRestack(photoId: string, to: "front" | "back"): boolean;
  /** The arrangement with the photo over or under all others. */
  restacked(photoId: string, to: "front" | "back"): Arrangement;
  /** The arrangement with what is given of the shape. The middle stays. With `keepsShape`, width and height change together. */
  reshaped(photoId: string, shape: Partial<TileShape>, keepsShape?: boolean): Arrangement;
  /** The arrangement with two photos in each other's place, size and angle. */
  swapped(first: string, second: string): Arrangement;
}

export function createFreeform(editing: Editing, places: LayoutPlaces, now: ArrangedCollage): Freeform {
  let snaps = true;
  let guides: readonly SnapGuide[] = [];
  let drag: { tile: TileDrag; label: string; from: Point; step(to: Point): Arrangement } | undefined;

  let laidOut: { choices: CollageChoices; fileCount: number; photos: readonly Photo[]; arrangement: Arrangement } | undefined;

  function fromLayout(): Arrangement {
    const { choices } = editing;
    const { photos } = now;
    const fileCount = loadedFileCount(); // The title of an opened collage can need other room then.
    if (laidOut?.choices !== choices || laidOut.photos !== photos || laidOut.fileCount !== fileCount) laidOut = { choices, photos, fileCount, arrangement: layOut(choices, photos) };
    return laidOut.arrangement;
  }

  function layOut(choices: CollageChoices, photos: readonly Photo[], placesOfPage = places): Arrangement {
    return withEarlyRooms(() => {
      const inFreeform = { ...choices, isFreeform: true }; // It can be asked for before.
      const collage = collageFrom(inFreeform, photos.length); // `now.collage` can still be for the number drawn before.
      const { placements, angles } = placesOfPage.place(photos, inFreeform);
      const { layout, gap, margin, photoIds } = choices;
      return { ...arrangementFrom(photos, placements, collage.canvas, angles, outlineOf(collage)), startedIn: { layout, gap, margin, photoIds } };
    });
  }

  /** An arrangement that has exactly these photos, so a drag step doesn't go through all of them again. */
  let matching: { arrangement: Arrangement; photos: readonly Photo[] } | undefined;

  function handMade(): Arrangement | null {
    const { arrangement } = editing.choices;
    const { photos } = now;
    if (matching && arrangement === matching.arrangement && photos === matching.photos) return arrangement;
    if (!arrangement) return null;
    // If nothing that was placed is left, the photos start tidy again.
    const known = new Set(arrangement.tiles.map(({ photoId }) => photoId));
    return photos.some(({ id }) => known.has(id)) ? matchPhotos(arrangement, photos) : null;
  }

  const made = (anew: Arrangement, first: Arrangement): Arrangement => ({ ...anew, madeFrom: { first: withFirsts(first, MOST_FIRSTS - 1), tiles: anew.tiles } });
  function firstOf(arrangement: Arrangement | null): Arrangement | null {
    const madeFrom = arrangement?.madeFrom;
    return madeFrom && isSame(arrangement.tiles, madeFrom.tiles) ? madeFrom.first : arrangement;
  }

  /** What the layout went by when it was started. Photos that came since are the last ones. */
  function startingLayout({ startedIn }: Arrangement, { photoIds }: CollageChoices): Partial<CollageChoices> {
    if (!startedIn) return {};
    const [now, then] = [new Set(photoIds), new Set(startedIn.photoIds)];
    return { ...startedIn, photoIds: [...startedIn.photoIds.filter((id) => now.has(id)), ...photoIds.filter((id) => !then.has(id))] };
  }

  /** Of a size that an arrangement has. A frame is already outside of that. */
  const inside = (choices: CollageChoices, { width, height }: CanvasSize) => ({ ...choices, size: { width, height, unit: "px" as const }, collageFrame: null, margin: marginFor(choices) });
  const startedFrom = (first: Arrangement, choices: CollageChoices): CollageChoices => ({ ...choices, ...startingLayout(first, choices), arrangement: null });

  let moved: { arrangement: Arrangement | null; photoIds: ReadonlySet<string> } = { arrangement: null, photoIds: new Set() };
  function movedIds(): ReadonlySet<string> {
    const { choices } = editing;
    const arrangement = choices.isFreeform ? firstOf(choices.arrangement) : null;
    if (moved.arrangement === arrangement) return moved.photoIds;
    const start = arrangement?.startedIn && inside(startedFrom(arrangement, choices), arrangement);
    const before = new Map(start && layOut(start, now.photosOf(start)).tiles.map((tile) => [tile.photoId, tile]));
    const isWhereItWas = (tile: Tile) => {
      const old = before.get(tile.photoId);
      return old !== undefined && (["x", "y", "width", "height", "angle"] as const).every((part) => Math.abs(old[part] - tile[part]) < 1);
    };
    moved = { arrangement, photoIds: new Set(arrangement?.tiles.filter((tile) => !isWhereItWas(tile)).map(({ photoId }) => photoId)) };
    return moved.photoIds;
  }

  const arrangementNow = () => handMade() ?? fromLayout();

  function placeOf(photoId: string): TilePlace | undefined {
    const { canvas } = now.collage;
    const { photoIds, placements, angles } = placeTiles(arrangementNow(), canvas);
    const index = photoIds.indexOf(photoId);
    if (index < 0) return undefined;
    const [x, y, width, height] = placements.subarray(index * 4, index * 4 + 4) as unknown as [number, number, number, number];
    return {
      x: (x + width / 2) / canvas.width, y: (y + height / 2) / canvas.height,
      width: width / canvas.width, height: height / canvas.height, angle: angles[index]!,
    };
  }

  /** The canvas point stays under the pointer, also when the view changes during the drag. */
  const onCanvas = ({ x, y }: Point): Point => ({ x: (x - now.view.offsetX) / now.view.scale, y: (y - now.view.offsetY) / now.view.scale });

  function endDrag(): void {
    if (drag) editing.endDrag();
    drag = undefined;
    guides = [];
  }

  return {
    get isOn() {
      return editing.choices.isFreeform;
    },
    get arrangement() {
      return arrangementNow();
    },
    withPlacesFrom(before, after) {
      if (!before.isFreeform || before.arrangement || isSame(withEarlyRooms(() => titlesIn(before))?.room, titlesIn(after)?.room)) return after;
      return { ...after, arrangement: layOut(before, now.photosOf(before)) };
    },
    withPlacesOnPaper(after, before) {
      if (after.background === before.background) return after;
      const isDue = (one: CollageChoices, then: CollageChoices) => one.isFreeform && then.isFreeform && !one.arrangement && !then.arrangement && !isSame(paperUnder(one), paperUnder(then));
      const written = (page: Page): Page => {
        const then = inLookOf(before, page);
        if (!isDue(inLookOf(after, page), then)) return page;
        const placesOfPage = createLayoutPlaces(), photos = now.photosOf(then);
        placesOfPage.open(then, page.places);
        return photos.length === 0 ? page : { ...page, arrangement: layOut(then, photos, placesOfPage) };
      };
      const photos = isDue(after, before) ? now.photosOf(before) : [];
      return {
        ...after,
        ...(after.pages && { pages: { before: after.pages.before.map(written), after: after.pages.after.map(written) } }),
        ...(photos.length > 0 && { arrangement: layOut(before, photos) }),
      };
    },
    arrangementIn(before, after) {
      const first = firstOf(before.arrangement);
      if (!first || !before.isFreeform) return before.arrangement;
      const { width, height } = first;
      const canvas = insideOf(after);
      const fills = (arrangement: Arrangement) => {
        const shapes = (arrangement.width * canvas.height) / (arrangement.height * canvas.width);
        return Math.min(shapes, 1 / shapes) >= FILLS;
      };
      if (first.tiles.length > MOST_ANEW || fills(first)) return first;
      const photos = now.photosOf(after);
      const { madeFrom } = first;
      // Back in the shape that this was made from, only what was changed since then is another.
      if (madeFrom && fills(madeFrom.first)) {
        const [still, then] = [first.tiles, madeFrom.tiles].map((tiles) => new Set(tiles.map(({ photoId }) => photoId))) as [Set<string>, Set<string>];
        const asMade = [...madeFrom.tiles.filter(({ photoId }) => still.has(photoId)), ...first.tiles.filter(({ photoId }) => !then.has(photoId))];
        const back = arrangedAnew(first, { ...first, tiles: asMade }, matchPhotos(madeFrom.first, photos), true);
        if (back) return made(back, first);
      }
      const [startedBefore, startedAfter] = [before, after].map((choices) => startedFrom(first, choices)) as [CollageChoices, CollageChoices];
      const [inFirst, inAfter] = [inside(startedBefore, first), startedAfter].map((choices) => layOut(choices, now.photosOf(choices))) as [Arrangement, Arrangement];
      const anew = arrangedAnew(first, inFirst, inAfter, false, (arrangement) => now.missingIn(inside(after, arrangement), arrangement));
      return anew ? made(anew, first) : first;
    },
    firstOf,
    get movedIds() {
      return movedIds();
    },
    get kept() {
      return editing.choices.isFreeform ? handMade() : editing.choices.arrangement;
    },
    get guides() {
      return guides;
    },
    get snaps() {
      return snaps;
    },
    set snaps(value) {
      snaps = value;
    },
    start() {
      const { isFreeform, keepLayout } = editing.choices;
      if (!isFreeform) editing.change("Freeform layout", { isFreeform: true, ...(keepLayout ? {} : { keepLayout: true, keepsLayoutForFreeform: true }) });
    },
    startAgain: () => editing.change("Start again", { arrangement: null }),
    placeOf,
    startDrag(photoId, at, handle) {
      const tile = startTileDrag(arrangementNow(), photoId, now.collage);
      if (!tile) return;
      const from = onCanvas(at);
      const { canvas } = now.collage;
      const place = placeOf(photoId)!;
      const middle = { x: place.x * canvas.width, y: place.y * canvas.height };
      const startDirection = directionFrom(middle, from);
      const label = handle === undefined ? "Move photo" : handle === "turn" ? "Turn photo" : "Resize photo";
      drag = {
        tile, label, from,
        step(to) {
          const arrangement = arrangementNow();
          const { x, y } = onCanvas(to);
          if (handle === "turn") return turnTile(tile, arrangement, directionFrom(middle, { x, y }) - startDirection, snaps ? SNAP_DEGREES : 0);
          const snapDistance = snaps ? SNAP_DISTANCE / now.view.scale : 0;
          const step = handle
            ? resizeTile(tile, arrangement, handle, x - from.x, y - from.y, snapDistance)
            : moveTile(tile, arrangement, x - from.x, y - from.y, snapDistance);
          guides = step.guides;
          return step.arrangement;
        },
      };
      editing.startDrag(label);
    },
    dragTo(at) {
      if (!drag) return;
      const arrangement = drag.step(at);
      editing.change(drag.label, { arrangement });
      matching = { arrangement, photos: now.photos };
    },
    drop: endDrag,
    putBack() {
      if (drag) editing.cancelDrag();
      endDrag();
    },
    nudge(photoId, { x, y }, resizes) {
      const { canvas } = now.collage;
      const step = KEY_STEP * Math.min(canvas.width, now.windowWidth / now.view.scale);
      const arrangement = arrangementNow();
      const tile = startTileDrag(arrangement, photoId, now.collage);
      if (!tile) return;
      if (!resizes) return editing.change("Move photo", { arrangement: moveTile(tile, arrangement, x * step, y * step, 0).arrangement });
      const { scale } = tile.area;
      const shape = { width: tile.tile.width * scale + x * step, height: tile.tile.height * scale + y * step };
      editing.change("Resize photo", { arrangement: setTileShape(arrangement, canvas, photoId, shape) });
    },
    canRestack(photoId, to) {
      const arrangement = arrangementNow();
      return restackTile(arrangement, now.collage.canvas, photoId, to === "front" ? "forward" : "backward") !== arrangement;
    },
    restacked: (photoId, to) => restackTile(arrangementNow(), now.collage.canvas, photoId, to),
    reshaped(photoId, { width, height, angle }, keepsShape) {
      const { canvas } = now.collage;
      return setTileShape(arrangementNow(), canvas, photoId, {
        ...(width !== undefined && { width: width * canvas.width }),
        ...(height !== undefined && { height: height * canvas.height }),
        ...(angle !== undefined && { angle }),
        ...(keepsShape && { keepsShape }),
      });
    },
    swapped(first, second) {
      const arrangement = arrangementNow();
      const other: Record<string, string> = { [first]: second, [second]: first };
      return { ...arrangement, tiles: arrangement.tiles.map((tile) => (other[tile.photoId] ? { ...tile, photoId: other[tile.photoId]! } : tile)) };
    },
  };
}
