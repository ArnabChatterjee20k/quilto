import type { Background, Color } from "./background.ts";
import type { PatternOnTop } from "./pattern-on-top.ts";
import type { PhotoAdjustments } from "./photo-adjustments.ts";
import type { PhotoStyle } from "./photo-style.ts";

/** A photo in the collage. Width and height are upright pixels, after EXIF rotation. */
export interface Photo {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  /** Which part its frame shows. Kept with the photo, so it goes along to every place and layout. */
  readonly crop?: PhotoCrop;
  /** Its own colors, in place of the collage's. Take it away to go back to those. */
  readonly adjustments?: PhotoAdjustments;
  /**
   * Width over height of the photo whose place it took in a swap. Layouts arrange it as if it had that shape, so every
   * photo stays where it was, and then fit the cells to the real shapes. Unset for a photo in its own place.
   */
  readonly placeShape?: number;
}

/** The frame is always filled, whatever is asked for. Without a crop, or with only a zoom of 1, Placements says what shows. */
export interface PhotoCrop {
  /** How much larger than the smallest size that fills the frame. From 1, see `photoZoomLimits`. */
  readonly zoom: number;
  /**
   * The point of the upright photo in the middle of the frame, from 0 (left or top) to 1. Near the photo's edge the
   * frame stops at the edge, and the point stays in view: 0 and 1 show that edge in every frame. Unset in a direction, what shows there is as usual.
   */
  readonly x?: number;
  readonly y?: number;
  /** Where faces are in the photo, the largest first. They stay in the frame where nothing else is chosen. Found, never chosen, so it is not kept with the rest. */
  readonly faces?: readonly FaceBox[];
  /** Faces don't stay at the lower edge of the frame when the photo has more below them. Collages from before there was this keep their parts. */
  readonly hasRoomBelow?: boolean;
}

/** From the forehead to the chin, as parts of the upright photo's width and height. */
export interface FaceBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The finished picture's size in pixels. */
export interface CanvasSize {
  readonly width: number;
  readonly height: number;
}

/**
 * With few photos, a layout can leave some of its room empty, so that its places suit them better. It is made for a number of photos in a space
 * of about one shape, and means nothing in any other.
 */
export interface Fit {
  readonly photos: number;
  /** Width over height of the space that it was made for. */
  readonly shape: number;
  /** The parts of that space's width and height that the photos take. */
  readonly width: number;
  readonly height: number;
}

export interface GridLayout {
  readonly kind: "grid";
  /** Photos join into strips, `columns` of them, and the gap is only between those. "rows" are upright and fill the space in one or more rows, with `columns` in each, "columns" are from before that, "reels" run whichever way suits the photos, and "film" is from before a shorter one stood in the middle. */
  readonly strips?: "rows" | "columns" | "reels" | "film";
  /** "auto" weighs how well the cells fit the photos' shapes against how far the last row stretches. */
  readonly columns: number | "auto";
  /** Which photos, counted in their order, have two places side by side: wide ones with several people, who would be cut in one. Not with `strips`. */
  readonly wide?: readonly number[];
  readonly fit?: Fit;
}

/** Photos in a row share a height, and widths follow each photo's shape. */
export interface JustifiedLayout {
  readonly kind: "justified";
  /** "auto" weighs little cropping against equally tall rows. */
  readonly rows: number | "auto";
  readonly fit?: Fit;
}

/** Columns of equal width, each filled with photos of different heights. After a swap, widths can differ a little. */
export interface MasonryLayout {
  readonly kind: "masonry";
  /** "auto" picks the count that crops least. */
  readonly columns: number | "auto";
  readonly fit?: Fit;
}

/** Large and small cells mixed. */
export interface MosaicLayout {
  readonly kind: "mosaic";
  /** A whole number. Another seed gives another arrangement; the same seed always gives the same one. */
  readonly seed: number;
  readonly fit?: Fit;
}

/**
 * The first photo large, nearly in its own shape, with the others around it. A panorama gets no taller than its shape
 * allows, so on a tall canvas it is as wide as the canvas, but others can be larger.
 */
export interface FeatureLayout {
  readonly kind: "feature";
  /**
   * Where the large photo is: at the top left, or in the middle with others on opposite sides. The middle needs at least
   * 5 photos, and up to 12 it is only used if it does not cut the others much more. With fewer it is the same as the corner.
   * "spread" puts several apart from each other, all over the canvas. One alone is then in the middle.
   */
  readonly at: "corner" | "center" | "spread";
  /** How many of the first photos are large. They are put together in one block, except with "spread". At most 6 and a third of all photos, and 1 if it is missing. */
  readonly large?: number;
  /** How large they are, from -100 to 100. Without it, or with 0, they have the usual size. At both ends they are still clearly larger than all others. */
  readonly size?: number;
  readonly fit?: Fit;
}

/** Straight with gaps, as in a journal; close together and clearly turned; or each by itself, with what they lie on between them. */
export type PrintsPutDown = "stuck in" | "heap" | "strewn";

/**
 * Slightly turned, overlapping photos, like prints on a table. They cover the area inside the margin, and only
 * corners hang over it. They have no gap. `placeLayout` also gives the angles.
 */
export interface ScatterLayout {
  readonly kind: "scatter";
  /** Whole prints on something, instead: each in its photo's own shape, with room around them. `true` is the first way of putting them down. */
  readonly prints?: true | PrintsPutDown;
  readonly fit?: Fit;
}

/** Whole hexagons of one size that fit together, in the middle of the canvas. Nothing is cut off at its edge. */
export interface HoneycombLayout {
  readonly kind: "honeycomb";
  /** Its rows change places so that it doesn't lean to one side. Unset in collages from before that, whose photos stay where they are. */
  readonly isCentered?: true;
}

/** The same with circles. */
export interface CirclesLayout {
  readonly kind: "circles";
  readonly isCentered?: true;
}

/**
 * Thousands of small photos that form one of them. Photos repeat, so there are more places than photos: which one goes
 * where takes `matchPhotomosaic`, and `placePhotomosaic` then places them. Until that is known, `placeLayout` repeats them in their order.
 */
export interface PhotomosaicLayout {
  readonly kind: "photomosaic";
  /** The photo that the others form. When it is gone, the first one takes its place. */
  readonly photoId: string;
  /** From 0 to 1, for `cellTint`. */
  readonly likeness: number;
  /** In thousandths of the canvas width. It has its own, because the ones that suit a few large photos would break up the picture. */
  readonly gap: number;
  readonly corners: number;
  /** A whole number. Another seed gives another mosaic of the same photos, whose order doesn't count. */
  readonly seed: number;
  /**
   * How much was known about the photos when the person chose this one: which look alike, and where the face is. Like another seed, another
   * number gives another mosaic. So what is chosen anew uses all that is known by then, and undo brings back the one from before.
   */
  readonly known?: number;
  /** Where locked photos are, as parts of the area inside the margin. Photos that aren't locked any more can still be in it. */
  readonly lockedAt: Readonly<Record<string, Point>>;
}

/**
 * Rows of photos that form a heart, a star, a circle or letters together. The outline cuts the ones at the edge, see `figuresOf`, but
 * their placements are whole rectangles around what is left of them.
 */
export interface ShapeLayout {
  readonly kind: "shape";
  readonly form: "heart" | "star" | "circle" | "arrow" | "letters";
  /** For letters, as the person wrote it, see `lettersIn`. Without any, an example stands there. */
  readonly words?: string;
  /** How `words` look, when a font has to draw some of them. Kept with them, so that photos are in the same places in every browser. */
  readonly drawn?: WordDrawing;
  /** The preset's own example. Without one it is "50". */
  readonly example?: string;
  /** For each place, from left to right and from top to bottom, which photo is there. Unset, they are in their order. */
  readonly order?: readonly number[];
  /** That the app keeps the photos in the order of their dates, and whether it still has to sort them. For the engine it means nothing. */
  readonly byDate?: "due" | "done";
  /** In a tall space a heart becomes taller, and letters stand in rows where that makes them larger. Unset in collages from before they could. */
  readonly isTall?: true;
  /** Letters have rows that end where their strokes do, and gaps no wider than thin strokes bear. Unset in collages from before they had. */
  readonly isNeat?: true;
  /** The space for which the rows were found. They stay the same rows when the edge around the collage gets wider or narrower, so nobody changes places. Unset, they are found for the space there is. */
  readonly rowsFor?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
}

/** The distance to the outline for each cell of a word's box, see `mapOf`. As text, so that it is kept, compared and undone like all else. */
export interface WordDrawing {
  readonly columns: number;
  readonly cells: string;
  /** How many rows of letters are in it, each as high as the others. Unset in one row. */
  readonly rows?: number;
  /** The same word in rows, for a tall space. */
  readonly inRows?: WordDrawing;
}

export type Layout =
  | ShapeLayout | GridLayout | JustifiedLayout | MasonryLayout | MosaicLayout | FeatureLayout | ScatterLayout | HoneycombLayout | CirclesLayout | PhotomosaicLayout;

/**
 * How each tile is cut out of its rectangle. A hexagon stands on a corner and touches all four sides. In a rectangle
 * that is not square a circle becomes longer: straight, with round ends. Only rectangles have the collage's corner radius.
 */
export type Outline = "rectangle" | "hexagon" | "circle";

/** Strips along the top or bottom, or both, between the margin and the photos. However high they are, some of the canvas stays for photos. */
export interface TitleRoom extends TitleStrip {
  readonly side: "top" | "bottom";
  /** The one along the other edge. */
  readonly other?: TitleStrip;
}

export interface TitleStrip {
  readonly height: number;
  /** Not even a corner of a turned photo hangs over it. */
  readonly keepsCornersOut?: true;
}

/** Strips under photos, for their captions. Like a frame, a strip takes its room from the photo, so tiles stay as they are. Only rectangles have them. */
export interface CaptionStrips {
  /** By the place of the photo in its Placements, up to the tile's lower edge. 0 for a photo without one. */
  readonly heights: Float32Array;
  /** The font size of each caption there. */
  readonly sizes: Float32Array;
  /** Of the strips, where photos have no frame. Else they are a part of the frame, in its color. */
  readonly color: Color;
}

/** The whole picture around a collage that has a frame. The background goes on to its edges, and nothing else of the collage is outside of its own canvas. */
export interface PlaceWithin {
  readonly canvas: CanvasSize;
  /** Where the collage's own canvas starts in it. */
  readonly x: number;
  readonly y: number;
  /** How round the corners of the collage's own canvas are, the upper two and the lower two. */
  readonly corners: readonly [upper: number, lower: number];
}

/** The canvas with the frame around it, if there is one. */
export const wholeCanvas = ({ canvas, within }: Pick<Collage, "canvas" | "within">): CanvasSize => within?.canvas ?? canvas;

/** Every length is in canvas pixels. */
export interface Collage {
  readonly canvas: CanvasSize;
  /** A frame goes around this canvas. */
  readonly within?: PlaceWithin;
  readonly layout: Layout;
  readonly margin: number;
  /** Layouts leave this free for the title and the texts beside the photos. Photos in freeform stay where they are. */
  readonly titleRoom?: TitleRoom;
  /** How far from the left and the right edge of the canvas a photo reaches that goes over to the page beside it. Layouts leave that free, and a gap. */
  readonly sideRoom?: { readonly left: number; readonly right: number };
  readonly gap: number;
  readonly cornerRadius: number;
  /** Unset, the layout decides. In freeform, give the arrangement's. */
  readonly outline?: Outline;
  /** The person placed the photos, so a shape that they formed before doesn't cut them any more. */
  readonly isFreeform?: true;
  /** Shadows and frames. Without it photos have neither. */
  readonly photoStyle?: PhotoStyle;
  /** Unset, no photo has one. */
  readonly captionStrips?: CaptionStrips;
  /** The colors of all photos that have none of their own. The background and frames keep theirs. */
  readonly adjustments?: PhotoAdjustments;
  /** A plain color is short for a solid background without grain. */
  readonly background: Background | Color;
  /** Over the background and under everything else. */
  readonly patternOnTop?: PatternOnTop;
  /** With it, the background and its pattern go on across several pages next to each other, and this one shows its part. */
  readonly pageAmong?: PageAmong;
}

/** One of several pages of the same size. The first has `index` 0. */
export interface PageAmong {
  readonly index: number;
  readonly count: number;
}

/**
 * Where each photo goes, in photo order: x, y, width, height for photo i start at index i * 4.
 * Canvas pixels, origin at the top left. Photos fill their rectangle, or what a frame leaves of it: see `photoArea`. Unless a photo has its own crop, the sides are cropped equally;
 * when height is lost, a third comes off the top, but at most 8% of the photo, and the rest off the bottom, because heads are usually near the top.
 * In hexagons and circles only an eighth comes off the top, with the same limit, because their outline already cuts there.
 */
export type Placements = Float32Array;

/** A photo placed by hand. Lengths and positions are in its arrangement's pixels. */
export interface Tile {
  readonly photoId: string;
  /** The tile's center, measured from the center of the arrangement. */
  readonly x: number;
  readonly y: number;
  /** Before turning. The photo fills the tile and is cropped as in Placements, in its own direction. */
  readonly width: number;
  readonly height: number;
  /** Clockwise degrees, from -180 up to 180. */
  readonly angle: number;
  /** A locked tile stays as it is until it is unlocked. */
  readonly locked: boolean;
}

/** What a layout had the photos by. Gap and margin are in thousandths of the canvas width. */
export interface StartingLayout {
  readonly layout: Layout;
  readonly gap: number | "auto";
  readonly margin: number;
  /** All photos in the order that they were arranged in. */
  readonly photoIds: readonly string[];
}

/**
 * The freeform layout: every photo where the user put it. Plain data, and changing the canvas size does not change it.
 * Keep it while another layout is shown, and it is there to come back to.
 */
export interface Arrangement {
  /**
   * The canvas it was started on. This never changes: on any other canvas the area is scaled evenly to fit, and centered.
   * A tile whose center would then be off the canvas is shown with its center on the nearest edge.
   */
  readonly width: number;
  readonly height: number;
  /** How its tiles are cut out. Unset: rectangles. */
  readonly outline?: Outline;
  /** In stacking order, the bottom tile first. */
  readonly tiles: readonly Tile[];
  /** The layout that had the photos before anything was changed by hand, for another canvas. Another one can be looked at in between. Unset in one from before this was noted. */
  readonly startedIn?: StartingLayout;
  /** For one that was arranged anew for this canvas: what it was made from, and its own tiles as they were then. The way back starts from there. */
  readonly madeFrom?: { readonly first: Arrangement; readonly tiles: readonly Tile[] };
}

/** An arrangement or a layout on a canvas, ready to draw: index i is the same tile in all three, the bottom tile first. */
export interface TilePlacements {
  readonly photoIds: readonly string[];
  /** Each tile before it is turned around its center. */
  readonly placements: Placements;
  /** Clockwise degrees. */
  readonly angles: Float32Array;
  /** The colors of a photomosaic: `FLOATS_PER_TINT` numbers for each tile. Unset where photos keep their own. */
  readonly tints?: Float32Array;
}

/** What part of the canvas is on screen: screen = canvas point * scale + offset, in CSS pixels. */
export interface View {
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}
