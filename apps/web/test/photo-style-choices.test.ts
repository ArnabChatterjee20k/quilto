import { describe, expect, it } from "vitest";
import { collagePresets, frameKinds as kinds, lookOf, parsePhotoStyle, photoArea } from "@quilto/engine";
import type { Background, PhotoFrame, PhotoStyle } from "@quilto/engine";
import { colorOf, solid } from "../src/background-choices.ts";
import { canvasSizes, collageFrom, startingChoices } from "../src/collage-choices.ts";
import { hidesShadows, isLostOn, shadowStrength, widened, widestUsefulFrame, withFrame, withoutFrame, withStrength } from "../src/photo-style-choices.ts";

// What Soft and Strong were before the shadow had a slider.
const soft = { strength: 0.35, softness: 26, distance: 7 }, strong = { strength: 0.6, softness: 34, distance: 12 };
const [light, dark] = [solid("#ffffff"), solid("#141416")];

describe("shadows and frames", () => {
  it("are what was chosen, and changing one leaves the other alone", () => {
    expect(withStrength({}, 0.35).shadow).toEqual(soft);
    expect(withStrength({}, 0.6).shadow).toEqual(strong);
    const framed = withFrame(withStrength({}, 0.6), "border", light);
    expect(withStrength(framed, 0.35)).toEqual({ shadow: soft, frame: framed.frame });
    expect(withStrength(framed, 0)).toEqual({ frame: framed.frame });
    expect(withFrame(framed, "none", light)).toEqual({ shadow: strong });
    expect(withFrame({}, "none", light)).toEqual({});
    for (let percent = 0; percent <= 100; percent++) {
      const style = withStrength({}, percent / 100);
      expect(shadowStrength(style)).toBe(percent);
      expect(parsePhotoStyle(style).ok).toBe(true);
    }
  });

  it("of a preset keeps its softness and distance when it gets stronger", () => {
    const own = { strength: 0.3, softness: 60, distance: 0 };
    expect(withStrength({ shadow: own }, 0.8)).toEqual({ shadow: { ...own, strength: 0.8 } });
    expect(withStrength({ shadow: soft }, 0.6)).toEqual({ shadow: strong });
  });

  it("go with the frame that brought them, and a chosen one stays", () => {
    expect(withoutFrame(withFrame({}, "print", light))).toEqual({});
    expect(withoutFrame(withFrame({ shadow: strong }, "print", light))).toEqual({ shadow: strong });
    expect(withoutFrame(withStrength(withFrame({}, "print", light), 0.5)).shadow?.strength).toBe(0.5);
  });

  it("show at once on a light and on a dark background", () => {
    const colorOn = (background: Background) => {
      const { frame } = withFrame({}, "border", background);
      return frame?.kind === "border" ? frame.color[0] : undefined;
    };
    expect(colorOn(light)).toBeLessThan(0.2);
    expect(colorOn(dark)).toBe(1);
    for (const kind of ["print", "paper", "stamp", "tape", "torn"] as const) {
      expect(withFrame({}, kind, light).shadow).toEqual(soft);
      expect(withFrame({}, kind, dark).shadow).toBeUndefined();
      expect(withFrame({ shadow: strong }, kind, light).shadow).toEqual(strong);
    }
    expect([hidesShadows(light), hidesShadows(dark), hidesShadows(solid("#e8b4a0"))]).toEqual([false, true, false]);
    for (const preset of collagePresets) expect(typeof hidesShadows(lookOf(preset, { ids: ["a"], colors: [] }).background)).toBe("boolean");
  });

  it("give a new frame a color that shows, and let tape keep its own", () => {
    const colorOn = (kind: "double" | "framed" | "tape", background: Background, earlier?: PhotoFrame) => {
      const { frame } = withFrame({}, kind, background, earlier);
      return frame && "color" in frame ? frame.color : undefined;
    };
    const wood = solid("#8a6242"), red = colorOf("#ff0000");
    expect([colorOn("double", light), colorOn("double", dark)]).toEqual([colorOf("#1b1b1c"), colorOf("#ffffff")]);
    expect([colorOn("framed", light), colorOn("framed", wood), colorOn("framed", dark)]).toEqual([colorOf("#1b1b1c"), colorOf("#1b1b1c"), colorOf("#d6b271")]);
    for (const background of [light, wood, dark]) expect(colorOn("tape", background, { kind: "tape", width: 3, color: red })).toEqual(red);
    for (const kind of ["double", "framed", "film"] as const) expect(withFrame({}, kind, light).shadow).toBeUndefined();
    for (const kind of kinds) for (const background of [light, wood, dark])
      expect(isLostOn(background, withFrame({}, kind, background)), kind).toBe(kind === "film" && background === dark);
  });

  it("know which frames can hardly be seen", () => {
    const border = (hex: string): PhotoStyle => ({ frame: { kind: "border", width: 5, color: colorOf(hex) } });
    expect(isLostOn(light, border("#ffffff"))).toBe(true);
    expect(isLostOn(light, border("#fbf9f2"))).toBe(true);
    expect(isLostOn(light, border("#e8b4a0"))).toBe(false);
    expect(isLostOn(light, { ...border("#ffffff"), shadow: soft })).toBe(false);
    expect(isLostOn(light, {})).toBe(false);
    expect(isLostOn(light, { frame: { kind: "paper", width: 8 } })).toBe(true);
    expect(isLostOn(dark, border("#1b1b1c"))).toBe(true);
    expect(isLostOn(dark, border("#ffffff"))).toBe(false);
    expect(isLostOn({ kind: "transparent" }, border("#ffffff"))).toBe(true);
  });

  it("bring back the width and color a kind had before", () => {
    const earlier = { kind: "border", width: 3, color: [1, 0, 0, 1] } as const;
    expect(withFrame({}, "border", light, earlier).frame).toEqual(earlier);
    // But not a color that is as light or dark as the background now.
    const onDark = { ...earlier, color: [0.1, 0.1, 0.1, 1] } as const;
    expect(withFrame({}, "border", dark, onDark).frame).toEqual({ ...earlier, color: [1, 1, 1, 1] });
    expect(withFrame({}, "border", light, onDark).frame).toEqual(onDark);
    expect(withFrame({}, "print", light, earlier).frame).toEqual(withFrame({}, "print", light).frame);
  });

  it("can be saved and read again", () => {
    for (const kind of kinds) for (const strength of [0, 0.35, 0.6]) {
      const photoStyle = withFrame(withStrength({}, strength), kind, dark);
      expect(parsePhotoStyle(JSON.parse(JSON.stringify(photoStyle)))).toEqual({ ok: true, photoStyle });
    }
  });

  it("look the same at every size", () => {
    const photoStyle = withFrame({}, "print", light);
    for (const [size, { width }] of Object.entries(canvasSizes)) {
      const { shadow, frame } = collageFrom({ ...startingChoices, size, photoStyle }, 4).photoStyle!;
      expect(frame!.width / width).toBeCloseTo(photoStyle.frame!.width / 1000);
      expect(shadow!.softness / width).toBeCloseTo(soft.softness / 1000);
      expect(shadow!.distance / width).toBeCloseTo(soft.distance / 1000);
      expect(shadow!.strength).toBe(soft.strength);
    }
  });
});

it("the width slider ends where a wider frame changes nothing", () => {
  const placements = Float32Array.of(0, 0, 300, 200, 300, 0, 90, 400);
  for (const kind of kinds) {
    const most = widestUsefulFrame(kind, placements, 1000);
    const areaWith = (width: number) => photoArea(300, 200, 0, { kind, width, color: [0, 0, 0, 1] }, "rectangle");
    expect(areaWith(most)).toEqual(areaWith(1000));
    expect(areaWith(most - 1)).not.toEqual(areaWith(1000));
    expect(widestUsefulFrame(kind, new Float32Array(), 1000)).toBe(1);
  }
});

it("widens the edge along a shape together with the frame, and gets back to the same", () => {
  const color = [1, 0, 0, 1] as const;
  const edgeAt = (edge: number, from: number, ...widths: number[]) => {
    const frame = widths.reduce(widened, { kind: "border", width: from, edge, color } as PhotoFrame);
    return frame.kind === "border" ? frame.edge : undefined;
  };
  expect(edgeAt(12, 2, 0.5)).toBe(3);
  expect(edgeAt(12, 2, 40)).toBe(240);
  expect(edgeAt(900, 1, 40)).toBe(1000);
  expect(edgeAt(10, 3, 2, 3.5, 7, 0.5, 3)).toBe(10);
  expect(widened({ kind: "border", width: 2, color }, 9)).toEqual({ kind: "border", width: 9, color });
});
