import { pageAmongOf, showsAcross } from "./background-across.ts";
import { cropBesideFaces, overCutShare, photoArea, placeOverCut } from "@quilto/engine";
import type { Collage, FaceBox, Photo, PhotoAdjustments, PhotoCrop, TilePlacements } from "@quilto/engine";
import { insideOf, marginFor, pixelsOf } from "./collage-choices.ts";
import type { CollageChoices, Page } from "./collage-choices.ts";

/** A photo that goes on at an edge of a page. */
export interface PhotoAtEdge {
  readonly photoId: string;
  readonly share: number;
  /** Of the page where it begins, so that it is as tall on the next one. */
  readonly margin: number;
  readonly crop: PhotoCrop | undefined;
  readonly adjustments: PhotoAdjustments | undefined;
}

/** On the left the photo of the page before, and on the right one of the page itself. */
export interface Edges {
  readonly left?: PhotoAtEdge;
  readonly right?: PhotoAtEdge;
}

type OfPage = Pick<Page, "goesOver" | "photoIds" | "isFreeform" | "layout" | "margin" | "crops" | "ownAdjustments">;

/** Layouts that fill the page to its edges. The others make a figure in its middle, or places of another outline. */
const withEdges: ReadonlySet<string> = new Set(["grid", "justified", "masonry", "mosaic", "feature"]);
/** With a photo at both edges, the others still have about a third of the page. */
const MOST_WITH_TWO = 0.31;

/** In Freeform, photos are where somebody put them. */
export const hasEdges = ({ isFreeform, layout }: Pick<Page, "isFreeform" | "layout">): boolean =>
  !isFreeform && withEdges.has(layout.kind) && !(layout.kind === "grid" && layout.strips); // Strips run into the edges themselves.

const goesOn = (page: OfPage | undefined, next: OfPage | undefined): boolean =>
  Boolean(page?.goesOver && next?.photoIds.length && hasEdges(page) && hasEdges(next) && page.photoIds.includes(page.goesOver.photoId));

/** What is at the edges of the page at `index`. Both pages of a photo find the same for it. */
export function edgesAt(pages: readonly OfPage[], index: number): Edges {
  const goesFrom = (at: number) => goesOn(pages[at], pages[at + 1]);
  const from = (at: number): PhotoAtEdge | undefined => {
    if (!goesFrom(at)) return undefined;
    const { goesOver, margin, crops, ownAdjustments } = pages[at]!;
    const { photoId, share } = goesOver!;
    const hasTwo = goesFrom(at - 1) || goesFrom(at + 1);
    return { photoId, share: hasTwo ? Math.min(share, MOST_WITH_TWO) : share, margin, crop: crops[photoId], adjustments: ownAdjustments[photoId] };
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

const placeOf = (choices: CollageChoices, { share, margin }: PhotoAtEdge) => placeOverCut(share, insideOf(choices), pixelsOf(choices, marginFor({ ...choices, margin })));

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

/** Those that the layout arranges. The same list if there is no other. */
export function withoutEdges(photos: readonly Photo[], choices: CollageChoices): readonly Photo[] {
  const { left, right } = edgesOf(choices);
  return left || right ? photos.filter(({ id }) => id !== left?.photoId && id !== right?.photoId) : photos;
}

/** The crop of a photo at an edge, in which the cut goes through no face. `crop` is the one it would have, and undefined comes back where every cut goes through a face. */
export function cropAtEdge(photo: Photo, crop: PhotoCrop | undefined, choices: CollageChoices, edge: PhotoAtEdge, faces: readonly FaceBox[], style: Collage["photoStyle"]): { readonly crop: PhotoCrop | undefined } | undefined {
  const [, , width, height] = placeOf(choices, edge).first;
  const area = photoArea(width, height, 0, style?.frame, "rectangle");
  const { crop: _, ...rest } = photo;
  const next = cropBesideFaces(crop ? { ...rest, crop } : rest, area, faces);
  return next && { crop: next };
}

/** How much of each page a photo with this width over height takes. */
export const shareFor = (shape: number, choices: CollageChoices): number => overCutShare(shape, insideOf(choices), pixelsOf(choices, marginFor(choices)));

/** Whether the cut can go past all of its faces. */
export function canGoOver(photo: Photo, crop: PhotoCrop | undefined, faces: readonly FaceBox[], choices: CollageChoices): boolean {
  const edge = { photoId: photo.id, share: shareFor(photo.width / photo.height, choices), margin: choices.margin, crop, adjustments: undefined };
  return cropAtEdge(photo, crop, choices, edge, faces, undefined) !== undefined;
}
