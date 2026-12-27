import { coverCrop, cornerRadiusOf, figuresOf, isInOutline, outlineOf, outsideFigures, photoArea, stripUnder, tilesOverlap, turned, visiblePhotoStyle } from "@quilto/engine";
import type { Collage, FaceBox, Outline, PhotoCrop, Placements, Point, Tile } from "@quilto/engine";
import type { PictureSize } from "./picture.ts";

/** With more of a face cut off than this, someone is missing. With less, it is in doubt. */
const MOST_CUT = 0.3;
/** Faces this much smaller than the largest one in the photo are of people in the background. */
const IN_BACKGROUND = 0.4;
/** Nobody can tell who it is when a face is smaller than this part of the canvas's short side. */
const SMALLEST = 0.01;
/** Where the hair above a face still is, as a part of the face's height. The usual crop leaves a little more room. */
const HAIR = 0.27;
/** Points across and down a face that are looked at. */
const [ACROSS, DOWN] = [7, 9];

/** The points of an oval in a box from 0 to 1, because a face's corners are hair and background. */
const FACE_POINTS = Array.from({ length: ACROSS * DOWN }, (_, i) => ({ x: ((i % ACROSS) + 0.5) / ACROSS, y: (Math.floor(i / ACROSS) + 0.5) / DOWN }))
  .filter(({ x, y }) => Math.hypot(x - 0.5, y - 0.5) <= 0.5);

/** About where the eyes are in the box around a face. Half a face has lost one, and then nobody would call it whole. */
const EYES: readonly Point[] = [{ x: 0.3, y: 0.42 }, { x: 0.7, y: 0.42 }];

/** Across the whole box at the height of the eyes. Someone who looks to the side has one close to its edge. */
const EYE_LINE: readonly Point[] = Array.from({ length: 21 }, (_, i) => ({ x: i / 20, y: 0.42 }));

/** Photos in their places. */
export interface PhotosInPlaces {
  readonly collage: Collage;
  readonly ids: readonly string[];
  readonly photos: readonly PictureSize[];
  /** Later ones lie on top. */
  readonly placements: Placements;
  /** Clockwise degrees, for tiles that are turned. */
  readonly angles: Float32Array | undefined;
  /** With the faces that were found. Without any, or with a crop that the person chose, nobody counts as missing. */
  readonly crops: readonly (PhotoCrop | undefined)[];
  /** The faces in photos with a crop that the person chose. They only count for how much room a layout leaves. */
  readonly facesByHand?: readonly (readonly FaceBox[] | undefined)[];
}

/** Which photos don't show everybody in them. */
export const photosCuttingFaces = (placed: Omit<PhotosInPlaces, "ids">): number[] => inOneGo(cuttingFacesInSteps(placed));

/** So many photos are looked at before it stops for a moment. */
const PHOTOS_AT_ONCE = 50;

function* cuttingFacesInSteps({ collage, photos, placements, angles, crops }: Omit<PhotosInPlaces, "ids">): Generator<void, number[]> {
  const { isCut } = faceLooker(collage, placements, angles);
  const { width, height } = collage.canvas;
  const smallest = SMALLEST * Math.min(width, height);
  const cut: number[] = [];
  for (const [i, photo] of photos.entries()) {
    if (i % PHOTOS_AT_ONCE === 0) yield;
    if (isCut(photo, crops[i], i, smallest)) cut.push(i);
  }
  return cut;
}

/** How many people are missing, how many faces lose anything at all, and how many show no hair. */
export interface CutPeople {
  readonly missing: number;
  readonly cut: number;
  readonly withoutHair: number;
}

export function peopleCutIn({ collage, photos, placements, angles, crops, facesByHand }: Omit<PhotosInPlaces, "ids">): CutPeople {
  const { facesIn } = faceLooker(collage, placements, angles);
  const smallest = SMALLEST * Math.min(collage.canvas.width, collage.canvas.height);
  const people = photos.flatMap((photo, i) => {
    const { faces, isCutOff, hasHair } = facesIn(photo, crops[i], i, smallest, facesByHand?.[i]);
    return faces.map((face) => ({ isMissing: isCutOff(face, MOST_CUT), isCut: isCutOff(face, 0), hasHair: hasHair(face) }));
  });
  const count = (is: (person: (typeof people)[number]) => boolean) => people.filter(is).length;
  return { missing: count(({ isMissing }) => isMissing), cut: count(({ isCut }) => isCut), withoutHair: count(({ hasHair }) => !hasHair) };
}

/** In so many places a photo is looked at in all, so that 1,000 photos on top of each other don't take seconds. */
const MOST_LOOKS = 2_000;
/** So many swaps are compared to find the ones to try first. */
const MOST_PAIRS = 5_000;
/** A photo that must stay has clearly moved by more than this part of its short side. */
const MOST_MOVED = 0.1;

/** Two photos that trade places. */
export type Swap = readonly [photoId: string, otherId: string];

/**
 * Looks for swaps, one after the other, after which more photos show everybody. None if there are no such swaps. `staying` are the photos that must not move.
 * Layouts fit their cells a little to swapped photos, so `placedAfter` tells where all are after some swaps. It goes on as long as that helps and `hasTime`.
 * It can be left alone for a while after each step.
 */
export function* swapsToShowFaces(before: PhotosInPlaces, staying: ReadonlySet<string>, placedAfter: (swaps: readonly Swap[]) => PhotosInPlaces, hasTime: () => boolean): Generator<void, readonly Swap[]> {
  let cut = yield* cuttingFacesInSteps(before);
  let [swaps, now]: [readonly Swap[], PhotosInPlaces] = [[], before];
  function* goOnWith(more: readonly Swap[]): Generator<void, boolean> {
    if (more.length === 0) return false;
    yield;
    const next = [...swaps, ...more];
    const after = placedAfter(next);
    yield;
    const stillCut = yield* cuttingFacesInSteps(after);
    if (stillCut.length >= cut.length || !areStill(staying, before, after)) return false;
    [swaps, now, cut] = [next, after, stillCut];
    return true;
  }
  // In a grid or among hexagons, all places are alike.
  const isUneven = before.ids.some((_, i) => [2, 3].some((side) => Math.abs(before.placements[i * 4 + side]! - before.placements[side]!) > 1));
  /** What the fitted cells still make possible: the swaps that suit the photos best come first. */
  function* otherSwaps(): Generator<void, Swap[]> {
    const { ids } = now;
    const misfit = misfitIn(now);
    const canMove = ids.map((id) => !staying.has(id));
    const pairs: { readonly from: number; readonly to: number; readonly cost: number }[] = [];
    for (const from of cut.filter((from) => canMove[from]).slice(0, Math.ceil(MOST_PAIRS / ids.length))) {
      yield;
      for (let to = 0; to < ids.length; to++) if (to !== from && canMove[to]) pairs.push({ from, to, cost: misfit(from, to) + misfit(to, from) - misfit(from, from) - misfit(to, to) });
    }
    yield;
    return pairs.sort((one, other) => one.cost - other.cost).map(({ from, to }) => [ids[from]!, ids[to]!]);
  }
  function* tryOneOf(some: readonly Swap[]): Generator<void, boolean> {
    for (const swap of some) if (hasTime() && (yield* goOnWith([swap]))) return true;
    return false;
  }
  for (let hasChanged = true; hasChanged && cut.length > 0 && hasTime();) {
    const inPlaces = yield* swapsInPlaces(now, cut, staying);
    yield;
    hasChanged = (yield* goOnWith(inPlaces)) || (inPlaces.length > 1 && (yield* tryOneOf(inPlaces))) || (isUneven && hasTime() && (yield* tryOneOf(yield* otherSwaps())));
  }
  return swaps;
}

/** So many rounds of three are looked at for each photo. */
const MOST_ROUNDS_OF_THREE = 2_000;

export interface PlacesAgain {
  /** Which photo of `after` goes to each of its places. */
  readonly photoAt: readonly number[];
  /** Of those that may move, who was cut before, and how many are cut now. */
  readonly wereCut: ReadonlySet<string>;
  readonly areCut: number;
}

/**
 * After photos were removed: each that showed everybody before and doesn't now trades places with the nearest one, if both then show everybody, or else goes
 * around with two others near it. All others stay. With `cutEarlier`, those count as cut before instead of who really was.
 */
export function* placesShowingAgain(before: PhotosInPlaces, after: PhotosInPlaces, staying: ReadonlySet<string>, cutEarlier?: ReadonlySet<string>): Generator<void, PlacesAgain> {
  const { collage, ids, photos, placements, crops } = after;
  const photoAt = ids.map((_, i) => i);
  const cut = yield* cuttingFacesInSteps(after);
  if (cut.length === 0) return { photoAt, wereCut: new Set(), areCut: 0 };
  const known = new Set(ids);
  const wereCut = new Set([...(cutEarlier ?? (yield* cuttingFacesInSteps(before)).map((i) => before.ids[i]!))].filter((id) => known.has(id) && !staying.has(id)));
  const { isCut } = faceLooker(collage, placements, after.angles);
  const smallest = SMALLEST * Math.min(collage.canvas.width, collage.canvas.height);
  const isCutIn = (photo: number, place: number) => isCut(photos[photo]!, crops[photo], place, smallest);
  const stays = (place: number) => staying.has(ids[photoAt[place]!]!);
  for (const from of cut) {
    const photo = photoAt[from]!;
    if (stays(from) || wereCut.has(ids[photo]!) || !isCutIn(photo, from)) continue; // It can have moved meanwhile.
    yield;
    const { x, y } = middleOf(placements, from);
    const nearest = photoAt.map((_, place) => ({ place, away: distanceTo(placements, place, x, y) })).sort((one, other) => one.away - other.away).map(({ place }) => place).filter((place) => place !== from && !stays(place));
    const places: number[] = [], followers: number[] = []; // Where it could go, and who could come here.
    let hasMoved = false;
    for (const [i, place] of nearest.entries()) {
      if (i % PHOTOS_AT_ONCE === PHOTOS_AT_ONCE - 1) yield;
      const [canGo, canCome] = [!isCutIn(photo, place), !isCutIn(photoAt[place]!, from)];
      if (canGo) places.push(place);
      if (canCome) followers.push(place);
      if (!canGo || !canCome) continue;
      [photoAt[from], photoAt[place]] = [photoAt[place]!, photo];
      hasMoved = true;
      break;
    }
    if (hasMoved) continue;
    let looks = 0;
    search: for (let far = 0; far < places.length + followers.length - 1; far++) {
      for (let i = Math.max(0, far - followers.length + 1); i <= Math.min(far, places.length - 1); i++) {
        const [to, last] = [places[i]!, followers[far - i]!];
        if (++looks > MOST_ROUNDS_OF_THREE) break search;
        if (looks % PHOTOS_AT_ONCE === 0) yield;
        if (isCutIn(photoAt[to]!, last)) continue;
        [photoAt[from], photoAt[last], photoAt[to]] = [photoAt[last]!, photoAt[to]!, photo];
        break search;
      }
    }
  }
  yield;
  const areCut = yield* cuttingFacesInSteps({ ...after, photos: photoAt.map((photo) => photos[photo]!), crops: photoAt.map((photo) => crops[photo]) });
  return { photoAt, wereCut, areCut: areCut.filter((place) => !stays(place)).length };
}

const middleOf = (placements: Placements, place: number): Point => ({ x: placements[place * 4]! + placements[place * 4 + 2]! / 2, y: placements[place * 4 + 1]! + placements[place * 4 + 3]! / 2 });
const distanceTo = (placements: Placements, place: number, x: number, y: number) => Math.hypot(middleOf(placements, place).x - x, middleOf(placements, place).y - y);

/** So many of them find their nearest place before others get a turn. */
const PLACED_AT_ONCE = 50;

/** The photos of `after` in its places, with those in `staying` as near as possible to where they were, and the others in their order around them. */
export function* placesNearBefore(before: PhotosInPlaces, after: PhotosInPlaces, staying: readonly string[]): Generator<void, readonly number[]> {
  const free = new Set(after.ids.keys()), photoAt: number[] = [], placed = new Set<number>();
  const [placeBefore, photoOf] = [new Map(before.ids.map((id, i) => [id, i])), new Map(after.ids.map((id, i) => [id, i]))];
  const middles = after.ids.map((_, place) => middleOf(after.placements, place));
  for (const [i, id] of staying.entries()) {
    if (i % PLACED_AT_ONCE === PLACED_AT_ONCE - 1) yield;
    const [was, photo] = [placeBefore.get(id), photoOf.get(id)];
    if (was === undefined || photo === undefined) continue;
    const { x, y } = middleOf(before.placements, was);
    let [nearest, least] = [-1, Infinity];
    for (const place of free) {
      const away = Math.hypot(middles[place]!.x - x, middles[place]!.y - y);
      if (away < least) [nearest, least] = [place, away];
    }
    free.delete(nearest);
    photoAt[nearest] = photo;
    placed.add(photo);
  }
  const others = [...after.ids.keys()].filter((photo) => !placed.has(photo));
  for (const place of free) photoAt[place] = others.shift()!;
  return photoAt;
}

/** Goes through a search without a pause. */
export function inOneGo<Found>(search: Generator<void, Found>): Found {
  let step = search.next();
  while (!step.done) step = search.next();
  return step.value;
}

/** Whether these photos are where they were, but for a little. */
function areStill(photoIds: ReadonlySet<string>, before: PhotosInPlaces, after: PhotosInPlaces): boolean {
  if (photoIds.size === 0) return true;
  const placeAfter = new Map(after.ids.map((id, i) => [id, i]));
  return before.ids.every((id, i) => {
    if (!photoIds.has(id)) return true;
    const [x, y, width, height] = before.placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
    const at = placeAfter.get(id)! * 4;
    const [nowX, nowY, nowWidth, nowHeight] = after.placements.subarray(at, at + 4) as unknown as [number, number, number, number];
    const moved = Math.hypot(nowX + nowWidth / 2 - x - width / 2, nowY + nowHeight / 2 - y - height / 2);
    return Math.max(moved, Math.abs(nowWidth - width), Math.abs(nowHeight - height)) <= MOST_MOVED * Math.min(width, height);
  });
}

/** How badly a photo's shape goes together with a place. */
function misfitIn({ photos, placements }: PhotosInPlaces) {
  const [ofPhotos, ofPlaces] = [photos.map(({ width, height }) => Math.log(width / height)), photos.map((_, i) => Math.log(placements[i * 4 + 2]! / placements[i * 4 + 3]!))];
  return (photo: number, place: number) => Math.abs(ofPhotos[photo]! - ofPlaces[place]!);
}

/** The swaps for the photos at `cut` when every place stays as it is. None makes it worse for a photo. */
function* swapsInPlaces({ collage, ids, photos, placements, angles, crops }: PhotosInPlaces, cut: readonly number[], staying: ReadonlySet<string>): Generator<void, Swap[]> {
  const { isCut, isApart } = faceLooker(collage, placements, angles);
  /** Which photo is in each place. */
  const photoAt = photos.map((_, i) => i);
  const canMove = ids.map((id) => !staying.has(id));
  /** For each place, the first one that shows just the same part of a photo. */
  const alike = new Map<string, number>();
  const likeAt = photos.map((_, i) => {
    const key = !isApart(i) ? `${i}` : [placements[i * 4 + 2]!, placements[i * 4 + 3]!, stripUnder(collage, i)].map((side) => side.toFixed(1)).join(" ");
    if (!alike.has(key)) alike.set(key, i);
    return alike.get(key)!;
  });
  const known = new Map<number, boolean>();
  /** Also of small faces: a photo must not go to a place where they only don't count. */
  const cuts = (photo: number, place: number) => {
    if (!crops[photo]?.faces) return false;
    const key = photo * photos.length + likeAt[place]!;
    if (!known.has(key)) known.set(key, isCut(photos[photo]!, crops[photo], likeAt[place]!, 0));
    return known.get(key)!;
  };
  const misfit = misfitIn({ photos, placements } as PhotosInPlaces);
  const swaps: Swap[] = [];
  for (const from of cut) {
    yield;
    const photo = photoAt[from]!;
    if (!canMove[photo] || !cuts(photo, from)) continue; // An earlier swap can have been good for it, too.
    const costOf = (to: number) => misfit(photo, to) + misfit(photoAt[to]!, from) - misfit(photoAt[to]!, to);
    const places = photoAt.flatMap((other, to) => (to !== from && canMove[other] ? [{ to, other, cost: costOf(to) }] : [])).sort((one, next) => one.cost - next.cost);
    const best = places.find(({ to, other }) => known.size < MOST_LOOKS && !cuts(photo, to) && (cuts(other, to) || !cuts(other, from)))?.to;
    if (best === undefined) continue;
    swaps.push([ids[photo]!, ids[photoAt[best]!]!]);
    [photoAt[from], photoAt[best]] = [photoAt[best]!, photo];
  }
  return swaps;
}

/** What is seen of each face, by its photo and which one it is there. */
export type ShownFaces = ReadonlyMap<string, { readonly eyeLine: number; readonly points: number }>;

export function shownFacesIn({ collage, ids, photos, placements, angles, crops, facesByHand }: PhotosInPlaces): ShownFaces {
  const { facesIn } = faceLooker(collage, placements, angles);
  return new Map(photos.flatMap((photo, i) => {
    const { shownOf } = facesIn(photo, crops[i], i, 0, facesByHand?.[i]);
    return (facesByHand?.[i] ?? crops[i]?.faces ?? []).map((face, which) => [`${ids[i]} ${which}`, shownOf(face)] as const);
  }));
}

/** Whether any of these faces shows less than before at the height of its eyes, or in all. */
export const showLess = (now: ShownFaces, before: ShownFaces): boolean => [...before].some(([face, { eyeLine, points }]) => {
  const next = now.get(face);
  return !next || next.eyeLine < eyeLine || next.points < points;
});

function faceLooker(collage: Collage, placements: Placements, angles: Float32Array | undefined) {
  const [tileRadius, outline, { frame }] = [cornerRadiusOf(collage), outlineOf(collage), visiblePhotoStyle(collage.photoStyle)];
  const tileOf = (place: number) => {
    const [x, y, width, height] = placements.subarray(place * 4, place * 4 + 4) as unknown as [number, number, number, number];
    return { x: x + width / 2, y: y + height / 2, width, height, angle: angles?.[place] || 0 };
  };
  const figures = figuresOf(collage);
  const { width: canvasWidth, height: canvasHeight } = collage.canvas;
  const boxes = boxesAround(placements.length / 4, tileOf);
  const tilesOver = tilesOnTop(boxes, tileOf, outline);
  // One that goes on on the page beside it is seen there.
  const goesOn = (place: number) => collage.sideRoom !== undefined && (boxes.left[place]! < -TOUCHING || boxes.right[place]! > canvasWidth + TOUCHING);
  const isOverEdge = (place: number) => Math.min(...(goesOn(place) ? [] : [boxes.left[place]!, canvasWidth - boxes.right[place]!]), boxes.top[place]!, canvasHeight - boxes.bottom[place]!) < -TOUCHING;
  /** Nothing outside the tile itself hides a part of it. */
  const isApart = (place: number) => {
    if (isOverEdge(place) || tilesOver(place).length > 0) return false;
    if (!figures) return true;
    const { x, y, width, height } = tileOf(place);
    return outsideFigures(figures, x, y) <= -Math.hypot(width, height) / 2;
  };

  /** Tells whether someone's face is cut off, covered or over the canvas's edge in this place. `smallest` is in canvas pixels. */
  function isCut(photo: PictureSize, crop: PhotoCrop | undefined, place: number, smallest: number): boolean {
    if (!crop?.faces?.length || (goesOn(place) && boxes.left[place]! < 0)) return false; // One that comes over is told about on its own page.
    const { faces, isCutOff } = facesIn(photo, crop, place, smallest);
    return faces.some((face) => isCutOff(face, MOST_CUT));
  }

  /** The faces that count in this place, and what is seen of each. */
  function facesIn(photo: PictureSize, crop: PhotoCrop | undefined, place: number, smallest: number, faces = crop?.faces ?? []) {
    const tile = tileOf(place);
    const { x: left, y: top, width, height, cornerRadius } = photoArea(tile.width, tile.height, tileRadius, frame, outline, stripUnder(collage, place));
    const [x, y, partWidth, partHeight] = coverCrop(photo.width, photo.height, width, height, crop, outline);
    const scale = width / partWidth;
    const lengthOf = (face: FaceBox) => Math.max(face.width * photo.width, face.height * photo.height);
    const largest = Math.max(...faces.map(lengthOf));
    const onTop = tilesOver(place).map(tileOf);
    /** From the middle of the photo as it is drawn, before it is turned. */
    const placeOf = (across: number, down: number) => ({ x: (across * photo.width - x - partWidth / 2) * scale, y: (down * photo.height - y - partHeight / 2) * scale });
    const onCanvas = (at: Point): Point => {
      const { x, y } = turned(at.x + left + (width - tile.width) / 2, at.y + top + (height - tile.height) / 2, tile.angle);
      return { x: tile.x + x, y: tile.y + y };
    };
    /** The same place from the middle of another tile, as that one is turned. */
    const fromTile = (at: Point, other: PlacedTile) => {
      const { x, y } = onCanvas(at);
      return turned(x - other.x, y - other.y, -other.angle);
    };
    const isOver = isOverEdge(place);
    const isOnCanvas = (at: Point) => {
      const { x, y } = onCanvas(at);
      return x >= 0 && y >= 0 && x <= canvasWidth && y <= canvasHeight;
    };
    // Where a shape cuts the photo, its frame goes along the cut.
    const isInShape = (at: Point) => {
      if (!figures) return true;
      const { x, y } = onCanvas(at);
      return outsideFigures(figures, x, y) <= (width - tile.width) / 2;
    };
    const isShown = (at: Point) => isInside(at.x, at.y, width, height, cornerRadius, outline) && (!isOver || isOnCanvas(at)) && isInShape(at);
    const isCovered = (at: Point, other: PlacedTile) => {
      const from = fromTile(at, other);
      return isInside(from.x, from.y, other.width, other.height, Math.min(tileRadius, other.width / 2, other.height / 2), outline);
    };
    const nearTo = (face: FaceBox) => {
      const middle = placeOf(face.x + face.width / 2, face.y + face.height / 2);
      const reach = Math.hypot(face.width * photo.width, face.height * photo.height) / 2 * scale;
      return onTop.filter((other) => {
        const from = fromTile(middle, other);
        return Math.abs(from.x) < other.width / 2 + reach && Math.abs(from.y) < other.height / 2 + reach;
      });
    };
    /** Nothing between corners that are seen is cut off, but another photo can cover it. */
    const isWhole = (face: FaceBox, near: readonly PlacedTile[]) => {
      const [right, bottom] = [face.x + face.width, face.y + face.height];
      return near.length === 0 && !figures && [placeOf(face.x, face.y), placeOf(right, face.y), placeOf(face.x, bottom), placeOf(right, bottom)].every(isShown);
    };
    const shownOf = (face: FaceBox, near = nearTo(face)) => {
      const placesOf = (points: readonly Point[]) => points.map((point) => ({ x: face.x + point.x * face.width, y: face.y + point.y * face.height }))
        .filter(({ x, y }) => x >= 0 && x <= 1 && y >= 0 && y <= 1); // The rest is cut off by the photo itself.
      const [eyes, points, areAllSeen] = [placesOf(EYES), placesOf(FACE_POINTS), isWhole(face, near)];
      const seenOf = (places: readonly Point[]) => (areAllSeen ? places : places.filter(({ x, y }) => {
        const at = placeOf(x, y);
        return isShown(at) && !near.some((other) => isCovered(at, other));
      })).length;
      return { eyes: seenOf(eyes), eyeCount: eyes.length, eyeLine: seenOf(placesOf(EYE_LINE)), points: seenOf(points), pointCount: points.length };
    };
    return {
      faces: faces.filter((face) => lengthOf(face) >= largest * IN_BACKGROUND && lengthOf(face) * scale >= smallest),
      /** What is seen of a face. */
      shownOf,
      /** Whether an eye or more than this part of the face can't be seen. */
      isCutOff(face: FaceBox, mostCut: number): boolean {
        const near = nearTo(face);
        if (isWhole(face, near)) return false;
        const { eyes, eyeCount, points, pointCount } = shownOf(face, near);
        if (pointCount <= FACE_POINTS.length / 2) return false;
        return eyes < eyeCount || pointCount - points > pointCount * mostCut;
      },
      /** Or the photo itself ends below it. */
      hasHair(face: FaceBox): boolean {
        const hair = placeOf(face.x + face.width / 2, face.y - HAIR * face.height);
        return face.y < HAIR * face.height || (isShown(hair) && !onTop.some((other) => isCovered(hair, other)));
      },
    };
  }
  return { isCut, facesIn, isApart };
}

type PlacedTile = Pick<Tile, "x" | "y" | "width" | "height" | "angle">;

/** Overlapping by less than this many canvas pixels is only touching. */
const TOUCHING = 1;

/** The upright box around each tile as it is turned. */
function boxesAround(count: number, tileOf: (place: number) => PlacedTile) {
  const [left, top, right, bottom] = Array.from({ length: 4 }, () => new Float64Array(count)) as [Float64Array, Float64Array, Float64Array, Float64Array];
  for (let i = 0; i < count; i++) {
    const { x, y, width, height, angle } = tileOf(i);
    const turn = (angle * Math.PI) / 180;
    const [cos, sin] = angle === 0 ? [1, 0] : [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
    const [across, down] = [(width * cos + height * sin) / 2, (width * sin + height * cos) / 2];
    [left[i], right[i], top[i], bottom[i]] = [x - across, x + across, y - down, y + down];
  }
  return { left, top, right, bottom };
}

/** For each place, the later ones that lie over it. */
function tilesOnTop({ left, top, right, bottom }: ReturnType<typeof boxesAround>, tileOf: (place: number) => PlacedTile, outline: Outline): (place: number) => readonly number[] {
  const known: (readonly number[] | undefined)[] = [];
  return (place) => {
    if (known[place]) return known[place];
    const [from, to, above, below] = [left[place]!, right[place]!, top[place]!, bottom[place]!];
    const found: number[] = [];
    for (let i = place + 1; i < left.length; i++)
      if (left[i]! < to && right[i]! > from && top[i]! < below && bottom[i]! > above && tilesOverlap(tileOf(place), tileOf(i), outline, TOUCHING)) found.push(i);
    return (known[place] = found);
  };
}

/** Whether a point is in the part of a tile that shows the photo, measured from its middle. */
function isInside(x: number, y: number, width: number, height: number, cornerRadius: number, outline: Outline): boolean {
  if (outline === "hexagon") return isInOutline(x, y, width, height, outline);
  const [across, down] = [Math.abs(x) - width / 2, Math.abs(y) - height / 2];
  return across <= 0 && down <= 0 && Math.max(0, across + cornerRadius) ** 2 + Math.max(0, down + cornerRadius) ** 2 <= (cornerRadius + 1e-6) ** 2;
}
