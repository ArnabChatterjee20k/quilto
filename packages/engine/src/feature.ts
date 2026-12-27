import type { FeatureLayout, Photo } from "./collage.ts";
import { fitSlices, MOST_LOST } from "./fit-slices.ts";
import { bestRows, justifiedRows, ratioInRow } from "./justified-rows.ts";
import { heightInColumn, leastCroppedColumns } from "./masonry.ts";
import { nudgeApart } from "./nudge-apart.ts";
import { FIT, cellRatio, cut, photosInPlaces } from "./slices.ts";
import type { Slice } from "./slices.ts";
import { evenGroups, MOST_AMONG_FEW, spreadAmongFew } from "./spread-among-few.ts";
import type { FewSearch } from "./spread-among-few.ts";
import { waysToCut } from "./uncropped-ways.ts";

/** Room for other photos beside the large one. Lengths are parts of the canvas height. */
interface Side {
  readonly width: number;
  readonly height: number;
}

interface Arranged {
  readonly slice: Slice;
  readonly cost: number;
}

type Style = "rows" | "columns";

/** How the others can be arranged on each side of the large photos. */
type Styles = Readonly<Record<"left" | "right" | "top" | "bottom", readonly Style[]>>;

const onAllSides = (...styles: readonly Style[]): Styles => ({ left: styles, right: styles, top: styles, bottom: styles });

/** The width over height of the space for photos, and what it would be without a title. */
interface Shapes {
  readonly shape: number;
  readonly untitledShape: number;
}

/** The large photos with the others around them. */
interface Around extends Arranged {
  readonly heart: Heart;
  readonly place: Place;
  /** Where the heart is. */
  readonly box: Box;
  readonly styles: Styles;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** How much of the room beside the large photos is to their left, and how much of the room above and below them is above. */
interface Place {
  readonly x: number;
  readonly y: number;
}

const CORNER: Place = { x: 0, y: 0 };
const MIDDLE: Place = { x: 0.5, y: 0.5 };

interface Search {
  /** How many sizes to try. */
  readonly steps?: number | "one size";
  /** The part of the canvas for the large photos, when the size is chosen. They then get closer to it, and among many the others are in rows, where none is much lower than the rest. */
  readonly share?: number;
  /** Others have to be on all four sides. */
  readonly surrounded?: boolean;
  /** The only ones to use, where there are any to choose from. */
  readonly styles?: Styles | undefined;
}

/** Around fewer photos, the middle nearly always cuts some of them in half. */
const FEWEST_AROUND_MIDDLE = 5;
/** From this many photos on, the middle always works. */
const ALWAYS_MIDDLE = 13;
const ALWAYS_MIDDLE_OF_SEVERAL = 30;
/** How many sizes to try for that decision, which takes a search for every count up to the number of photos. */
const ROUGH_STEPS = 5;
/** How much more the middle may cost than the corner. */
const MIDDLE_COST = 0.25;
/**
 * How much the worst crop of a single photo counts next to the average one. Around the corner no photo is cut much
 * anyway, and more weight only makes the arrangement change more often when photos are added.
 */
const WORST_CROP = { corner: 0.1, middle: 1 };

/** From this many others on, they show a pattern of rows or columns. Fewer look best when each side goes only by its own photos. */
const FEWEST_FOR_PATTERN = 12;
/** Among more than this many others, one pattern all around looks calmer. */
const MOST_WITH_OWN_SIDES = 39;

/** Side by side, more large photos than this would no longer look large. */
const MOST_LARGE = 6;
/** How many ways to put the large photos together are tried with the others around them, each with another shape. */
const WAYS_TOGETHER = 5;

/** The large photos, put together without cropping any. */
interface Heart {
  readonly count: number;
  readonly slice: Slice;
  /** Width over height. */
  readonly ratio: number;
  /** Its smallest photo's part of the area. */
  readonly smallest: number;
  readonly cost: number;
}

/** At any size, a large photo has at least this many times the area of every other one, if there are enough photos to choose from. */
const CLEARLY_LARGER = 1.5;
/** At the smallest size, a large photo among many has this many times the area of the others on average. */
const LEAST_TIMES = 5;
/** The part of the canvas for the large photos at the largest size. */
const MOST_SHARE = 0.8;
const MOST_SHARE_SPREAD = 0.65;

/** At the ends of the slider, swapped photos are fitted this much less closely than at the usual size. The larger one is, the farther it would push small ones away. */
const LESS_FIT_AT_ENDS = 0.3;
/** What is tried for a size that is out of order with these, and between two that are far apart. */
const OTHER_FITS = [FIT, 0.6, 0.45, 0.3, 0.15];

/** What `cropCost` gives for a photo that loses a third of its height. */
const CUT_BY_A_THIRD = 0.24;

/**
 * The first photos are the large ones. Where the others show a pattern, the usual size without a title decides between rows
 * and columns, so that neither a title nor another size turns one into the other.
 */
export function featureInPlaces(photos: readonly Photo[], layout: FeatureLayout, shapes: Shapes): Slice {
  if (photos.length === 1) return 0;
  const { min, max } = largeSizeLimits;
  const size = Math.max(min, Math.min(max, layout.size || 0));
  const { shape } = shapes;
  const { inPlaces, fitted } = photosInPlaces(photos);
  if (size === 0) return fitted(usualOf(inPlaces, layout, shapes));
  const sizes = fittedSizes(photos, sizesOf(inPlaces, layout, shapes), largeCount(layout, photos.length), shape);
  // Halfway between two, the one farther from the usual size.
  return sizes.reduce((nearest, each) => {
    const [before, now] = [nearest, each].map(({ place }) => Math.abs(place - size)) as [number, number];
    return now < before || (now === before && size > 0) ? each : nearest;
  }).slice;
}

/** With swapped photos, each size is fitted to them. That can turn the order of two sizes around, and one that stays out of order is left out. */
function fittedSizes(photos: readonly Photo[], sizes: readonly PlacedSize[], count: number, shape: number): readonly PlacedSize[] {
  if (photosInPlaces(photos).inPlaces === photos) return sizes;
  const own = photos.map(({ width, height }) => `${width}x${height}`).join();
  if (lastFitted?.from !== sizes || lastFitted.own !== own) lastFitted = { from: sizes, own, fitted: fitSizes(photos, sizes, count, shape) };
  return lastFitted.fitted;
}

/** Only saves time while the slider is dragged. */
let lastFitted: { readonly from: readonly PlacedSize[]; readonly own: string; readonly fitted: readonly PlacedSize[] } | undefined;

function fitSizes(photos: readonly Photo[], sizes: readonly PlacedSize[], count: number, shape: number): readonly PlacedSize[] {
  const partOf = (slice: Slice) => lookOf(slice, count, shape).part;
  const fit = (slice: Slice, fit: number) => photosInPlaces(photos, fit).fitted(slice);
  const parts = sizes.map(({ slice }) => partOf(slice));
  const usual = sizes.findIndex(({ place }) => place === 0);
  const fitted: (PlacedSize | undefined)[] = sizes.map(() => undefined);
  fitted[usual] = { slice: fit(sizes[usual]!.slice, FIT), place: 0 };
  const usualPart = partOf(fitted[usual].slice);
  /** The first of them whose large photos have a part in between. */
  const put = (i: number, slices: readonly Slice[], least: number, most: number) => {
    const slice = slices.find((slice) => partOf(slice) > least && partOf(slice) < most);
    if (slice !== undefined) fitted[i] = { slice, place: sizes[i]!.place };
  };
  sizes.forEach(({ slice, place }, i) => {
    if (i === usual) return;
    const between = (one: number, other: number) => Math.sqrt((parts[one] ?? 0) * (parts[other] ?? Infinity));
    const [least, most] = [i > 0 ? between(i - 1, i) : 0, i < sizes.length - 1 ? between(i, i + 1) : 1];
    const end = sizes.at(place < 0 ? 0 : -1)!.place;
    put(i, [fit(slice, FIT - LESS_FIT_AT_ENDS * (place / end)), slice], place < 0 ? least : Math.max(least, usualPart), place < 0 ? Math.min(most, usualPart) : most);
  });
  sizes.forEach(({ slice }, i) => {
    if (fitted[i]) return;
    const [before, after] = [fitted.slice(0, i).findLast(Boolean), fitted.slice(i).find(Boolean)];
    put(i, OTHER_FITS.map((each) => fit(slice, each)), before ? partOf(before.slice) * LEAST_GROWTH : 0, after ? partOf(after.slice) / LEAST_GROWTH : 1);
  });
  let shown = fitted.filter((size) => size !== undefined);
  for (let i = 1; i < shown.length; i++) {
    const [before, after] = [shown[i - 1]!, shown[i]!];
    const [small, large] = [partOf(before.slice), partOf(after.slice)];
    if (large / small <= LARGE_JUMP) continue;
    const offMiddle = ({ part }: { readonly part: number }) => Math.abs(Math.log(part / Math.sqrt(small * large)));
    const [size] = sizes.filter(({ place }) => place >= before.place && place <= after.place)
      .flatMap(({ slice }) => OTHER_FITS.map((each) => fit(slice, each))).map((slice) => ({ slice, part: partOf(slice) }))
      .filter(({ part }) => part >= small * LEAST_GROWTH && part <= large / LEAST_GROWTH).sort((one, other) => offMiddle(one) - offMiddle(other));
    if (size) shown = shown.toSpliced(i, 0, { slice: size.slice, place: (before.place + after.place) / 2 });
  }
  return shown;
}

/** What the sizes of a collage depend on. */
const collageOf = (photos: readonly Photo[], layout: FeatureLayout, { shape, untitledShape }: Shapes): string =>
  [layout.at, largeCount(layout, photos.length), shape, untitledShape, ...photos.map(({ width, height }) => `${width}x${height}`)].join();

/** Every size that this collage has room for, from the smallest to the largest. Between and beyond them nothing would change. */
export function* largeSizesIn(photos: readonly Photo[], layout: FeatureLayout, shapes: Shapes): Generator<undefined, readonly number[]> {
  if (photos.length <= 1) return [0];
  const search = searchFor(photosInPlaces(photos).inPlaces, layout, shapes);
  while (!search.found) {
    search.goOn();
    yield;
  }
  const count = largeCount(layout, photos.length);
  const sizes = fittedSizes(photos, search.found, count, shapes.shape).map(({ slice, place }) => ({ place: Math.round(place) + 0, part: lookOf(slice, count, shapes.shape).part }));
  // Fitting them to swapped photos can leave hardly any difference between two. Outwards from the usual size, which always counts.
  const usual = sizes.findIndex(({ place }) => place === 0);
  const seen = [sizes[usual]!];
  for (const size of sizes.slice(0, usual).reverse()) if (size.part * LEAST_SEEN <= seen[0]!.part) seen.unshift(size);
  for (const size of sizes.slice(usual + 1)) if (size.part >= seen.at(-1)!.part * LEAST_SEEN) seen.push(size);
  return seen.map(({ place }) => place);
}

/** How far the slider goes for this many sizes on one side of the usual one, so that every fifth of it changes something. */
const reachOf = (sizes: number): number => Math.min(largeSizeLimits.max, Math.abs(sizes) * 20);

/**
 * The arrangement where the large photos have about this part of the canvas, or their usual one. Nothing if there is no good
 * one. With `isWanted`, spread ones go through more arrangements to find one like that.
 */
type ArrangedAt = (part: number | undefined, isWanted?: (slice: Slice) => boolean) => Slice | undefined;

function arrangedIn(photos: readonly Photo[], layout: FeatureLayout, shapes: Shapes): ArrangedAt {
  const count = largeCount(layout, photos.length);
  return isSpread(layout, count) ? spreadOut(photos, count, shapes) : inOnePlace(photos, count, layout.at !== "corner", shapes);
}

const isSpread = ({ at }: FeatureLayout, count: number): boolean => at === "spread" && count > 1;

/** Their place and how they are put together come from the usual size, so that another size only makes them larger or smaller. */
function inOnePlace(photos: readonly Photo[], count: number, centered: boolean, { shape, untitledShape }: Shapes): ArrangedAt {
  const heart = heartOfOne(photos);
  const shaped = shapedOf(photos);
  const usualFor = (shape: number, styles?: Styles) => count > 1
    ? aroundSeveral(shaped, heartsOf(photos.slice(0, count), shape), centered, shape, styles)
    : bestAround(shaped, heart, centered && middleWorks(photos, heart, shape) ? MIDDLE : CORNER, shape, { styles });
  const untitled = photos.length - count >= FEWEST_FOR_PATTERN ? usualFor(untitledShape) : undefined;
  const styles = untitled?.styles;
  const usual = untitled && shape === untitledShape ? untitled : usualFor(shape, styles);
  if (!usual) return () => undefined;
  return (part) => (part === undefined ? usual : bestAround(shaped, usual.heart, usual.place, shape, { share: part, styles }))?.slice;
}

/** What the large photos look like next to the others. */
interface Look {
  /** The part of the canvas they have together. */
  readonly part: number;
  /** How many times as large as the largest other photo the smallest large one is. */
  readonly contrast: number;
  /** How long the smallest other photo is, as a part of what the others have on average. Lengths are square roots of areas. */
  readonly evenness: number;
  /** How many pairs of them touch. */
  readonly touching: number;
  /** How far the middle of all of them is from the middle of the canvas, as a part of it. */
  readonly lopsided: number;
  /** The area of each of them. */
  readonly areas: readonly number[];
}

/** From one size to the next, the area of the large photos grows by about this much, and never by less than what can be seen. */
const GROWTH = 1.18;
const LEAST_GROWTH = 1.05;
/** With less than this from one to the next, a step on the slider would seem to do nothing. */
const LEAST_SEEN = 1.03;
/** A large photo that gets smaller by less than this is not seen to. */
const NEARLY_SAME = 0.99;
/** Among spread ones, no other photo has less than this part of their average length, or a whole row of them would be tiny. Few others are not in rows. */
const LEAST_EVEN = 0.5;
/** Where the jump is larger than this, arrangements in between are looked for, this far on the way. */
const JUMP = 1.25;
const IN_BETWEEN = [0.5, 0.3, 0.7];
const MOST_IN_BETWEEN = 12;
/** Where the large photos still grow by more than this at once, or nothing changes for more than this on the slider, it looks harder. */
const LARGE_JUMP = 1.4;
const LONG_WAY = 25;
const IN_BETWEEN_FAR = [0.5, 0.3, 0.7, 0.2, 0.12];
/** Spread among many, they have so many sizes that fewer look just as smooth, and are found sooner. */
const GROWTH_AMONG_MANY = 1.22;
const JUMP_AMONG_MANY = 1.3;

/** One of the sizes that a collage has room for. */
interface PlacedSize {
  readonly slice: Slice;
  /** On the slider. The usual one is at 0. */
  readonly place: number;
}

/** The sizes of a collage, found one arrangement at a time. */
interface SizeSearch {
  readonly photoCount: number;
  /** The slices at the usual size, which are found first. */
  usual: Slice | undefined;
  /** From small to large. */
  found: readonly PlacedSize[] | undefined;
  goOn(): void;
}

/**
 * The last used ones are at the end. Only saves time while the slider is dragged, or after a part of them was found: the
 * result is the same without it. With "Keep layout", the previews of the presets have searches of their own, with few photos.
 */
const lastSearches = new Map<string, SizeSearch>();
const MOST_SEARCHES = 60;
const MOST_PHOTOS_IN_SEARCHES = 4000;

function searchFor(photos: readonly Photo[], layout: FeatureLayout, shapes: Shapes): SizeSearch {
  const collage = collageOf(photos, layout, shapes);
  const known = lastSearches.get(collage);
  lastSearches.delete(collage);
  let steps = known ? undefined : findSizes(photos, layout, shapes);
  const search: SizeSearch = known ?? {
    photoCount: photos.length, usual: undefined, found: undefined,
    goOn() {
      const { done, value } = steps!.next();
      if (!done) {
        this.usual ??= value;
        return;
      }
      this.found = value;
      steps = undefined; // It holds everything that was tried.
    },
  };
  let photoCount = search.photoCount;
  for (const other of lastSearches.values()) photoCount += other.photoCount;
  for (const [oldest, other] of lastSearches) {
    if (lastSearches.size < MOST_SEARCHES && photoCount <= MOST_PHOTOS_IN_SEARCHES) break;
    lastSearches.delete(oldest);
    photoCount -= other.photoCount;
  }
  lastSearches.set(collage, search);
  return search;
}

/** The other sizes are found later from there. */
function usualOf(photos: readonly Photo[], layout: FeatureLayout, shapes: Shapes): Slice {
  const search = searchFor(photos, layout, shapes);
  while (!search.usual) search.goOn();
  return search.usual;
}

function sizesOf(photos: readonly Photo[], layout: FeatureLayout, shapes: Shapes): readonly PlacedSize[] {
  const search = searchFor(photos, layout, shapes);
  while (!search.found) search.goOn();
  return search.found;
}

/**
 * Pauses after each arrangement, because all of them take longer than a frame. The first one that it gives is the usual one.
 *
 * The large photos stand out at every size, and don't touch when they are spread. Few photos leave little to choose
 * from: there it is enough if they do so as well as at the usual size.
 */
function* findSizes(photos: readonly Photo[], layout: FeatureLayout, shapes: Shapes): Generator<Slice | undefined, readonly PlacedSize[]> {
  const { shape } = shapes;
  const count = largeCount(layout, photos.length);
  const arrangedAt = arrangedIn(photos, layout, shapes);
  yield;
  const slice = arrangedAt(undefined) ?? justifiedRows(photos, { kind: "justified", rows: "auto" }, shape);
  yield slice;
  const usual = { slice, ...lookOf(slice, count, shape) };
  const isClear = ({ contrast, touching }: Look) => contrast >= Math.min(CLEARLY_LARGER, usual.contrast) && (!isSpread(layout, count) || touching <= usual.touching);
  /** The difference can be seen, and no large photo gets smaller when the others get larger. */
  const isStep = (one: Look, other: Look): boolean => {
    const [small, large] = one.part < other.part ? [one, other] : [other, one];
    return large.part >= small.part * LEAST_GROWTH && large.areas.every((area, i) => area >= small.areas[i]! * NEARLY_SAME);
  };
  const others = photos.length - count;
  /** How many times as large as another photo a large one is, when they have this part of the canvas. */
  const timesAt = (part: number) => (part * others) / (1 - part) / count;
  const leastTimes = Math.min(LEAST_TIMES, Math.sqrt(timesAt(usual.part) * 2.2));
  const least = (leastTimes * count) / (leastTimes * count + others);
  const most = isSpread(layout, count) ? MOST_SHARE_SPREAD : MOST_SHARE;

  const [growth, jump] = isSpread(layout, count) && others >= MANY ? [GROWTH_AMONG_MANY, JUMP_AMONG_MANY] : [GROWTH, JUMP];

  let sizes = [usual];
  const lookAt = (part: number, isWanted?: (look: Look) => boolean) => {
    const slice = arrangedAt(part, isWanted && ((slice) => isWanted(lookOf(slice, count, shape))));
    const look = slice === undefined ? undefined : lookOf(slice, count, shape);
    return look && isClear(look) && (isWanted?.(look) ?? true) ? { slice: slice!, ...look } : undefined;
  };
  /** Whether it found another size. */
  const tryAt = (part: number): boolean => {
    const size = lookAt(part);
    if (!size || !sizes.every((other) => isStep(size, other))) return false;
    sizes = [...sizes, size].sort((one, other) => one.part - other.part);
    return true;
  };
  for (const [end, isOnTheWay] of [[least, usual.part > least], [most, usual.part < most]] as const) {
    if (!isOnTheWay) continue;
    const steps = Math.ceil(Math.abs(Math.log(end / usual.part)) / Math.log(growth));
    // Many leave no gaps between the sizes, so after two in vain there is no more room.
    for (let step = 1, vain = 0; step <= steps && (others < MANY || vain < 2); step++) {
      vain = tryAt(usual.part * (end / usual.part) ** (step / steps)) ? 0 : vain + 1;
      yield;
    }
  }
  let tries = 0;
  for (const onTheWay of IN_BETWEEN)
    for (const [i, { part }] of sizes.entries()) {
      const next = sizes[i + 1]?.part ?? part;
      if (next / part <= jump || tries++ >= MOST_IN_BETWEEN) continue;
      tryAt(part * (next / part) ** onTheWay);
      yield;
    }
  const steps = [sizes.indexOf(usual), sizes.length - 1 - sizes.indexOf(usual)] as const;
  const placed = sizes.map((size, i) => {
    const step = i - steps[0];
    return { ...size, place: step === 0 ? 0 : (step / steps[step < 0 ? 0 : 1]) * reachOf(steps[step < 0 ? 0 : 1]) };
  });
  // Where another photo is tiny, a size is not shown. The others keep their places on the slider, because kept collages have them.
  const isEven = ({ evenness }: Look) => !isSpread(layout, count) || others <= count * MOST_AMONG_FEW || evenness >= Math.min(LEAST_EVEN, usual.evenness);
  let shown = placed.filter(isEven);
  let more = 0;
  for (const onTheWay of IN_BETWEEN_FAR)
    for (let i = 1; i < shown.length; i++) {
      const [before, after] = [shown[i - 1]!, shown[i]!];
      if ((after.part / before.part <= LARGE_JUMP && after.place - before.place <= LONG_WAY) || more++ >= MOST_IN_BETWEEN) continue;
      const size = lookAt(before.part * (after.part / before.part) ** onTheWay, (look) => look.part > before.part && look.part < after.part && isClear(look) && isEven(look) && shown.every((other) => isStep(look, other)));
      yield;
      if (size) shown = shown.toSpliced(i, 0, { ...size, place: (before.place + after.place) / 2 });
    }
  return shown;
}

/** The last look of each arrangement, which is asked for several times while sizes are compared. No arrangement changes once it is looked at. */
const looks = new WeakMap<object, { readonly count: number; readonly shape: number; readonly look: Look }>();

function lookOf(slice: Slice, count: number, shape: number): Look {
  if (typeof slice === "number") return lookAnew(slice, count, shape);
  let known = looks.get(slice);
  if (known?.count !== count || known.shape !== shape) looks.set(slice, known = { count, shape, look: lookAnew(slice, count, shape) });
  return known.look;
}

function lookAnew(slice: Slice, count: number, shape: number): Look {
  const large: Box[] = [];
  let largestOther = 0, smallestOther = Infinity, others = 0;
  const visit = (slice: Slice, x: number, y: number, width: number, height: number): void => {
    if (typeof slice === "number") {
      if (slice < count) large[slice] = { x, y, width, height };
      else {
        largestOther = Math.max(largestOther, width * height);
        smallestOther = Math.min(smallestOther, width * height);
        others++;
      }
      return;
    }
    const { across, parts, shares } = slice;
    for (let i = 0; i < parts.length; i++) {
      const length = (across ? width : height) * shares[i]!;
      if (across) visit(parts[i]!, x, y, length, height);
      else visit(parts[i]!, x, y, width, length);
      if (across) x += length;
      else y += length;
    }
  };
  visit(slice, 0, 0, shape, 1);
  const areas = Array.from({ length: count }, (_, i) => large[i]!.width * large[i]!.height);
  const middleOf = (at: (box: Box) => number) => large.reduce((sum, box) => sum + at(box), 0) / count - 0.5;
  const part = areas.reduce((sum, area) => sum + area, 0) / shape;
  return {
    part, contrast: Math.min(...areas) / largestOther, evenness: Math.sqrt((smallestOther * others) / ((1 - part) * shape)), areas,
    lopsided: Math.hypot(middleOf(({ x, width }) => (x + width / 2) / shape), middleOf(({ y, height }) => y + height / 2)),
    touching: large.reduce((sum, one, i) => sum + large.slice(0, i).filter((other) => isTouching(one, other)).length, 0),
  };
}

/** The part of the canvas that this many large photos have at the usual size. */
const usualShare = (count: number, photoCount: number): number => (count === 1 ? 0.32 : 0.66 - 0.34 / count) + 0.6 / photoCount;

/** The same with others between them, which need more room. Without many of them, a large photo is about this many times as large as another one. */
function usualShareSpread(count: number, photoCount: number): number {
  const others = photoCount - count;
  const times = others <= count * MOST_AMONG_FEW ? 2.3 : 3.6;
  // Among many, smaller ones still stand out, and there is room to make them larger.
  return Math.max(photoCount / count > MANY_IN_A_FIELD ? 0.2 : 0.24, (times * count) / (times * count + others));
}

/** Like around one large photo, but few photos may move the large ones out of the middle again. */
function aroundSeveral(shaped: Shaped, hearts: readonly Heart[], centered: boolean, shape: number, styles: Styles | undefined): Around | undefined {
  const { photos } = shaped;
  const best = (place: Place): Around | undefined => {
    let heart = hearts[0]!;
    let least = Infinity;
    // Many photos fit around any of them.
    if (photos.length <= 200) for (const each of hearts) {
      const cost = bestAround(shaped, each, place, shape, { steps: "one size", styles })?.cost ?? Infinity;
      if (cost < least) [heart, least] = [each, cost];
    }
    return bestAround(shaped, heart, place, shape, { styles });
  };
  const middle = centered ? best(MIDDLE) : undefined;
  if (middle && photos.length >= ALWAYS_MIDDLE_OF_SEVERAL) return middle;
  const corner = best(CORNER);
  return middle && (!corner || middle.cost <= corner.cost + MIDDLE_COST) ? middle : corner;
}

/** A part of the canvas with one large photo, the first one, and some others. */
interface Field extends Box {
  readonly photos: readonly number[];
}

/** The large photos apart from each other. */
interface Spread {
  readonly slice: Slice;
  readonly fielding?: Fielding;
}

/** Rows of fields, or columns. */
interface Fielding {
  readonly across: boolean;
  readonly groups: readonly (readonly Field[])[];
  readonly cost: number;
}

/** Where the large photo can be in its field. The more others there are, the less it needs them all. */
const PLACES: readonly Place[] = [0.5, 0, 1].flatMap((x) => [0.5, 0, 1].map((y) => ({ x, y })));
/** With more photos than this in a field, the others are on all four sides of the large one. */
const MANY_IN_A_FIELD = 40;
/** From this many others on, one arrangement is tried instead of four, and whole rows of them are moved, or it would take too long. */
const MANY = 60;
/** What it costs when two large photos touch. */
const TOUCHING = 1;
/** An arrangement whose large photos are this near to the wanted size is taken without trying another one. */
const NEAR_ENOUGH = Math.log(1.06);
const NEAR_ENOUGH_AMONG_MANY = Math.log(1.12);
/** A large photo should have at least this many times the area of every other one, also if two of them then touch. */
const STANDS_OUT = 1.3;
/** Of more arrangements than this, only the best ones are fitted all the way. */
const MOST_FITTED = 6;
/** What it costs when one of them is hardly larger than another photo. */
const SMALL = 6;
/** What it costs when they are more on one side of the canvas. */
const LOPSIDED = 25;
/** Which parts of their usual size are tried until there is an arrangement where the large photos don't touch and no photo loses too much. */
const NEAR_USUAL = [1, 0.93, 1.07, 0.87, 1.14, 0.8, 1.22];
/** How many times as large as the smallest one another large photo may be. */
const MOST_UNEQUAL = 1.3;

/**
 * Each large photo in a field of its own. The fields cover the canvas evenly.
 *
 * A title and another size keep the arrangement and only move its cuts, unless a photo would then lose too much.
 */
function spreadOut(photos: readonly Photo[], count: number, { shape, untitledShape }: Shapes): ArrangedAt {
  const others = photos.length - count;
  const areMany = photos.length / count > MANY_IN_A_FIELD;
  const usualPart = usualShareSpread(count, photos.length);
  const timesAt = (part: number) => (part * others) / (1 - part) / count;
  const fit = (slice: Slice, part: number, shape: number, isRough = false) => {
    const fitted = fitSlices(slice, photos, { count, shape, large: part / count, alike: areMany ? 1 : 0.25, rowsStay: others >= MANY, isRough });
    return { ...fitted, slice: nudgeApart(fitted.slice, count, shape) };
  };
  const amongFew = others <= count * MOST_AMONG_FEW ? spreadAmongFew(photos, count) : undefined;
  /** By large photo, because it has the same others in every field. */
  const known: Shaped[] = [];
  const shapedIn = ({ photos: ids }: Field): Shaped => known[ids[0]!] ??= shapedOf(ids.map((i) => photos[i]!));
  const arrangements = (part: number, own: number, search: FewSearch, usual?: Spread): Spread[] => {
    if (amongFew) return amongFew(timesAt(part), own, search).map((slice) => ({ slice }));
    const all = fieldings(photos, count, timesAt(part), own);
    // With the same rows of fields, the large photos stay about where they are.
    const alike = usual ? all.filter(({ across, groups }) => across === usual.fielding!.across && fieldsIn(groups) === fieldsIn(usual.fielding!.groups)) : all;
    return alike.slice(0, others < MANY ? 4 : 1).flatMap((fielding) => {
      const slice = inFields(photos, shapedIn, fielding, timesAt(part));
      return slice === undefined ? [] : { slice, fielding };
    });
  };
  /** The large photos don't touch, all stand out, and no other one loses too much. */
  const isApart = (slice: Slice, { touching, contrast }: Look, own: number) => touching === 0 && contrast >= STANDS_OUT && mostLost(slice, photos, count, own) <= MOST_LOST;
  /** From the best one on. */
  const fitted = (all: readonly Spread[], part: number, own: number, mayTouch: boolean, isRough: boolean) => all.map((each) => {
    const { slice, cost } = fit(each.slice, part, own, isRough);
    const look = lookOf(slice, count, own);
    const isGood = isRough ? !mayTouch && look.touching === 0 : isApart(slice, look, own);
    return { each, slice, isGood, cost: cost + look.touching * TOUCHING + look.lopsided ** 2 * LOPSIDED + Math.max(0, Math.log(CLEARLY_LARGER / look.contrast)) * SMALL };
  }).sort((one, other) => Number(other.isGood) - Number(one.isGood) || one.cost - other.cost);
  const bestAt = (part: number, own: number, search: FewSearch, usual?: Spread, isWanted: (slice: Slice) => boolean = () => true): (Spread & { readonly isGood: boolean }) | undefined => {
    const all = arrangements(part, own, search, usual);
    const worthIt = all.length > MOST_FITTED ? fitted(all, part, own, search.mayTouch, true).slice(0, MOST_FITTED).map(({ each }) => each) : all;
    const best = fitted(worthIt, part, own, search.mayTouch, false).find(({ slice }) => isWanted(slice));
    return best && { ...best.each, slice: best.slice, isGood: best.isGood };
  };
  /** At the usual size, or at the nearest one where the large photos don't touch and no photo loses too much, or else only the latter. */
  const usualFor = (own: number, usual?: Spread): Spread | undefined => {
    if (amongFew) for (const [i, times] of NEAR_USUAL.slice(0, count > 4 ? 3 : undefined).entries()) // With more of them, each try takes long.
      for (const isThorough of i === 0 ? [false, true] : [true]) {
        const each = bestAt(usualPart * times, own, { mayTouch: false, isThorough }, usual);
        if (each?.isGood) return each;
      }
    let best: Spread | undefined;
    let least = Infinity;
    for (const times of NEAR_USUAL) {
      const each = bestAt(usualPart * times, own, { mayTouch: true, isThorough: count <= 4 }, usual);
      const lost = each ? mostLost(each.slice, photos, count, own) : Infinity;
      if (lost < least) [best, least] = [each, lost];
      if (least <= MOST_LOST) break;
    }
    return best;
  };
  const isAsGood = (slice: Slice, before: Slice, shapeBefore: number): boolean => {
    const [now, then] = [lookOf(slice, count, shape), lookOf(before, count, shapeBefore)];
    return now.touching <= then.touching && now.contrast >= Math.min(CLEARLY_LARGER, then.contrast * 0.95)
      && mostLost(slice, photos, count, shape) <= Math.max(MOST_LOST, mostLost(before, photos, count, shapeBefore));
  };
  const findUsual = (): Spread | undefined => {
    const untitled = usualFor(untitledShape);
    if (shape === untitledShape || !untitled) return untitled;
    const { part, evenness } = lookOf(untitled.slice, count, untitledShape);
    for (const times of NEAR_USUAL) {
      const { slice } = fit(untitled.slice, part * times, shape);
      if (isAsGood(slice, untitled.slice, untitledShape) && (amongFew || lookOf(slice, count, shape).evenness >= Math.min(LEAST_EVEN, evenness))) return { ...untitled, slice };
    }
    return usualFor(shape, untitled);
  };
  let usual: Spread | undefined;
  return (part, isWanted = () => true) => {
    usual ??= findUsual();
    if (part === undefined || !usual) return usual?.slice;
    const areTouching = lookOf(usual.slice, count, shape).touching > 0;
    const same = () => fit(usual!.slice, part, shape).slice, other = () => bestAt(part, shape, { mayTouch: areTouching, isThorough: false }, usual, isWanted)?.slice;
    // Among many, another one leaves the small ones more alike, and the large ones hardly move.
    let nearest: Slice | undefined;
    let least = Infinity;
    for (const find of areMany ? [other, same] : [same, other]) {
      const slice = find();
      if (slice === undefined || !isAsGood(slice, usual.slice, shape) || !isWanted(slice)) continue;
      const off = Math.abs(Math.log(lookOf(slice, count, shape).part / part));
      if (off < least) [nearest, least] = [slice, off];
      if (off < (areMany ? NEAR_ENOUGH_AMONG_MANY : NEAR_ENOUGH)) break;
    }
    return nearest;
  };
}

/** The largest part of its width or height that one of the other photos loses. */
function mostLost(slice: Slice, photos: readonly Photo[], count: number, shape: number): number {
  let most = 0;
  const visit = (slice: Slice, shape: number): void => {
    if (typeof slice === "number") {
      if (slice >= count) most = Math.max(most, Math.abs(Math.log(shape / cellRatio(photos[slice]!, 0.4, 4))));
      return;
    }
    const { across, parts, shares } = slice;
    for (let i = 0; i < parts.length; i++) visit(parts[i]!, across ? shape * shares[i]! : shape / shares[i]!);
  };
  visit(slice, shape);
  return 1 - Math.exp(-most);
}

/** The ways to divide the canvas into fields for these photos, those with the best shapes first. A large photo is `times` as large as another one. */
function fieldings(photos: readonly Photo[], count: number, times: number, shape: number): Fielding[] {
  let next = count;
  const photosOf = Array.from({ length: count }, (_, i) => {
    const start = next;
    next += Math.floor((photos.length - count + i) / count);
    return [i, ...Array.from({ length: next - start }, (_, j) => start + j)];
  });
  const weightOf = (fields: readonly (readonly number[])[]) => fields.reduce((sum, { length }) => sum + times + length - 1, 0);
  const total = weightOf(photosOf);
  return [true, false].flatMap((across) => evenGroups(count).map((sizes): Fielding => {
    let first = 0, before = 0, cost = 0;
    const groups = sizes.map((size) => {
      const group = photosOf.slice(first, first += size);
      const depth = weightOf(group) / total;
      let along = 0;
      const fields = group.map((ids): Field => {
        const length = weightOf([ids]) / weightOf(group);
        const box = across
          ? { x: along * shape, y: before, width: length * shape, height: depth }
          : { x: before * shape, y: along, width: depth * shape, height: length };
        along += length;
        const fieldShape = box.width / box.height;
        cost += Math.log(fieldShape) ** 2 + Math.log(fieldShape / cellRatio(photos[ids[0]!]!, 0.5, 2)) ** 2 * 0.5;
        return { ...box, photos: ids };
      });
      before += depth;
      return fields;
    });
    return { across, groups, cost: cost / count };
  })).sort((one, other) => one.cost - other.cost);
}

/** Arranges every field, with the large photos where they don't touch if there is room for that. */
function inFields(photos: readonly Photo[], shapedIn: (field: Field) => Shaped, { across, groups }: Fielding, times: number): Slice | undefined {
  const fields = groups.flat();
  const surrounded = photos.length / fields.length > MANY_IN_A_FIELD;
  // Where a large photo's shape doesn't fit its field well, the others shrink with it, or it would look like a small one.
  const largest = fields.map(({ width, height, photos: [large, ...others] }) => {
    const ratio = cellRatio(photos[large!]!, 0.4, 4);
    const beside = !surrounded ? 0 : besideAll(width * height, others.length);
    return Math.min((width - beside) ** 2 / ratio, (height - beside) ** 2 * ratio);
  });
  const area = Math.min(...largest) * MOST_UNEQUAL;
  const options = fields.map((field) => {
    const shaped = shapedIn(field);
    const own = shaped.photos;
    const wanted = times / (times + own.length - 1);
    const share = Math.min(wanted, area / (field.width * field.height));
    return (surrounded ? PLACES.slice(0, 1) : PLACES).flatMap((place) => {
      const around = bestAround(shaped, heartOfOne(own), place, field.width / field.height, { share, surrounded, ...((!surrounded || photos.length > MANY * 4) && { steps: "one size" }) });
      if (!around) return [];
      const { box } = around;
      return { around, box: { x: field.x + box.x * field.height, y: field.y + box.y * field.height, width: box.width * field.height, height: box.height * field.height } };
    }).sort((one, other) => one.around.cost - other.around.cost).slice(0, fields.length > 4 ? 6 : 9);
  });
  type Option = (typeof options)[number][number];
  let best: { readonly options: readonly Option[]; readonly cost: number } | undefined;
  const leastFrom = options.map((_, i) => options.slice(i).reduce((sum, [first]) => sum + (first?.around.cost ?? Infinity), 0));
  const choose = (before: readonly Option[], cost: number): void => {
    if (before.length === options.length) {
      best = { options: before, cost };
      return;
    }
    for (const option of options[before.length]!) {
      const touching = before.filter(({ box }) => isTouching(box, option.box)).length;
      const costNow = cost + option.around.cost + touching * TOUCHING * fields.length;
      if (costNow + (leastFrom[before.length + 1] ?? 0) < (best?.cost ?? Infinity)) choose([...before, option], costNow);
    }
  };
  choose([], 0);
  if (!best) return undefined;
  const found = best.options;
  const slices = found.map(({ around }, i) => withIds(around.slice, fields[i]!.photos));
  let next = 0;
  const lengthsOf = (group: readonly Field[]) => group.map(({ width, height }) => (across ? width : height));
  return cut(!across, groups.map((group) => cut(across, group.map(() => slices[next++]!), lengthsOf(group))),
    groups.map(([field]) => (across ? field!.height : field!.width)));
}

/** How many fields each row or column has. */
const fieldsIn = (groups: Fielding["groups"]): string => groups.map(({ length }) => length).join();

/** Whether they share a part of an edge, and not only a corner. */
function isTouching(one: Box, other: Box): boolean {
  const across = Math.min(one.x + one.width, other.x + other.width) - Math.max(one.x, other.x);
  const down = Math.min(one.y + one.height, other.y + other.height) - Math.max(one.y, other.y);
  return Math.min(across, down) > -1e-6 && Math.max(across, down) > 1e-6;
}

/** The same with `photos[i]` in place of photo i. */
function withIds(slice: Slice, photos: readonly number[]): Slice {
  return typeof slice === "number" ? photos[slice]! : { ...slice, parts: slice.parts.map((part) => withIds(part, photos)) };
}

/** From the smallest to the largest size of the large photos. 0 is the usual one. */
export const largeSizeLimits = { min: -100, max: 100 } as const;

/** How many photos can be large. Never more than a third, or there would be too few small ones to go around them. */
export const mostLarge = (photoCount: number): number => Math.max(1, Math.min(MOST_LARGE, Math.floor(photoCount / 3)));

/** How many photos the layout makes large. */
export function largeCount({ large = 1 }: FeatureLayout, photoCount: number): number {
  return Math.max(1, Math.min(Math.floor(large) || 1, mostLarge(photoCount)));
}

const heartOfOne = (photos: readonly Photo[]): Heart => ({ count: 1, slice: 0, ratio: cellRatio(photos[0]!, 0.4, 4), smallest: 1, cost: 0 });

/** The ways to put the large photos together in their order that make them most alike in size, in different shapes. */
function heartsOf(large: readonly Photo[], shape: number): Heart[] {
  const ratios = large.map((photo) => cellRatio(photo, 0.5, 2.5));
  const ways = [...waysToCut(ratios, 0, ratios.length, true), ...waysToCut(ratios, 0, ratios.length, false)].map(({ slice, ratio, parts }): Heart => {
    const smallest = Math.min(...parts);
    // Very wide or tall ones leave only strips for the others.
    const unlikeCanvas = Math.max(0, Math.abs(Math.log(ratio / shape)) - Math.log(1.5));
    return { count: large.length, slice: slice(), ratio, smallest, cost: Math.log(Math.max(...parts) / smallest) ** 2 * 0.15 + unlikeCanvas ** 2 * 0.5 };
  }).sort((one, other) => one.cost - other.cost);
  const chosen: Heart[] = [];
  for (const way of ways) {
    if (chosen.length === WAYS_TOGETHER) break;
    if (chosen.every(({ ratio }) => Math.abs(Math.log(ratio / way.ratio)) > 0.12)) chosen.push(way);
  }
  return chosen;
}

/**
 * Whether the large photo can be in the middle without cutting the others much more than around the corner.
 * Once it was there for the first few photos it stays there, so adding photos one by one moves it at most once.
 */
function middleWorks(photos: readonly Photo[], heart: Heart, shape: number): boolean {
  if (photos.length >= ALWAYS_MIDDLE) return true;
  for (let count = FEWEST_AROUND_MIDDLE; count <= photos.length; count++) {
    const first = shapedOf(photos.slice(0, count));
    const middle = bestAround(first, heart, MIDDLE, shape, { steps: ROUGH_STEPS });
    const corner = bestAround(first, heart, CORNER, shape, { steps: ROUGH_STEPS });
    if (middle && corner && middle.cost <= corner.cost + MIDDLE_COST) return true;
  }
  return false;
}

/** The least cropped arrangement of the others around the large photos. */
function bestAround(shaped: Shaped, heart: Heart, place: Place, shape: number, { steps: mostSteps = 14, share: chosen, surrounded = false, styles: given }: Search = {}): Around | undefined {
  const { photos } = shaped;
  const others = photos.length - heart.count;
  const { ratio } = heart;
  /** The part of the canvas the large photos should have. */
  const wanted = chosen ?? usualShare(heart.count, photos.length);
  // Many photos fit almost any space, so fewer sizes are worth trying.
  const areMany = others > (surrounded ? 60 : 200);
  const steps = mostSteps === "one size" ? 1 : areMany ? 3 : others > 40 ? 6 : mostSteps;
  // The size nearest to the chosen one first: it is nearly always the best, and others are given up sooner after it.
  const tried = Array.from({ length: steps }, (_, i) => i);
  if (chosen !== undefined) tried.sort((one, other) => Math.abs(one - (steps - 1) / 2) - Math.abs(other - (steps - 1) / 2));
  const stretches = areMany || mostSteps === "one size" ? [1] : others > 40 ? [1, 1.12] : [1, 0.88, 1.12, 1.3];
  const [rows, columns, both] = [onAllSides("rows"), onAllSides("columns"), onAllSides("rows", "columns")];
  const styles = others < FEWEST_FOR_PATTERN ? [both]
    : others > MOST_WITH_OWN_SIDES && chosen !== undefined ? [rows]
    : given ? [given]
    : others <= MOST_WITH_OWN_SIDES ? [rows, columns, both] : [rows, columns];
  const worstCost = place === CORNER ? WORST_CROP.corner : WORST_CROP.middle;
  // Two photos of about one shape can share the canvas in any proportion, and then the first gets more.
  const halves = others === 1 && Math.abs(Math.log(cellRatio(photos[1]!, 0.4, 4) / ratio)) < Math.log(1.2);
  let best: (Omit<Around, "slice"> & { readonly slice: () => Slice }) | undefined;
  for (const stretch of stretches) {
    for (const step of tried) {
      const share = chosen === undefined ? wanted * (0.78 + (0.52 * (step + 0.5)) / steps) : Math.min(0.9, wanted * (0.94 + (0.12 * (step + 0.5)) / steps));
      const cell = ratio * stretch;
      const beside = surrounded ? besideAll(shape, others) : 0;
      const largestHeight = Math.min(1 - beside, Math.sqrt((share * shape) / cell), (shape - beside) / cell);
      const height = surrounded ? Math.max(0.1, largestHeight) : largestHeight; // There may be no room for others on all sides.
      const sizes = surrounded ? [[height * cell, height]] : [[height * cell, height], [shape, height], [height * cell, 1]];
      if (halves) sizes.push([shape, share], [share * shape, 1]);
      for (const [width, tall] of sizes as [number, number][]) {
        if (width >= shape && tall >= 1) continue;
        // Where there is no room beside it, every place is the same.
        if (place !== CORNER && ((width >= shape && place.x !== 0.5) || (tall >= 1 && place.y !== 0.5))) continue;
        const area = width * tall;
        // Several large ones that fill nearly everything would leave only specks to the others.
        const isTooMuch = heart.count > 1 && area / shape > wanted;
        const sizeCost = Math.log(area / shape / wanted) ** 2 * (chosen !== undefined ? 8 : isTooMuch ? 1.5 : others > 12 ? 0.6 : 0.3) + cropCost(width / tall, ratio) * 2 + heart.cost;
        if (best && sizeCost >= best.cost) continue;
        const thinnest = thinnestSide(shape - area, others, surrounded, chosen !== undefined);
        for (const around of surroundings(width, tall, shape, place, thinnest)) {
          const arranged = arrange(shaped, heart, around, width, tall, shape, worstCost, halves ? 2 : 1, chosen !== undefined);
          for (const style of styles) {
            const found = arranged?.(style, (cost) => cost + sizeCost < (best?.cost ?? Infinity));
            if (found) best = { ...found, cost: found.cost + sizeCost, heart, place, box: { x: around.left, y: around.top, width, height: tall } };
          }
        }
      }
    }
  }
  return best && { ...best, slice: best.slice() };
}

/** How much room beside the large photos is still of use for the others, who have this much area together. */
const thinnestSide = (area: number, others: number, surrounded: boolean, isChosen = false): number => Math.sqrt(area / others) * (surrounded ? 1.05 : others <= 40 ? 0.5 : isChosen ? 1 : 1.3);

/** The room that others need on two sides of a large photo, in a field with this area. */
const besideAll = (area: number, others: number): number => 2.02 * thinnestSide(area, others, true);

/** The space on each side of the large photo. */
interface Surroundings {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  /** The top and bottom run along the whole width. Otherwise the left and right run along the whole height. */
  readonly bands: boolean;
}

/** Nothing if the space on a side would be thinner than `thinnest`. */
function surroundings(width: number, height: number, shape: number, place: Place, thinnest: number): Surroundings[] {
  const across = Math.max(0, shape - width), down = Math.max(0, 1 - height);
  const [left, top] = [across * place.x, down * place.y];
  const [right, bottom] = [across - left, down - top];
  if ([left, right, top, bottom].some((room) => room > 1e-9 && room < thinnest)) return [];
  return (across > 0 && down > 0 ? [true, false] : [true]).map((bands) => ({ left, right, top, bottom, bands }));
}

/** The photos' shapes as they count for cropping, in rows and in columns. Rows and columns are kept while sizes are tried. */
interface Shaped {
  readonly photos: readonly Photo[];
  readonly crops: readonly number[];
  readonly inRows: readonly number[];
  readonly inColumns: readonly number[];
  /** For the photos from `start` to `end`. */
  readonly rowsOf: (start: number, end: number) => ReturnType<typeof bestRows>;
  readonly columnsOf: (start: number, end: number) => ReturnType<typeof leastCroppedColumns>;
}

function shapedOf(photos: readonly Photo[]): Shaped {
  const inRows = photos.map(ratioInRow), inColumns = photos.map(heightInColumn);
  const keep = <Kept>(make: (start: number, end: number) => Kept) => {
    const known = new Map<number, Kept>();
    return (start: number, end: number): Kept => {
      const key = start * (photos.length + 1) + end;
      let kept = known.get(key);
      if (!kept) known.set(key, kept = make(start, end));
      return kept;
    };
  };
  return {
    photos, crops: photos.map((photo) => cellRatio(photo, 0.4, 4)), inRows, inColumns,
    rowsOf: keep((start, end) => bestRows(inRows.slice(start, end))),
    columnsOf: keep((start, end) => leastCroppedColumns(inColumns.slice(start, end))),
  };
}

/** Without its slices, which are made only for the best one. */
interface Found {
  readonly slice: () => Slice;
  readonly styles: Styles;
  readonly cost: number;
}

/** Gives the arrangement in some styles, or nothing once its cost can no longer be low enough. */
function arrange(shaped: Shaped, heart: Heart, { left, right, top, bottom, bands }: Surroundings, width: number, height: number, shape: number, worstCost: number, rivalCost: number, mustStandOut: boolean): ((styles: Styles, isLowEnough: (cost: number) => boolean) => Found | undefined) | undefined {
  const names = bands ? (["top", "left", "right", "bottom"] as const) : (["left", "top", "bottom", "right"] as const);
  const sides: Side[] = bands
    ? [{ width: shape, height: top }, { width: left, height }, { width: right, height }, { width: shape, height: bottom }]
    : [{ width: left, height: 1 }, { width, height: top }, { width, height: bottom }, { width: right, height: 1 }];
  const others = shaped.photos.length - heart.count;
  const counts = shareOut(others, sides);
  if (!counts) return undefined;
  const typical = (shape - width * height) / others;
  /** Each side in each style, once it was asked for. */
  const known = sides.map((): Partial<Record<Style, Filled>> => ({}));
  const stack = (across: boolean, parts: (Slice | undefined)[], lengths: number[]): Slice => {
    const kept = parts.map((part, i) => ({ part, length: lengths[i]! })).filter(({ part }) => part !== undefined);
    return kept.length === 1 ? kept[0]!.part! : cut(across, kept.map(({ part }) => part!), kept.map(({ length }) => length));
  };
  const together = (slices: (Slice | undefined)[]): Slice => bands
    ? stack(false, [slices[0], stack(true, [slices[1], heart.slice, slices[2]], [left, width, right]), slices[3]], [top, height, bottom])
    : stack(true, [slices[0], stack(false, [slices[1], heart.slice, slices[2]], [top, height, bottom]), slices[3]], [left, width, right]);
  return (styles, isLowEnough) => {
    let start = heart.count;
    let cost = 0;
    let largest = 0;
    let worst = 0;
    const used: Partial<Record<keyof Styles, readonly Style[]>> = {};
    const filledSides: (Filled | undefined)[] = [];
    for (let i = 0; i < sides.length; i++) {
      const count = counts[i]!;
      if (count === 0) {
        filledSides.push(undefined);
        continue;
      }
      // One photo looks the same in every style.
      const own = count === 1 ? styles[names[i]!].slice(0, 1) : styles[names[i]!];
      let best: Filled | undefined;
      let bestScore = Infinity;
      for (const style of own) {
        const filled = known[i]![style] ??= fill(shaped, start, start + count, sides[i]!, typical, style);
        const score = filled.cost + filled.worst * worstCost * shaped.photos.length;
        if (best && score >= bestScore) continue;
        [best, bestScore] = [filled, score];
        if (count > 1) used[names[i]!] = [style];
      }
      filledSides.push(best);
      start += count;
      cost += best!.cost;
      largest = Math.max(largest, best!.largest);
      worst = Math.max(worst, best!.worst);
      // What is still to come only adds to it.
      if (!isLowEnough(cost / others + worst * worstCost)) return undefined;
    }
    // The others should look clearly smaller.
    const rivalry = Math.max(0, Math.log(largest / (width * height * heart.smallest * 0.45))) * (largest > width * height ? rivalCost : 1);
    // It must be clear which of several were made large. Next to a single one, that is never in doubt.
    const doubt = heart.count === 1 && !mustStandOut ? 0 : Math.max(0, Math.log(largest / (width * height * heart.smallest * 0.67)));
    // Among many photos there is nearly always an arrangement that cuts none by more than about a third.
    if (shaped.photos.length >= ALWAYS_MIDDLE) worst += Math.max(0, worst - CUT_BY_A_THIRD) * 0.6;
    const total = cost / others + rivalry * rivalry * 0.5 + doubt * (mustStandOut ? 3 : 1.5) + worst * worstCost;
    return isLowEnough(total) ? { slice: () => together(filledSides.map((filled) => filled?.slice())), styles: { ...styles, ...used }, cost: total } : undefined;
  };
}

/** Photos by area. Every side gets at least one, or else the sides are of no use. */
function shareOut(count: number, sides: readonly Side[]): number[] | undefined {
  const areas = sides.map(({ width, height }) => width * height);
  const total = areas.reduce((sum, area) => sum + area, 0);
  const counts = areas.map((area) => area > 0 ? Math.max(1, Math.floor((count * area) / total)) : 0);
  let left = count - counts.reduce((sum, part) => sum + part, 0);
  if (left < 0) return undefined;
  for (; left > 0; left--) {
    let neediest = 0;
    areas.forEach((area, i) => { if (area / (counts[i]! + 0.5) > areas[neediest]! / (counts[neediest]! + 0.5)) neediest = i; });
    counts[neediest]!++;
  }
  return counts;
}

/** One side with its photos. */
interface Filled {
  readonly slice: () => Slice;
  readonly cost: number;
  /** The area of the largest photo. */
  readonly largest: number;
  /** The cost of the crop that costs most. */
  readonly worst: number;
}

/** Arranges the photos from `start` to `end` in one side. `typical` is the area each should have. */
function fill({ crops, inRows, inColumns, rowsOf, columnsOf }: Shaped, start: number, end: number, { width, height }: Side, typical: number, style: Style): Filled {
  let cost = 0;
  let largest = 0;
  let worst = 0;
  const add = (photo: number, width: number, height: number): void => {
    const crop = cropCost(width / height, crops[photo]!);
    const area = width * height;
    cost += crop + Math.log(area / typical) ** 2 * 0.1;
    worst = Math.max(worst, crop);
    largest = Math.max(largest, area);
  };
  if (end - start === 1) {
    add(start, width, height);
    return { slice: () => start, cost, largest, worst };
  }
  if (style === "rows") {
    const { ends, heights } = rowsOf(start, end)(width / height);
    const totalHeight = sumOf(heights, 0, heights.length);
    let first = start;
    for (let row = 0; row < ends.length; row++) {
      const next = start + ends[row]!;
      const rowHeight = height * (heights[row]! / totalHeight), total = sumOf(inRows, first, next);
      for (; first < next; first++) add(first, width * (inRows[first]! / total), rowHeight);
    }
    const rowOf = (row: number) => {
      const from = start + (ends[row - 1] ?? 0);
      const ratios = inRows.slice(from, start + ends[row]!);
      return cut(true, ratios.map((_, i) => from + i), ratios);
    };
    return { slice: () => cut(false, ends.map((_, row) => rowOf(row)), heights), cost, largest, worst };
  }
  const columns = columnsOf(start, end)(width / height);
  const heightOf = (i: number) => inColumns[start + i]!;
  for (const column of columns) {
    let total = 0;
    for (const i of column) total += heightOf(i);
    for (const i of column) add(start + i, width * (1 / columns.length), height * (heightOf(i) / total));
  }
  return { slice: () => cut(true, columns.map((column) => cut(false, column.map((i) => start + i), column.map(heightOf))), columns.map(() => 1)), cost, largest, worst };
}

function sumOf(values: readonly number[], start: number, end: number): number {
  let sum = 0;
  for (let i = start; i < end; i++) sum += values[i]!;
  return sum;
}

/** Losing height counts more than losing width, because that is what cuts off heads. */
function cropCost(cellShape: number, ratio: number): number {
  const crop = Math.log(cellShape / ratio);
  return crop * crop * (crop > 0 ? 1.5 : 1);
}
