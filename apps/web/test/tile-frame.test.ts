import { describe, expect, it } from "vitest";
import { cursorFor, handleAt } from "../src/tile-frame.ts";

const area = { clientWidth: 1000, clientHeight: 800 } as Element;
const box = { x: 400, y: 300, width: 200, height: 100, angle: 0 };

describe("handleAt", () => {
  it("finds every handle, and nothing in the middle or far away", () => {
    for (const [x, y, handle] of [
      [400, 300, "nw"], [500, 300, "n"], [600, 300, "ne"], [600, 350, "e"], [600, 400, "se"], [500, 400, "s"], [400, 400, "sw"], [400, 350, "w"],
      [500, 270, "turn"], [610, 410, "se"], [500, 350, undefined], [620, 350, undefined], [450, 300, undefined],
    ] as const) expect(handleAt(box, { x, y }, 14, area), `${x}, ${y}`).toBe(handle);
  });

  it("turns with the photo", () => {
    const turned = { ...box, angle: 90 };
    expect(handleAt(turned, { x: 580, y: 350 }, 14, area)).toBe("turn");
    expect(handleAt(turned, { x: 550, y: 250 }, 14, area)).toBe("nw");
    expect(handleAt(turned, { x: 500, y: 450 }, 14, area)).toBe("e");
  });

  it("leaves the middle of a tiny photo to move it, also for a finger", () => {
    const tiny = { x: 500, y: 400, width: 24, height: 20, angle: 0 };
    expect(handleAt(tiny, { x: 512, y: 410 }, 22, area)).toBeUndefined();
    expect(handleAt(tiny, { x: 507, y: 407 }, 22, area)).toBeUndefined();
    expect(handleAt(tiny, { x: 490, y: 390 }, 22, area)).toBe("nw");
    expect(handleAt(tiny, { x: 512, y: 380 }, 22, area)).toBe("turn"); // Nearer than the corners.
    expect(handleAt(tiny, { x: 535, y: 410 }, 22, area)).toBeUndefined();
  });

  it("turns from below when there is no room above", () => {
    const atTop = { ...box, y: 10 };
    expect(handleAt(atTop, { x: 500, y: 140 }, 14, area)).toBe("turn");
    expect(handleAt(box, { x: 500, y: 430 }, 14, area)).toBeUndefined();
    expect(handleAt({ ...box, y: -20, height: 810 }, { x: 500, y: -50 }, 14, area)).toBe("turn");
  });
});

describe("cursorFor", () => {
  it("points the way the handle goes", () => {
    expect([cursorFor("n", 0), cursorFor("ne", 0), cursorFor("e", 0), cursorFor("se", 0), cursorFor("w", 0)])
      .toEqual(["ns-resize", "nesw-resize", "ew-resize", "nwse-resize", "ew-resize"]);
    expect([cursorFor("n", 90), cursorFor("n", -45), cursorFor("se", 50)]).toEqual(["ew-resize", "nwse-resize", "ns-resize"]);
    expect(cursorFor("turn", 30)).toBe("grab");
  });
});
