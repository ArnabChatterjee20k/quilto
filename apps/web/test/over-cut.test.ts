import { describe, expect, it } from "vitest";
import { placeLayout, recordEdit, startHistory, undo } from "@quilto/engine";
import type { FaceBox, Photo } from "@quilto/engine";
import { captionsIn } from "../src/captions.ts";
import { collageFrom, photosSwapped, startingChoices, withoutPhotos } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { canGoOver, captionOnPage, cropAtEdge, edgesOf, photoIdsOnPage, placedWithEdges, shareFor } from "../src/over-cut.ts";
import { choicesOfPage, spreadByDate, withPageAdded, withPageMoved, withPageOpen, withoutPage, withPhotoOnPage, withPhotoOver } from "../src/pages.ts";

const photos = new Map(Array.from({ length: 12 }, (_, i): [string, Photo] => [`photo-${i}`, { id: `photo-${i}`, width: i % 2 ? 1000 : 1500, height: i % 2 ? 1500 : 1000 }]));
const dayOf = (id: string) => Math.floor(Number(id.slice(6)) / 4) * 86_400_000;
/** Photos 0 to 3, 4 to 7 and 8 to 11, with the first page open. */
const three = (changes: Partial<CollageChoices> = {}) => spreadByDate({ ...startingChoices, photoIds: [...photos.keys()], pages: null, ...changes }, 3, dayOf);
const over = (choices: CollageChoices, photoId: string, share = 0.4) => withPhotoOver(choices, { photoId, share });
/** Photo 0 goes over the first cut, and photo 4 over the second. */
const twice = (changes?: Partial<CollageChoices>) => withPageOpen(over(withPageOpen(over(three(changes), "photo-0"), 1), "photo-4"), 0);
const edgesOfAll = (choices: CollageChoices) => [0, 1, 2].map((i) => edgesOf(choicesOfPage(choices, i))).map(({ left, right }) => [left?.photoId, right?.photoId]);

function placed(page: CollageChoices) {
  const all = photoIdsOnPage(page).map((id) => photos.get(id)!);
  const { photoIds, placements } = placedWithEdges(all, page, (others) => placeLayout(others, collageFrom(page, others.length)));
  return new Map(photoIds.map((id, i) => [id, Array.from(placements.subarray(i * 4, i * 4 + 4)) as [number, number, number, number]]));
}

describe("a photo that goes over from one page to the next", () => {
  it("is at the edges of both pages, whichever is open, and belongs to the first", () => {
    for (const open of [0, 1, 2]) {
      const choices = withPageOpen(twice(), open);
      expect(edgesOfAll(choices)).toEqual([[undefined, "photo-0"], ["photo-0", "photo-4"], ["photo-4", undefined]]);
      expect(edgesOf(choices)).toEqual(edgesOf(choicesOfPage(choices, open)));
      expect(choicesOfPage(choices, 1).photoIds).not.toContain("photo-0");
    }
  });

  it("goes on exactly where it ends, for every size, share and margin", () => {
    for (const size of ["Photo 3:2", "Story 9:16", { width: 1003, height: 777, unit: "px" }] as CollageChoices["size"][]) for (const share of [0, 0.2, 0.333, 0.4, 9]) for (const margin of [0, 17, 90]) {
      const choices = over(three({ size, margin }), "photo-0", share);
      const [x, y, width, height] = placed(choicesOfPage(choices, 0)).get("photo-0")!;
      const next = placed(choicesOfPage(choices, 1)).get("photo-0")!;
      const canvas = collageFrom(choices, 4).canvas;
      expect([next[0] + canvas.width, ...next.slice(1)]).toEqual([x, y, width, height]);
      expect(x + width / 2).toBe(canvas.width);
      expect(Number.isInteger(x)).toBe(true);
    }
  });

  it("lies on no other photo, and leaves them a third of a page with one at both edges", () => {
    for (const layout of [{ kind: "grid", columns: "auto" }, { kind: "justified", rows: "auto" }, { kind: "masonry", columns: "auto" }, { kind: "mosaic", seed: 4 }, { kind: "feature" }] as CollageChoices["layout"][]) {
      const choices = twice({ layout });
      for (const i of [0, 1, 2]) {
        const page = choicesOfPage(choices, i), places = placed(page), { width } = collageFrom(page, 4).canvas;
        const { left, right } = edgesOf(page);
        const [from, to] = [left ? places.get(left.photoId)![0] + places.get(left.photoId)![2] : 0, right ? places.get(right.photoId)![0] : width];
        const others = [...places].filter(([id]) => id !== left?.photoId && id !== right?.photoId).map(([, at]) => at);
        expect(others).toHaveLength(i === 2 ? 4 : 3);
        for (const [x, , wide] of others) expect(x >= from - 0.01 && x + wide <= to + 0.01, `${JSON.stringify(layout)} ${i}`).toBe(true);
        expect((Math.max(...others.map(([x, , wide]) => x + wide)) - Math.min(...others.map(([x]) => x))) / width).toBeGreaterThan(0.32);
      }
    }
  });

  it("leaves a page with nothing else alone", () => {
    const alone = over({ ...three(), photoIds: ["photo-0"] }, "photo-0");
    expect([...placed(choicesOfPage(alone, 0)).keys()]).toEqual(["photo-0"]);
  });

  it("stays on its page in other layouts and with a collage frame, and goes over again afterwards", () => {
    const choices = over(three(), "photo-0");
    for (const changes of [{ layout: { kind: "shape", form: "heart" } }, { layout: { kind: "circles" } }, { isFreeform: true }, { collageFrame: { kind: "wood" } }] as Partial<CollageChoices>[]) {
      expect(edgesOf({ ...choices, ...changes })).toEqual({});
      expect(photoIdsOnPage({ ...choices, ...changes })).toBe(choices.photoIds);
    }
    expect(edgesOf(choices).right?.photoId).toBe("photo-0");
  });

  it("ends when another page follows, in the same step, and Undo has it again", () => {
    const choices = twice();
    const none = [[undefined, undefined], [undefined, undefined], [undefined, undefined]];
    expect(edgesOfAll(withPageMoved(choices, 2, 0))).toEqual([[undefined, undefined], [undefined, "photo-0"], ["photo-0", undefined]]); // Pages 1 and 2 still follow each other.
    expect(edgesOfAll(withPageMoved(choices, 1, 0))).toEqual(none);
    expect(edgesOfAll(withPageMoved(withPageMoved(choices, 1, 0), 1, 0))).toEqual(none); // It doesn't come back by itself.
    const without = withoutPage(choices, 1);
    expect([0, 1].map((i) => edgesOf(choicesOfPage(without, i)))).toEqual([{}, {}]);
    expect(edgesOf(choicesOfPage(withPageAdded(choices), 0))).toEqual({});
    const history = recordEdit(startHistory(choices), withPageMoved(choices, 1, 0), "Move page");
    expect(edgesOfAll(undo(history).current)).toEqual(edgesOfAll(choices));
  });

  it("ends when the photo goes, and the one that takes its place goes over", () => {
    const choices = over(three(), "photo-0");
    expect(withoutPhotos(choices, new Set(["photo-0"])).goesOver).toBeNull();
    expect(edgesOfAll(withPhotoOnPage(choices, "photo-0", 2))).toEqual([[undefined, undefined], [undefined, undefined], [undefined, undefined]]);
    expect(photosSwapped(choices, "photo-0", "photo-2").goesOver?.photoId).toBe("photo-2");
    expect(photosSwapped(choices, "photo-1", "photo-2").goesOver?.photoId).toBe("photo-0");
  });

  it("is never cut through a face, on both pages the same, or isn't offered", () => {
    const choices = over(three(), "photo-0"), photo = photos.get("photo-0")!;
    const wide = { ...photo, width: 3000 };
    const face = { x: 0.45, y: 0.2, width: 0.1, height: 0.2 };
    const crops = [0, 1].map((i) => {
      const page = choicesOfPage(choices, i), { left, right } = edgesOf(page);
      return cropAtEdge(wide, { zoom: 1, faces: [face] }, page, (left ?? right)!, [face], undefined);
    });
    expect(crops[0]).toBeDefined();
    expect(crops[1]).toEqual(crops[0]);
    const cut = crops[0]!.crop!.x!;
    expect(cut <= face.x || cut >= face.x + face.width).toBe(true);
    // In a photo without room at its sides it zooms in a little.
    const closer = cropAtEdge(photo, undefined, choicesOfPage(choices, 0), edgesOf(choices).right!, [face], undefined)!.crop!;
    expect(closer.zoom).toBeGreaterThan(1);
    expect(closer.zoom).toBeLessThan(1.3);
    expect(closer.x! <= face.x || closer.x! >= face.x + face.width).toBe(true);
    const withFaces = (faces: Record<string, FaceBox[]>) => ({ photoOf: (id: string) => photos.get(id), facesOf: (id: string) => faces[id] });
    expect(canGoOver("photo-0", three(), withFaces({ "photo-0": [{ x: 0.02, y: 0.2, width: 0.96, height: 0.6 }] }))).toBe(false);
    expect(canGoOver("photo-0", three(), withFaces({}))).toBe(true);
    expect(shareFor(3, choices)).toBe(0.4);
  });

  it("isn't offered where it would leave a photo at the page's other edge too little room for its face", () => {
    const wide = (id: string) => ({ ...photos.get(id)!, width: 2400, height: 1000 });
    // As wide as half of the photo at a usual share, and wider than half of it when two photos share a page.
    const known = (width: number) => ({ photoOf: wide, facesOf: (id: string) => (id === "photo-0" ? [{ x: 0.5 - width / 2, y: 0.2, width, height: 0.3 }] : []) });
    const second = withPageOpen(over(three(), "photo-0"), 1);
    const widths = Array.from({ length: 60 }, (_, i) => 0.01 + i / 200);
    const alone = widths.filter((width) => canGoOver("photo-0", three(), known(width)));
    const besideAnother = widths.filter((width) => canGoOver("photo-4", second, known(width)));
    expect(besideAnother.length).toBeGreaterThan(0);
    expect(besideAnother.length).toBeLessThan(alone.length);
  });

  it("brings its caption to both pages, which agree on where it stands", () => {
    const caption = { words: "Lake" };
    const choices = over({ ...three(), captions: { "photo-0": caption } }, "photo-0");
    expect([0, 1, 2].map((i) => captionOnPage(choicesOfPage(choices, i), "photo-0"))).toEqual([caption, caption, undefined]);
    expect(captionsIn(choicesOfPage(choices, 1), ["photo-4", "photo-0"]).captions).toEqual([undefined, "Lake"]);
  });
});
