import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { placeLayout, recordEdit, startHistory, undo } from "@quilto/engine";
import { areaForPhotos } from "@quilto/engine";
import type { CollageText, FaceBox, Photo } from "@quilto/engine";
import { captionsIn } from "../src/captions.ts";
import { collageFrom, photosSwapped, startingChoices, withoutPhotos } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { cropAtEdge, halfWithCutFace, isFaceCut, pageOfCutFace, pagesBeforeCutFaces, shareFor } from "../src/over-cut.ts";
import { captionOnPage, edgesOf, photoIdsOnPage, placedWithEdges } from "../src/page-edges.ts";
import { photosCuttingFaces } from "../src/cut-faces.ts";
import { spreadByDate, withPageAdded, withPageMoved, withoutPage, withoutPhotoOver, withPhotoOnPage, withPhotoOver } from "../src/page-changes.ts";
import { choicesOfPage, withPageOpen } from "../src/pages.ts";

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

  it("doesn't go on from a page that has nothing else, or to one that would have only its own such photo", () => {
    const alone = over({ ...three(), photoIds: ["photo-0"] }, "photo-0");
    expect(edgesOf(alone)).toEqual({});
    expect([...placed(choicesOfPage(alone, 0)).keys()]).toEqual(["photo-0"]);
    const choices = withPageOpen(twice(), 1);
    expect(edgesOfAll({ ...choices, photoIds: ["photo-4"] })).toEqual([[undefined, undefined], [undefined, undefined], [undefined, undefined]]);
    expect(edgesOfAll({ ...choices, photoIds: ["photo-4", "photo-5"] })).toEqual([[undefined, "photo-0"], ["photo-0", "photo-4"], ["photo-4", undefined]]);
  });

  it("doesn't count people as missing who are seen on the other page, and tells of cut ones on its own page", () => {
    const choices = over(three(), "photo-0");
    const cutOn = (index: number, faces: readonly FaceBox[]) => {
      const page = choicesOfPage(choices, index);
      const { photoIds, placements, angles } = placedWithEdges(photoIdsOnPage(page).map((id) => photos.get(id)!), page, (others) => placeLayout(others, collageFrom(page, others.length)));
      const all = photoIds.map((id) => photos.get(id)!);
      return photosCuttingFaces({ collage: collageFrom(page, 4), photos: all, placements, angles, crops: all.map(({ id }) => (id === "photo-0" ? { zoom: 1, faces } : undefined)) }).map((i) => photoIds[i]);
    };
    const faceAt = (x: number): FaceBox[] => [{ x, y: 0.4, width: 0.1, height: 0.15 }];
    expect([cutOn(0, faceAt(0.52)), cutOn(1, faceAt(0.38))]).toEqual([[], []]);
    const farApart = [...faceAt(0), ...faceAt(0.9)];
    expect([cutOn(0, farApart), cutOn(1, farApart)]).toEqual([["photo-0"], []]);
  });

  describe("with titles", () => {
    const letters = { measureText: (words: string) => ({ width: words.length * 50, actualBoundingBoxLeft: 0, actualBoundingBoxRight: words.length * 50, actualBoundingBoxAscent: 70, actualBoundingBoxDescent: 20, fontBoundingBoxAscent: 97, fontBoundingBoxDescent: 25 }) };
    beforeAll(() => void vi.stubGlobal("OffscreenCanvas", class { getContext() { return letters; } }));
    afterAll(() => void vi.unstubAllGlobals());
    const title = (titleAt: "top" | "bottom", size = 0.07): CollageText => ({
      id: titleAt, words: "Our summer in Norway", x: 0.5, y: 0.5, width: 0.9, size, angle: 0, font: "montserrat", color: [0, 0, 0, 1], align: "center", backing: { kind: "none" }, titleAt, followsBackground: true,
    });

    it("leaves those of both pages free, equally high on both", () => {
      const choices = over(three(), "photo-0"), pages = (first: CollageText[], next: CollageText[]) => {
        const { pages } = choices;
        return { ...choices, texts: first, pages: { ...pages!, after: [{ ...pages!.after[0]!, texts: next }, pages!.after[1]!] } };
      };
      for (const [first, next] of [[[title("top")], []], [[], [title("top")]], [[title("top"), title("bottom", 0.04)], [title("top", 0.12)]], [[title("bottom")], [title("top")]]] as [CollageText[], CollageText[]][]) {
        const both = [0, 1].map((i) => {
          const page = choicesOfPage(pages(first, next), i);
          return { at: placed(page).get("photo-0")!, free: areaForPhotos(collageFrom(page, 4)) };
        });
        expect(both[0]!.at.slice(1)).toEqual(both[1]!.at.slice(1));
        for (const { at: [, y, , height], free } of both) {
          expect(y).toBeGreaterThan(free.y - 0.01);
          expect(y + height).toBeLessThan(free.y + free.height + 0.01);
        }
        expect(both[0]!.at[1]).toBeCloseTo(Math.max(...both.map(({ free }) => free.y)), 2);
      }
      expect(shareFor(1, pages([title("top")], []))).toBeLessThan(shareFor(1, choices));
    });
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
    expect(pageOfCutFace("photo-0", three(), withFaces({ "photo-0": [{ x: 0.02, y: 0.2, width: 0.96, height: 0.6 }] }))).toBe(0);
    expect(pageOfCutFace("photo-0", three(), withFaces({}))).toBeUndefined();
    expect(shareFor(3, choices)).toBe(0.4);
  });

  it("isn't offered where it would leave a photo at the page's other edge too little room for its face", () => {
    const wide = (id: string) => ({ ...photos.get(id)!, width: 2400, height: 1000 });
    // As wide as half of the photo at a usual share, and wider than half of it when two photos share a page.
    const known = (width: number) => ({ photoOf: wide, facesOf: (id: string) => (id === "photo-0" ? [{ x: 0.5 - width / 2, y: 0.2, width, height: 0.3 }] : []) });
    const second = withPageOpen(over(three(), "photo-0"), 1);
    const widths = Array.from({ length: 60 }, (_, i) => 0.01 + i / 200);
    const alone = widths.filter((width) => pageOfCutFace("photo-0", three(), known(width)) === undefined);
    const besideAnother = widths.filter((width) => pageOfCutFace("photo-4", second, known(width)) === undefined);
    expect(besideAnother.length).toBeGreaterThan(0);
    expect(besideAnother.length).toBeLessThan(alone.length);
    // It is the face of the photo from the first page, and not of the one that is asked about.
    for (const width of alone.filter((width) => !besideAnother.includes(width))) expect(pageOfCutFace("photo-4", second, known(width))).toBe(0);
  });

  it("knows on both pages when another size leaves no place for the cut beside a face, and it can be taken back from both", () => {
    const known = { photoOf: (id: string) => photos.get(id), facesOf: (id: string) => (id === "photo-0" ? [{ x: 0.425, y: 0.3, width: 0.15, height: 0.225 }] : []) };
    const onBoth = (choices: CollageChoices) => [edgesOf(choices).right!, edgesOf(withPageOpen(choices, 1)).left!].map((edge) => isFaceCut(edge, choices, known));
    const wide = over({ ...three(), size: "Post 4:5" }, "photo-0");
    expect(onBoth(wide)).toEqual([false, false]);
    expect(onBoth({ ...wide, size: "Story 9:16" })).toEqual([true, true]);
    for (const open of [0, 1]) {
      const back = withoutPhotoOver(withPageOpen(wide, open), 0);
      expect(withPageOpen(back, 0).goesOver).toBeNull();
      expect(edgesOf(withPageOpen(back, 1))).toEqual({});
      expect(back.pages!.before.length).toBe(open);
    }
  });

  it("goes over no more once it is gone, whichever page is open and however the others keep their places, and no other is taken for it", () => {
    const shape = { kind: "shape", shape: "heart", order: [3, 1, 0, 2] } as unknown as CollageChoices["layout"];
    const changes: ((ids: readonly string[]) => Partial<CollageChoices>)[] = [
      () => ({}), (ids) => ({ lockedPhotoIds: [ids[2]!] }), (ids) => ({ largePhotoIds: [ids[1]!] }), () => ({ layout: shape }), (ids) => ({ layout: shape, lockedPhotoIds: [ids[2]!] }), () => ({ isFreeform: true }),
    ];
    for (const [number, change] of changes.entries())
      for (const open of [0, 1, 2]) for (const why of ["removed", "lost"] as const) {
        const before = withPageOpen(twice(), open);
        const choices = { ...before, ...change(before.photoIds) };
        const over = (gone: string) => {
          const left = withoutPhotos(choices, new Set([gone]), why);
          return [0, 1, 2].map((i) => choicesOfPage(left, i).goesOver?.photoId);
        };
        const name = `${number} ${open} ${why}`;
        expect(over("photo-0"), name).toEqual([undefined, "photo-4", undefined]);
        expect(over("photo-4"), name).toEqual(["photo-0", undefined, undefined]);
        expect(over("photo-1"), name).toEqual(["photo-0", "photo-4", undefined]);
        expect(over("photo-9"), name).toEqual(["photo-0", "photo-4", undefined]);
      }
  });

  it("tells which edges cut a face, whichever page is open", () => {
    const known = { photoOf: (id: string) => photos.get(id), facesOf: (id: string) => (id === "photo-4" ? [{ x: 0.425, y: 0.3, width: 0.15, height: 0.225 }] : []) };
    for (const open of [0, 1, 2]) {
      expect(pagesBeforeCutFaces(withPageOpen(twice({ size: "Photo 3:2" }), open), known)).toEqual([]);
      expect(pagesBeforeCutFaces({ ...withPageOpen(twice(), open), size: "Story 9:16" }, known)).toEqual([2]);
    }
    expect(pagesBeforeCutFaces(three({ size: "Story 9:16" }), known)).toEqual([]);
  });

  it("names the half that shows only a part of a face, unless both do", () => {
    const choices = { ...over(three({ size: "Story 9:16" }), "photo-0"), crops: { "photo-0": { zoom: 1.5, x: 0.5, y: 0.5 } } };
    const face = (x: number, width: number) => ({ x, y: 0.3, width, height: 0.2 });
    const chosen = (...faces: FaceBox[]) => halfWithCutFace(edgesOf(choices).right!, choices, { photoOf: (id) => photos.get(id), facesOf: () => faces });
    const [, , wide, tall] = placed(choicesOfPage(choices, 0)).get("photo-0")!;
    const photo = photos.get("photo-0")!;
    const shown = (Math.min(photo.width, (photo.height * wide) / tall) / photo.width) / 1.5; // As part of the photo's width.
    const [left, right] = [0.5 - shown / 2, 0.5 + shown / 2];
    const width = shown / 5;
    expect(chosen(face(0.5 - width / 2, width))).toBeUndefined(); // Both have a half of it.
    expect(chosen(face(left - width / 2, width))).toBe("first");
    expect(chosen(face(right - width / 2, width))).toBe("next");
    expect(chosen(face(left - width / 2, width), face(right - width / 2, width))).toBeUndefined();
    expect(chosen(face(left + width / 2, width))).toBeUndefined();
    expect(chosen()).toBeUndefined();
  });

  it("brings its caption to both pages, which agree on where it stands", () => {
    const caption = { words: "Lake" };
    const choices = over({ ...three(), captions: { "photo-0": caption } }, "photo-0");
    expect([0, 1, 2].map((i) => captionOnPage(choicesOfPage(choices, i), "photo-0"))).toEqual([caption, caption, undefined]);
    expect(captionsIn(choicesOfPage(choices, 1), ["photo-4", "photo-0"]).captions).toEqual([undefined, "Lake"]);
  });
});
