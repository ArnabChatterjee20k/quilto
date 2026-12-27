import { describe, expect, it } from "vitest";
import { spreadOverPages, usualPageCount } from "../src/index.ts";

const [HOUR, DAY] = [3_600_000, 86_400_000];
const START = Date.UTC(2026, 6, 4, 9);
/** So many photos on each day, 20 minutes apart. */
const days = (...counts: readonly number[]) => counts.flatMap((count, day) => Array.from({ length: count }, (_, i) => START + day * DAY + (i * HOUR) / 3));
const sizes = (times: readonly (number | undefined)[], count: number) => spreadOverPages(times, count).pages.map(({ length }) => length);
const randomFrom = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

describe("spreadOverPages", () => {
  it("begins pages where the longest breaks are", () => {
    expect(sizes(days(5, 7, 6), 3)).toEqual([5, 7, 6]);
    expect(sizes(days(2, 6, 2), 3)).toEqual([2, 6, 2]);
    expect(sizes([START, START + HOUR / 60, START + 5 * HOUR, START + 5.1 * HOUR], 2)).toEqual([2, 2]);
  });

  it("keeps the longest break when there are fewer pages than days", () => {
    const week = days(4, 4, 4).map((at, i) => (i < 8 ? at : at + 30 * DAY));
    expect(sizes(week, 2)).toEqual([8, 4]);
  });

  it("divides a day with very many photos, and puts photos taken at once on even pages", () => {
    expect(Math.max(...sizes(days(1, 60, 1), 6))).toBeLessThanOrEqual(21);
    expect(sizes(Array(12).fill(START), 4)).toEqual([3, 3, 3, 3]);
  });

  it("cuts a busy day where its longest break is, before a page has three times as many photos as another", () => {
    expect(sizes(days(4, 5, 5, 12, 14), 5)).toEqual([9, 5, 12, 7, 7]);
    const lunch = days(4, 4, 16).map((at, i) => (i < 14 ? at : at + 2 * HOUR));
    expect(sizes(lunch, 4)).toEqual([4, 4, 6, 10]);
    expect(sizes(days(4, 10, 10), 3)).toEqual([4, 10, 10]); // So a day may stay together.
  });

  it("never cuts within minutes only for evenness when there is a break of hours", () => {
    const day = (which: number, hour: number, count: number) => Array.from({ length: count }, (_, i) => START + which * DAY + hour * HOUR + (i * HOUR) / 8);
    const trip = [...day(0, 0, 4), ...day(1, 0, 9), ...day(1, 6.5, 13), ...day(2, 0, 5), ...day(3, 0, 3)];
    expect(sizes(trip, 4)).toEqual([4, 9, 13, 8]);
    expect(sizes(trip, 5)).toEqual([4, 9, 6, 7, 8]);
    expect(sizes(trip, 6)).toEqual([4, 9, 6, 7, 5, 3]);
  });

  it("sorts by time, and leaves the order of photos taken at once", () => {
    const { pages, isByDate } = spreadOverPages([START + DAY, START, START + DAY, START], 2);
    expect({ pages, isByDate }).toEqual({ pages: [[1, 3], [0, 2]], isByDate: true });
  });

  it("leaves a photo without a time with the one before it", () => {
    expect(spreadOverPages([START + DAY, undefined, START, NaN], 2).pages).toEqual([[2, 3], [0, 1]]);
    expect(spreadOverPages([undefined, START, START + DAY, START + DAY], 2).pages).toEqual([[0, 1], [2, 3]]);
  });

  it("goes by the order of the collage when most photos have no time, and says so", () => {
    expect(spreadOverPages([START + DAY, undefined, undefined, undefined, START, undefined], 3)).toEqual({ pages: [[0, 1], [2, 3], [4, 5]], isByDate: false });
    expect(spreadOverPages([], 3)).toEqual({ pages: [], isByDate: false });
  });

  it("has every photo once, no empty page and none that is too full, whatever it gets", () => {
    const random = randomFrom(11);
    for (let run = 0; run < 400; run++) {
      const count = 1 + Math.floor(random() * 80);
      const times = Array.from({ length: count }, () => [undefined, NaN, Infinity, -START, START + random() * 9 * DAY, START + Math.floor(random() * 4) * DAY][Math.floor(random() * 9)] ?? START + random() * 400 * DAY);
      const wanted = [0, -3, NaN, 2.7, 1e9, 1 + Math.floor(random() * 12)][Math.floor(random() * 9)] ?? 5;
      const { pages } = spreadOverPages(times, wanted);
      expect(pages.flat().sort((a, b) => a - b)).toEqual(Array.from(times.keys()));
      expect(pages.length).toBe(Math.min(count, Math.max(1, Math.floor(wanted) || 1)));
      expect(Math.min(...pages.map(({ length }) => length))).toBeGreaterThan(0);
      expect(Math.max(...pages.map(({ length }) => length))).toBeLessThanOrEqual(Math.ceil((count / pages.length) * 2));
      expect(spreadOverPages(times, wanted).pages).toEqual(pages);
    }
  });

  it("starts with about six photos on a page, and with 2 to 10 pages", () => {
    expect([1, 2, 9, 18, 27, 48, 60, 1000].map(usualPageCount)).toEqual([1, 2, 2, 2, 3, 5, 7, 10]);
  });
});
