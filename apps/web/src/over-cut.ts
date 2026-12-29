import { coverCrop, cropBesideFaces, overCutShare, photoArea, placeOverCut, placeTiles } from "@quilto/engine";
import type { Collage, FaceBox, Photo, PhotoCrop, PhotoOverCut, RoomForTitles, TilePlacements } from "@quilto/engine";
import { insideOf, marginFor, pixelsOf, titlesIn } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { bringOverCut, edgesAt, edgesOf, edgesOfLayout, titlesOf } from "./page-edges.ts";
import type { PhotoAtEdge, TitlesOfPage } from "./page-edges.ts";
import { choicesOfPage, pageCount } from "./pages.ts";
import { heightOfStrip } from "./title-strip.ts";

function placeOf(choices: CollageChoices, edge: PhotoAtEdge): PhotoOverCut {
  const { share, margin, titles, from, photoId } = edge;
  if (from) {
    const canvas = insideOf(choices), { photoIds, placements } = placeTiles(from, canvas), at = photoIds.indexOf(photoId) * 4;
    const [x, y, width, height] = placements.subarray(at, at + 4) as unknown as [number, number, number, number];
    return { part: canvas.width - x, first: [x, y, width, height], next: [x - canvas.width, y, width, height] };
  }
  return placeOverCut(share, insideOf(choices), pixelsOf(choices, marginFor({ ...choices, margin })), roomForTitles(choices, titles));
}

/** In Freeform the edge can be anywhere in it. Only where it is down the middle can the crop bring it past faces. */
function isCutInMiddle(choices: CollageChoices, edge: PhotoAtEdge): boolean {
  if (!edge.from) return true;
  const { first: [x, , width] } = placeOf(choices, edge);
  return edge.from.tiles.find(({ photoId }) => photoId === edge.photoId)!.angle === 0 && Math.abs(x + width / 2 - insideOf(choices).width) < width * 0.01;
}

function placedWithComing(placed: TilePlacements, choices: CollageChoices, photos: readonly Photo[]): TilePlacements {
  const { left } = edgesOf(choices);
  if (!left?.from || !photos.some(({ id }) => id === left.photoId)) return placed;
  return {
    ...placed, photoIds: [...placed.photoIds, left.photoId], placements: Float32Array.from([...placed.placements, ...placeOf(choices, left).next]),
    angles: Float32Array.from([...placed.angles, left.from.tiles.find(({ photoId }) => photoId === left.photoId)!.angle]),
  };
}

function roomForTitles(choices: CollageChoices, titles: readonly TitlesOfPage[] | undefined): RoomForTitles | undefined {
  if (!titles) return undefined;
  const rooms = titles.map(({ texts, margin }) => {
    const { room } = titlesIn({ ...choices, texts, margin })!;
    const reach = (side: "top" | "bottom") => heightOfStrip(room, side) > 0 ? pixelsOf(choices, marginFor({ ...choices, margin })) + heightOfStrip(room, side) : 0;
    return { top: reach("top"), bottom: reach("bottom") };
  });
  return { top: Math.max(...rooms.map(({ top }) => top)), bottom: Math.max(...rooms.map(({ bottom }) => bottom)) };
}

/** What layouts leave free for them, see `Collage`. */
function roomAtEdges(choices: CollageChoices): Pick<Collage, "sideRoom"> {
  const { left, right } = edgesOfLayout(choices);
  return left || right ? { sideRoom: { left: left ? placeOf(choices, left).part : 0, right: right ? placeOf(choices, right).part : 0 } } : {};
}

/** The places of the others, which `place` gives, and then those of the photos at the edges. */
function placedAtEdges(photos: readonly Photo[], choices: CollageChoices, place: (others: readonly Photo[]) => TilePlacements): TilePlacements {
  const { left, right } = edgesOfLayout(choices);
  const at = [right && { id: right.photoId, rect: placeOf(choices, right).first }, left && { id: left.photoId, rect: placeOf(choices, left).next }]
    .filter((one) => one !== undefined && photos.some(({ id }) => id === one.id)) as { id: string; rect: readonly number[] }[];
  if (at.length === 0) return place(photos);
  const others = place(photos.filter(({ id }) => !at.some((one) => one.id === id)));
  return {
    ...others, photoIds: [...others.photoIds, ...at.map(({ id }) => id)],
    placements: Float32Array.from([...others.placements, ...at.flatMap(({ rect }) => rect)]), angles: Float32Array.from([...others.angles, ...at.map(() => 0)]),
  };
}

/** The crop of a photo at an edge, in which the cut and no edge goes through a face. `crop` is the one it would have, and undefined comes back where there is none. */
export function cropAtEdge(photo: Photo, crop: PhotoCrop | undefined, choices: CollageChoices, edge: PhotoAtEdge, faces: readonly FaceBox[], style: Collage["photoStyle"]): { readonly crop: PhotoCrop | undefined } | undefined {
  if (!isCutInMiddle(choices, edge)) return { crop };
  const [, , width, height] = placeOf(choices, edge).first;
  const area = photoArea(width, height, 0, style?.frame, "rectangle");
  const { crop: _, ...rest } = photo;
  const next = cropBesideFaces(crop ? { ...rest, crop } : rest, area, faces);
  return next && { crop: next };
}

/** How much of each page a photo with this width over height takes. */
export function shareFor(shape: number, choices: CollageChoices): number {
  const next = choices.pages?.after[0];
  const { titles } = titlesOf(next ? [choices, next] : [choices]);
  return overCutShare(shape, insideOf(choices), pixelsOf(choices, marginFor(choices)), roomForTitles(choices, titles));
}

/** What is known of each photo. */
export interface KnownPhotos {
  photoOf(photoId: string): Photo | undefined;
  facesOf(photoId: string): readonly FaceBox[] | undefined;
}

/** The page of the photo whose face would be cut if this one goes on, or undefined. A page with two of them has less room for each, so the ones next to it are asked about too. */
export function pageOfCutFace(photoId: string, choices: CollageChoices, known: KnownPhotos): number | undefined {
  const { width, height } = known.photoOf(photoId)!;
  const { pages } = choices;
  const all = [...(pages?.before ?? []), { ...choices, goesOver: { photoId, share: shareFor(width / height, choices) } }, ...(pages?.after ?? [])];
  const at = pages?.before.length ?? 0;
  return [at, at - 1, at + 1].find((index) => {
    const edge = all[index] && edgesAt(all, index).right;
    return edge ? isFaceCut(edge, choices, known) : index === at;
  });
}

const cropAsShown = (edge: PhotoAtEdge, choices: CollageChoices, faces: readonly FaceBox[]): PhotoCrop | undefined =>
  edge.crop ?? (faces.length > 0 ? { zoom: 1, faces, hasRoomBelow: choices.hasRoomBelowFaces } : undefined);

/** Whether no crop leaves the faces of a photo at an edge whole. */
export function isFaceCut(edge: PhotoAtEdge, choices: CollageChoices, known: KnownPhotos): boolean {
  const photo = known.photoOf(edge.photoId), faces = known.facesOf(edge.photoId) ?? [];
  const crop = cropAsShown(edge, choices, faces);
  return photo !== undefined && cropAtEdge(photo, crop, choices, edge, faces, choices.photoStyle) === undefined;
}

/** The pages after which an edge cuts a face, from 1, whichever page is open. */
export const pagesBeforeCutFaces = (choices: CollageChoices, known: KnownPhotos): readonly number[] =>
  Array.from({ length: pageCount(choices) - 1 }, (_, index) => index + 1).filter((number) => {
    const page = choicesOfPage(choices, number - 1);
    const { right } = edgesOf(page);
    return right !== undefined && isFaceCut(right, page, known);
  });

/** Less of a face than this isn't seen, or isn't missed. */
const HARDLY = 0.02;

/** Which half of a photo with a cut face shows only a part of one, when the other half looks right. The first is on the page where it begins. */
export function halfWithCutFace(edge: PhotoAtEdge, choices: CollageChoices, known: KnownPhotos): "first" | "next" | undefined {
  const photo = known.photoOf(edge.photoId), faces = known.facesOf(edge.photoId) ?? [];
  if (!photo) return undefined;
  const [, , across, height] = placeOf(choices, edge).first;
  const area = photoArea(across, height, 0, choices.photoStyle.frame, "rectangle");
  const [left, , width] = coverCrop(photo.width, photo.height, area.width, area.height, cropAsShown(edge, choices, faces), "rectangle");
  const [start, half] = [left / photo.width, width / photo.width / 2];
  const [first, next] = [start, start + half].map((from) => faces.some((face) => {
    const [begin, end] = [Math.max(0, face.x), Math.min(1, face.x + face.width)];
    const seen = (Math.min(end, from + half) - Math.max(begin, from)) / (end - begin);
    return seen > HARDLY && seen < 1 - HARDLY;
  })) as [boolean, boolean];
  return first === next ? undefined : first ? "first" : "next";
}

bringOverCut({ roomAtEdges, placedAtEdges, placedWithComing, cropAtEdge });
