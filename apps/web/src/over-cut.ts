import { pageAmongOf, showsAcross } from "./background-across.ts";
import { cropBesideFaces, overCutShare, photoArea, placeOverCut } from "@quilto/engine";
import type { Collage, CollageText, FaceBox, Photo, PhotoAdjustments, PhotoCrop, RoomForTitles, TilePlacements } from "@quilto/engine";
import { insideOf, marginFor, pixelsOf, titlesIn } from "./collage-choices.ts";
import type { CollageChoices, Page } from "./collage-choices.ts";
import { heightOfStrip } from "./title-strip.ts";

/** A photo that goes on at an edge of a page. */
export interface PhotoAtEdge {
  readonly photoId: string;
  readonly share: number;
  /** Of the page where it begins, so that it is as tall on the next one. */
  readonly margin: number;
  readonly crop: PhotoCrop | undefined;
  readonly adjustments: PhotoAdjustments | undefined;
  readonly caption: CollageChoices["captions"][string] | undefined;
  /** The titles of both pages, if there are any. It leaves them free on both, or its halves would have different heights. */
  readonly titles?: readonly TitlesOfPage[];
}

interface TitlesOfPage {
  readonly texts: readonly CollageText[];
  readonly margin: number;
}

/** On the left the photo of the page before, and on the right one of the page itself. */
export interface Edges {
  readonly left?: PhotoAtEdge;
  readonly right?: PhotoAtEdge;
}

type OfPage = Pick<Page, "goesOver" | "photoIds" | "isFreeform" | "layout" | "margin" | "crops" | "ownAdjustments" | "captions" | "texts">;

/** Layouts that fill the page to its edges. The others make a figure in its middle, or places of another outline. */
const withEdges: ReadonlySet<string> = new Set(["grid", "justified", "masonry", "mosaic", "feature"]);
/** With a photo at both edges, the others still have about a third of the page. */
const MOST_WITH_TWO = 0.31;

/** In Freeform, photos are where somebody put them. */
export const hasEdges = ({ isFreeform, layout }: Pick<Page, "isFreeform" | "layout">): boolean =>
  !isFreeform && withEdges.has(layout.kind) && !(layout.kind === "grid" && layout.strips); // Strips run into the edges themselves.

/** Whether a page has photos of its own besides `goingId`. Without one, most of the page would be empty. */
export const hasOthers = ({ photoIds }: Pick<Page, "photoIds">, goingId: string | undefined): boolean => photoIds.some((id) => id !== goingId);

const goesOn = (page: OfPage | undefined, next: OfPage | undefined): boolean => {
  if (!page?.goesOver || !next || !hasEdges(page) || !hasEdges(next)) return false;
  const { photoId } = page.goesOver;
  return page.photoIds.includes(photoId) && hasOthers(page, photoId) && hasOthers(next, next.goesOver?.photoId);
};

function titlesOf(pages: readonly OfPage[]): Pick<PhotoAtEdge, "titles"> {
  const titles = pages.map(({ texts, margin }) => ({ texts: texts.filter(({ titleAt }) => titleAt), margin })).filter(({ texts }) => texts.length > 0);
  return titles.length > 0 ? { titles } : {};
}

/** What is at the edges of the page at `index`. Both pages of a photo find the same for it. */
export function edgesAt(pages: readonly OfPage[], index: number): Edges {
  const goesFrom = (at: number) => goesOn(pages[at], pages[at + 1]);
  const from = (at: number): PhotoAtEdge | undefined => {
    if (!goesFrom(at)) return undefined;
    const { goesOver, margin, crops, ownAdjustments, captions } = pages[at]!;
    const { photoId, share } = goesOver!;
    const hasTwo = goesFrom(at - 1) || goesFrom(at + 1);
    return { photoId, share: hasTwo ? Math.min(share, MOST_WITH_TWO) : share, margin, crop: crops[photoId], adjustments: ownAdjustments[photoId], caption: captions[photoId], ...titlesOf([pages[at]!, pages[at + 1]!]) };
  };
  const [left, right] = [from(index - 1), from(index)];
  return { ...(left && { left }), ...(right && { right }) };
}

const NO_EDGES: Edges = {};

/** Of a page alone, `choicesOfPage` has noted them. A frame around each page would part the halves. */
export function edgesOf(choices: CollageChoices): Edges {
  const { pages, collageFrame, edges } = choices;
  if (collageFrame || (!pages && !edges)) return NO_EDGES;
  return edges && !pages ? edgesOfAlone(edges, choices) : edgesAt([...pages!.before, choices, ...pages!.after], pages!.before.length);
}

/** Another layout can have been tried on it since. */
const edgesOfAlone = (edges: Edges, choices: CollageChoices): Edges => (hasEdges(choices) ? edges : NO_EDGES);

/** All photos that are drawn on the page: its own, and the one that comes over from the page before. */
export function photoIdsOnPage(choices: CollageChoices): readonly string[] {
  const { left } = edgesOf(choices);
  return left ? [...choices.photoIds, left.photoId] : choices.photoIds;
}

const placeOf = (choices: CollageChoices, { share, margin, titles }: PhotoAtEdge) =>
  placeOverCut(share, insideOf(choices), pixelsOf(choices, marginFor({ ...choices, margin })), roomForTitles(choices, titles));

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
export function sideRoomOf(choices: CollageChoices): Pick<Collage, "sideRoom"> {
  const { left, right } = edgesOf(choices);
  return left || right ? { sideRoom: { left: left ? placeOf(choices, left).part : 0, right: right ? placeOf(choices, right).part : 0 } } : {};
}

/** The places of the others, which `place` gives, and then those of the photos at the edges. */
export function placedWithEdges(photos: readonly Photo[], choices: CollageChoices, place: (others: readonly Photo[]) => TilePlacements): TilePlacements {
  const { left, right } = edgesOf(choices);
  const at = [right && { id: right.photoId, rect: placeOf(choices, right).first }, left && { id: left.photoId, rect: placeOf(choices, left).next }]
    .filter((one) => one !== undefined && photos.some(({ id }) => id === one.id)) as { id: string; rect: readonly number[] }[];
  if (at.length === 0) return place(photos);
  const others = place(photos.filter(({ id }) => !at.some((one) => one.id === id)));
  return {
    ...others, photoIds: [...others.photoIds, ...at.map(({ id }) => id)],
    placements: Float32Array.from([...others.placements, ...at.flatMap(({ rect }) => rect)]), angles: Float32Array.from([...others.angles, ...at.map(() => 0)]),
  };
}

/** A photo goes over from this page or to it, so both have to be saved at the same scale. */
export const isJoined = (choices: CollageChoices): boolean => Object.keys(edgesOf(choices)).length > 0 || (pageAmongOf(choices) !== undefined && showsAcross(choices));

/** The own colors of a photo. One that comes over from the page before brings them along. */
export function adjustmentsOnPage(choices: CollageChoices, photoId: string): PhotoAdjustments | undefined {
  const { left } = edgesOf(choices);
  return left?.photoId === photoId ? left.adjustments : choices.ownAdjustments[photoId];
}

/** Also of the photo that comes over from the page before. Both pages have to know it, so that it stands on one of them. */
export function captionOnPage(choices: CollageChoices, photoId: string): PhotoAtEdge["caption"] {
  const { left } = edgesOf(choices);
  return left?.photoId === photoId ? left.caption : choices.captions[photoId];
}

/** Those that the layout arranges. The same list if there is no other. */
export function withoutEdges(photos: readonly Photo[], choices: CollageChoices): readonly Photo[] {
  const { left, right } = edgesOf(choices);
  return left || right ? photos.filter(({ id }) => id !== left?.photoId && id !== right?.photoId) : photos;
}

/** The crop of a photo at an edge, in which the cut and no edge goes through a face. `crop` is the one it would have, and undefined comes back where there is none. */
export function cropAtEdge(photo: Photo, crop: PhotoCrop | undefined, choices: CollageChoices, edge: PhotoAtEdge, faces: readonly FaceBox[], style: Collage["photoStyle"]): { readonly crop: PhotoCrop | undefined } | undefined {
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

/** Whether no crop leaves the faces of a photo at an edge whole. */
export function isFaceCut(edge: PhotoAtEdge, choices: CollageChoices, known: KnownPhotos): boolean {
  const photo = known.photoOf(edge.photoId), faces = known.facesOf(edge.photoId) ?? [];
  const crop = edge.crop ?? (faces.length > 0 ? { zoom: 1, faces, hasRoomBelow: choices.hasRoomBelowFaces } : undefined);
  return photo !== undefined && cropAtEdge(photo, crop, choices, edge, faces, choices.photoStyle) === undefined;
}
