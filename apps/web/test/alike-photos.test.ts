import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createAlikePhotos } from "../src/alike-photos.ts";
import type { AlikePhoto } from "@quilto/engine";
import type { AlikeAnswer, AlikeRequest } from "../src/alike-worker.ts";

let asked: AlikeRequest[] = [];
let running = 0;
/** A number stands for a photo that is only a little like it. */
let answer: (found: readonly (readonly (number | AlikePhoto)[])[], isDone?: boolean) => void;

beforeEach(() => {
  [asked, running] = [[], 0];
  vi.stubGlobal("Worker", class {
    addEventListener() {}
    constructor() {
      running++;
    }
    set onmessage(listen: (event: { data: AlikeAnswer }) => void) {
      answer = (found, isDone = false) => listen({ data: { found: found.map((others) => others.map((one) => (typeof one === "number" ? { other: one, likeness: 0.75 } : one))), isDone } });
    }
    postMessage(request: AlikeRequest): void {
      asked.push(request);
    }
    terminate(): void {
      running--;
    }
  });
});
afterEach(() => vi.unstubAllGlobals());

/** A page with these photos. A sample is as wide as the photo's number, to tell them apart. */
function pageWith(...numbers: number[]) {
  const page = { ids: numbers.map(String), opened: new Set(numbers.map(String)), isImporting: false, isInUse: false, doneCount: 0 };
  const library = {
    get isImporting() {
      return page.isImporting;
    },
    pictureOf: (id: string) => (page.opened.has(id) ? { sample: { width: +id, height: 1, pixels: new Uint8Array() }, width: 1, height: 1 } : undefined),
  };
  return Object.assign(page, { alike: createAlikePhotos(library, () => page.ids, () => page.isInUse, () => page.doneCount++) });
}
const widths = (request: AlikeRequest | undefined) => request?.samples.map(({ width }) => width);

test("it compares a little at a time, and not while the person does something", () => {
  const page = pageWith(1, 2, 3);
  page.isImporting = true;
  page.alike.goOn();
  page.isImporting = false;
  page.isInUse = true;
  page.alike.goOn();
  expect(asked).toEqual([]);
  page.isInUse = false;
  page.alike.goOn();
  page.alike.goOn();
  expect(asked.map(widths)).toEqual([[1, 2, 3]]);
  page.isInUse = true;
  answer([[], [0]]);
  expect(asked.length).toBe(1);
  expect([...page.alike.to("1")!, ...page.alike.to("2")!]).toEqual(["2", "1"]); // What is known already helps.
  page.isInUse = false;
  page.alike.goOn();
  expect(asked[1]).toBeNull();
  answer([[1]]);
  answer([], true);
  expect([...page.alike.to("2")!]).toEqual(["1", "3"]);
  expect(running).toBe(0);
  page.alike.goOn();
  expect(asked.length).toBe(3);
});

test("only new photos are compared, and those that are gone for good are forgotten", () => {
  const page = pageWith(1, 2);
  page.alike.goOn();
  page.ids = ["3", "2", "1", "4"]; // Added meanwhile, and 4 can't be opened.
  page.opened.add("3");
  answer([[], [0]], true);
  expect(widths(asked[1]!)).toEqual([1, 2, 3]);
  expect(asked[1]!.knownCount).toBe(2);
  answer([[0]], true);
  page.opened.delete("1");
  page.opened.add("5");
  page.ids = ["2", "3", "5"];
  page.alike.goOn();
  expect(widths(asked[2]!)).toEqual([2, 3, 5]);
  expect(asked[2]!.knownCount).toBe(2);
  expect(page.alike.to("1")).toBeUndefined();
  answer([[1]], true);
  expect([...page.alike.to("5")!]).toEqual(["3"]);
});

test("the ends of a series count as alike, but not whole chains", () => {
  const page = pageWith(1, 2, 3, 4);
  page.alike.goOn();
  answer([[], [0]]);
  expect(page.alike.to("3")).toBeUndefined();
  answer([[1], [2]], true);
  expect([...page.alike.to("1")!]).toEqual(["2", "3"]);
  expect([...page.alike.to("2")!].sort()).toEqual(["1", "3", "4"]);
});

test("photos that look like very many others don't bring theirs", () => {
  const page = pageWith(...Array.from({ length: 200 }, (_, i) => i + 1));
  page.alike.goOn();
  answer(page.ids.map((_, i) => Array.from({ length: Math.min(i, 12) }, (_, k) => i - k - 1)), true);
  expect(page.alike.to("100")!.size).toBe(24);
  // Two photos always agree on it. Otherwise pairs would be counted by half.
  for (const id of page.ids) for (const other of page.alike.to(id)!) expect(page.alike.to(other)!.has(id), `${id} ${other}`).toBe(true);
});

test("in a series of 15, pairs that weren't recognized count too", () => {
  const page = pageWith(...Array.from({ length: 15 }, (_, i) => i + 1));
  page.alike.goOn();
  // Every photo misses its next one and the one after that.
  answer(page.ids.map((_, i) => Array.from({ length: i }, (_, other) => other).filter((other) => i - other > 2)), true);
  for (const id of page.ids) expect(page.alike.to(id)!.size, id).toBe(14);
});

test("it tells which ones are nearly the same picture, and when all are compared", () => {
  const page = pageWith(1, 2, 3);
  page.alike.goOn();
  answer([[], [{ other: 0, likeness: 0.95 }]]);
  expect(page.doneCount).toBe(0);
  answer([[{ other: 0, likeness: 0.89 }, { other: 1, likeness: 0.9 }]], true);
  expect(page.doneCount).toBe(1);
  expect(["1", "2", "3", "4"].map(page.alike.nearlySameAs)).toEqual([["2"], ["1", "3"], ["2"], []]);
});
