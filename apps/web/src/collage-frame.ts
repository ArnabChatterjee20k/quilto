import { breakLines, wholeCanvas } from "@quilto/engine";
import type { Background, CanvasSize, Collage, Color, PlaceWithin, TextFont, TextLine } from "@quilto/engine";
import { clearestOn } from "./background-choices.ts";
import { EM, halvesOf, lineOf, shortened } from "./caption-lines.ts";
import { frameDrawings } from "./frame-drawings.ts";
import { collageFrameKinds } from "./frame-kinds.ts";
import type { FrameKind, FrameWords } from "./frame-kinds.ts";
import { prepareLetters } from "./text-drawing.ts";
import { fontShapes } from "./text-fonts.ts";
import type { Area } from "./text-place.ts";

/** The frame around the whole collage: around the photos and the background between them. The rest of the background is outside. */
export interface CollageFrame {
  readonly kind: keyof typeof collageFrameKinds;
  /** Lengths are in thousandths of the canvas's shorter side, so that a frame looks the same in every size. */
  readonly width: number;
  /** Unset, it is the kind's own. */
  readonly color?: Color;
  /** The dark one of the two that some kinds have. */
  readonly isDark?: boolean;
  /** How round the outside is. */
  readonly corners: number;
  /** From 0 to 1. */
  readonly shadow: number;
  /** Between the frame and the edge of the canvas. */
  readonly space: number;
}

/** By their ids. A missing one is empty. They stay when the frame goes. */
export type WordsOnFrame = Readonly<Partial<Record<FrameWords["id"], string>>>;

/** With all that is needed to draw it. */
export interface DrawnFrame extends CollageFrame {
  readonly color: Color;
  /** Only those that this kind has. */
  readonly words: WordsOnFrame;
  /** Which marks over the photos are left out, because somebody's face is there: places in what the drawing gives as its `marks`. */
  readonly hiddenMarks?: readonly number[];
}

/** What the numbers can be. */
export const frameLimits = { width: { min: 1, max: 140 }, corners: { min: 0, max: 200 }, space: { min: 0, max: 150 }, shadow: { min: 0, max: 1 } } as const;

export const kindOf = ({ kind }: Pick<CollageFrame, "kind">): FrameKind => collageFrameKinds[kind];

/** One of this kind as it starts. On a clear background it goes to the edge, because nothing would be around it. */
export function startingFrame(kind: CollageFrame["kind"], background: Background): CollageFrame {
  const { width, corners, shadow, space } = collageFrameKinds[kind];
  return { kind, width, corners, shadow, space: background.kind === "transparent" ? 0 : space };
}

export function drawnFrame(frame: CollageFrame, words: WordsOnFrame, background: Background): DrawnFrame {
  const { color: own, words: lines = [] } = kindOf(frame);
  const color = frame.color ?? (own && "light" in own ? own[frame.isDark ? "dark" : "light"] : own) ?? clearestOn(background);
  return { ...frame, color, words: Object.fromEntries(lines.flatMap(({ id }) => (words[id] ? [[id, words[id]]] : []))) };
}

const startingTitles = Object.values(collageFrameKinds).flatMap((kind: FrameKind) => kind.startsWith ?? []);

/** What is on a frame of this kind when somebody chooses it: their own words, or those that it starts with instead of another frame's. */
export function startingWords(kind: CollageFrame["kind"], { title, ...others }: WordsOnFrame, isEmptied = false): WordsOnFrame {
  const { startsWith } = kindOf({ kind }), isOwn = title && !startingTitles.includes(title);
  const next = isOwn ? title : isEmptied ? undefined : startsWith;
  return { ...others, ...(next && { title: next }) };
}

/** For what loads the fonts. */
export const frameAsText = (frame: DrawnFrame | undefined): { readonly font: TextFont; readonly words: string }[] =>
  (frame ? [...(kindOf(frame).words ?? []).flatMap(({ id, font }) => (frame.words[id] ? [{ font, words: `${frame.words[id]}…` }] : [])), ...(kindOf(frame).printed ?? []).map((font) => ({ font, words: "0" }))] : []);

/** For someone who can't see it. */
export const frameInWords = (frame: DrawnFrame | undefined) => (frame && kindOf(frame).words || []).flatMap(({ id }) => (id === "month" ? monthOf(frame!.words).name : frame!.words[id] ?? [])).join(", ");

export const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The month on a calendar page. `first` is the weekday that it begins on, from Monday as 0. */
export function monthOf({ month = "2026-07" }: WordsOnFrame): { readonly name: string; readonly shortName: string; readonly first: number; readonly days: number } {
  const [year, number] = month.split("-").map(Number) as [number, number];
  const name = monthNames[number - 1]!;
  return { name: `${name} ${year}`, shortName: `${name.slice(0, 3)} ${year}`, first: (new Date(Date.UTC(year, number - 1, 1)).getUTCDay() + 6) % 7, days: new Date(Date.UTC(year, number, 0)).getUTCDate() };
}

export interface Rectangle {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

type Radii = readonly [upper: number, lower: number];

export interface FramePlace {
  /** What is inside of the frame: the collage itself is laid out in it. In whole canvas pixels. */
  readonly inside: Rectangle;
  /** Of its upper and its lower corners. */
  readonly insideRadius: Radii;
  readonly outside: Rectangle;
  readonly outsideRadius: number;
}

/** So much of the canvas's shorter side is left for the collage at least. */
const LEAST_INSIDE = 0.3;

/** Its words can need room, see `sides`. */
type FrameWithWords = CollageFrame & { readonly words?: WordsOnFrame };

/** Where the frame is on the canvas. `zoom` makes it larger, for a small picture of it. */
export function placeOf(frame: FrameWithWords, canvas: CanvasSize, zoom = 1): FramePlace {
  const { width, corners, space } = frame;
  const shorter = Math.min(canvas.width, canvas.height);
  const sides = kindOf(frame).sides(width, canvas, frame.words ?? {});
  const taken = space * 2 + Math.max(sides.side * 2, sides.above + sides.below);
  // Narrower when the canvas has no room for all of it.
  const scale = Math.min((shorter / 1000) * zoom, ((1 - LEAST_INSIDE) * shorter) / taken);
  const [around, side, above, below] = [space, sides.side, sides.above, sides.below].map((length) => (zoom === 1 ? Math.round(length * scale) : length * scale)) as [number, number, number, number];
  const outside = { x: around, y: around, width: canvas.width - around * 2, height: canvas.height - around * 2 };
  const outsideRadius = kindOf(frame).isSquare ? 0 : Math.min(corners * scale, outside.width / 2, outside.height / 2);
  const upperRadius = Math.max(0, outsideRadius - Math.max(side, above));
  return {
    inside: { x: around + side, y: around + above, width: outside.width - side * 2, height: outside.height - above - below },
    insideRadius: [upperRadius, kindOf(frame).isRoundInside ? upperRadius : Math.max(0, outsideRadius - Math.max(side, below))],
    outside, outsideRadius,
  };
}

/** For the engine and the renderer. */
export function placeWithin(frame: FrameWithWords, canvas: CanvasSize): PlaceWithin {
  const { inside, insideRadius } = placeOf(frame, canvas);
  return { canvas, x: inside.x, y: inside.y, corners: insideRadius };
}

export type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const cssColor = ([red, green, blue]: Color, opacity = 1) => `rgb(${Math.round(red * 255)} ${Math.round(green * 255)} ${Math.round(blue * 255)} / ${opacity})`;
/** Towards white or black. */
export const mixed = ([red, green, blue]: Color, to: number, part: number): Color => [red + (to - red) * part, green + (to - green) * part, blue + (to - blue) * part, 1];
export const isDark = ([red, green, blue]: Color) => red * 0.3 + green * 0.59 + blue * 0.11 < 0.5;

/** Adds a rectangle with round corners to the path. */
export function addRound(context: Context, { x, y, width, height }: Rectangle, radius: number | Radii): void {
  const [upper, lower] = (typeof radius === "number" ? [radius, radius] : radius).map((length) => Math.max(0, Math.min(length, width / 2, height / 2))) as [number, number];
  context.roundRect(x, y, width, height, [upper, upper, lower, lower]);
}
export const inset = ({ x, y, width, height }: Rectangle, by: number): Rectangle => ({ x: x + by, y: y + by, width: width - by * 2, height: height - by * 2 });

/** Where the collage's own canvas is on the context, in its pixels. */
interface View {
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
  /** Where a picture of the whole collage ends. Its height is rounded for itself, so that can be a pixel after the collage. */
  readonly end?: number;
}

/** For a picture of the whole collage in this size, on a context that starts `top` pixels further down. */
export function viewIn(collage: Collage, { width, height }: CanvasSize, top = 0): View {
  const scale = width / wholeCanvas(collage).width;
  return { scale, offsetX: (collage.within?.x ?? 0) * scale, offsetY: (collage.within?.y ?? 0) * scale - top, end: height - top };
}

/** Inside of a frame, nothing of the collage is drawn over it. Without one, nothing changes. */
export function clipToCollage(context: Context, collage: Collage, view: View): void {
  if (!collage.within) return;
  context.beginPath();
  addRound(context, insideIn(collage, view), collage.within.corners.map((radius) => radius * view.scale) as [number, number]);
  context.clip();
}

/** Is told where the person's words are, in pixels of the whole canvas. */
type NoteWords = (id: FrameWords["id"], area: Rectangle) => void;

/** As `clipToCollage`, until the returned function is called. It also has smooth corners on a canvas without a page, where a clip has none. */
export function openCollage(context: Context, collage: Collage, view: View): () => void {
  if (!collage.within) return () => {};
  const inside = insideIn(collage, view);
  const finish = keepCorners(context, inside, collage.within.corners.map((radius) => radius * view.scale) as [number, number], "inside");
  context.save();
  context.beginPath();
  context.rect(inside.x, inside.y, inside.width, inside.height);
  context.clip();
  return () => {
    context.restore();
    finish();
  };
}

const insideIn = ({ canvas }: Collage, { scale, offsetX, offsetY }: View): Rectangle =>
  onPixelsWithin({ x: offsetX, y: offsetY, width: canvas.width * scale, height: canvas.height * scale });

/** The whole pixels that are all inside. The preview's photos end there too. */
function onPixelsWithin({ x, y, width, height }: Rectangle): Rectangle {
  const [left, top] = [Math.ceil(x - 0.01), Math.ceil(y - 0.01)];
  return { x: left, y: top, width: Math.floor(x + width + 0.01) - left, height: Math.floor(y + height + 0.01) - top };
}

/**
 * What is drawn until the returned function is called stays only on one side of the round corners, with smooth edges. Elsewhere in the four squares
 * comes back what was there. The context can be moved and scaled, not turned.
 */
export function keepCorners(context: Context, shape: Rectangle, radius: number | Radii, side: "inside" | "outside"): () => void {
  const { a: scale, e: startX, f: startY } = context.getTransform();
  const { x, y, width, height } = { x: shape.x * scale + startX, y: shape.y * scale + startY, width: shape.width * scale, height: shape.height * scale };
  const radii = (typeof radius === "number" ? [radius, radius] : radius).map((length) => Math.max(0, Math.min(length * scale, width / 2, height / 2))) as [number, number];
  const corners = radii.flatMap((length, lower) => [0, 1].flatMap((right) => {
    const side = Math.ceil(length) + 1;
    const left = right ? Math.ceil(x + width) - side : Math.floor(x), top = lower ? Math.ceil(y + height) - side : Math.floor(y);
    if (length <= 0 || top >= context.canvas.height || top + side <= 0 || left >= context.canvas.width || left + side <= 0) return [];
    const before = new OffscreenCanvas(side, side).getContext("2d")!;
    before.drawImage(context.canvas, -left, -top);
    return [{ left, top, side, before }];
  }));
  return () => {
    for (const { left, top, side: length, before } of corners) {
      const addShape = (onto: Context, isKept: boolean) => {
        onto.beginPath();
        if (isKept !== (side === "inside")) onto.rect(left - 1, top - 1, length + 2, length + 2);
        addRound(onto, { x, y, width, height }, radii);
      };
      before.globalCompositeOperation = "destination-out";
      before.translate(-left, -top);
      addShape(before, true);
      before.fill("evenodd");
      context.save();
      context.resetTransform();
      context.beginPath();
      context.rect(left, top, length, length);
      context.clip();
      // Whatever was drawn last can have left a clear color.
      context.fillStyle = "#000";
      context.globalAlpha = 1;
      context.globalCompositeOperation = "destination-out";
      addShape(context, false);
      context.fill("evenodd");
      context.globalCompositeOperation = "lighter";
      context.drawImage(before.canvas, left, top);
      context.restore();
    }
  };
}

/** `drawCollageFrame` for a collage of which the view is known. */
export function drawFrameAround(context: Context, frame: DrawnFrame, collage: Collage, { scale, offsetX, offsetY, end }: View, noteWords?: NoteWords): void {
  const { x, y } = collage.within!;
  context.save();
  context.transform(scale, 0, 0, scale, offsetX - x * scale, offsetY - y * scale);
  drawCollageFrame(context, frame, wholeCanvas(collage), scale, 1, end, noteWords);
  context.restore();
}

/** What a frame is drawn with. Lengths are canvas pixels. */
export interface FrameTools extends FramePlace {
  readonly context: Context;
  readonly frame: DrawnFrame;
  /** A thousandth of the canvas's shorter side. */
  readonly unit: number;
  /** All of the frame, in the fill style that is set. */
  fillRing(): void;
  /** A line along the outside. */
  edge(width: number, style: string): void;
  /** A line around the inside. */
  lineAround(width: number, style: string): void;
  /** The person's words with this id, if there are any. */
  write(id: FrameWords["id"], place: WordsPlace): void;
  /** What stands on every frame of the kind, such as a time. Its font has to be in the kind's `printed`. The id is for what the person chose in another way than by writing it. */
  print(words: string, font: TextFont, place: WordsPlace, id?: FrameWords["id"]): void;
}

export interface WordsPlace {
  /** Where they start, end or have their middle. */
  readonly x: number;
  /** Of the middle of the line, or of all lines. */
  readonly y: number;
  /** Of the letters, as in a text. */
  readonly size: number;
  /** What is wider ends with "…", at the latest. */
  readonly room: number;
  readonly color: string;
  readonly align?: "left" | "center" | "right";
  /** Longer words are drawn smaller, down to this size, before anything of them is left out. */
  readonly leastSize?: number;
  /** Written instead when they are too wide even then. */
  readonly shorter?: string;
  /** They only take the second one when they need it. */
  readonly mostLines?: 1 | 2;
  /** Two lines of about the same length may be this high together, where the letters are larger that way. */
  readonly twoLinesIn?: number;
}

export interface FrameDrawing {
  /** The path of the outside, for the shadow and `fillRing`, when it isn't a rectangle. */
  outline?(context: Context, place: FramePlace, unit: number): void;
  /** What it draws over the photos, as areas that a face can be in. The drawing leaves out those in `hiddenMarks`. */
  marks?(place: FramePlace, unit: number): readonly Rectangle[];
  /** Over the photos too, for the few that have something there. The context can be left changed. */
  draw(tools: FrameTools): void;
}

type Drawings = Readonly<Record<string, FrameDrawing | undefined>>;
let laterDrawings: Drawings | undefined;
let loading: Promise<void> | undefined;
const onLoaded: (() => void)[] = [];

/** `run` is called once the later drawings are there. What was drawn before that has to be drawn again. */
export function listenForFrames(run: () => void): void {
  onLoaded.push(run);
}

const importLaterDrawings = () => import("./later-frame-drawings.ts");
let tries = 0;
/**
 * A browser can remember that it couldn't import a file, and then never asks for it again until the page is loaded anew. So every further
 * try has an address of its own. What the file is called on the website only stands in the built function.
 */
async function readLaterDrawings(): Promise<Drawings> {
  const file = tries++ > 0 && /import\(\s*["'`]([^"'`]+)/.exec(String(importLaterDrawings))?.[1];
  if (!file) return (await importLaterDrawings()).laterFrameDrawings;
  const address = new URL(file, import.meta.url);
  address.searchParams.set("again", `${tries}`);
  return ((await import(/* @vite-ignore */ address.href)) as Awaited<ReturnType<typeof importLaterDrawings>>).laterFrameDrawings;
}

/** Reads the drawing of this frame, if it isn't there. Until then nothing of it is drawn. It fails when the file can't be read, and the next call asks again. */
export async function loadFrame(frame: CollageFrame | undefined, load = readLaterDrawings): Promise<void> {
  if (frame && kindOf(frame).isLater) await loadLaterFrames(load);
}

/** All of them are in one file. */
export async function loadLaterFrames(load = readLaterDrawings): Promise<void> {
  if (laterDrawings) return;
  await (loading ??= load().then((drawings) => {
    laterDrawings = drawings;
    for (const run of onLoaded) run();
  }).finally(() => (loading = undefined)));
}

/** For when the connection is back or somebody chooses one: what was asked for before can still fail, and then it is asked for again. */
export async function askAgainForLaterFrames(): Promise<void> {
  await loading?.catch(() => undefined);
  await loadLaterFrames();
}

export const isFrameDrawable = (frame: CollageFrame) => drawingOf(frame) !== undefined;
const drawingOf = ({ kind }: CollageFrame): FrameDrawing | undefined => (frameDrawings as Drawings)[kind] ?? laterDrawings?.[kind];

/** Where photos and their faces are, in pixels of the collage's own canvas. */
export interface PhotosBelowMarks {
  readonly count: number;
  tileAt(index: number): Area;
  /** Takes long for all photos, so it is only asked about those below a mark. */
  facesAt(index: number): readonly Area[];
  /** As long as these are the same, tiles and faces are too. */
  readonly madeFrom: readonly unknown[];
}

/**
 * What it returns gives the same frame without its marks over faces. It can be called in every frame of the page: it looks at the photos
 * again only when they or the marks have changed.
 */
export function createMarksBesideFaces(photos: PhotosBelowMarks): (frame: DrawnFrame, canvas: CanvasSize) => DrawnFrame {
  let foundFor: readonly unknown[] = [];
  let hiddenMarks: readonly number[] = [];
  const meets = (one: Area, other: Area) => one.left < other.right && one.right > other.left && one.top < other.bottom && one.bottom > other.top;
  return (frame, canvas) => {
    const { marks } = drawingOf(frame) ?? {};
    if (!marks) return frame;
    const place = placeOf(frame, canvas);
    const areas = marks(place, Math.min(canvas.width, canvas.height) / 1000).map(({ x, y, width, height }): Area => {
      const [left, top] = [x - place.inside.x, y - place.inside.y];
      return { left, top, right: left + width, bottom: top + height };
    });
    const next = [photos.count, ...photos.madeFrom, ...areas.flatMap(({ left, top, right, bottom }) => [left, top, right, bottom])];
    if (next.length !== foundFor.length || next.some((value, i) => value !== foundFor[i])) {
      const faces: Area[] = [];
      for (let i = 0; i < photos.count; i++) {
        const tile = photos.tileAt(i);
        if (areas.some((area) => meets(area, tile))) faces.push(...photos.facesAt(i));
      }
      [foundFor, hiddenMarks] = [next, areas.flatMap((area, i) => (faces.some((face) => meets(area, face)) ? [i] : []))];
    }
    return hiddenMarks.length > 0 ? { ...frame, hiddenMarks } : frame;
  };
}

/**
 * Draws the frame. On the screen and in a file it is the same drawing: `context` has the canvas's pixels as its units, and `pixels` is
 * how many of its own one of them takes.
 */
export function drawCollageFrame(context: Context, frame: DrawnFrame, canvas: CanvasSize, pixels: number, zoom = 1, end?: number, noteWords?: NoteWords): void {
  const drawing = drawingOf(frame);
  if (!drawing) return;
  const place = onWholePixels(context, placeOf(frame, canvas, zoom), frame.space === 0 ? end : undefined);
  const { inside, insideRadius, outside, outsideRadius } = place;
  const unit = (Math.min(canvas.width, canvas.height) / 1000) * zoom;
  const addOutline = () => (drawing.outline ? drawing.outline(context, place, unit) : addRound(context, outside, outsideRadius));
  context.save();
  if (frame.shadow > 0) {
    context.save();
    context.beginPath();
    context.rect(0, 0, canvas.width, canvas.height);
    addOutline();
    context.clip("evenodd");
    // Only its shadow falls on the canvas: the shape itself is beside it. Shadows don't follow the context's scale.
    const away = canvas.width * 2;
    for (const [distance, softness, strength] of [[14, 38, 0.5], [3, 9, 0.35]] as const) {
      context.shadowColor = `rgb(20 16 24 / ${strength * frame.shadow})`;
      context.shadowBlur = softness * unit * pixels;
      context.shadowOffsetX = away * pixels;
      context.shadowOffsetY = distance * unit * pixels;
      context.fillStyle = "#000";
      context.save();
      context.translate(-away, 0);
      context.beginPath();
      addOutline();
      context.fill();
      context.restore();
    }
    context.restore();
  }
  context.fillStyle = cssColor(frame.color);
  const tools: FrameTools = {
    ...place, context, frame, unit,
    fillRing() {
      context.beginPath();
      addOutline();
      addRound(context, inside, insideRadius);
      context.fill("evenodd");
    },
    lineAround(width, style) {
      context.fillStyle = style;
      context.beginPath();
      addRound(context, inset(inside, -width), insideRadius.map((radius) => radius && radius + width) as [number, number]);
      addRound(context, inside, insideRadius);
      context.fill("evenodd");
    },
    edge(width, style) {
      context.fillStyle = style;
      context.beginPath();
      addRound(context, outside, outsideRadius);
      addRound(context, inset(outside, width), outsideRadius - width);
      context.fill("evenodd");
    },
    write(id, where) {
      const words = frame.words[id];
      if (words) tools.print(words, kindOf(frame).words!.find((line) => line.id === id)!.font, kindOf(frame).isLater ? { leastSize: where.size * 0.75, ...where } : where, id);
    },
    print(words, font, where, id) {
      const area = writeWords(context, words, font, where);
      if (id && area) noteWords?.(id, area);
    },
  };
  drawing.draw(tools);
  context.restore();
}

/** Two smoothed edges that touch let what is behind them through as a thin line. So the frame covers all pixels where the photos end. */
function onWholePixels(context: Context, place: FramePlace, end: number | undefined): FramePlace {
  const { a: scale, e: startX, f: startY } = context.getTransform();
  const snapped = ({ x, y, width, height }: Rectangle, start: (length: number) => number, end: (length: number) => number) => {
    const [left, right] = [start(x * scale + startX), end((x + width) * scale + startX)].map((at) => (at - startX) / scale) as [number, number];
    const [top, bottom] = [start(y * scale + startY), end((y + height) * scale + startY)].map((at) => (at - startY) / scale) as [number, number];
    return { x: left, y: top, width: right - left, height: bottom - top };
  };
  const outside = snapped(place.outside, Math.round, Math.round);
  if (end !== undefined) outside.height = (end - startY) / scale - outside.y;
  return { ...place, inside: snapped(place.inside, (at) => Math.ceil(at - 0.01), (at) => Math.floor(at + 0.01)), outside };
}

function writeWords(context: Context, words: string, font: TextFont, { x, y, size: wanted, leastSize = wanted, shorter, room: width, color, align = "left", mostLines = 1, twoLinesIn }: WordsPlace): Rectangle | undefined {
  const { size, baseline, lineHeight } = fontShapes[font];
  const fittingIn = (...lines: readonly TextLine[]) => ((width * 0.995) / size / Math.max(...lines.map((line) => line.width))) * EM;
  const inOne = fittingIn(lineOf(words, font)), halves = twoLinesIn === undefined ? [] : halvesOf(words, font);
  const inTwo = halves.length === 2 ? Math.min(fittingIn(...halves), twoLinesIn! / (2 * size * lineHeight)) : 0;
  const isInTwo = inTwo > Math.min(wanted, inOne);
  const letters = Math.min(wanted, Math.max(leastSize, isInTwo ? inTwo : inOne)) * size, room = (width / letters) * EM;
  if (!(room > 0)) return undefined;
  if (shorter !== undefined && lineOf(words, font).width > room) return writeWords(context, shorter, font, { x, y, size: wanted, leastSize, room: width, color, align, mostLines, ...(twoLinesIn !== undefined && { twoLinesIn }) });
  const fitted = (part: string) => (lineOf(part, font).width > room ? shortened(part, font, room) : lineOf(part, font)).words;
  let lines = isInTwo ? halves.map((half) => fitted(half.words)) : [fitted(words)];
  if (!isInTwo && mostLines === 2 && lineOf(words, font).width > room) {
    const first = breakLines(words, room, (part) => lineOf(part, font).width)[0]!.words;
    const others = words.slice(first.length).trim();
    if (words.startsWith(first) && others) lines = [fitted(first), fitted(others)];
  }
  context.save();
  context.translate(x, y);
  context.scale(letters / EM, letters / EM);
  prepareLetters(context, { font });
  context.textAlign = align;
  context.fillStyle = color;
  lines.forEach((line, i) => context.fillText(line, 0, (baseline + (i - (lines.length - 1) / 2) * lineHeight) * EM));
  context.restore();
  const [wide, high] = [(Math.max(...lines.map((line) => lineOf(line, font).width)) * letters) / EM, lines.length * lineHeight * letters];
  return { x: align === "left" ? x : align === "right" ? x - wide : x - wide / 2, y: y - high / 2, width: wide, height: high };
}
