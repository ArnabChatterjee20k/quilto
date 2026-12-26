import type { Photo } from "./collage.ts";
import type { Area } from "./photomosaic.ts";
import { cellRatio } from "./slices.ts";

/**
 * How long a picture is along its strip, for a width of 1. Film is hardly longer than wide here, because its edges with the holes
 * take so much of the width that what is left is about 4:3. It has to be a little longer: the holes are along the longer sides.
 */
const ALONG = { columns: [0.72, 1.4], film: [1.06, 1.25] } as const;
/** Without a part of its height a photo loses heads, without a part of its width mostly nothing. */
const HEIGHT_WEIGHT = 2.5;
/** How much cutting the photos counts, next to how much of the area is filled. */
const CUT_WEIGHT = 0.25;
/** Strips that are one picture shorter than the others. Among few photos, more of them look unfinished. As a part of all strips, and one is always fine. */
const MOST_SHORTER = 0.25;
const FEW = 40;

/** Pictures that would be this many times too long or too short leave most of the area empty, so they need no closer look. */
const FAR_OFF = 3;

/** Strips with pictures of one size. They all begin at the same side, and the last ones can be one picture shorter. When `isBalanced`, one that is shorter among few stands in the middle, both ways. */
export function placeStrips(photos: readonly Photo[], strips: "columns" | "film", columns: number | "auto", { x, y, width, height }: Area, requestedGap: number, isBalanced = false): Float32Array {
  const count = photos.length;
  const ratios = photos.map((photo) => Math.log(cellRatio(photo, 1 / 3, 3)));
  const [shortest, longest] = ALONG[strips];
  const inStrips = (isUpright: boolean, number: number) => {
    const [across, along] = isUpright ? [width, height] : [height, width];
    const most = Math.ceil(count / number);
    const widest = (across - Math.min(requestedGap, across / (number * 2 - 1)) * (number - 1)) / number;
    const long = Math.min(along / most, widest * longest);
    const thick = Math.min(widest, long / shortest);
    const shape = Math.log(isUpright ? thick / long : long / thick);
    const cut = ratios.reduce((sum, ratio) => sum + (ratio - shape) ** 2 * (ratio < shape ? HEIGHT_WEIGHT : 1), 0) / count;
    return { isUpright, number, most, thick, long, score: (count * thick * long) / (width * height) - cut * CUT_WEIGHT };
  };
  // Of ones that differ by one picture at most, no strip can be empty.
  const chosen = columns === "auto" ? undefined : Math.max(1, Math.min(Math.floor(columns), count));
  let best = inStrips(true, chosen ?? 1);
  for (const isUpright of strips === "film" ? [true, false] : [true]) for (let number = chosen ?? 1; number <= (chosen ?? count); number++) {
    const missing = Math.ceil(count / number) * number - count;
    if (!chosen && count < FEW && missing > Math.max(1, number * MOST_SHORTER)) continue;
    const [across, along] = isUpright ? [width, height] : [height, width];
    const long = (along / Math.ceil(count / number)) * (number / across);
    if (!chosen && number > 1 && (long > longest * FAR_OFF || long < shortest / FAR_OFF)) continue;
    const tried = inStrips(isUpright, number);
    if (tried.score > best.score) best = tried;
  }
  const { isUpright, number, most, thick, long } = best;
  const [across, along] = isUpright ? [width, height] : [height, width];
  // What the strips leave free goes between them and around them.
  const free = across - thick * number;
  const between = number > 1 ? Math.min(free / (number - 1), Math.max(requestedGap, free / (number + 1))) : 0;
  const [firstAcross, firstAlong] = [(free - between * (number - 1)) / 2, (along - long * most) / 2];
  const longer = number - (most * number - count);
  const placements = new Float32Array(count * 4);
  const shorter = isBalanced && longer === number - 1 && count < FEW ? Math.floor(number / 2) : undefined;
  for (let photo = 0; photo < count; photo++) {
    const isAfter = shorter !== undefined && photo >= shorter * most, inLonger = shorter === undefined ? photo < longer * most : !isAfter || photo >= (shorter + 1) * most - 1;
    const [place, inStrip] = isAfter ? [photo + (inLonger ? 1 : 0), most] : inLonger ? [photo, most] : [photo - longer * most, most - 1];
    const strip = Math.floor(place / inStrip) + (inLonger || isAfter ? 0 : longer);
    const [from, at] = [firstAcross + strip * (thick + between), firstAlong + (place % inStrip + (isAfter && !inLonger ? 0.5 : 0)) * long];
    placements.set(isUpright ? [x + from, y + at, thick, long] : [x + at, y + from, long, thick], photo * 4);
  }
  return placements;
}

/** A strip has at least this many photos, once there are enough for two of them. */
const FEWEST_IN_STRIP = 3;
/** What each photo counts that the one shorter strip lacks, beyond the first: a hole there is seen before an even margin is. As a part of the area. */
const HOLE_WEIGHT = 0.02;

/** Upright strips with pictures of one size, side by side in one or more rows, so that they fill the space. At most one is shorter, in the middle of the last row and of its height. */
export function placeStripsInRows(photos: readonly Photo[], columns: number | "auto", { x, y, width, height }: Area, requestedGap: number): Float32Array {
  const count = photos.length;
  const ratios = photos.map((photo) => Math.log(cellRatio(photo, 1 / 3, 3)));
  const [shortest, longest] = ALONG.columns;
  const sized = (rows: number, number: number) => {
    const most = Math.ceil(count / (rows * number)), missing = rows * number * most - count;
    const between = (space: number, parts: number) => Math.min(requestedGap, space / (parts * 2 - 1));
    const widest = (width - between(width, number) * (number - 1)) / number;
    const highest = (height - between(height, rows) * (rows - 1)) / rows / most;
    const long = Math.min(highest, widest * longest), thick = Math.min(widest, long / shortest);
    const shape = Math.log(thick / long);
    const cut = ratios.reduce((sum, ratio) => sum + (ratio - shape) ** 2 * (ratio < shape ? HEIGHT_WEIGHT : 1), 0) / count;
    return { rows, number, most, missing, thick, long, score: (count * thick * long) / (width * height) - cut * CUT_WEIGHT - Math.max(0, missing - 1) * HOLE_WEIGHT };
  };
  const chosen = columns === "auto" ? undefined : Math.max(1, Math.min(Math.floor(columns), count));
  let best = sized(1, chosen ?? 1);
  for (let number = chosen ?? 1; number <= (chosen ?? count); number++) for (let rows = 1; rows * number <= count; rows++) {
    const tried = sized(rows, number);
    if (tried.missing >= tried.most || (rows * number > 1 && tried.most < FEWEST_IN_STRIP && (rows > 1 || count >= FEWEST_IN_STRIP * 2))) continue;
    if (tried.score > best.score) best = tried;
  }
  const { rows, number, most, thick, long } = best;
  // What the strips leave free goes between them and around them.
  const spread = (space: number, size: number, parts: number) => {
    const free = space - size * parts, between = parts > 1 ? Math.min(free / (parts - 1), Math.max(requestedGap, free / (parts + 1))) : 0;
    return { first: (free - between * (parts - 1)) / 2, step: size + between };
  };
  const [across, down] = [spread(width, thick, number), spread(height, long * most, rows)];
  // With a chosen number, more than one strip can be shorter. They stand around the middle.
  const lengths = Array.from({ length: rows * number }, () => most), last = (rows - 1) * number;
  for (let missing = rows * number * most - count; missing > 0;) {
    const isOne = missing < most, others = Math.min(missing, number), from = last + Math.ceil((number - (isOne ? 1 : others)) / 2);
    for (let i = 0; i < (isOne ? 1 : others); i++) lengths[from + i]! -= isOne ? missing : 1;
    missing -= isOne ? missing : others;
  }
  const placements = new Float32Array(count * 4);
  let photo = 0;
  for (const [strip, length] of lengths.entries()) for (let place = 0; place < length; place++, photo++) {
    placements.set([x + across.first + across.step * (strip % number), y + down.first + down.step * Math.floor(strip / number) + (place + (most - length) / 2) * long, thick, long], photo * 4);
  }
  return placements;
}
