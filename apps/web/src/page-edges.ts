import { pageAmongOf, showsAcross } from "./background-across.ts";
import type { Arrangement, Collage, CollageText, FaceBox, Photo, PhotoAdjustments, PhotoCrop, TilePlacements } from "@quilto/engine";
import type { CollageChoices, Page } from "./collage-choices.ts";

/** What only a photo over a cut needs. `over-cut.ts` brings it, which is loaded for collages with several pages. */
interface OverCut {
  roomAtEdges(choices: CollageChoices): Pick<Collage, "sideRoom">;
  placedAtEdges(photos: readonly Photo[], choices: CollageChoices, place: (others: readonly Photo[]) => TilePlacements): TilePlacements;
  /** With the photo that comes over from the page before, where both are in Freeform. It is the last one. */
  placedWithComing(placed: TilePlacements, choices: CollageChoices, photos: readonly Photo[]): TilePlacements;
  cropAtEdge(photo: Photo, crop: PhotoCrop | undefined, choices: CollageChoices, edge: PhotoAtEdge, faces: readonly FaceBox[], style: Collage["photoStyle"]): { readonly crop: PhotoCrop | undefined } | undefined;
}
let arrived: OverCut | undefined;
/** Only for a page with a photo at an edge. No such page is there before this. */
export const overCut = (): OverCut => arrived!;
export const bringOverCut = (code: OverCut): void => void (arrived = code);

/** A photo that goes on at an edge of a page. */
export interface PhotoAtEdge {
  readonly photoId: string;
  readonly share: number;
  /** Of the page where it begins, so that it is as tall on the next one. */
  readonly margin: number;
  readonly crop: PhotoCrop | undefined;
  readonly adjustments: PhotoAdjustments | undefined;
  readonly caption: CollageChoices["captions"][string] | undefined;
  /** In Freeform it is where somebody put it: how the photos lie on the page where it begins. */
  readonly from?: Arrangement;
  /** The titles of both pages, if there are any. It leaves them free on both, or its halves would have different heights. */
  readonly titles?: readonly TitlesOfPage[];
}

export interface TitlesOfPage {
  readonly texts: readonly CollageText[];
  readonly margin: number;
}

/** On the left the photo of the page before, and on the right one of the page itself. */
export interface Edges {
  readonly left?: PhotoAtEdge;
  readonly right?: PhotoAtEdge;
}

export type OfPage = Pick<Page, "goesOver" | "photoIds" | "isFreeform" | "arrangement" | "layout" | "margin" | "crops" | "ownAdjustments" | "captions" | "texts">;

/** Layouts that fill the page to its edges. The others make a figure in its middle, or places of another outline. */
const withEdges: ReadonlySet<string> = new Set(["grid", "justified", "masonry", "mosaic", "feature"]);
/** With a photo at both edges, the others still have about a third of the page. */
const MOST_WITH_TWO = 0.31;

/** In Freeform, photos are where somebody put them. */
export const hasEdges = ({ isFreeform, layout }: Pick<Page, "isFreeform" | "layout">): boolean =>
  !isFreeform && withEdges.has(layout.kind) && !(layout.kind === "grid" && layout.strips); // Strips run into the edges themselves.

/** Whether a page has photos of its own besides `goingId`. Without one, most of the page would be empty. */
export const hasOthers = ({ photoIds }: Pick<Page, "photoIds">, goingId: string | undefined): boolean => photoIds.some((id) => id !== goingId);

/** In Freeform a photo goes on where it hangs over the right edge of its page, on another page in Freeform. */
export function hangsOver({ isFreeform, arrangement }: Pick<Page, "isFreeform" | "arrangement">, photoId: string): boolean {
  const tile = isFreeform && arrangement?.tiles.find((tile) => tile.photoId === photoId);
  if (!tile || !arrangement) return false;
  const turn = (tile.angle * Math.PI) / 180;
  return tile.x + (Math.abs(tile.width * Math.cos(turn)) + Math.abs(tile.height * Math.sin(turn))) / 2 > arrangement.width * 0.505;
}

const goesOnInFreeform = (page: OfPage | undefined, next: OfPage | undefined): boolean =>
  Boolean(page?.goesOver && next?.isFreeform && next.arrangement && page.photoIds.includes(page.goesOver.photoId) && hangsOver(page, page.goesOver.photoId));

const goesOn = (page: OfPage | undefined, next: OfPage | undefined): boolean => {
  if (goesOnInFreeform(page, next)) return true;
  if (!page?.goesOver || !next || !hasEdges(page) || !hasEdges(next)) return false;
  const { photoId } = page.goesOver;
  return page.photoIds.includes(photoId) && hasOthers(page, photoId) && hasOthers(next, next.goesOver?.photoId);
};

export function titlesOf(pages: readonly OfPage[]): Pick<PhotoAtEdge, "titles"> {
  const titles = pages.map(({ texts, margin }) => ({ texts: texts.filter(({ titleAt }) => titleAt), margin })).filter(({ texts }) => texts.length > 0);
  return titles.length > 0 ? { titles } : {};
}

/** What is at the edges of the page at `index`. Both pages of a photo find the same for it. */
export function edgesAt(pages: readonly OfPage[], index: number): Edges {
  const goesFrom = (at: number) => goesOn(pages[at], pages[at + 1]);
  const from = (at: number): PhotoAtEdge | undefined => {
    if (!goesFrom(at)) return undefined;
    const { goesOver, margin, crops, ownAdjustments, captions, isFreeform, arrangement } = pages[at]!;
    const { photoId, share } = goesOver!;
    const hasTwo = goesFrom(at - 1) || goesFrom(at + 1);
    return { photoId, share: hasTwo ? Math.min(share, MOST_WITH_TWO) : share, margin, crop: crops[photoId], adjustments: ownAdjustments[photoId], caption: captions[photoId], ...(isFreeform && arrangement ? { from: arrangement } : titlesOf([pages[at]!, pages[at + 1]!])) };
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
const edgesOfAlone = (edges: Edges, choices: CollageChoices): Edges => {
  const isAsWas = (edge: PhotoAtEdge | undefined) => edge && (edge.from ? choices.isFreeform && choices.arrangement : hasEdges(choices)) ? edge : undefined;
  const [left, right] = [isAsWas(edges.left), isAsWas(edges.right)];
  return left === edges.left && right === edges.right ? edges : { ...(left && { left }), ...(right && { right }) };
};

/** Without those in Freeform, which no layout makes room for. */
export function edgesOfLayout(choices: CollageChoices): Edges {
  const { left, right } = edgesOf(choices);
  return { ...(left && !left.from && { left }), ...(right && !right.from && { right }) };
}

export const withComing = (placed: TilePlacements, choices: CollageChoices, photos: readonly Photo[]): TilePlacements =>
  (edgesOf(choices).left?.from ? overCut().placedWithComing(placed, choices, photos) : placed);

/** The page's own photos, for what places them in Freeform. The same list if no other comes over. */
export function withoutComing(photos: readonly Photo[], choices: CollageChoices): readonly Photo[] {
  const { left } = edgesOf(choices);
  return left?.from ? photos.filter(({ id }) => id !== left.photoId) : photos;
}

/** All photos that are drawn on the page: its own, and the one that comes over from the page before. */
export function photoIdsOnPage(choices: CollageChoices): readonly string[] {
  const { left } = edgesOf(choices);
  return left ? [...choices.photoIds, left.photoId] : choices.photoIds;
}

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
  const { left, right } = edgesOfLayout(choices);
  return left || right ? photos.filter(({ id }) => id !== left?.photoId && id !== right?.photoId) : photos;
}

const hasPhotoAtEdge = (choices: CollageChoices): boolean => Object.keys(edgesOf(choices)).length > 0;

const hasPhotoForLayout = (choices: CollageChoices): boolean => Object.keys(edgesOfLayout(choices)).length > 0;

/** What layouts leave free for such photos, see `Collage`. */
export const sideRoomOf = (choices: CollageChoices): Pick<Collage, "sideRoom"> => (hasPhotoForLayout(choices) ? overCut().roomAtEdges(choices) : {});

/** The places of the others, which `place` gives, and then those of the photos at the edges. */
export const placedWithEdges = (photos: readonly Photo[], choices: CollageChoices, place: (others: readonly Photo[]) => TilePlacements): TilePlacements =>
  hasPhotoForLayout(choices) ? overCut().placedAtEdges(photos, choices, place) : place(photos);

/** A photo goes over from this page or to it, so both have to be saved at the same scale. */
export const isJoined = (choices: CollageChoices): boolean => hasPhotoAtEdge(choices) || (choices.areThingsAcross && (choices.pages !== null || choices.fromBeside !== undefined)) || (pageAmongOf(choices) !== undefined && showsAcross(choices));

/** In Freeform a photo that hung over the right edge is moved to the left until it is all on its page. */
export function withPhotoInside({ isFreeform, arrangement }: Pick<Page, "isFreeform" | "arrangement">, photoId: string): Partial<Page> {
  if (!isFreeform || !arrangement) return {};
  const inside = (width: number) => Math.max(0, arrangement.width * 0.47 - width / 2);
  return { arrangement: { ...arrangement, tiles: arrangement.tiles.map((tile) => (tile.photoId === photoId && tile.x > inside(tile.width) ? { ...tile, x: inside(tile.width) } : tile)) } };
}

/** The page before doesn't keep half a photo when the open one has a layout from now on, which has no place for the other half. */
export function withoutHalfBefore(next: CollageChoices, before: CollageChoices): CollageChoices {
  const page = next.pages?.before.at(-1);
  if (next.isFreeform || !before.isFreeform || next.pageId !== before.pageId || !page?.goesOver || !hangsOver(page, page.goesOver.photoId)) return next;
  return { ...next, pages: { ...next.pages!, before: next.pages!.before.with(-1, { ...page, ...withPhotoInside(page, page.goesOver.photoId), goesOver: null }) } };
}
