import type { GridLayout, Photo } from "./collage.ts";
import type { Area } from "./photomosaic.ts";
import { cellRatio } from "./slices.ts";

/** Pictures on film are at least this much longer along the strip than across it. Its holes are along the longer sides. */
const LEAST_ALONG = 1.08;
/** Without a part of its height a photo loses heads, without a part of its width mostly nothing. */
const HEIGHT_WEIGHT = 2.5;
/** For each picture that a strip is shorter than the longest. */
const SHORTER_COST = 0.12;
/** More of them look unfinished. Part of all strips, and always one. */
const MOST_SHORTER = 0.25;

/** Strips with pictures of one size from end to end. Some can be one shorter than the others, and end at the one side or the other in turn. */
export function placeStrips(photos: readonly Photo[], strips: NonNullable<GridLayout["strips"]>, { x, y, width, height }: Area, requestedGap: number): Float32Array {
  const count = photos.length;
  const ratios = photos.map((photo) => Math.log(cellRatio(photo, 1 / 3, 3)));
  const inStrips = (isUpright: boolean, number: number) => {
    const [across, along] = isUpright ? [width, height] : [height, width];
    const gap = Math.min(requestedGap, across / (number * 2 - 1));
    const most = Math.ceil(count / number);
    return { isUpright, number, gap, most, thick: (across - gap * (number - 1)) / number, long: along / most };
  };
  let best = inStrips(true, 1), leastCost = Infinity;
  for (const isUpright of strips === "film" ? [false, true] : [true]) for (let number = 1; number <= count; number++) {
    const tried = inStrips(isUpright, number);
    const { thick, long, most } = tried;
    if (most * number - count > Math.max(1, number * MOST_SHORTER)) continue;
    // One photo alone is on film too, whichever way it goes.
    if (strips === "film" && long < thick * LEAST_ALONG && count > 1) continue;
    const shape = Math.log(isUpright ? thick / long : long / thick);
    const cost = ratios.reduce((sum, ratio) => sum + (ratio - shape) ** 2 * (ratio < shape ? HEIGHT_WEIGHT : 1), (most * number - count) * SHORTER_COST);
    if (cost < leastCost) [best, leastCost] = [tried, cost];
  }
  const placements = new Float32Array(count * 4);
  const { isUpright, number, gap, most, thick, long } = best;
  let photo = 0;
  for (let strip = 0, shorter = 0; strip < number; strip++) {
    const end = Math.round(((strip + 1) * count) / number);
    let start = end - photo < most && shorter++ % 2 === 0 ? most - (end - photo) : 0;
    const across = strip * (thick + gap);
    for (; photo < end; photo++, start++) placements.set(isUpright ? [x + across, y + start * long, thick, long] : [x + start * long, y + across, long, thick], photo * 4);
  }
  return placements;
}
