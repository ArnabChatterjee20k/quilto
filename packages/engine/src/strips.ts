import type { GridLayout, Photo } from "./collage.ts";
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

/** Strips with pictures of one size. They all begin at the same side, and the last ones can be one picture shorter. */
export function placeStrips(photos: readonly Photo[], strips: NonNullable<GridLayout["strips"]>, columns: number | "auto", { x, y, width, height }: Area, requestedGap: number): Float32Array {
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
  for (let photo = 0; photo < count; photo++) {
    const inLonger = photo < longer * most;
    const [place, inStrip] = inLonger ? [photo, most] : [photo - longer * most, most - 1];
    const strip = Math.floor(place / inStrip) + (inLonger ? 0 : longer);
    const [from, at] = [firstAcross + strip * (thick + between), firstAlong + (place % inStrip) * long];
    placements.set(isUpright ? [x + from, y + at, thick, long] : [x + at, y + from, long, thick], photo * 4);
  }
  return placements;
}
