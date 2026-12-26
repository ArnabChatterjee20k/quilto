import { describe, expect, it } from "vitest";
import { collagePresets, frameKinds as kinds, lookOf, parsePhotoStyle, photoArea } from "@quilto/engine";
import type { Background, PhotoFrame, PhotoStyle } from "@quilto/engine";
import { colorOf, solid } from "../src/background-choices.ts";
import { canvasSizes, collageFrom, startingChoices } from "../src/collage-choices.ts";
import { hidesShadows, isLostOn, shadowChoiceOf, shadows, styleInWords, widestUsefulFrame, withFrame, withShadow } from "../src/photo-style-choices.ts";

const [light, dark] = [solid("#ffffff"), solid("#141416")];

describe("shadows and frames", () => {
  it("are what was chosen, and changing one leaves the other alone", () => {
    const framed = withFrame(withShadow({}, "strong"), "border", light);
    expect(framed.shadow).toBe(shadows.strong);
    expect(withShadow(framed, "soft")).toEqual({ shadow: shadows.soft, frame: framed.frame });
    expect(withShadow(framed, "none")).toEqual({ frame: framed.frame });
    expect(withFrame(framed, "none", light)).toEqual({ shadow: shadows.strong });
    expect(withFrame(withShadow({}, "none"), "none", light)).toEqual({});
    for (const choice of ["none", "soft", "strong"] as const) expect(shadowChoiceOf(withShadow({}, choice))).toBe(choice);
  });

  it("show at once on a light and on a dark background", () => {
    const colorOn = (background: Background) => {
      const { frame } = withFrame({}, "border", background);
      return frame?.kind === "border" ? frame.color[0] : undefined;
    };
    expect(colorOn(light)).toBeLessThan(0.2);
    expect(colorOn(dark)).toBe(1);
    for (const kind of ["print", "paper", "stamp", "tape", "magnet", "torn"] as const) {
      expect(withFrame({}, kind, light).shadow).toBe(shadows.soft);
      expect(withFrame({}, kind, dark).shadow).toBeUndefined();
      expect(withFrame({ shadow: shadows.strong }, kind, light).shadow).toBe(shadows.strong);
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
    // Magnets have several colors until one is chosen for all.
    expect(withFrame({}, "magnet", wood).frame).toEqual({ kind: "magnet", width: expect.any(Number) });
    expect(withFrame({}, "magnet", wood, { kind: "magnet", width: 3, color: red }).frame).toEqual({ kind: "magnet", width: 3, color: red });
    for (const kind of ["double", "framed", "film"] as const) expect(withFrame({}, kind, light).shadow).toBeUndefined();
    for (const kind of kinds) for (const background of [light, wood, dark])
      expect(isLostOn(background, withFrame({}, kind, background)), kind).toBe(kind === "film" && background === dark);
  });

  it("know which frames can hardly be seen", () => {
    const border = (hex: string): PhotoStyle => ({ frame: { kind: "border", width: 5, color: colorOf(hex) } });
    expect(isLostOn(light, border("#ffffff"))).toBe(true);
    expect(isLostOn(light, border("#fbf9f2"))).toBe(true);
    expect(isLostOn(light, border("#e8b4a0"))).toBe(false);
    expect(isLostOn(light, { ...border("#ffffff"), shadow: shadows.soft })).toBe(false);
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
    for (const kind of kinds) for (const shadow of ["none", "soft", "strong"] as const) {
      const photoStyle = withFrame(withShadow({}, shadow), kind, dark);
      expect(parsePhotoStyle(JSON.parse(JSON.stringify(photoStyle)))).toEqual({ ok: true, photoStyle });
    }
  });

  it("look the same at every size", () => {
    const photoStyle = withFrame({}, "print", light);
    for (const [size, { width }] of Object.entries(canvasSizes)) {
      const { shadow, frame } = collageFrom({ ...startingChoices, size, photoStyle }, 4).photoStyle!;
      expect(frame!.width / width).toBeCloseTo(photoStyle.frame!.width / 1000);
      expect(shadow!.softness / width).toBeCloseTo(shadows.soft.softness / 1000);
      expect(shadow!.distance / width).toBeCloseTo(shadows.soft.distance / 1000);
      expect(shadow!.strength).toBe(shadows.soft.strength);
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

it("says the style in one short line", () => {
  const print = withFrame({}, "print", light);
  const lines: [number | string, PhotoStyle, string][] = [
    [0, {}, "Round corners 0"], [22, {}, "Round corners 22"], [22, withShadow({}, "soft"), "Round 22 · soft shadow"],
    [0, withShadow({}, "strong"), "Strong shadow"], [0, print, "Shadow · print"], [80, print, "Round 80 · shadow · print"], [0, withShadow(print, "none"), "Print"],
    ["Circles", {}, "Circles"], ["Circles", print, "Circles · shadow · print"],
  ];
  for (const [corners, photoStyle, line] of lines) expect(styleInWords(corners, photoStyle)).toBe(line);
});
