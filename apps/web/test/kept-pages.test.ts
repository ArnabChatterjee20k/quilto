import { describe, expect, it } from "vitest";
import { drawingFrom, noAdjustments, surfaceColors } from "@quilto/engine";
import type { CollageText } from "@quilto/engine";
import { INK } from "../src/background-choices.ts";
import { photoIdsOfAllPages, startingChoices, textsOfAllPages, withoutPhotos } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { packCollageFile, readCollageFile } from "../src/collage-file.ts";
import { createEditing, reachablePhotoIds } from "../src/editing.ts";
import { packCollage, unpackCollage } from "../src/kept-files.ts";
import { formatFor, IN_ROWS_FORMAT, isTooNew, KEPT_FORMAT, LYING_PRINTS_FORMAT, NEAT_LETTERS_FORMAT, OWN_LETTERS_FORMAT, PAGES_FORMAT, pictureIdsOf, readCollage, SCRIPTS_FORMAT, SMALLER_TEXTS_FORMAT, SURFACES_FORMAT } from "../src/kept-collage.ts";
import type { KeptCollage, KeptPlaces } from "../src/kept-collage.ts";
import { choicesOfPage, MOST_PAGES, openPageIndex, pageCount, placesOfPage, spreadByDate, withPageAdded, withPageMoved, withPageOpen, withoutPage, withPhotoOnPage } from "../src/pages.ts";

const idsOf = (count: number) => Array.from({ length: count }, (_, i) => `photo-${i}`);
const dayOf = (photoId: string) => Math.floor(Number(photoId.slice(6)) / 2) * 86_400_000;
const text = (id: string, words = id): CollageText => ({ id, words, x: 0.5, y: 0.5, width: 0.4, size: 0.09, angle: 0, font: "caveat", color: [1, 1, 1, 1], align: "left", backing: { kind: "none" } });
const places: KeptPlaces = { canvas: { width: 3, height: 2 }, layout: { kind: "scatter" }, gap: 3, margin: 4, shapes: [1, 1], placements: [0, 0, 1, 1, 1, 1, 1, 1] };
/** With the ids that pages have after a start. */
const numbered = (choices: CollageChoices): CollageChoices => {
  const { before, after } = choices.pages ?? { before: [], after: [] };
  const withId = <Each>(page: Each, i: number) => ({ ...page, pageId: `${i}` });
  return choices.pages ? { ...withId(choices, before.length), pages: { before: before.map(withId), after: after.map((page, i) => withId(page, before.length + 1 + i)) } } : { ...choices, pageId: "" };
};
/** Three pages with two photos each, the middle one open, and something of its own on each. */
const three = (): CollageChoices => {
  const start = { ...startingChoices, photoIds: idsOf(6), captions: { "photo-0": { words: "Mia" }, "photo-5": { words: "Tom" } }, ownAdjustments: { "photo-4": { ...noAdjustments, warmth: 9 } }, lockedPhotoIds: ["photo-1"] };
  const first = { ...spreadByDate(start, 3, dayOf), texts: [text("t1", "Summer")], layout: { kind: "scatter" }, usuals: { spaces: "circles", style: "gallery" } } as CollageChoices;
  return numbered({ ...withPageOpen(first, 1, places), margin: 7, spacesFrom: null, layout: { kind: "mosaic", seed: 4 } });
};
const keptAs = (choices: CollageChoices): KeptCollage => ({ format: KEPT_FORMAT, changedAt: 5, choices, photoNames: photoIdsOfAllPages(choices).map((id) => `${id}.jpg`) });
const brokenAs = (choices: unknown) => ({ ...keptAs(three()), choices });
const read = (value: unknown, ids: Iterable<string> = idsOf(6)) => {
  const result = readCollage(value, new Set(ids));
  if (result.kind !== "collage") throw new Error("not a collage");
  return result;
};
const photosOn = (choices: CollageChoices) => Array.from({ length: pageCount(choices) }, (_, i) => choicesOfPage(choices, i).photoIds);

describe("a kept collage with several pages", () => {
  it("needs the photos of all pages, whichever is open", () => {
    for (const open of [0, 1, 2]) expect([...pictureIdsOf(withPageOpen(three(), open))].sort()).toEqual(idsOf(6));
    const emptyOpen = withPageAdded(three());
    expect(emptyOpen.photoIds).toEqual([]);
    expect(pictureIdsOf(emptyOpen).size).toBe(6);
    expect([...pictureIdsOf({ ...three(), background: { kind: "photo", photoId: "photo-9", blur: 0, color: [1, 1, 1, 1], grain: 0 } })]).toContain("photo-9");
  });

  it("comes back as it was, stored in any way and from a file", async () => {
    for (const choices of [three(), withPageOpen(three(), 0), withPageOpen(three(), 2), numbered(withPageAdded(three()))]) {
      for (const isWebKit of [false, true]) {
        const packed = packCollage(keptAs(choices), isWebKit);
        expect(packed.format).toBe(PAGES_FORMAT);
        const opened = read(await unpackCollage(packed));
        expect(opened).toMatchObject({ isRepaired: false });
        expect(opened.choices).toEqual(choices);
        expect(opened.nameOf.get("photo-5")).toBe("photo-5.jpg");
      }
      const file = packCollageFile(keptAs(choices), [...pictureIdsOf(choices)].map((id) => ({ id, picture: new Blob([id]) })));
      const { collage } = await readCollageFile(file.size, (start, end) => file.slice(start, end).arrayBuffer());
      expect(collage).toEqual({ choices, photoNames: photoIdsOfAllPages(choices).map((id) => `${id}.jpg`), places: undefined });
    }
    expect(placesOfPage(read(keptAs(three())).choices, 0)).toEqual(places);
  });

  it("keeps the photo that all others come closer to, on whichever page it is, until it is removed", () => {
    const matching = { strength: 60, photoId: "photo-5" };
    const choices = { ...three(), matching };
    expect(read(keptAs(choices)).choices.matching).toEqual(matching);
    expect(withPhotoOnPage(choices, "photo-5", 0).matching).toEqual(matching);
    expect(withoutPhotos(choices, new Set(["photo-5"])).matching).toEqual({ strength: 60, photoId: null });
    expect(read(keptAs({ ...choices, matching: { strength: 60, photoId: "photo-9" } })).choices.matching.photoId).toBe(null);
  });

  it("has its own format while texts on any page are smaller for want of room, and brings back what they were like", () => {
    const smaller: CollageText = { ...text("t1"), madeSmaller: { part: 0.5, first: { x: 0.5, y: 0.1, size: 0.18, width: 0.8, canvas: { width: 1080, height: 1920 } }, order: 0 } };
    const choices = withPageOpen({ ...three(), texts: [smaller] }, 1);
    for (const open of [0, 1, 2]) {
      const other = withPageOpen(choices, open);
      expect(formatFor(other)).toBe(SMALLER_TEXTS_FORMAT);
      expect(choicesOfPage(read({ ...keptAs(other), format: SMALLER_TEXTS_FORMAT }).choices, 1).texts).toEqual([smaller]);
    }
    expect(formatFor({ ...startingChoices, texts: [text("t1")] })).toBe(KEPT_FORMAT);
    for (const texts of ["many", [null]]) expect(formatFor({ ...startingChoices, texts } as never)).toBe(KEPT_FORMAT);
  });

  it("has its own format once Hindi or Bengali letters of a text on any page go with its font, and keeps older ones as they are", () => {
    const old = { ...text("t1"), words: "ভালোবাসা" }, own: CollageText = { ...old, ownLetters: true };
    expect(formatFor({ ...startingChoices, texts: [old] })).toBe(KEPT_FORMAT);
    expect(read(keptAs({ ...three(), texts: [old] })).choices.texts).toEqual([old]);
    const choices = withPageOpen({ ...three(), texts: [own] }, 1);
    for (const open of [0, 1, 2]) {
      const other = withPageOpen(choices, open);
      expect(formatFor(other)).toBe(OWN_LETTERS_FORMAT);
      expect(choicesOfPage(read({ ...keptAs(other), format: OWN_LETTERS_FORMAT }).choices, 1).texts).toEqual([own]);
    }
    expect(isTooNew(35)).toBe(true); // Something else, which this version doesn't know.
  });

  it("has that format for captions, words on the frame and words on stickers, too", () => {
    const words = "ভালোবাসা", id = startingChoices.photoIds[0] ?? "photo-1", photoIds = [id];
    const sticker = { id: "s", drawing: "bubble", x: 0.5, y: 0.5, size: 0.2, angle: 0, color: [1, 0, 0, 1], words: { text: words, font: "caveat", ownLetters: true } } as const;
    for (const own of [
      { captions: { [id]: { words } }, captionLook: { size: "medium", ownLetters: true } }, { frameWords: { title: words, ownLetters: true } }, { stickers: [sticker] },
    ] as const satisfies readonly Partial<CollageChoices>[]) {
      const choices: CollageChoices = { ...startingChoices, photoIds, ...own };
      expect(formatFor(choices)).toBe(OWN_LETTERS_FORMAT);
      expect(read({ ...keptAs(choices), format: OWN_LETTERS_FORMAT })).toMatchObject({ isRepaired: false, choices: own });
      expect(formatFor(JSON.parse(JSON.stringify(choices).replaceAll(',"ownLetters":true', "").replaceAll('"ownLetters":true', "")) as CollageChoices)).toBeLessThan(OWN_LETTERS_FORMAT);
    }
    const inLatin: CollageChoices = { ...startingChoices, photoIds, captions: { [id]: { words: "Mia" } }, captionLook: { ownLetters: true }, frameWords: { title: "Mia", ownLetters: true } };
    expect(formatFor(inLatin)).toBeLessThan(OWN_LETTERS_FORMAT);
  });

  it("has the format of letters with neat rows, or of strips in rows, on any page", () => {
    for (const [layout, format] of [
      [{ kind: "shape", form: "letters", words: "A", isNeat: true }, NEAT_LETTERS_FORMAT],
      [{ kind: "grid", columns: "auto", strips: "rows" }, IN_ROWS_FORMAT],
    ] as const) for (const open of [0, 1, 2]) expect(formatFor(withPageOpen({ ...three(), layout } as unknown as CollageChoices, open)), `${format}, page ${open} open`).toBe(format);
    for (const pages of [{ before: "many", after: null }, { before: [null], after: [{ layout: "none" }] }]) expect(formatFor({ ...three(), pages } as never)).toBe(PAGES_FORMAT);
  });

  it("tells a Quilto with pages but without surfaces that it is too old for a surface, for prints and for small things on any page, and keeps them all", async () => {
    // How that one decides. It is on people's devices, so this must not follow later changes.
    const isTooNewBefore = (format: number) => format > 30 || [19, 25, 28, 29].includes(format);
    const on = (surface: "oak" | "sand") => ({ background: { kind: "surface", surface, centimeter: 50, angle: 0, color: surfaceColors[surface], grain: 0 } }) as const;
    const thing = { id: "a", drawing: "heart", x: 0.2, y: 0.3, size: 0.2, angle: 4, color: [1, 0, 0, 1], findsPlace: true } as const;
    const news: readonly (readonly [Partial<CollageChoices>, number])[] = [
      [on("oak"), SURFACES_FORMAT],
      [{ ...on("oak"), layout: { kind: "grid", columns: "auto", strips: "rows" } }, SURFACES_FORMAT],
      [on("sand"), LYING_PRINTS_FORMAT],
      [{ photoStyle: { shadow: { strength: 0.5, softness: 48, distance: 12, lying: true } } }, LYING_PRINTS_FORMAT],
      [{ layout: { kind: "scatter", prints: true } }, LYING_PRINTS_FORMAT],
      [{ stickers: [{ ...thing, fromPreset: true }] }, LYING_PRINTS_FORMAT],
      [{ ...on("oak"), stickers: [{ ...thing, drawing: "pencil" }] }, LYING_PRINTS_FORMAT],
    ];
    for (const [changes, format] of news) for (const open of [0, 1, 2]) {
      const choices = withPageOpen({ ...three(), ...changes }, open);
      const packed = packCollage(keptAs(choices), false);
      expect(packed.format, `${JSON.stringify(changes)}, page ${open + 1} open`).toBe(format);
      expect(isTooNewBefore(packed.format)).toBe(true);
      const opened = read(await unpackCollage(packed));
      expect(opened).toMatchObject({ isRepaired: false });
      expect(choicesOfPage(opened.choices, 1)).toMatchObject(changes);
    }
    for (const stickers of ["many", [null], [{ drawing: "unknown" }]]) expect(formatFor({ ...three(), pages: { before: [{ stickers }], after: [] } } as never)).toBe(PAGES_FORMAT);
  });

  // A Quilto that knows these letters but no pages would keep only the open page. All that know pages know the letters.
  it("has the format of pages with a Hindi or Bengali word on any page, and keeps the word and its drawing", async () => {
    const drawn = drawingFrom({ columns: 40, lines: 30, distances: Float32Array.from({ length: 1200 }, (_, i) => Math.hypot(i % 40 - 20, Math.floor(i / 40) - 15) - 12) });
    const written = { ...three(), layout: { kind: "shape", form: "letters", words: "শ্রী♥", drawn } } as CollageChoices;
    expect(formatFor({ ...written, pages: null })).toBe(SCRIPTS_FORMAT);
    for (const open of [0, 1, 2]) {
      const choices = withPageOpen(written, open);
      const packed = packCollage(keptAs(choices), false);
      expect(packed.format).toBe(PAGES_FORMAT);
      const opened = read(await unpackCollage(packed));
      expect(opened).toMatchObject({ isRepaired: false });
      expect(choicesOfPage(opened.choices, 1).layout).toEqual(written.layout);
    }
  });

  it("has the format it always had with a single page", () => {
    const single = { ...startingChoices, photoIds: idsOf(2) };
    expect(formatFor(single)).toBe(KEPT_FORMAT);
    const { pages: _, ...older } = single;
    expect(read({ ...keptAs(single), choices: older })).toMatchObject({ choices: single, isRepaired: false });
  });

  it("keeps an example and later fonts on every page readable", () => {
    const choices = withPageOpen({ ...three(), layout: { kind: "shape", form: "letters", example: "A" }, texts: [text("t2")] }, 0);
    expect(read(JSON.parse(JSON.stringify(keptAs(choices)))).choices).toEqual(choices);
  });

  it("finds the photos of a page that is broken, and leaves the others alone", () => {
    const whole = three();
    const [first] = whole.pages!.before;
    for (const broken of [undefined, null, 4, "x", [], {}, { ...first, photoIds: "photo-0" }, { ...first, photoIds: ["photo-0", 7] }, { ...first, photoIds: ["photo-0", "photo-0"] }]) {
      const opened = read(brokenAs({ ...whole, pages: { ...whole.pages!, before: [broken] } }));
      expect(photosOn(opened.choices), JSON.stringify(broken)).toEqual([["photo-0", "photo-1"], ["photo-2", "photo-3"], ["photo-4", "photo-5"]]);
      expect(opened.isRepaired).toBe(true);
      expect(choicesOfPage(opened.choices, 2)).toEqual(choicesOfPage(whole, 2));
    }
    for (const pages of [3, "x", [], {}, { before: 1 }, { before: null, after: null }])
      expect([...photoIdsOfAllPages(read(brokenAs({ ...whole, pages })).choices)].sort()).toEqual(idsOf(6));
    const openIsBroken = read(brokenAs({ ...whole, photoIds: 5 }));
    expect(photosOn(openIsBroken.choices)).toEqual([["photo-0", "photo-1"], ["photo-2", "photo-3"], ["photo-4", "photo-5"]]);
  });

  it("leaves a photo that is on two pages on the first, and brings no removed photo back", () => {
    const whole = three();
    const [last] = whole.pages!.after;
    const opened = read(keptAs({ ...whole, pages: { ...whole.pages!, after: [{ ...last!, photoIds: ["photo-2", "photo-4", "photo-0"] }] } }));
    expect(photosOn(opened.choices)).toEqual([["photo-0", "photo-1"], ["photo-2", "photo-3"], ["photo-4"]]);
    expect(opened.isRepaired).toBe(true);
    expect(photosOn(read(keptAs(whole), idsOf(9)).choices).flat()).toHaveLength(6);
  });

  it("opens only so many pages, but with all photos", () => {
    const whole = three();
    const many = Array.from({ length: 300 }, (_, i) => ({ ...whole.pages!.after[0]!, photoIds: [`photo-${i + 10}`] }));
    const ids = [...idsOf(4), ...many.flatMap(({ photoIds }) => photoIds)];
    for (const pages of [{ before: whole.pages!.before, after: many }, { before: [...many, ...whole.pages!.before], after: [] }]) {
      const opened = read(keptAs({ ...whole, pages }), ids).choices;
      expect(pageCount(opened)).toBe(MOST_PAGES);
      expect([...photoIdsOfAllPages(opened)].sort()).toEqual([...ids].sort());
      expect(opened.photoIds.slice(0, 2)).toEqual(whole.photoIds);
    }
  });

  it("doesn't fall for anything in place of a page's choices", () => {
    const whole = three();
    const [first] = whole.pages!.before;
    for (const name of [...Object.keys(first!), "__proto__", "constructor", "pages", "background"]) for (const value of [undefined, null, 3, "x", [], {}, { length: 5 }, whole]) {
      if (name === "photoIds" && Array.isArray(value)) continue; // A page can be empty.
      const page = JSON.parse(JSON.stringify(first)) as Record<string, unknown>;
      Object.defineProperty(page, name, { value, enumerable: true, configurable: true });
      const opened = read(brokenAs({ ...whole, pages: { ...whole.pages!, before: [page] } })).choices;
      expect([...photoIdsOfAllPages(opened)].sort(), `${name} ${JSON.stringify(value)}`).toEqual(idsOf(6));
      expect(choicesOfPage(opened, openPageIndex(opened))).toEqual({ ...whole, pages: null });
      expect(opened.background).toEqual(whole.background);
      expect(choicesOfPage(opened, 0).pages).toBeNull();
    }
  });

  it("lets go of photos that can't be brought back on every page", () => {
    const left = withoutPhotos(three(), new Set(["photo-0", "photo-3", "photo-5"]));
    expect(photosOn(left)).toEqual([["photo-1"], ["photo-2"], ["photo-4"]]);
    expect(choicesOfPage(left, 2).captions).toEqual({});
    expect(textsOfAllPages(left).map(({ words }) => words)).toEqual(["Summer"]);
  });

  it("never loses a photo through any steps, Undo, Redo and being kept", async () => {
    let seed = 3;
    const random = (below: number) => Math.floor(((seed = (seed * 48271) % 2147483647) / 2147483647) * below);
    for (let run = 0; run < 30; run++) {
      const ids = idsOf(2 + random(12));
      const editing = createEditing({ ...startingChoices, photoIds: ids }, () => {});
      for (let step = 0; step < 30; step++) {
        const [one, other, { choices }] = [random(5), random(5), editing];
        [
          () => editing.change("Spread", spreadByDate(choices, one + 1, dayOf)), () => editing.openPage(one), () => editing.openPage(one), () => editing.change("Add page", withPageAdded(choices)),
          () => editing.change("Move page", withPageMoved(choices, one, other)), () => editing.change("Remove page", withoutPage(choices, one)), () => editing.change("Move photo", withPhotoOnPage(choices, ids[random(ids.length)]!, one)),
          () => editing.undo(), () => editing.undo(), () => editing.redo(), () => editing.change("Margin", { margin: random(100) }),
        ][random(11)]!();
        expect([...photoIdsOfAllPages(editing.choices)].sort()).toEqual([...ids].sort());
        expect(reachablePhotoIds(editing.history).size).toBe(ids.length);
      }
      expect(read(await unpackCollage(packCollage(keptAs(editing.choices), random(2) === 0)), ids)).toMatchObject({ isRepaired: false, choices: numbered(editing.choices) });
    }
  });
});

describe("Undo with several pages", () => {
  const start = () => createEditing(three(), () => {});

  it("opens the page that it changes, and Redo does too", () => {
    const editing = start();
    editing.change("Margin", { margin: 30 });
    editing.openPage(2);
    expect(editing.history.undoSteps).toHaveLength(1);
    editing.undo();
    expect([openPageIndex(editing.choices), editing.choices.margin]).toEqual([1, 7]);
    editing.openPage(0);
    editing.redo();
    expect([openPageIndex(editing.choices), editing.choices.margin]).toEqual([1, 30]);
  });

  it("lets older titles on every page follow a new background, and Undo takes that back", () => {
    const title: CollageText = { ...text("t9", "Trip"), titleAt: "top", color: INK };
    const editing = createEditing(withPageOpen({ ...withPageOpen(three(), 0), texts: [title] }, 1), () => {});
    const titleNow = () => choicesOfPage(editing.choices, 0).texts[0];
    editing.change("Margin", { margin: 9 });
    expect(titleNow()).toEqual(title);
    editing.change("Background", { background: { kind: "solid", color: [0.05, 0.1, 0.2, 1], grain: 0 } });
    expect(titleNow()).toMatchObject({ followsBackground: true });
    editing.undo();
    expect(titleNow()).toEqual(title);
  });

  it("ends a drag before another page opens", () => {
    const editing = start();
    editing.startDrag("Margin");
    editing.change("Margin", { margin: 30 });
    editing.openPage(0);
    editing.change("Margin", { margin: 40 });
    expect(editing.history.undoSteps.map(({ label }) => label)).toEqual(["Margin", "Margin"]);
    expect(choicesOfPage(editing.choices, 1).margin).toBe(30);
  });

  it("forgets photos that never arrived on every page, with the step that added them", () => {
    const editing = start();
    editing.change("Add 1 photo", { photoIds: [...editing.choices.photoIds, "photo-8"] });
    editing.openPage(0);
    editing.forgetPhotos(["photo-8"]);
    expect(editing.history.undoSteps).toEqual([]);
    expect(reachablePhotoIds(editing.history)).toEqual(new Set(idsOf(6)));
  });

  it("keeps the background and texts of a collage whose open page is empty", () => {
    const editing = start();
    editing.change("Text", { texts: [text("t2")] });
    editing.change("Add 1 photo", { photoIds: ["photo-8"] });
    const emptied = createEditing({ ...editing.choices, background: { kind: "image", imageId: "image-1", fit: "cover", blur: 0, color: [1, 1, 1, 1], grain: 0 } }, () => {});
    emptied.forgetPhotos(["photo-8"]);
    expect(emptied.choices).toMatchObject({ photoIds: [], texts: [{ id: "t2" }], background: { kind: "image" } });
  });
});
