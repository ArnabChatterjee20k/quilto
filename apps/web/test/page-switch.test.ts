import { describe, expect, it } from "vitest";
import type { CollageSticker, CollageText } from "@quilto/engine";
import { photoIdsOfAllPages, photoReplaced, startingChoices, textsOfAllPages, withoutPhotos } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { packCollageFile } from "../src/collage-file.ts";
import { designLink } from "../src/design-link.ts";
import { looksTheSame } from "../src/editing.ts";
import { formatFor, KEPT_FORMAT, readCollage, writtenDown } from "../src/kept-collage.ts";
import { arePagesArranged, canHaveMorePages, spreadByDate, withOnePage, withPageAdded, withPageLess, withPageMore, withPageMoved, withPhotoOnPage, withSeveralPages, withoutPage } from "../src/page-changes.ts";
import { choicesOfPage, openPageIndex, pageCount, pagesOf, withPageOpen } from "../src/pages.ts";

const DAY = 86_400_000;
const idsOf = (count: number) => Array.from({ length: count }, (_, i) => `photo-${i}`);
/** Two photos a day. */
const takenAt = (photoId: string) => Math.floor(Number(photoId.slice(6)) / 2) * DAY;
const single = (count = 6, changes: Partial<CollageChoices> = {}): CollageChoices => ({ ...startingChoices, photoIds: idsOf(count), layout: { kind: "justified", rows: 2 }, ...changes });
const several = (count = 6, pages = 3, changes: Partial<CollageChoices> = {}) => withSeveralPages(single(count, changes), pages, takenAt);
const photosOn = (choices: CollageChoices) => pagesOf(choices).map(({ photoIds }) => photoIds);
const text = (id: string) => ({ id, words: id }) as CollageText;
const sticker = (id: string) => ({ id }) as CollageSticker;
/** With something else on one page. */
const onPage = (choices: CollageChoices, index: number, changes: Partial<CollageChoices>) => withPageOpen({ ...withPageOpen(choices, index), ...changes }, openPageIndex(choices));
const back = (choices: CollageChoices) => withSeveralPages(choices, 2, takenAt);

describe("the switch between one page and several", () => {
  it("brings back pages, their order, layouts, texts and stickers as they were, and the single page too", () => {
    const first = single(6, { layout: { kind: "grid", columns: 3 }, texts: [text("title")] });
    let pages = withSeveralPages(first, 3, takenAt);
    pages = onPage(pages, 1, { layout: { kind: "honeycomb" }, texts: [text("day two")], stickers: [sticker("star")] });
    pages = withPageMoved(pages, 2, 0);
    const one = withOnePage(pages);
    expect([pageCount(one), one.layout, new Set(one.photoIds)]).toEqual([1, first.layout, new Set(first.photoIds)]);
    const again = back(one);
    expect(pagesOf(again)).toEqual(pagesOf(withPageOpen(pages, 0)));
    expect(photosOn(again).every((ids, i) => ids === photosOn(pages)[i])).toBe(true); // Their pictures are kept by these lists.
    expect(withOnePage(again)).toEqual(one);
  });

  it("shows only the texts and stickers of page 1 on the single page, and they are the same ones", () => {
    const pages = onPage(onPage(several(), 0, { texts: [text("one")], stickers: [sticker("sun")] }), 1, { texts: [text("two")] });
    const one = withOnePage(withPageOpen(pages, 1));
    expect([one.texts, one.stickers]).toEqual([[text("one")], [sticker("sun")]]);
    const changed = back({ ...one, texts: [text("new")], stickers: [] });
    expect(pagesOf(changed).map(({ texts, stickers }) => [texts, stickers])).toEqual([[[text("new")], []], [[text("two")], []], [[], []]]);
    expect(textsOfAllPages(one)).toEqual([text("one")]);
  });

  it("keeps what is chosen for a photo on both, and what is taken away stays away", () => {
    const crop = { zoom: 2, x: 0.5, y: 0.5 };
    const pages = onPage(several(), 1, { crops: { "photo-2": crop }, captions: { "photo-2": { words: "Lake" }, "photo-3": { words: "Hill" } } });
    const one = withOnePage(pages);
    expect([one.crops, one.captions]).toEqual([{ "photo-2": crop }, { "photo-2": { words: "Lake" }, "photo-3": { words: "Hill" } }]);
    expect(JSON.stringify(one.aside)).not.toContain("Hill");
    const again = back({ ...one, crops: {}, captions: { "photo-3": { words: "Hill" }, "photo-5": { words: "Sea" } } });
    expect(pagesOf(again).map(({ crops, captions }) => [crops, captions])).toEqual([[{}, {}], [{}, { "photo-3": { words: "Hill" } }], [{}, { "photo-5": { words: "Sea" } }]]);
  });

  it("gives photos that came a place where others of that time are, and leaves out those that went", () => {
    const one = withOnePage(several(6, 3));
    const left = withoutPhotos(one, new Set(["photo-1", "photo-4", "photo-5"]));
    const grown = { ...left, photoIds: [...left.photoIds, "photo-02", "photo-005"] };
    expect(photosOn(back(grown))).toEqual([["photo-0"], ["photo-2", "photo-3", "photo-02", "photo-005"], []]);
    expect(photosOn(withSeveralPages(grown, 2, () => undefined))).toEqual([["photo-0"], ["photo-2", "photo-3"], ["photo-02", "photo-005"]]);
    const pages = back(grown);
    expect(new Set(withOnePage(withoutPhotos(pages, new Set(["photo-0"]))).photoIds)).toEqual(new Set(["photo-2", "photo-3", "photo-02", "photo-005"]));
  });

  it("finds a replaced photo in the place of the old one, on both sides", () => {
    const pages = onPage(several(), 1, { lockedPhotoIds: ["photo-2"], largePhotoIds: ["photo-2"] });
    const one = photoReplaced(withOnePage(pages), "photo-2", "photo-90", 1.5);
    const again = back(one);
    expect(photosOn(again)).toEqual([["photo-0", "photo-1"], ["photo-90", "photo-3"], ["photo-4", "photo-5"]]);
    expect(pagesOf(again)[1]).toMatchObject({ lockedPhotoIds: ["photo-90"], largePhotoIds: ["photo-90"], replacedShapes: { "photo-90": 1.5 } });
    const other = photoReplaced(again, "photo-0", "photo-91", 1);
    expect(withOnePage(other).photoIds).toEqual(one.photoIds.map((id) => (id === "photo-0" ? "photo-91" : id)));
  });

  it("shares background and other looks, and keeps margins and layouts apart", () => {
    const background = { kind: "solid", color: [0.1, 0.2, 0.5, 1], grain: 0 } as const;
    const pages = onPage(several(6, 3, { margin: 10 }), 0, { margin: 90 });
    const one = { ...withOnePage(pages), background };
    expect(one.margin).toBe(10);
    const again = back(one);
    expect([again.background, pagesOf(again)[0]!.margin]).toEqual([background, 90]);
  });

  it("changes nothing when it is there already, and works with a single photo", () => {
    const [one, pages] = [single(), several()];
    expect(withOnePage(one)).toBe(one);
    expect(withSeveralPages(pages, 2, takenAt)).toBe(pages);
    const alone = several(1, 2);
    expect([photosOn(alone), openPageIndex(alone)]).toEqual([[["photo-0"], []], 0]);
  });

  it("is quick with 1,000 photos", () => {
    const pages = several(1000, 40);
    const start = performance.now();
    back(withOnePage(pages));
    expect(performance.now() - start).toBeLessThan(200); // Under load. It takes a few ms.
  });
});

describe("the number of pages", () => {
  it("spreads all photos by date again as long as nobody arranged the pages, and stays where it was", () => {
    const pages = withPageOpen(several(12, 3), 1);
    expect(arePagesArranged(pages, takenAt)).toBe(false);
    const more = withPageMore(pages, takenAt);
    expect(photosOn(more)).toEqual(photosOn(spreadByDate(pages, 4, takenAt)));
    expect(openPageIndex(more)).toBe(1);
    expect(photosOn(withPageLess(more, takenAt))).toEqual(photosOn(pages));
    expect(openPageIndex(withPageLess(withPageOpen(pages, 2), takenAt))).toBe(1);
  });

  it("notices what was arranged by hand", () => {
    const pages = several(6, 3);
    for (const changes of [{ texts: [text("one")] }, { stickers: [sticker("sun")] }, { layout: { kind: "circles" } as const }, { lockedPhotoIds: ["photo-2"] }, { isFreeform: true }]) expect(arePagesArranged(onPage(pages, 1, changes), takenAt), Object.keys(changes)[0]).toBe(true);
    for (const arranged of [withPhotoOnPage(pages, "photo-0", 2), withPageMoved(pages, 0, 1), withPageAdded(pages)]) expect(arePagesArranged(arranged, takenAt)).toBe(true);
    expect(arePagesArranged(onPage(pages, 1, { stickers: [{ ...sticker("leaf"), fromPreset: true } as CollageSticker], margin: 12 }), takenAt)).toBe(false);
  });

  it("halves only the fullest page once something was arranged, and never makes an empty one", () => {
    let pages = onPage(several(12, 3), 0, { texts: [text("one")] });
    pages = withPhotoOnPage(withPhotoOnPage(pages, "photo-8", 1), "photo-9", 1);
    pages = onPage(pages, 1, { layout: { kind: "circles" }, captions: { "photo-7": { words: "Lake" } }, texts: [text("two")] });
    const more = withPageMore(withPageOpen(pages, 2), takenAt);
    const before = pagesOf(pages);
    expect(pagesOf(more)[0]).toEqual(before[0]);
    expect(pagesOf(more)[3]).toEqual(before[2]);
    expect(openPageIndex(more)).toBe(3);
    const [half, other] = [pagesOf(more)[1]!, pagesOf(more)[2]!];
    expect([half.photoIds.length + other.photoIds.length, half.texts, other.texts, other.layout.kind]).toEqual([before[1]!.photoIds.length, [text("two")], [], "circles"]);
    expect({ ...half.captions, ...other.captions }).toEqual({ "photo-7": { words: "Lake" } });
    let full = onPage(several(4, 2), 0, { texts: [text("one")] });
    while (canHaveMorePages(full)) full = withPageMore(full, takenAt);
    expect(photosOn(full).map(({ length }) => length)).toEqual([1, 1, 1, 1]);
    expect(withPageMore(full, takenAt)).toBe(full);
  });

  it("puts everything of the last page on the one before when something was arranged, and stops at two", () => {
    const pages = onPage(onPage(several(6, 3), 2, { texts: [text("three")], captions: { "photo-4": { words: "Sea" } } }), 1, { texts: [text("two")] });
    const less = withPageLess(pages, takenAt);
    expect(photosOn(less)).toEqual([["photo-0", "photo-1"], ["photo-2", "photo-3", "photo-4", "photo-5"]]);
    expect([pagesOf(less)[1]!.texts, pagesOf(less)[1]!.captions]).toEqual([[text("two"), text("three")], { "photo-4": { words: "Sea" } }]);
    expect(withPageLess(less, takenAt)).toBe(less);
  });

  it("shares the photos of a page that goes out to both beside it", () => {
    const pages = spreadByDate(single(12), 3, takenAt);
    const [first, second, third] = photosOn(pages) as [string[], string[], string[]];
    const left = photosOn(withoutPage(pages, 1, takenAt)) as [string[], string[]];
    expect(left[0].slice(0, first.length)).toEqual(first);
    expect(new Set([...left[0], ...left[1]]).size).toBe(12);
    expect([left[0].length, left[1].length]).toEqual([first.length + 2, third.length + second.length - 2]);
    expect(photosOn(withoutPage(pages, 0))[0]).toEqual([...second, ...first]);
    expect(photosOn(withoutPage(pages, 2))[1]).toEqual([...second, ...third]);
  });
});

describe("what waits", () => {
  const pictures = new Set(idsOf(6));
  const kept = (choices: CollageChoices) => JSON.parse(JSON.stringify({ format: formatFor(choices), choices: writtenDown(choices) })) as { choices: Record<string, unknown> };
  const opened = (value: unknown) => {
    const read = readCollage(value, pictures);
    if (read.kind !== "collage") throw new Error(read.kind);
    return read;
  };

  it("is there after the next start, on both sides", () => {
    const pages = onPage(several(), 1, { layout: { kind: "circles" } });
    const one = opened(kept(withOnePage(pages)));
    expect([one.isRepaired, pageCount(one.choices)]).toEqual([false, 1]);
    expect(photosOn(back(one.choices))).toEqual(photosOn(pages));
    expect(pagesOf(back(one.choices))[1]!.layout.kind).toBe("circles");
    const both = opened(kept(pages));
    expect([both.isRepaired, withOnePage(both.choices).layout]).toEqual([false, single().layout]);
  });

  it("still opens after photos were removed", () => {
    const one = withoutPhotos(withOnePage(several()), new Set(["photo-2", "photo-3"]));
    const read = readCollage(kept(one), new Set(["photo-0", "photo-1", "photo-4", "photo-5"]));
    expect(read.kind === "collage" && [read.isRepaired, photosOn(back(read.choices))]).toEqual([false, [["photo-0", "photo-1"], [], ["photo-4", "photo-5"]]]);
  });

  it("is left out when it is broken, and what shows is as it was", () => {
    const value = kept(withOnePage(several()));
    const good = value.choices.aside as Record<string, unknown>[];
    for (const aside of [5, {}, [], [good[0]], [good[0], null], good.map((page) => ({ ...page, photoIds: 7 })), good.map((page) => ({ ...page, layout: "circles" })), Array.from({ length: 101 }, () => good[0])]) {
      const read = opened({ ...value, choices: { ...value.choices, aside } });
      expect([read.isRepaired, read.choices.aside, read.choices.photoIds], JSON.stringify(aside)?.slice(0, 60)).toEqual([false, null, idsOf(6)]);
    }
  });

  it("stays on the device: a collage file with one page has nothing of the pages that wait", async () => {
    const pages = onPage(several(), 1, { texts: [text("Secret of page two")], layout: { kind: "shape", form: "letters", words: "HIDDEN" } });
    const files = async (choices: CollageChoices) => packCollageFile({ format: KEPT_FORMAT, changedAt: 5, choices, photoNames: idsOf(6) }, idsOf(6).map((id) => ({ id }))).text();
    const one = withOnePage(pages);
    expect(JSON.stringify(kept(one))).toMatch(/Secret of page two.*HIDDEN|HIDDEN.*Secret of page two/);
    const file = await files(one);
    expect(file).toContain("photo-5");
    for (const hidden of ["Secret", "HIDDEN", "usualSpaces"]) expect(file).not.toContain(hidden);
    expect(await files(pages)).toContain("Secret of page two"); // There it is in sight.
    // Neither the single page behind several nor what waits is in a file or a link.
    const shape = single(6, { layout: { kind: "shape", form: "letters", words: "SECRET" } as CollageChoices["layout"] });
    const spread = withSeveralPages(shape, 3, takenAt);
    expect(JSON.stringify(spread.aside)).toContain("SECRET");
    expect(await files(onPage(onPage(onPage(spread, 0, { layout: { kind: "honeycomb" } }), 1, { layout: { kind: "honeycomb" } }), 2, { layout: { kind: "honeycomb" } }))).not.toContain("SECRET");
    const hidden = withOnePage(onPage(several(), 1, { texts: [text("SECRET")] }));
    expect(JSON.stringify(hidden.aside)).toContain("SECRET");
    expect(await designLink(hidden, true)).toBe(await designLink({ ...hidden, aside: null }, true));
  });

  it("follows another background, needs no picture of its own, and is gone with the last photo", () => {
    const one = withOnePage(several());
    expect(looksTheSame(one, { ...one, aside: null })).toBe(true);
    expect(withoutPhotos(one, new Set(idsOf(6))).photoIds).toEqual([]);
    expect(photoIdsOfAllPages(one)).toBe(one.photoIds);
    expect(choicesOfPage(several(), 0).aside).toBeNull();
  });
});
