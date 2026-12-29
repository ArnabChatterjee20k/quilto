import { describe, expect, it } from "vitest";
import { startingChoices } from "../src/collage-choices.ts";
import type { CollageChoices, Page } from "../src/collage-choices.ts";
import { withoutPage, withPageAdded, withPageMoved } from "../src/page-changes.ts";
import { withoutHalfBefore } from "../src/page-edges.ts";
import { ownOf } from "../src/collage-choices.ts";
import { pagesOf, withPages } from "../src/pages.ts";

const canvas = { width: 1080, height: 1350 };
const tile = (photoId: string, x: number) => ({ photoId, x, y: 0, width: 400, height: 300, angle: 0, locked: false });
const title = { id: "carousel-title", words: "Lake", x: 1, y: 0.5, width: 1.5, size: 0.3, angle: 0, font: "anton", color: [0, 0, 0, 1], align: "center", backing: { kind: "none" } } as const;

/** Each has a photo of its own, and one that goes over to the next. */
function slides(count: number): CollageChoices {
  const pages = Array.from({ length: count }, (_, i): Page => ({
    ...ownOf(startingChoices), pageId: `page-${i}`, photoIds: [`photo-${i * 2}`, `photo-${i * 2 + 1}`], isFreeform: true, texts: i === 1 ? [title] : [],
    arrangement: { ...canvas, tiles: [tile(`photo-${i * 2}`, -200), tile(`photo-${i * 2 + 1}`, i < count - 1 ? canvas.width / 2 : 200)] },
    goesOver: i < count - 1 ? { photoId: `photo-${i * 2 + 1}`, share: 0.4 } : null,
  }));
  return withPages({ ...startingChoices, areThingsAcross: true }, pages, 1);
}

const isWhole = ({ goesOver, arrangement }: Page) => goesOver === null && arrangement!.tiles.every(({ x, width }) => x + width / 2 <= canvas.width / 2);

describe("photos and titles over two slides", () => {
  it.each([
    ["a page comes between them", (choices: CollageChoices) => withPageAdded(choices), "page-1"],
    ["the next one goes elsewhere", (choices: CollageChoices) => withPageMoved(choices, 2, 0), "page-1"],
    ["the next one is removed", (choices: CollageChoices) => withoutPage(choices, 2), "page-1"],
  ])("are whole on their own when %s", (_, change, id) => {
    const before = slides(4);
    const page = pagesOf(change(before)).find(({ pageId }) => pageId === id)!;
    expect(isWhole(page)).toBe(true);
    expect(page.texts[0]!.x).toBe(0.5);
    expect(pagesOf(change(before)).find(({ pageId }) => pageId === "page-0")!.goesOver).toEqual(pagesOf(before)[0]!.goesOver);
  });

  it("are whole when the next one gets a layout", () => {
    const before = slides(3);
    const after = withoutHalfBefore({ ...before, isFreeform: false }, before);
    expect(isWhole(pagesOf(after)[0]!)).toBe(true);
    expect(withoutHalfBefore({ ...before, margin: 9 }, before).pages).toBe(before.pages);
  });
});
