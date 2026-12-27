/** About this many photos are on a page, unless the person chooses another number of pages. */
const PHOTOS_ON_PAGE = 9;
export const pageCountLimits = { min: 2, max: 10 } as const;
/** No page has more than this many times what each would have if all had the same. */
const MOST_FULL = 2;
/** More photos than this look like too many beside the emptiest page, when that one has so many. A few more hardly show beside a small page. */
const mostBeside = (fewest: number) => 2 * fewest + 2;
/** What each photo beyond that costs, in shares of an even page. It is weighed against the breaks, so that no day is cut within minutes when a night or a long lunch is there. */
const TOO_MANY = 0.9;
/** About so many sizes of the emptiest page are tried, so that many photos don't take long. */
const SIZES_TRIED = 8;
/** What a break is worth against pages that are uneven. It grows slowly: a night is much more than an hour, and a year only a bit more than a month. */
const WORTH_OF_BREAK = 0.3;
const MINUTE = 60_000;

export interface PhotoSpread {
  /** For each page the places of its photos in what was given. Every photo is on one page, and no page is empty. */
  readonly pages: readonly (readonly number[])[];
  /** Otherwise most photos don't say when they were taken, and they keep the order that they had. */
  readonly isByDate: boolean;
}

/** How many pages to begin with. One for a single photo. */
export function usualPageCount(photoCount: number): number {
  return Math.max(1, Math.min(photoCount, pageCountLimits.max, Math.max(pageCountLimits.min, Math.round(photoCount / PHOTOS_ON_PAGE))));
}

/**
 * Photos in the order in which they were taken, on pages that begin where there is a long break, weighed against pages
 * that are much fuller than others. A photo without a time stays with the one before it. The same times always give the same pages.
 * `takenAt` has milliseconds, or undefined for a photo that doesn't say it.
 */
export function spreadOverPages(takenAt: readonly (number | undefined)[], pageCount: number): PhotoSpread {
  const times = takenAt.map((at) => (at !== undefined && Number.isFinite(at) ? at : undefined));
  const isByDate = canSpreadByDate(times);
  const count = Math.min(times.length, Math.max(1, Math.floor(pageCount) || 1));
  if (count === 0) return { pages: [], isByDate };

  let last = times.find((at) => at !== undefined) ?? 0;
  const sorted = times.map((at, photo) => ({ photo, at: isByDate ? (last = at ?? last) : 0 })).sort((one, other) => one.at - other.at);
  const breakBefore = Float64Array.from(sorted, ({ at }, i) => (i === 0 ? 0 : WORTH_OF_BREAK * Math.log1p((at - sorted[i - 1]!.at) / MINUTE)));
  const starts = bestStarts(breakBefore, count);
  return { pages: starts.map((start, page) => sorted.slice(start, starts[page + 1]).map(({ photo }) => photo)), isByDate };
}

/** Whether enough of these photos say when they were taken. */
export function canSpreadByDate(takenAt: readonly (number | undefined)[]): boolean {
  return takenAt.length > 0 && takenAt.filter((at) => at !== undefined && Number.isFinite(at)).length * 2 >= takenAt.length;
}

/** Where each page starts, so that the breaks between them are worth the most, less what uneven pages cost. */
function bestStarts(breakBefore: Float64Array, pageCount: number): number[] {
  const even = breakBefore.length / pageCount;
  let best: { readonly cost: number; readonly starts: number[] } | undefined;
  const step = Math.max(1, Math.round(even / SIZES_TRIED));
  for (let fewest = Math.floor(even); fewest > 0; fewest -= step) {
    const tried = startsWithin(breakBefore, pageCount, fewest, Math.ceil(even * MOST_FULL));
    if (!best || tried.cost < best.cost - 1e-9) best = tried;
  }
  return best!.starts;
}

/** With at least `fewest` photos on each page and at most `most`, which leaves room for all of them. */
function startsWithin(breakBefore: Float64Array, pageCount: number, fewest: number, most: number): { readonly cost: number; readonly starts: number[] } {
  const photoCount = breakBefore.length;
  const even = photoCount / pageCount;
  const unevenness = Float64Array.from({ length: most + 1 }, (_, photos) => (photos / even - 1) ** 2 + (TOO_MANY * Math.max(0, photos - mostBeside(fewest))) / even);
  /** The least cost of having the first photos, as many as the index, on the pages so far. */
  let costs = new Float64Array(photoCount + 1).fill(Infinity);
  costs[0] = 0;
  const startOf: Int32Array[] = [];
  for (let page = 0; page < pageCount; page++) {
    const before = costs.map((cost, start) => cost - (breakBefore[start] ?? 0));
    const [next, from] = [new Float64Array(photoCount + 1).fill(Infinity), new Int32Array(photoCount + 1)];
    const [done, left] = [page + 1, pageCount - page - 1];
    const lastEnd = Math.min(done * most, photoCount - left * fewest);
    for (let end = Math.max(done * fewest, photoCount - left * most); end <= lastEnd; end++) {
      let least = Infinity;
      for (let start = Math.max(page * fewest, end - most); start <= end - fewest; start++) {
        const cost = before[start]! + unevenness[end - start]!;
        if (cost >= least - 1e-9) continue;
        least = cost;
        from[end] = start;
      }
      next[end] = least;
    }
    costs = next;
    startOf.push(from);
  }
  const starts: number[] = [];
  for (let page = pageCount - 1, end = photoCount; page >= 0; page--) starts.unshift((end = startOf[page]![end]!));
  return { cost: costs[photoCount]!, starts };
}
