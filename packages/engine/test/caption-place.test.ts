import { describe, expect, it } from "vitest";
import { frameKinds, captionLimits, captionPlace, captionPlaceOnPhoto, captionPlacesOnPhoto, isInOutline, photoArea, usableCaption } from "@quilto/engine";
import type { CanvasSize, CaptionPlace, Outline, PhotoFrame } from "@quilto/engine";

const canvas: CanvasSize = { width: 2400, height: 1600 };
const paper: PhotoFrame = { kind: "paper", width: 34 };
const outlines: readonly Outline[] = ["rectangle", "circle", "hexagon"];
const ROUND = 1e9;

/** The corners of a caption's box from the middle of the tile, before the tile is turned. */
function cornersIn([x, y, width, height]: readonly number[], angle: number, place: CaptionPlace): [number, number][] {
  const radians = (-angle * Math.PI) / 180;
  const [dx, dy] = [place.x - (x! + width! / 2), place.y - (y! + height! / 2)];
  const [across, down] = [dx * Math.cos(radians) - dy * Math.sin(radians), dx * Math.sin(radians) + dy * Math.cos(radians)];
  return [-1, 1].flatMap((side) => [-1, 1].map((end): [number, number] => [across + (side * place.width) / 2, down + (end * place.height) / 2]));
}

describe("captionPlacesOnPhoto", () => {
  it("go from the lowest place on the photo up to the upper edge, all inside it, as wide as the lowest and never on paper", () => {
    for (const outline of outlines)
      for (const [width, height] of [[600, 400], [400, 600], [60, 900], [1600, 90]] as const)
        for (const frame of [undefined, paper])
          for (const angle of [0, 7, 180]) {
            const label = JSON.stringify([outline, width, height, frame?.kind, angle]);
            const tile = [300, 200, width, height];
            const radius = outline === "circle" ? ROUND : 0;
            const places = captionPlacesOnPhoto(tile, angle, radius, frame, outline, canvas);
            const area = photoArea(width, height, radius, frame, outline);
            const [left, top] = [area.x - width / 2, area.y - height / 2];
            let before = Infinity;
            for (const place of places) {
              expect(place.isOnPaper, label).toBe(false);
              expect(place.width, label).toBeGreaterThanOrEqual(places[0]!.width - 1e-6);
              const corners = cornersIn(tile, angle, place);
              for (const [x, y] of corners) {
                expect(x, label).toBeGreaterThanOrEqual(left - 1e-6);
                expect(x, label).toBeLessThanOrEqual(left + area.width + 1e-6);
                expect(y, label).toBeGreaterThanOrEqual(top - 1e-6);
                expect(isInOutline(x - left - area.width / 2, y - top - area.height / 2, area.width, area.height, outline), label).toBe(true);
              }
              const lowerEdge = Math.max(...corners.map(([, y]) => y));
              expect(lowerEdge, label).toBeLessThan(before);
              before = lowerEdge;
            }
            if (!frame) expect(places[0], label).toEqual(captionPlace(tile, angle, radius, frame, outline, canvas));
            if (outline === "rectangle") expect(Math.min(...cornersIn(tile, angle, places.at(-1)!).map(([, y]) => y)), label).toBeLessThan(top + area.height * 0.2);
          }
  });

  it("are none for a tile without a size", () => {
    for (const tile of [[0, 0, 0, 100], [0, 0, 100, -1], [NaN, 0, 100, 100], [0, 0, Infinity, 100]])
      expect(captionPlacesOnPhoto(tile, 0, 0, undefined, "rectangle", canvas)).toEqual([]);
  });
});

describe("captionPlace", () => {
  it("is in the middle, just above the lower edge of the photo", () => {
    const place = captionPlace([100, 200, 600, 400], 0, 0, undefined, "rectangle", canvas)!;
    expect(place.x).toBeCloseTo(400);
    expect(place.isOnPaper).toBe(false);
    const below = 600 - (place.y + place.height / 2);
    expect(below).toBeGreaterThan(5);
    expect(below).toBeLessThan(40);
    expect(place.width).toBeGreaterThan(500);
  });

  it("stays inside every shape of tile, however round, narrow or turned, and leaves room for words", () => {
    for (const outline of outlines)
      for (const [width, height] of [[600, 400], [400, 600], [500, 500], [1600, 90], [60, 900], [40, 30]] as const)
        for (const radius of outline === "circle" ? [ROUND] : outline === "hexagon" ? [0] : [0, 30, 190, ROUND])
          for (const frame of [undefined, paper, { kind: "print", width: 29 }, { kind: "border", width: 14, color: [1, 1, 1, 1] }] as const)
            for (const angle of [0, 7, -90, 180]) {
              const label = JSON.stringify([outline, width, height, radius, frame?.kind, angle]);
              const tile = [300, 200, width, height];
              const place = captionPlace(tile, angle, radius, frame, outline, canvas)!;
              const roundness = Math.min(radius, width / 2, height / 2);
              for (const [x, y] of cornersIn(tile, angle, place)) {
                expect(isInOutline(x, y, width, height, outline), label).toBe(true);
                const [beyondX, beyondY] = [Math.abs(x) - width / 2 + roundness, Math.abs(y) - height / 2 + roundness];
                if (beyondX > 0 && beyondY > 0) expect(Math.hypot(beyondX, beyondY), label).toBeLessThanOrEqual(roundness + 1e-6);
              }
              expect(place.width, label).toBeGreaterThan(width * 0.45);
              expect(place.size, label).toBeGreaterThan(0);
            }
  });

  it("is as low in a circle or hexagon as the shape is still wide", () => {
    for (const [outline, radius] of [["circle", ROUND], ["hexagon", 0]] as const) {
      const { y, width } = captionPlace([0, 0, 500, 500], 0, radius, undefined, outline, canvas)!;
      expect(y, outline).toBeGreaterThan(375);
      expect(width, outline).toBeGreaterThan(300);
    }
  });

  it("turns with the photo around the middle of the tile", () => {
    const tile = [300, 200, 600, 400];
    const straight = captionPlace(tile, 0, 0, paper, "rectangle", canvas)!;
    const upsideDown = captionPlace(tile, 180, 0, paper, "rectangle", canvas)!;
    expect(upsideDown.y).toBeCloseTo(800 - straight.y);
    const onItsSide = captionPlace(tile, 90, 0, paper, "rectangle", canvas)!;
    expect(onItsSide.x).toBeCloseTo(600 - (straight.y - 400));
    expect(onItsSide.y).toBeCloseTo(400);
    expect({ ...onItsSide, x: 0, y: 0 }).toEqual({ ...straight, x: 0, y: 0 });
  });

  it("is in the wide lower border of paper, below the photo", () => {
    for (const [width, height] of [[600, 400], [400, 600], [1500, 1200], [90, 70]] as const) {
      const place = captionPlace([0, 0, width, height], 0, 0, paper, "rectangle", canvas)!;
      const photo = photoArea(width, height, 0, paper, "rectangle");
      expect(place.isOnPaper).toBe(true);
      expect(place.y - place.height / 2).toBeGreaterThanOrEqual(photo.y + photo.height);
      expect(place.y + place.height / 2).toBeLessThanOrEqual(height);
    }
  });

  it("is on the photo when the border is too thin for letters, too round, or has no wide part", () => {
    const isOnPaper = (frame: PhotoFrame, outline: Outline, radius = 0) => captionPlace([0, 0, 600, 600], 0, radius, frame, outline, canvas)!.isOnPaper;
    expect(isOnPaper({ kind: "paper", width: 4 }, "rectangle")).toBe(false);
    expect(isOnPaper({ kind: "print", width: 1000 }, "rectangle")).toBe(false);
    expect(isOnPaper(paper, "rectangle", 30)).toBe(true);
    expect(isOnPaper(paper, "rectangle", 290)).toBe(false);
    expect(isOnPaper(paper, "circle", ROUND)).toBe(false);
    expect(isOnPaper(paper, "hexagon")).toBe(false);
  });

  it("has letters that follow the photo's short side, up to a size that suits the canvas", () => {
    const size = (width: number, height: number, on = canvas) => captionPlace([0, 0, width, height], 0, 0, undefined, "rectangle", on)!.size;
    expect(size(200, 300)).toBeCloseTo(size(100, 150) * 2);
    expect(size(200, 900)).toBeCloseTo(size(200, 300));
    expect(size(2000, 1500)).toBe(size(2400, 1600));
    // The same collage in more pixels looks the same.
    expect(size(4000, 3000, { width: 4800, height: 3200 })).toBeCloseTo(size(2000, 1500) * 2);
  });

  it("is no smaller in the later frames than without one, and as before in the first ones", () => {
    const sizeIn = (frame?: PhotoFrame) => captionPlaceOnPhoto(0, [0, 0, 400, 240], 0, 0, frame, "rectangle", canvas)!.size;
    for (const kind of frameKinds) {
      const frame = { kind, width: 20, color: [0, 0, 0, 1] } as PhotoFrame;
      const { width, height } = photoArea(400, 240, 0, frame, "rectangle");
      expect(sizeIn(frame), kind).toBeCloseTo(["border", "print", "paper"].includes(kind) ? Math.min(width, height) * 0.08 : sizeIn(), 6);
    }
  });

  it("has no place on a tile without a size", () => {
    for (const tile of [[0, 0, 0, 100], [0, 0, 100, -1], [0, 0, NaN, 100], [Infinity, 0, 100, 100]])
      expect(captionPlace(tile, 0, 0, undefined, "rectangle", canvas), String(tile)).toBeUndefined();
    expect(captionPlace([0, 0, 100, 100], NaN, NaN, undefined, "rectangle", canvas)).toEqual(captionPlace([0, 0, 100, 100], 0, 0, undefined, "rectangle", canvas));
  });
});

it("finds each place on a photo again by its part of the way up", () => {
  for (const outline of outlines) for (const [width, height] of [[600, 400], [200, 700], [90, 90], [4, 900]] as const) {
    const where = [[10, 20, width, height], 15, outline === "circle" ? ROUND : 8, paper, outline, canvas] as const;
    const places = captionPlacesOnPhoto(...where);
    for (const [i, place] of places.entries()) expect(captionPlaceOnPhoto(i / Math.max(1, places.length - 1), ...where)!.y).toBeCloseTo(place.y);
  }
  expect(captionPlaceOnPhoto(0.5, [0, 0, 0, 100], 0, 0, undefined, "rectangle", canvas)).toBeUndefined();
});

describe("usableCaption", () => {
  it("makes one line without spaces around it", () => {
    expect(usableCaption("  Grandma\r\n and\tMia \n")).toBe("Grandma and Mia");
    expect(usableCaption("שלום 🎉")).toBe("שלום 🎉");
    expect(usableCaption(" \n\t\u0007 ")).toBe("");
    for (const nothing of ["\u200b", "\u2060 \u200d", "\u00ad\ufeff", "\u200e\u3164"]) expect(usableCaption(nothing), JSON.stringify(nothing)).toBe("");
    expect(usableCaption("👩‍👩‍👧 می‌خواهم")).toBe("👩‍👩‍👧 می‌خواهم");
  });

  it("cuts a long one between characters", () => {
    expect(usableCaption("a".repeat(200))).toHaveLength(captionLimits.length);
    const family = "👨‍👩‍👧";
    const cut = usableCaption(family.repeat(40));
    expect(cut.length).toBeLessThanOrEqual(captionLimits.length);
    expect(cut).toBe(family.repeat(cut.length / family.length));
    expect(usableCaption(`${"a".repeat(captionLimits.length - 1)} b`)).toBe("a".repeat(captionLimits.length - 1));
  });
});
