import { coverCrop, cornerRadiusOf, isInOutline, outlineOf, photoArea, tilesOverlap, turned, visiblePhotoStyle } from "@quilto/engine";
import type { Collage, FaceBox, Outline, PhotoCrop, Placements, Point, Tile } from "@quilto/engine";
import type { PictureSize } from "./picture.ts";

/** With more of a face cut off than this, someone is missing. With less, it is in doubt. */
const MOST_CUT = 0.3;
/** Faces this much smaller than the largest one in the photo are of people in the background. */
const IN_BACKGROUND = 0.4;
/** Nobody can tell who it is when a face is smaller than this part of the canvas's short side. */
const SMALLEST = 0.01;
/** Points across and down a face that are looked at. */
const [ACROSS, DOWN] = [7, 9];

/** The points of an oval in a box from 0 to 1, because a face's corners are hair and background. */
const FACE_POINTS = Array.from({ length: ACROSS * DOWN }, (_, i) => ({ x: ((i % ACROSS) + 0.5) / ACROSS, y: (Math.floor(i / ACROSS) + 0.5) / DOWN }))
  .filter(({ x, y }) => Math.hypot(x - 0.5, y - 0.5) <= 0.5);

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
}

/** Which photos don't show everybody in them. */
export function photosCuttingFaces({ collage, photos, placements, angles, crops }: Omit<PhotosInPlaces, "ids">): number[] {
  const { isCut } = faceLooker(collage, placements, angles);
  const { width, height } = collage.canvas;
  const smallest = SMALLEST * Math.min(width, height);
  return photos.flatMap((photo, i) => (isCut(photo, crops[i], i, smallest) ? [i] : []));
}

/** Swapping tries so many layouts, and none with more photos than this. More would take noticeably long. */
const [MOST_TRIES, MOST_PHOTOS_TO_TRY] = [40, 60];
/** In so many places a photo is looked at in all, so that 1,000 photos on top of each other don't take seconds. */
const MOST_LOOKS = 2_000;

/** Two photos that trade places. */
export type Swap = readonly [photoId: string, otherId: string];

/**
 * Swaps, one after the other, after which more photos show everybody. None if there are no such swaps. `staying` are the photos that must not move.
 * Layouts fit their cells a little to swapped photos, so `placedAfter` tells where all are after some swaps.
 */
export function swapsToShowFaces(before: PhotosInPlaces, staying: ReadonlySet<string>, placedAfter: (swaps: readonly Swap[]) => PhotosInPlaces): readonly Swap[] {
  let cut = photosCuttingFaces(before);
  let [swaps, now]: [readonly Swap[], PhotosInPlaces] = [[], before];
  const goOnWith = (next: readonly Swap[]) => {
    if (next.length === swaps.length) return false;
    const after = placedAfter(next);
    const stillCut = photosCuttingFaces(after);
    if (stillCut.length >= cut.length) return false;
    [swaps, now, cut] = [next, after, stillCut];
    return true;
  };
  if (cut.length > 0) goOnWith(swapsInPlaces(before, cut, staying));
  // In a grid or among hexagons, all places are alike.
  const isUneven = before.ids.some((_, i) => [2, 3].some((side) => Math.abs(before.placements[i * 4 + side]! - before.placements[side]!) > 1));
  let tries = isUneven && before.ids.length <= MOST_PHOTOS_TO_TRY ? MOST_TRIES : 0;
  // What the fitted cells still make possible: the swaps that suit the photos best come first.
  for (let hasChanged = true; hasChanged;) {
    const { ids } = now;
    const misfit = misfitIn(now);
    const costOf = ([from, to]: readonly [number, number]) => misfit(from, to) + misfit(to, from) - misfit(from, from) - misfit(to, to);
    const canMove = ids.map((id) => !staying.has(id));
    const pairs = tries > 0 ? cut.filter((from) => canMove[from]).flatMap((from) => ids.flatMap((_, to) => (to !== from && canMove[to] ? [[from, to] as const] : []))) : [];
    pairs.sort((one, other) => costOf(one) - costOf(other));
    hasChanged = pairs.some(([from, to]) => tries-- > 0 && goOnWith([...swaps, [ids[from]!, ids[to]!]]));
  }
  return swaps;
}

/** How badly a photo's shape goes together with a place. */
function misfitIn({ photos, placements }: PhotosInPlaces) {
  const [ofPhotos, ofPlaces] = [photos.map(({ width, height }) => Math.log(width / height)), photos.map((_, i) => Math.log(placements[i * 4 + 2]! / placements[i * 4 + 3]!))];
  return (photo: number, place: number) => Math.abs(ofPhotos[photo]! - ofPlaces[place]!);
}

/** The swaps for the photos at `cut` when every place stays as it is. None makes it worse for a photo. */
function swapsInPlaces({ collage, ids, photos, placements, angles, crops }: PhotosInPlaces, cut: readonly number[], staying: ReadonlySet<string>): Swap[] {
  const { isCut, tilesOver } = faceLooker(collage, placements, angles);
  /** Which photo is in each place. */
  const photoAt = photos.map((_, i) => i);
  const canMove = ids.map((id) => !staying.has(id));
  /** For each place, the first one that shows just the same part of a photo. */
  const alike = new Map<string, number>();
  const likeAt = photos.map((_, i) => {
    const key = tilesOver(i).length > 0 ? `${i}` : [2, 3].map((side) => placements[i * 4 + side]!.toFixed(1)).join(" ");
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

function faceLooker(collage: Collage, placements: Placements, angles: Float32Array | undefined) {
  const [tileRadius, outline, { frame }] = [cornerRadiusOf(collage), outlineOf(collage), visiblePhotoStyle(collage.photoStyle)];
  const tileOf = (place: number) => {
    const [x, y, width, height] = placements.subarray(place * 4, place * 4 + 4) as unknown as [number, number, number, number];
    return { x: x + width / 2, y: y + height / 2, width, height, angle: angles?.[place] || 0 };
  };
  const tilesOver = tilesOnTop(placements.length / 4, tileOf, outline);

  /** Tells whether someone's face is cut off or covered in this place. `smallest` is in canvas pixels. */
  function isCut(photo: PictureSize, crop: PhotoCrop | undefined, place: number, smallest: number): boolean {
    const faces = crop?.faces;
    if (!faces?.length) return false;
    const tile = tileOf(place);
    const { x: left, y: top, width, height, cornerRadius } = photoArea(tile.width, tile.height, tileRadius, frame, outline);
    const [x, y, partWidth, partHeight] = coverCrop(photo.width, photo.height, width, height, crop, outline);
    const scale = width / partWidth;
    const lengthOf = (face: FaceBox) => Math.max(face.width * photo.width, face.height * photo.height);
    const largest = Math.max(...faces.map(lengthOf));
    const onTop = tilesOver(place).map(tileOf);
    /** From the middle of the photo as it is drawn, before it is turned. */
    const placeOf = (across: number, down: number) => ({ x: (across * photo.width - x - partWidth / 2) * scale, y: (down * photo.height - y - partHeight / 2) * scale });
    /** The same place from the middle of another tile, as that one is turned. */
    const fromTile = (at: Point, other: PlacedTile) => {
      const onCanvas = turned(at.x + left + (width - tile.width) / 2, at.y + top + (height - tile.height) / 2, tile.angle);
      return turned(tile.x + onCanvas.x - other.x, tile.y + onCanvas.y - other.y, -other.angle);
    };
    const isShown = (at: Point) => isInside(at.x, at.y, width, height, cornerRadius, outline);
    const isCovered = (at: Point, other: PlacedTile) => {
      const from = fromTile(at, other);
      return isInside(from.x, from.y, other.width, other.height, Math.min(tileRadius, other.width / 2, other.height / 2), outline);
    };
    return faces.some((face) => {
      const length = lengthOf(face);
      if (length < largest * IN_BACKGROUND || length * scale < smallest) return false;
      const [right, bottom] = [face.x + face.width, face.y + face.height];
      const middle = placeOf(face.x + face.width / 2, face.y + face.height / 2);
      const reach = Math.hypot(face.width * photo.width, face.height * photo.height) / 2 * scale;
      const near = onTop.filter((other) => {
        const from = fromTile(middle, other);
        return Math.abs(from.x) < other.width / 2 + reach && Math.abs(from.y) < other.height / 2 + reach;
      });
      // Nothing between corners that are seen is cut off, but another photo can cover it.
      if (near.length === 0 && [placeOf(face.x, face.y), placeOf(right, face.y), placeOf(face.x, bottom), placeOf(right, bottom)].every(isShown)) return false;
      let [all, seen] = [0, 0];
      for (const point of FACE_POINTS) {
        const [across, down] = [face.x + point.x * face.width, face.y + point.y * face.height];
        if (across < 0 || across > 1 || down < 0 || down > 1) continue; // The photo itself cuts that off.
        all++;
        const at = placeOf(across, down);
        if (isShown(at) && !near.some((other) => isCovered(at, other))) seen++;
      }
      return all > FACE_POINTS.length / 2 && all - seen > all * MOST_CUT;
    });
  }
  return { isCut, tilesOver };
}

type PlacedTile = Pick<Tile, "x" | "y" | "width" | "height" | "angle">;

/** Overlapping by less than this many canvas pixels is only touching. */
const TOUCHING = 1;

/** For each place, the later ones that lie over it. */
function tilesOnTop(count: number, tileOf: (place: number) => PlacedTile, outline: Outline): (place: number) => readonly number[] {
  /** The box around each tile as it is turned. */
  const [left, top, right, bottom] = Array.from({ length: 4 }, () => new Float64Array(count)) as [Float64Array, Float64Array, Float64Array, Float64Array];
  for (let i = 0; i < count; i++) {
    const { x, y, width, height, angle } = tileOf(i);
    const turn = (angle * Math.PI) / 180;
    const [cos, sin] = angle === 0 ? [1, 0] : [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
    const [across, down] = [(width * cos + height * sin) / 2, (width * sin + height * cos) / 2];
    [left[i], right[i], top[i], bottom[i]] = [x - across, x + across, y - down, y + down];
  }
  const known: (readonly number[] | undefined)[] = [];
  return (place) => {
    if (known[place]) return known[place];
    const [from, to, above, below] = [left[place]!, right[place]!, top[place]!, bottom[place]!];
    const found: number[] = [];
    for (let i = place + 1; i < count; i++)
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
