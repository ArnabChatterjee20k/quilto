import { describe, expect, it } from "vitest";
import { beginGesture, endGesture, recordEdit, redo, startHistory, undo } from "@quilto/engine";
import type { CollageText } from "@quilto/engine";
import { clearedIfEmpty, photoIdsOfAllPages, startingChoices, textsOfAllPages, withoutPhotos } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { createEditing } from "../src/editing.ts";
import { pagesToFill, spreadByDate, withPageAdded, withPageMoved, withPagesFilled, withoutPage, withPhotoOnPage } from "../src/page-changes.ts";
import { choicesOfPage, openPageIndex, pageCount, withPageOpen } from "../src/pages.ts";

const DAY = 86_400_000;
const BLUE = { kind: "solid", color: [0.1, 0.2, 0.5, 1], grain: 0 } as const;
const idsOf = (count: number) => Array.from({ length: count }, (_, i) => `photo-${i}`);
const single = (changes: Partial<CollageChoices> = {}): CollageChoices => ({ ...startingChoices, photoIds: idsOf(6), pages: null, ...changes });
/** Two photos a day. */
const dayOf = (photoId: string) => Math.floor(Number(photoId.slice(6)) / 2) * DAY;
const three = (changes: Partial<CollageChoices> = {}) => spreadByDate(single(changes), 3, dayOf);
const photosOn = (choices: CollageChoices) => Array.from({ length: pageCount(choices) }, (_, i) => choicesOfPage(choices, i).photoIds);
const text = (id: string) => ({ id, words: id }) as CollageText;

describe("pages", () => {
  it("are none with a single page, which is the collage as it was", () => {
    const one = single();
    expect([pageCount(one), openPageIndex(one), photoIdsOfAllPages(one)]).toEqual([1, 0, one.photoIds]);
    expect(photoIdsOfAllPages(one)).toBe(one.photoIds);
    for (const same of [withPageOpen(one, 0), withPageOpen(one, 1), withoutPage(one, 0), withPageMoved(one, 0, 1), withPhotoOnPage(one, "photo-1", 1), withPhotoOnPage(one, "photo-1", 0)]) expect(same).toBe(one);
    expect(withoutPage(withPageAdded(one), 1)).toEqual({ ...one, layout: one.layout });
  });

  it("have an id that stays when they are moved, get other photos or change, and goes with them", () => {
    const pagesIn = (choices: CollageChoices) => Array.from({ length: pageCount(choices) }, (_, i) => choicesOfPage(choices, i).pageId);
    const [first, second, third] = pagesIn(three()) as [string, string, string], pages = withPageOpen(three(), 0);
    expect(new Set([first, second, third]).size).toBe(3);
    const [one, two, last] = pagesIn(pages);
    expect(pagesIn(withPageMoved(pages, 0, 2))).toEqual([two, last, one]);
    expect(pagesIn(withoutPage(pages, 0))).toEqual([two, last]); // Although this one has its photos now.
    expect(pagesIn(withoutPage(pages, 1))).toEqual([one, last]);
    expect(pagesIn(withPhotoOnPage(withPageOpen(pages, 1), "photo-0", 2))).toEqual([one, two, last]);
    const added = pagesIn(withPageAdded(pages));
    expect(added.toSpliced(1, 1)).toEqual([one, two, last]);
    expect([one, two, last]).not.toContain(added[1]);
  });

  it("spreads photos by date and opens the first page", () => {
    const pages = three();
    expect(photosOn(pages)).toEqual([["photo-0", "photo-1"], ["photo-2", "photo-3"], ["photo-4", "photo-5"]]);
    expect(openPageIndex(pages)).toBe(0);
    expect(pages.photoIds).toEqual(["photo-0", "photo-1"]);
  });

  it("starts each page with its photos in order, and with rows for as many as it has", () => {
    const layouts = (layout: CollageChoices["layout"]) => [0, 1, 2].map((i) => choicesOfPage(three({ layout }), i).layout);
    const arrow = { kind: "shape", form: "arrow", order: [5, 4, 3, 2, 1, 0] } as CollageChoices["layout"];
    for (const layout of layouts(arrow)) expect(layout).toEqual({ kind: "shape", form: "arrow" });
    for (const layout of layouts({ kind: "justified", rows: 6 })) expect(layout).toEqual({ kind: "justified", rows: "auto" });
    for (const layout of layouts({ kind: "grid", columns: 6 })) expect(layout).toEqual({ kind: "grid", columns: "auto" });
    // The room that Show everybody left around the old photos.
    const fit = { photos: 2, shape: 1.5, width: 0.8, height: 0.8 };
    for (const layout of layouts({ kind: "grid", columns: 6, fit })) expect(layout).toEqual({ kind: "grid", columns: "auto" });
    expect(withPageAdded(single({ layout: { kind: "grid", columns: 6, fit } })).layout).toEqual({ kind: "grid", columns: 6 });
    // An empty page has none that it could be wrong for.
    expect(withPageAdded(single({ layout: { kind: "grid", columns: 6 } })).layout).toEqual({ kind: "grid", columns: 6 });
    expect(withPageAdded(single({ layout: arrow })).layout).toEqual({ kind: "shape", form: "arrow" });
  });

  it("takes along what belongs to a photo, also when it is spread again onto one page", () => {
    const own = {
      crops: { "photo-0": { zoom: 2 }, "photo-5": { zoom: 3 } }, captions: { "photo-4": { words: "Mia" } }, lockedPhotoIds: ["photo-3"],
      ownAdjustments: { "photo-2": { ...startingChoices.adjustments, warmth: 20 } },
    };
    const pages = three(own);
    expect([0, 1, 2].map((i) => Object.keys(choicesOfPage(pages, i).crops))).toEqual([["photo-0"], [], ["photo-5"]]);
    expect(choicesOfPage(pages, 2).captions).toEqual(own.captions);
    expect(spreadByDate(pages, 1, dayOf)).toMatchObject({ ...own, pages: null });
  });

  it("keeps large photos large and in front, but not what was placed by hand in Freeform", () => {
    const pages = three({ photoIds: ["photo-3", ...idsOf(3), "photo-4", "photo-5"], largePhotoIds: ["photo-3"], isFreeform: true, keepLayout: true, keepsLayoutForFreeform: true, arrangement: { width: 3, height: 2, tiles: [] } });
    expect(choicesOfPage(pages, 1)).toMatchObject({ photoIds: ["photo-3", "photo-2"], largePhotoIds: ["photo-3"], isFreeform: false, arrangement: null, keepLayout: false });
  });

  it("fill an empty one with the photos of all, and texts stay on their pages", () => {
    const written = withPageOpen({ ...three(), texts: [text("first")], captions: { "photo-1": { words: "Mia" } } }, 2);
    const added = withPageAdded(written);
    expect(pagesToFill(added)).toBe(4);
    const filled = withPagesFilled(added, dayOf);
    expect([openPageIndex(filled), pageCount(filled), pagesToFill(filled)]).toEqual([3, 4, 0]);
    expect(photosOn(filled).every(({ length }) => length > 0)).toBe(true);
    expect(photosOn(filled).flat().sort()).toEqual(idsOf(6));
    expect(choicesOfPage(filled, 0).texts.map(({ id }) => id)).toEqual(["first"]);
    expect([0, 1, 2, 3].map((i) => choicesOfPage(filled, i)).filter(({ photoIds, captions }) => photoIds.includes("photo-1") && captions["photo-1"]?.words === "Mia")).toHaveLength(1);
  });

  it("fill an empty one without touching a page that was placed by hand", () => {
    const all = three({ photoIds: idsOf(12) });
    const arrangement = { width: 3, height: 2, tiles: [] };
    for (const byHand of [{ isFreeform: true, arrangement }, { lockedPhotoIds: [all.photoIds[0]!] }, { goesOver: { photoId: all.photoIds[0]!, share: 0.3 } }] as Partial<CollageChoices>[]) {
      const added = withPageAdded(withPageOpen({ ...all, ...byHand }, 2));
      expect(pagesToFill(added)).toBe(3);
      const filled = withPagesFilled(added, dayOf);
      expect(choicesOfPage(filled, 0)).toEqual(choicesOfPage(added, 0));
      expect(photosOn(filled).every(({ length }) => length > 0)).toBe(true);
      expect(photosOn(filled).flat().sort()).toEqual(idsOf(12).sort());
    }
  });

  it("aren't filled when a page would stay empty, or the open one has something", () => {
    const few = withPageAdded(withPageAdded(single({ photoIds: idsOf(2) })));
    expect([pagesToFill(few), withPagesFilled(few, dayOf)]).toEqual([0, few]);
    const added = withPageAdded(three());
    expect(pagesToFill({ ...added, texts: [text("only")] })).toBe(0);
    expect([pagesToFill(three()), pagesToFill(single()), pagesToFill(single({ photoIds: [] }))]).toEqual([0, 0, 0]);
  });

  it("loses no text when there are fewer pages than before", () => {
    const pages = withPageOpen(three(), 2);
    const written = withPageOpen({ ...pages, texts: [text("last")] }, 0);
    const fewer = spreadByDate({ ...written, texts: [text("first")] }, 2, dayOf);
    expect([0, 1].map((i) => choicesOfPage(fewer, i).texts.map(({ id }) => id))).toEqual([["first"], ["last"]]);
  });

  it("shares the look and the size, but not the layout and the spaces", () => {
    const changed = { ...three(), background: BLUE, size: "Post 4:5", corners: 12, presetId: "blush", margin: 3, spacesFrom: null, layout: { kind: "scatter", seed: 4 }, usuals: { spaces: "circles", style: "blush" } } as CollageChoices;
    const other = withPageOpen(changed, 1);
    expect(other).toMatchObject({ background: BLUE, size: "Post 4:5", corners: 12, presetId: "blush", margin: 56, spacesFrom: "gallery", layout: startingChoices.layout, usuals: { spaces: "gallery", style: "blush" } });
    expect(withPageOpen(other, 0)).toEqual(changed);
  });

  it("adds an empty page behind the open one with its layout", () => {
    const added = withPageAdded({ ...three(), layout: { kind: "honeycomb" } } as CollageChoices);
    expect([openPageIndex(added), added.photoIds, added.layout]).toEqual([1, [], { kind: "honeycomb", isCentered: true }]);
    expect(photosOn(added).map(({ length }) => length)).toEqual([2, 0, 2, 2]);
  });

  it("moves pages around the open one, and gives a removed page's photos to those beside it", () => {
    const open = withPageOpen(three(), 1);
    const moved = withPageMoved(open, 0, 2);
    expect([photosOn(moved).map((ids) => ids[0]), openPageIndex(moved), moved.photoIds]).toEqual([["photo-2", "photo-4", "photo-0"], 0, open.photoIds]);
    expect(photosOn(withoutPage(open, 1))).toEqual([idsOf(3), ["photo-4", "photo-5", "photo-3"]]);
    expect(openPageIndex(withoutPage(open, 1))).toBe(0);
    expect(photosOn(withoutPage(open, 0))).toEqual([["photo-2", "photo-3", "photo-0", "photo-1"], ["photo-4", "photo-5"]]);
    expect(withoutPage(withoutPage(open, 0), 1).pages).toBeNull();
  });

  it("moves a photo with its caption, and nothing of the others", () => {
    const pages = three({ captions: { "photo-0": { words: "Mia" }, "photo-1": { words: "Tom" } }, lockedPhotoIds: ["photo-0"] });
    const moved = withPhotoOnPage(pages, "photo-0", 2);
    expect(moved).toMatchObject({ photoIds: ["photo-1"], captions: { "photo-1": { words: "Tom" } }, lockedPhotoIds: [] });
    expect(choicesOfPage(moved, 2)).toMatchObject({ photoIds: ["photo-4", "photo-5", "photo-0"], captions: { "photo-0": { words: "Mia" } }, lockedPhotoIds: ["photo-0"] });
    for (const wrong of [withPhotoOnPage(pages, "photo-0", 9), withPhotoOnPage(pages, "nobody", 1), withPhotoOnPage(pages, "photo-0", 0)]) expect(wrong).toBe(pages);
  });

  it("is one step of Undo for each change, with the page that was open", () => {
    const start = single();
    const spread = three();
    const history = recordEdit(startHistory(start), spread, "Spread over pages");
    expect(undo(history).current).toEqual(start);
    expect(redo(undo(history)).current).toEqual(spread);
    const dragged = endGesture(recordEdit(beginGesture(history, "Margin"), { ...withPageOpen(spread, 2), margin: 9 }, "Margin"));
    expect(openPageIndex(undo(dragged).current)).toBe(0);
    expect(undo(dragged).undoSteps).toHaveLength(1);
  });

  it("never loses or doubles a photo or its caption, whatever is done", () => {
    let seed = 5;
    const random = (below: number) => Math.floor(((seed = (seed * 48271) % 2147483647) / 2147483647) * below);
    for (let run = 0; run < 60; run++) {
      const ids = idsOf(1 + random(30));
      let choices = single({
        photoIds: ids, captions: Object.fromEntries(ids.map((id) => [id, { words: id }])), lockedPhotoIds: ids.filter(() => random(4) === 0), largePhotoIds: ids.slice(0, random(3)),
        placesTaken: ids.length > 3 ? { "photo-1": "photo-2", "photo-2": "photo-1" } : {}, texts: [text("a")],
      });
      const locked = [...choices.lockedPhotoIds].sort();
      for (let step = 0; step < 25; step++) {
        const [one, other] = [random(12) - 1, random(12) - 1];
        const before = choices;
        choices = [
          () => spreadByDate(choices, one, (id) => (random(3) === 0 ? undefined : dayOf(id))), () => withPageOpen(choices, one), () => withPageAdded(choices),
          () => withPageMoved(choices, one, other), () => withoutPage(choices, one), () => withPhotoOnPage(choices, ids[random(ids.length)]!, one),
        ][random(6)]!();
        const all = Array.from({ length: pageCount(choices) }, (_, i) => choicesOfPage(choices, i));
        expect([...photoIdsOfAllPages(choices)].sort()).toEqual([...ids].sort());
        expect(all.flatMap(({ lockedPhotoIds }) => lockedPhotoIds).sort()).toEqual(locked);
        for (const page of all) {
          expect(Object.keys(page.captions).sort()).toEqual([...page.photoIds].sort());
          for (const id of [...page.largePhotoIds, ...page.lockedPhotoIds, ...Object.entries(page.placesTaken).flat()]) expect(page.photoIds).toContain(id);
        }
        expect(choices.pages === null).toBe(all.length === 1);
        expect(choices.background).toBe(before.background);
      }
    }
  });
});

it("the wide places of a grid stay with the photos they were chosen for, and circles get one middle", () => {
  const grid = single({ layout: { kind: "grid", columns: "auto", rows: "auto", wide: [5, 0] } as CollageChoices["layout"] });
  const spread = spreadByDate(grid, 3, dayOf);
  for (let i = 0; i < 3; i++) expect(choicesOfPage(spread, i).layout).not.toHaveProperty("wide");
  expect(withPageAdded(grid).layout).not.toHaveProperty("wide");
  expect(choicesOfPage(withPhotoOnPage(withPageAdded(grid), "photo-2", 1), 0).layout).toMatchObject({ wide: [4, 0] });
  expect(spreadByDate(single({ layout: { kind: "circles" } as CollageChoices["layout"] }), 3, dayOf).layout).toMatchObject({ isCentered: true });
});

describe("texts of all pages", () => {
  const titled = () => {
    const [first, second] = [{ ...three(), texts: [text("first")] }, { texts: [text("second")] }];
    return { ...withPageOpen(first, 1), ...second };
  };

  it("go with the last photo, and Undo brings the pages back", () => {
    const editing = createEditing(titled(), () => {});
    editing.change("Remove photos", clearedIfEmpty(withoutPhotos(editing.choices, new Set(idsOf(5)))));
    expect(textsOfAllPages(editing.choices)).toHaveLength(2);
    editing.change("Remove photo", clearedIfEmpty(withoutPhotos(editing.choices, new Set(idsOf(6)))));
    expect([editing.choices.pages, editing.choices.texts, editing.choices.photoIds]).toEqual([null, [], []]);
    editing.undo();
    editing.undo();
    expect(photosOn(editing.choices)).toEqual(photosOn(three()));
    expect(textsOfAllPages(editing.choices).map(({ words }) => words)).toEqual(["first", "second"]);
  });

  it("are corrected together, and nothing else changes", () => {
    const editing = createEditing(titled(), () => {});
    const before = editing.choices;
    editing.correctTexts((each) => each, (_, after) => after);
    expect(editing.choices.pages).toBe(before.pages);
    editing.correctTexts((each) => (each.id === "first" ? { ...each, size: 0.2 } : each), (_, after) => after);
    expect(textsOfAllPages(editing.choices).map(({ size }) => size)).toEqual([0.2, undefined]);
    expect(editing.history.undoSteps).toHaveLength(0);
    expect(editing.choices.pages!.after[0]).toBe(before.pages!.after[0]);
  });
});
