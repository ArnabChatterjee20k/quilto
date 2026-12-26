import { describe, expect, it } from "vitest";
import { collagePresets, frameKinds as kinds, lookOf, parsePhotoStyle, photoArea } from "@quilto/engine";
import type { Background, PhotoFrame, PhotoStyle } from "@quilto/engine";
import { colorOf, solid } from "../src/background-choices.ts";
import { canvasSizes, collageFrom, startingChoices } from "../src/collage-choices.ts";
import { frameScaleFor, hidesShadows, isLostOn, shadowStrength, widestUsefulFrame, withFrame, withoutFrame, withStrength } from "../src/photo-style-choices.ts";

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
    for (const kind of ["print", "paper", "stamp", "tape", "magnet", "torn"] as const) {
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

describe("the Border slider", () => {
  const color = [0, 0, 0, 1] as const;
  const tiles = (...sizes: (readonly [number, number])[]) => Float32Array.from(sizes.flatMap(([width, height]) => [0, 0, width, height]));
  const edges = (placements: Float32Array, frame: PhotoFrame) => Array.from({ length: placements.length / 4 }, (_, i) => photoArea(placements[i * 4 + 2]!, placements[i * 4 + 3]!, 0, frame, "rectangle").x);
  const even = (count: number, width: number, height: number) => tiles(...Array.from({ length: count }, () => [width, height] as const));

  it("ends with a thick border for any number of photos, and every step on the way is as large", () => {
    for (const placements of [even(4, 440, 270), even(8, 290, 160), even(40, 130, 90), even(130, 75, 50), even(1000, 28, 20), even(9, 100, 100)]) {
      const scale = frameScaleFor("border", placements, 1000, "rectangle");
      const drawn = (number: number) => edges(placements, scale.withNumber({ kind: "border", width: 5, color }, number))[0]!;
      const short = Math.min(placements[2]!, placements[3]!);
      expect(scale.most).toBeGreaterThanOrEqual(24);
      expect(drawn(scale.most) / short).toBeGreaterThan(0.11);
      expect(drawn(scale.most) / short).toBeLessThan(0.1201);
      const step = drawn(scale.most) / (scale.most * 2);
      for (let number = 0.5; number <= scale.most; number += 0.5) {
        expect(drawn(number)).toBeCloseTo(step * number * 2, 4);
        expect(scale.numberOf(scale.withNumber({ kind: "border", width: 5, color }, number))).toBe(number);
      }
    }
  });

  it("goes on from the border of a preset without a jump around any photo, also when small ones have a thinner one", () => {
    for (const placements of [even(8, 290, 160), even(130, 75, 50), tiles([600, 500], [90, 60], [90, 60], [90, 60], [200, 40]), tiles([300, 200], [120, 80], [60, 40])])
      for (const width of [2, 5, 14, 40]) {
        const frame: PhotoFrame = { kind: "border", width, color };
        const scale = frameScaleFor("border", placements, 1000, "rectangle");
        const start = scale.numberOf(frame), before = edges(placements, frame);
        for (const number of [start - 0.5, start + 0.5]) if (number > 0 && number <= scale.most) edges(placements, scale.withNumber(frame, number)).forEach((edge, i) => {
          // In step with the number, which is rounded to a half.
          expect(edge / before[i]!, `${width}, photo ${i}, to ${number}`).toBeGreaterThan((number - 0.3) / (start + 0.3));
          expect(edge / before[i]!, `${width}, photo ${i}, to ${number}`).toBeLessThan((number + 0.3) / (start - 0.3));
        });
      }
  });

  it("marks a border only when the former limit would hold it back", () => {
    const scale = frameScaleFor("border", even(8, 290, 200), 1000, "rectangle");
    expect(scale.withNumber({ kind: "border", width: 5, color }, 10)).toEqual({ kind: "border", width: 10, color });
    expect(scale.withNumber({ kind: "border", width: 5, color }, 10.5)).toHaveProperty("most");
    expect(scale.withNumber({ kind: "border", width: 12, color, most: 0.5 }, 7)).toEqual({ kind: "border", width: 7, color });
  });

  it("shows for a border what is drawn, also without photos", () => {
    const wide = { kind: "border", width: 14, color } as const;
    expect(frameScaleFor("border", even(130, 75, 50), 1000, "rectangle").numberOf(wide)).toBe(10); // 2.5 of 6, on a slider to 24.
    expect(frameScaleFor("border", new Float32Array(), 1000, "rectangle").numberOf(wide)).toBe(14);
    expect(frameScaleFor("paper", even(130, 75, 50), 1000, "rectangle").numberOf({ kind: "paper", width: 14 })).toBe(2.5);
  });

  it("widens the edge along a shape in step with the border", () => {
    const placements = even(20, 110, 80), scale = frameScaleFor("border", placements, 1000, "rectangle");
    let frame: PhotoFrame = { kind: "border", width: 2, edge: 12, color };
    for (const number of [0.5, 9, 3.5, scale.most, 1, 5]) {
      frame = scale.withNumber(frame, number);
      if (frame.kind === "border") expect(frame.edge! / frame.width).toBeCloseTo(6, 6);
      expect(scale.numberOf(frame)).toBe(number);
    }
    expect(scale.withNumber({ kind: "border", width: 1, edge: 900, color }, 9)).toHaveProperty("edge", 1000);
    expect(scale.withNumber({ kind: "border", width: 2, color }, 9)).not.toHaveProperty("edge");
  });

  it("brings the edge along a shape back with the border that was there last", () => {
    const neon: PhotoFrame = { kind: "border", width: 2, edge: 12, color: [1, 0, 0, 1] };
    expect(withFrame({}, "border", solid("#0b0614"), neon).frame).toEqual(neon);
  });
});
