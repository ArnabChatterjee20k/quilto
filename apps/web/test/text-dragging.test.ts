import type { CollageText } from "@quilto/engine";
import { describe, expect, it } from "vitest";
import { isCutOff, movedText, placeOnCanvas, resizedText, SMALLEST_TEXT, turnedText, resizedSticker } from "../src/text-dragging.ts";
import { stickerFrame } from "../src/sticker-drawing.ts";

const canvas = { width: 1000, height: 500 };
const text: CollageText = {
  id: "a", words: "Hi", x: 0.4, y: 0.6, width: 0.3, size: 0.1, angle: 0, font: "oswald", color: [0, 0, 0, 1], align: "left", backing: { kind: "none" },
};
const frameAt = (angle: number) => ({ x: 400, y: 300, width: 300, height: 100, angle });

describe("dragging a text", () => {
  it("moves it by canvas pixels, and to the middle when it is near", () => {
    expect(movedText(text, frameAt(0), canvas, 50, -100, 0)).toEqual({ place: { x: 0.45, y: 0.4 }, guides: [] });
    const { place, guides } = movedText(text, frameAt(0), canvas, 94, -45, 7);
    expect(place).toEqual({ x: 0.5, y: 0.5 });
    expect(guides.map(({ axis, at }) => [axis, at])).toEqual([["x", 500], ["y", 250]]);
  });

  it("catches at every edge, also when it is turned, but can be pulled over it", () => {
    for (const angle of [0, 90, 30]) {
      const frame = frameAt(angle);
      const turn = (angle * Math.PI) / 180;
      const [halfWide, halfHigh] = [(300 * Math.cos(turn) + 100 * Math.sin(turn)) / 2, (300 * Math.sin(turn) + 100 * Math.cos(turn)) / 2];
      for (const [toX, toY, dx, dy, axis] of [[halfWide, 300, -1, 0, "x"], [1000 - halfWide, 300, 1, 0, "x"], [400, halfHigh, 0, -1, "y"], [400, 500 - halfHigh, 0, 1, "y"]] as const) {
        const at = (by: number) => {
          const { place, guides } = movedText(text, frame, canvas, toX - 400 + dx * by, toY - 300 + dy * by, 7);
          return { x: place.x! * 1000, y: place.y! * 500, guides: guides.filter((guide) => guide.axis === axis).length };
        };
        const startsOver = Math.max(halfHigh - 300, 300 + halfHigh - 500) > 0 && axis === "y";
        for (const by of startsOver ? [-6, 6] : [-6, 0, 20, 27]) {
          expect(at(by).x).toBeCloseTo(toX, 6);
          expect(at(by).y).toBeCloseTo(toY, 6);
          expect(at(by).guides).toBe(1);
        }
        expect(at(40)).toMatchObject({ guides: 0 });
        expect(at(40)[axis]).toBeCloseTo((axis === "x" ? toX : toY) + 40 * (dx + dy), 6);
      }
    }
  });

  it("lets go sooner of a text that was already over the edge", () => {
    const xAfter = (dx: number) => movedText({ ...text, x: 0.1 }, { ...frameAt(0), x: 100 }, canvas, dx, 0, 7).place.x! * 1000;
    expect(xAfter(45)).toBeCloseTo(150, 6);
    expect(xAfter(35)).toBeCloseTo(135, 6); // From inside, it would be held here.
  });

  it("doesn't catch a text that is longer than the canvas", () => {
    const { place, guides } = movedText(text, { ...frameAt(0), width: 1100 }, canvas, 153, 0, 7); // Its left side is at 3.
    expect(place.x).toBeCloseTo(0.553, 9);
    expect(guides).toEqual([]);
  });

  it("is cut off only when something of it is outside", () => {
    expect(isCutOff(frameAt(0), canvas)).toBe(false);
    expect(isCutOff({ ...frameAt(0), y: 450 }, canvas)).toBe(false); // Exactly at the edge.
    for (const over of [{ y: 455 }, { y: 45 }, { x: 145 }, { x: 855 }]) expect(isCutOff({ ...frameAt(0), ...over }, canvas)).toBe(true);
    expect(isCutOff({ ...frameAt(90), y: 345 }, canvas)).toBe(false);
    expect(isCutOff({ ...frameAt(90), y: 355 }, canvas)).toBe(true);
  });

  it("keeps the opposite corner in place at every angle and size", () => {
    for (const angle of [0, 30, 90, -135])
      for (const [handle, sideX, sideY] of [["nw", -1, -1], ["ne", 1, -1], ["se", 1, 1], ["sw", -1, 1]] as const)
        for (const by of [-1000, -40, 25, 3000]) {
          const turn = (angle * Math.PI) / 180;
          const cornerOf = (x: number, y: number, scale: number) => {
            const [right, down] = [(-sideX * 300 * scale) / 2, (-sideY * 100 * scale) / 2];
            return [x + right * Math.cos(turn) - down * Math.sin(turn), y + right * Math.sin(turn) + down * Math.cos(turn)];
          };
          const place = resizedText(text, frameAt(angle), canvas, handle, sideX * by, sideY * by, 0.1);
          const scale = place.size! / text.size;
          expect(scale).toBeGreaterThanOrEqual(SMALLEST_TEXT / text.size);
          expect(place.size).toBeLessThanOrEqual(0.5);
          expect(place.width! / text.width).toBeCloseTo(scale, 9); // So no line breaks elsewhere.
          const [x, y] = cornerOf(place.x! * canvas.width, place.y! * canvas.height, scale);
          const [beforeX, beforeY] = cornerOf(400, 300, 1);
          expect(x).toBeCloseTo(beforeX!, 6);
          expect(y).toBeCloseTo(beforeY!, 6);
        }
  });

  it("makes the frame wider from a side, never narrower than its longest word", () => {
    expect(resizedText(text, frameAt(0), canvas, "e", 100, 40, 0.1)).toEqual({ x: 0.45, y: 0.6, width: 0.4 });
    const narrowest = resizedText(text, frameAt(0), canvas, "w", 900, 0, 0.12);
    expect(narrowest.width).toBeCloseTo(0.12);
    expect(narrowest.x! + narrowest.width! / 2).toBeCloseTo(0.55); // The right side stays.
  });

  it("jumps to straight and halfway angles", () => {
    expect(turnedText(text, 3)).toEqual({ angle: 0 });
    expect(turnedText(text, 48)).toEqual({ angle: 45 });
    expect(turnedText(text, 60)).toEqual({ angle: 60 });
    expect(turnedText({ ...text, angle: 170 }, 8)).toEqual({ angle: 180 });
  });
});

describe("a text that grew", () => {
  const margin = 15; // Canvas pixels, for this canvas.
  const at = (x: number, y: number, width: number, height: number, angle = 0) => ({ x, y, width, height, angle });
  const placed = (before: ReturnType<typeof at>, after: ReturnType<typeof at>, canvasBefore = canvas, now = canvas) => {
    const { x, y } = placeOnCanvas(before, canvasBefore, after, now);
    return [x * now.width, y * now.height].map((length) => Math.round(length * 1000) / 1000);
  };

  it("moves only as far as it has to, at every edge", () => {
    expect(placed(at(500, 60, 200, 60), at(500, 60, 200, 160))).toEqual([500, 80 + margin]);
    expect(placed(at(500, 450, 200, 60), at(500, 450, 200, 160))).toEqual([500, 500 - 80 - margin]);
    expect(placed(at(120, 250, 200, 60), at(120, 250, 400, 60))).toEqual([200 + margin, 250]);
    expect(placed(at(900, 250, 100, 60), at(900, 250, 400, 60))).toEqual([1000 - 200 - margin, 250]);
    expect(placed(at(500, 250, 200, 60), at(500, 250, 400, 160))).toEqual([500, 250]);
  });

  it("counts with its turned box", () => {
    expect(placed(at(500, 120, 200, 60, 90), at(500, 120, 400, 60, 90))).toEqual([500, 200 + margin]);
    const [x, y] = placed(at(40, 250, 100, 40, 30), at(40, 250, 300, 100, 30));
    expect(x).toBeCloseTo(150 * Math.cos(Math.PI / 6) + 50 * Math.sin(Math.PI / 6) + margin, 2);
    expect(y).toBe(250);
  });

  it("goes to the middle in a direction it doesn't fit in", () => {
    expect(placed(at(300, 60, 200, 60), at(300, 60, 200, 700))).toEqual([300, 250]);
    expect(placed(at(300, 60, 200, 60), at(300, 60, 1200, 60))).toEqual([500, 60]);
  });

  it("stays over the edge where someone put it until it grows, also on a canvas that leaves it as much room", () => {
    expect(placed(at(0, 10, 200, 60), at(0, 10, 200, 60))).toEqual([0, 10]);
    expect(placed(at(0, 10, 200, 60), at(0, 10, 150, 60))).toEqual([0, 10]);
    expect(placed(at(0, 10, 200, 60), at(0, 40, 200, 60), canvas, { width: 1000, height: 2000 })).toEqual([0, 40]);
    expect(placed(at(500, 40, 200, 60), at(500, 20, 200, 60), canvas, { width: 1000, height: 250 })).toEqual([500, 30 + margin]);
  });
});

describe("resizedSticker", () => {
  const sticker = { id: "a", drawing: "banner", x: 0.5, y: 0.5, size: 0.2, angle: 0, color: [1, 0, 0, 1] } as const;
  const canvas = { width: 1000, height: 500 };
  it("keeps the shape and the opposite corner, also when it is turned", () => {
    for (const angle of [0, 30, -170]) {
      const turned = { ...sticker, angle };
      const frame = stickerFrame(turned, canvas);
      const turn = (angle * Math.PI) / 180;
      const [dx, dy] = [(Math.cos(turn) * frame.width - Math.sin(turn) * frame.height) / 2, (Math.sin(turn) * frame.width + Math.cos(turn) * frame.height) / 2];
      const larger = { ...turned, ...resizedSticker(turned, frame, canvas, "se", dx, dy) };
      expect(larger.size).toBeCloseTo(0.3);
      expect(larger.x * 1000).toBeCloseTo(500 + dx / 2);
      expect(larger.y * 500).toBeCloseTo(250 + dy / 2);
    }
  });
  it("stays within the limits", () => {
    const frame = stickerFrame(sticker, canvas);
    expect(resizedSticker(sticker, frame, canvas, "se", -9999, -9999).size).toBe(0.02);
    expect(resizedSticker(sticker, frame, canvas, "nw", -99999, -99999).size).toBe(1.5);
  });
});
