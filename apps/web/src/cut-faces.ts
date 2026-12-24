import { coverCrop, cornerRadiusOf, isInOutline, outlineOf, photoArea, visiblePhotoStyle } from "@quilto/engine";
import type { Collage, FaceBox, Outline, PhotoCrop, Placements } from "@quilto/engine";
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
  readonly placements: Placements;
  /** With the faces that were found. Without any, or with a crop that the person chose, nobody counts as missing. */
  readonly crops: readonly (PhotoCrop | undefined)[];
}

/** Which photos don't show everybody in them. */
export function photosCuttingFaces({ collage, photos, placements, crops }: Omit<PhotosInPlaces, "ids">): number[] {
  const isCut = faceLooker(collage);
  const { width, height } = collage.canvas;
  const smallest = SMALLEST * Math.min(width, height);
  return photos.flatMap((photo, i) => (isCut(photo, crops[i], placements[i * 4 + 2]!, placements[i * 4 + 3]!, smallest) ? [i] : []));
}

/** Swapping tries so many layouts, and none with more photos than this. More would take noticeably long. */
const [MOST_TRIES, MOST_PHOTOS_TO_TRY] = [40, 60];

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
function swapsInPlaces({ collage, ids, photos, placements, crops }: PhotosInPlaces, cut: readonly number[], staying: ReadonlySet<string>): Swap[] {
  const isCut = faceLooker(collage);
  /** Which photo is in each place. */
  const photoAt = photos.map((_, i) => i);
  const canMove = ids.map((id) => !staying.has(id));
  const sizes = new Map<string, readonly [width: number, height: number, index: number]>();
  const sizeAt = photos.map((_, i) => {
    const [width, height] = [placements[i * 4 + 2]!, placements[i * 4 + 3]!];
    const key = `${width.toFixed(1)} ${height.toFixed(1)}`;
    if (!sizes.has(key)) sizes.set(key, [width, height, sizes.size]);
    return sizes.get(key)!;
  });
  const known = new Map<number, boolean>();
  /** Also of small faces: a photo must not go to a place where they only don't count. */
  const cuts = (photo: number, [width, height, index]: readonly [number, number, number]) => {
    if (!crops[photo]?.faces) return false;
    const key = photo * sizes.size + index;
    if (!known.has(key)) known.set(key, isCut(photos[photo]!, crops[photo], width, height, 0));
    return known.get(key)!;
  };
  const misfit = misfitIn({ photos, placements } as PhotosInPlaces);
  const swaps: Swap[] = [];
  for (const from of cut) {
    const photo = photoAt[from]!;
    // An earlier swap can have been good for it, too. And with a photo that stays, or no size that suits it, there is nothing to look for.
    if (!canMove[photo] || !cuts(photo, sizeAt[from]!) || ![...sizes.values()].some((size) => !cuts(photo, size))) continue;
    let [best, least]: [number | undefined, number] = [undefined, Infinity];
    photoAt.forEach((other, to) => {
      if (to === from || !canMove[other]) return;
      const cost = misfit(photo, to) + misfit(other, from) - misfit(other, to);
      if (cost >= least || cuts(photo, sizeAt[to]!) || (cuts(other, sizeAt[from]!) && !cuts(other, sizeAt[to]!))) return;
      [best, least] = [to, cost];
    });
    if (best === undefined) continue;
    swaps.push([ids[photo]!, ids[photoAt[best]!]!]);
    [photoAt[from], photoAt[best]] = [photoAt[best]!, photo];
  }
  return swaps;
}

/** Tells whether someone's face is cut off in a tile of this size. `smallest` is in canvas pixels. */
function faceLooker(collage: Collage) {
  const [tileRadius, outline, { frame }] = [cornerRadiusOf(collage), outlineOf(collage), visiblePhotoStyle(collage.photoStyle)];
  return (photo: PictureSize, crop: PhotoCrop | undefined, tileWidth: number, tileHeight: number, smallest: number): boolean => {
    const faces = crop?.faces;
    if (!faces?.length) return false;
    const { width, height, cornerRadius } = photoArea(tileWidth, tileHeight, tileRadius, frame, outline);
    const [x, y, partWidth, partHeight] = coverCrop(photo.width, photo.height, width, height, crop, outline);
    const scale = width / partWidth;
    const lengthOf = (face: FaceBox) => Math.max(face.width * photo.width, face.height * photo.height);
    const largest = Math.max(...faces.map(lengthOf));
    const isSeen = (across: number, down: number) =>
      isInside((across * photo.width - x - partWidth / 2) * scale, (down * photo.height - y - partHeight / 2) * scale, width, height, cornerRadius, outline);
    return faces.some((face) => {
      const length = lengthOf(face);
      if (length < largest * IN_BACKGROUND || length * scale < smallest) return false;
      const [right, bottom] = [face.x + face.width, face.y + face.height];
      // Nothing between points that are seen is cut off.
      if (isSeen(face.x, face.y) && isSeen(right, face.y) && isSeen(face.x, bottom) && isSeen(right, bottom)) return false;
      let [all, seen] = [0, 0];
      for (const point of FACE_POINTS) {
        const [across, down] = [face.x + point.x * face.width, face.y + point.y * face.height];
        if (across < 0 || across > 1 || down < 0 || down > 1) continue; // The photo itself cuts that off.
        all++;
        if (isSeen(across, down)) seen++;
      }
      return all > FACE_POINTS.length / 2 && all - seen > all * MOST_CUT;
    });
  };
}

/** Whether a point is in the part of a tile that shows the photo, measured from its middle. */
function isInside(x: number, y: number, width: number, height: number, cornerRadius: number, outline: Outline): boolean {
  if (outline === "hexagon") return isInOutline(x, y, width, height, outline);
  const [across, down] = [Math.abs(x) - width / 2, Math.abs(y) - height / 2];
  return across <= 0 && down <= 0 && Math.max(0, across + cornerRadius) ** 2 + Math.max(0, down + cornerRadius) ** 2 <= (cornerRadius + 1e-6) ** 2;
}
