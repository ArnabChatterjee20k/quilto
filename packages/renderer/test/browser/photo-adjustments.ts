import { adjustmentAmounts, adjustPixels, cellTint, FLOATS_PER_TINT, noAdjustments, photoArea, photoFilters, speckSize, type Collage, type PhotoAdjustments } from "@quilto/engine";
import { BLUE, collageOf, countCalls, expectEqual, expectNear, expectPixel, expectSame, GREEN, grid, ids, loseAndRestore, openStage, photo, RED, type Color, type Stage } from "./stage.ts";

const change = (changes: Partial<PhotoAdjustments>): PhotoAdjustments => ({ ...noAdjustments, ...changes });
const STRONG = change({ brightness: 40, contrast: 50, warmth: 60, saturation: 30, fade: 10 });
const WHITE_BACKGROUND: Collage["background"] = [1, 1, 1, 1];

function show(stage: Stage, changes: Partial<Collage>, placements: Float32Array, own?: (PhotoAdjustments | undefined)[], angles?: number[]): Uint8Array {
  const { width, height } = stage.element;
  stage.renderer.setCollage(collageOf(width, height, { background: WHITE_BACKGROUND, gap: 1, ...changes }), ids(placements.length / 4), placements, angles && Float32Array.from(angles), undefined, undefined, own);
  return stage.pixels();
}

/** Colors from all over the cube, one for each pixel. */
const anyColor = (opacity: number) => (x: number, y: number): Color => [(x * 2) % 256, (y * 2) % 256, ((x >> 3) * 16 + (y >> 3) * 5) % 256, opacity];

export const photoAdjustmentChecks: Record<string, () => Promise<void>> = {
  async "colors change on screen as in a saved picture"() {
    const stage = openStage(128, 128);
    for (const opacity of [255, 128]) {
      const color = anyColor(opacity);
      await stage.set("photo-0", photo(128, 128, color));
      const original = show(stage, { background: { kind: "transparent" } }, Float32Array.of(0, 0, 128, 128));
      const extremes = (["brightness", "contrast", "highlights", "shadows", "saturation", "warmth", "tint", "shadowWarmth", "shadowTint", "highlightWarmth", "highlightTint", "deepBlues"] as const).flatMap((name) => [change({ [name]: 100 }), change({ [name]: -100 })]);
      for (const adjustments of [...photoFilters.map((look) => look.adjustments), STRONG, { ...photoFilters.at(-1)!.adjustments, strength: 45 }, { ...photoFilters.at(-1)!.adjustments, skinKept: 100 }, ...(opacity === 255 ? [...extremes, change({ fade: 100 })] : [])]) {
        const drawn = show(stage, { background: { kind: "transparent" }, adjustments }, Float32Array.of(0, 0, 128, 128));
        const strength = opacity / 255;
        const straight = Uint8ClampedArray.from(original, (value, i) => (i % 4 === 3 ? value : value / strength));
        adjustPixels(straight, 128, 0, 0, adjustmentAmounts(adjustments)!, { middleX: 64, middleY: 64, halfWidth: 64, halfHeight: 64, turn: [1, 0], speckPx: speckSize({ width: 128, height: 128 }) });
        let apart = 0;
        for (let i = 0; i < drawn.length; i++) {
          const expected = i % 4 === 3 ? original[i]! : straight[i]! * strength;
          const by = Math.abs(drawn[i]! - expected);
          if (opacity === 255 && by > 1.01) throw new Error(`${JSON.stringify(adjustments)}, opacity ${opacity}: pixel ${(i >> 2) % 128},${i >> 9} is ${drawn[i]}, expected ${expected}`);
          if (by > (opacity === 255 ? 0.51 : 2)) apart++;
        }
        // Colors of see-through photos are rounded once more before the change, which makes that larger in a few dark ones.
        if (apart > drawn.length * 0.02) throw new Error(`${JSON.stringify(adjustments)}, opacity ${opacity}: ${apart} values are apart`);
      }
    }
  },

  async "vignettes and grain are on screen as in a saved picture, also of turned and framed photos and at other sizes"() {
    const stage = openStage(260, 200);
    await stage.set("photo-0", photo(128, 128, anyColor(255)));
    const canvas = { width: 2600, height: 2000 }, [x, y, width, height] = [500, 300, 1500, 1200];
    for (const adjustments of [change({ vignette: 100 }), change({ grain: 100 }), photoFilters.find(({ id }) => id === "matinee")!.adjustments])
      for (const [angle, scale, offsetX, offsetY] of [[0, 0.1, 0, 0], [30, 0.1, 0, 0], [90, 0.1, 3, 5], [-75, 0.073, 20, 11], [12, 0.6, -500, -300]] as const)
        for (const photoStyle of [undefined, { frame: { kind: "print", width: 90 } }] as Collage["photoStyle"][]) {
          const show = (changes: Partial<Collage>) => {
            stage.renderer.setCollage(collageOf(canvas.width, canvas.height, { background: { kind: "transparent" }, gap: 1, ...(photoStyle ? { photoStyle } : {}), ...changes }), ids(1), Float32Array.of(x, y, width, height), Float32Array.of(angle));
            stage.renderer.setView({ scale, offsetX, offsetY });
            return stage.pixels();
          };
          const [before, drawn] = [show({}), show({ adjustments })];
          const area = photoArea(width, height, 0, photoStyle?.frame, "rectangle");
          const turn = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)] as const;
          const [right, down] = [area.x + area.width / 2 - width / 2, area.y + area.height / 2 - height / 2];
          const middleX = (x + width / 2 + right * turn[0] - down * turn[1]) * scale, middleY = (y + height / 2 + right * turn[1] + down * turn[0]) * scale;
          const [halfWidth, halfHeight] = [(area.width / 2) * scale, (area.height / 2) * scale];
          const expected = Uint8ClampedArray.from(before);
          adjustPixels(expected, 260, -offsetX, -offsetY, adjustmentAmounts(adjustments)!, { middleX, middleY, halfWidth, halfHeight, turn, speckPx: speckSize(canvas) * scale });
          let count = 0, offCount = 0;
          for (let i = 0; i < drawn.length; i += 4) {
            const fromX = ((i >> 2) % 260) + 0.5 - offsetX - middleX, fromY = Math.floor(i / 1040) + 0.5 - offsetY - middleY;
            const inside = Math.min(halfWidth - Math.abs(fromX * turn[0] + fromY * turn[1]), halfHeight - Math.abs(fromY * turn[0] - fromX * turn[1]));
            if (inside < 1.5) continue;
            count++;
            // The screen changes the shrunk photo before it is rounded, so a dark color can be a few steps off.
            const off = Math.max(...[0, 1, 2].map((channel) => Math.abs(drawn[i + channel]! - expected[i + channel]!)));
            if (off > 2) offCount++;
            if (off > 5)
              throw new Error(`${JSON.stringify({ adjustments, angle, scale, photoStyle })}: pixel ${(i >> 2) % 260},${Math.floor(i / 1040)} is ${drawn.slice(i, i + 3)}, expected ${expected.slice(i, i + 3)}`);
          }
          if (offCount > count * 0.005) throw new Error(`${JSON.stringify({ adjustments, angle, scale })}: ${offCount} of ${count} pixels are off`);
          if (count < 4000) throw new Error(`only ${count} pixels compared`);
        }
  },

  async "a vignette stays at the tile while its photo is cropped"() {
    const stage = openStage(160, 120);
    await stage.set("photo-0", photo(64, 64, () => [150, 150, 150, 255]));
    const placements = Float32Array.of(50, 40, 40, 30);
    for (const angle of [0, 25]) for (const photoStyle of [undefined, { frame: { kind: "print", width: 3 } }] as Collage["photoStyle"][]) {
      const collage = collageOf(160, 120, { background: WHITE_BACKGROUND, gap: 1, adjustments: change({ vignette: 100 }), ...(photoStyle ? { photoStyle } : {}) });
      const draw = (whole?: { index: number; placement: [number, number, number, number] }) => {
        stage.renderer.setCollage(collage, ids(1), placements, Float32Array.of(angle), undefined, whole);
        return stage.pixels();
      };
      const [tile, whole] = [draw(), draw({ index: 0, placement: [35, 15, 70, 70] })];
      const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
      let dark = 0;
      for (let down = -9; down <= 5; down++) for (let right = -14; right <= 14; right++) {
        const at = (Math.floor(55 + right * sin + down * cos) * 160 + Math.floor(70 + right * cos - down * sin)) * 4;
        expectNear(whole[at]!, tile[at]!, 2, `${angle}°, ${photoStyle ? "framed" : "plain"}, ${right},${down}`);
        if (tile[at]! < 138) dark++;
      }
      if (dark < 10) throw new Error("no vignette");
      if (whole[(20 * 160 + (angle ? 85 : 40)) * 4]! > 75) throw new Error(`beyond the tile it is ${whole[(20 * 160 + (angle ? 85 : 40)) * 4]}`);
    }
  },

  async "tiles are tinted as cellTint says, before their colors change, also with a frame, and others stay as they are"() {
    const stage = openStage(64, 32);
    const placements = Float32Array.of(0, 0, 32, 32, 32, 0, 32, 32);
    const [darker, lighter] = [cellTint([0.6, 0.5, 0.4], [0.3, 0.1, 0.35], 0.7), cellTint([0.2, 0.5, 0.4], [0.7, 0.9, 0.5], 0.7)];
    const mixed = { multiply: darker.multiply, screen: lighter.screen };
    for (const opacity of [255, 128]) {
      for (const id of ids(2)) await stage.set(id, photo(32, 32, anyColor(opacity)));
      const show = (changes: Partial<Collage>, tints?: Float32Array) => {
        stage.renderer.setCollage(collageOf(64, 32, { background: { kind: "transparent" }, ...changes }), ids(2), placements, undefined, undefined, undefined, undefined, tints);
        return stage.pixels();
      };
      const plain = show({});
      for (const { multiply, screen } of [darker, lighter, mixed]) {
        const tints = Float32Array.of(...multiply, ...screen, 1, 1, 1, 0, 0, 0);
        expectEqual(tints.length, 2 * FLOATS_PER_TINT, "floats");
        const tinted = show({}, tints);
        for (let i = 0; i < plain.length; i++) {
          const alpha = plain[i | 3]!;
          const isTinted = (i >> 2) % 64 < 32 && i % 4 !== 3;
          const dark = plain[i]! * multiply[i % 4]!;
          const expected = isTinted ? dark + screen[i % 4]! * (alpha - dark) : plain[i]!;
          if (Math.abs(tinted[i]! - expected) > (isTinted ? 1.6 : 0)) throw new Error(`opacity ${opacity}: value ${i} is ${tinted[i]}, expected ${expected}`);
        }
        if (opacity === 128) continue;
        const changed = show({ adjustments: STRONG }, tints);
        const expected = Uint8ClampedArray.from(tinted);
        adjustPixels(expected, 64, 0, 0, adjustmentAmounts(STRONG)!);
        const off = changed.filter((value, i) => Math.abs(value - expected[i]!) > 4).length;
        if (off > changed.length * 0.01) throw new Error(`${off} values are off after a change of colors`);
        const frame = { kind: "border", width: 100, color: [1, 0, 0, 1] } as const;
        const framed = show({ photoStyle: { frame } }, tints);
        const [atEdge, inside] = [16 * 64 * 4, (16 * 64 + 16) * 4];
        expectEqual([...framed.slice(atEdge, atEdge + 3)].join(), "255,0,0", "the frame's color");
        const untinted = show({ photoStyle: { frame } });
        if ([0, 1, 2].every((channel) => framed[inside + channel] === untinted[inside + channel])) throw new Error("the framed photo has no tint");
        expectSame(show({}), plain);
      }
    }
  },

  async "a photo's own colors replace those of the collage, and going back is taking them away"() {
    const stage = openStage(110, 30);
    const grey: Color = [120, 120, 120, 255];
    for (const id of ids(4)) await stage.set(id, photo(8, 8, () => grey));
    const placements = grid(4, 4, 26, 26, 1);
    const at = (pixels: Uint8Array, i: number) => [...pixels.slice((13 * 110 + i * 27 + 13) * 4, (13 * 110 + i * 27 + 13) * 4 + 3)];
    const adjustments = change({ warmth: 80 });
    const mixed = show(stage, { adjustments }, placements, [undefined, noAdjustments, change({ brightness: -80 }), undefined]);
    for (const i of [0, 3]) if (at(mixed, i)[0]! < at(mixed, i)[2]! + 20) throw new Error(`photo ${i} is ${at(mixed, i)}, not warm`);
    expectPixel(stage, mixed, 27 + 13, 13, grey, 0);
    if (at(mixed, 2)[0]! > 95 || at(mixed, 2)[0] !== at(mixed, 2)[2]) throw new Error(`the dark one is ${at(mixed, 2)}`);
    const back = show(stage, { adjustments }, placements, [undefined, undefined, undefined, undefined]);
    expectSame(back, show(stage, { adjustments }, placements));
    if (at(back, 1)[0]! < at(back, 1)[2]! + 20) throw new Error("not back to the collage's");
    // One photo's alone, without any for the collage.
    const alone = show(stage, {}, placements, [undefined, change({ brightness: -80 })]);
    expectPixel(stage, alone, 13, 13, grey, 0);
    if (at(alone, 1)[0]! > 95) throw new Error("its own colors are missing");
    // A style draws the second photo last, because it lies on the first.
    const piled = Float32Array.of(5, 2, 26, 26, 20, 2, 26, 26, 60, 2, 26, 26);
    const styled = show(stage, { photoStyle: { shadow: { strength: 0.3, softness: 4, distance: 1 } } }, piled, [undefined, change({ brightness: -80 }), undefined]);
    expectPixel(stage, styled, 10, 15, grey, 0);
    expectPixel(stage, styled, 73, 15, grey, 0);
    if (styled[(15 * 110 + 33) * 4]! > 95) throw new Error("another photo has its colors");
  },

  async "nothing but photos is adjusted, also with frames, shadows and turned photos on each other"() {
    const stage = openStage(240, 180);
    for (const [i, color] of [RED, BLUE].entries()) await stage.set(`photo-${i}`, photo(32, 32, () => color));
    // The third has no thumbnail.
    const placements = Float32Array.of(20, 20, 100, 90, 80, 50, 90, 90, 185, 20, 40, 40);
    const angles = [0, 20, 0];
    const adjustments = change({ saturation: -100 });
    for (const photoStyle of [
      undefined, { shadow: { strength: 0.5, softness: 16, distance: 5 }, frame: { kind: "paper", width: 8 } }, { frame: { kind: "border", width: 10, color: [0, 1, 0, 1] } },
    ] as Collage["photoStyle"][]) {
      const style: Partial<Collage> = { cornerRadius: 8, background: [0.9, 0.6, 0.3, 1], ...(photoStyle ? { photoStyle } : {}) };
      const [before, after] = [show(stage, style, placements, undefined, angles), show(stage, { ...style, adjustments }, placements, undefined, angles)];
      const area = photoArea(100, 90, 8, photoStyle?.frame, "rectangle");
      let greys = 0;
      for (let i = 0; i < before.length; i += 4) {
        const isPhoto = (before[i]! > 200 && before[i + 1]! < 40 && before[i + 2]! < 40) || (before[i]! < 40 && before[i + 1]! < 40 && before[i + 2]! > 200);
        if (isPhoto) {
          if (Math.max(after[i]!, after[i + 1]!, after[i + 2]!) - Math.min(after[i]!, after[i + 1]!, after[i + 2]!) < 45) greys++;
          else throw new Error(`pixel ${(i >> 2) % 240},${Math.floor(i / 960)} is ${after.slice(i, i + 3)}`);
        }
      }
      if (greys < area.width * area.height) throw new Error(`only ${greys} pixels are grey`);
      // The background, the placeholder, the frame and the shadow.
      for (const [x, y] of [[5, 5], [205, 40], [230, 170], [22, 60], [40, 113], [60, 118]] as const) {
        const at = (y * 240 + x) * 4;
        if (before[at]! > 200 && before[at + 1]! < 40) continue; // The photo itself, without a frame.
        for (let channel = 0; channel < 4; channel++) expectEqual(after[at + channel], before[at + channel], `pixel ${x},${y}`);
      }
    }
  },

  async "a photo that is being cropped is adjusted all over, and the others keep their colors"() {
    const stage = openStage(160, 120);
    const red: Color = [170, 90, 80, 255];
    for (const id of ids(3)) await stage.set(id, photo(64, 64, () => red));
    const placements = Float32Array.of(50, 40, 30, 30, 10, 85, 30, 30, 120, 85, 30, 30);
    for (const photoStyle of [undefined, { shadow: { strength: 0.3, softness: 4, distance: 1 }, frame: { kind: "print", width: 2 } }] as Collage["photoStyle"][]) {
      const collage = collageOf(160, 120, { background: WHITE_BACKGROUND, gap: 1, ...(photoStyle ? { photoStyle } : {}) });
      stage.renderer.setCollage(collage, ids(3), placements, undefined, [{ zoom: 2 }], { index: 0, placement: [35, 25, 60, 60] }, [change({ saturation: -100 }), undefined, change({ brightness: -90 })]);
      const pixels = stage.pixels();
      const at = (x: number, y: number) => [...pixels.slice((y * 160 + x) * 4, (y * 160 + x) * 4 + 3)] as [number, number, number];
      for (const [x, y] of [[65, 55], [40, 30], [90, 80]] as const) if (Math.max(...at(x, y)) - Math.min(...at(x, y)) > 1 || at(x, y)[0] > 200) throw new Error(`pixel ${x},${y} is ${at(x, y)}, not grey`);
      expectPixel(stage, pixels, 25, 100, red, 0);
      if (!(at(135, 100)[0] < 140 && at(135, 100)[0] > at(135, 100)[2] + 20)) throw new Error(`the dark one is ${at(135, 100)}`);
    }
  },

  async "without a change everything is drawn as before, also after one"() {
    const stage = openStage(120, 90);
    for (const id of ids(6)) await stage.set(id, photo(48, 32, (x, y) => [x * 5, y * 7, 90, x > 40 ? 120 : 255]));
    const placements = grid(6, 3, 36.5, 40.25, 3);
    for (const style of [{}, { photoStyle: { frame: { kind: "print", width: 4 } } }] as Partial<Collage>[]) {
      const expected = show(stage, style, placements);
      show(stage, { ...style, adjustments: STRONG }, placements);
      expectSame(show(stage, style, placements), expected);
      expectSame(show(stage, { ...style, adjustments: noAdjustments }, placements, [noAdjustments]), expected);
      // Through the program that adjusts others.
      const mixed = show(stage, style, placements, [undefined, undefined, undefined, undefined, undefined, STRONG]);
      for (let i = 0; i < 40 * 120 * 4; i++) expectEqual(mixed[i], expected[i], `value ${i}`);
    }
  },

  async "a photo that is being cropped is drawn once by the program for colors too, also where it is see-through"() {
    const stage = openStage(120, 90);
    for (const id of ids(2)) await stage.set(id, photo(48, 32, (x, y) => [x * 5, y * 7, 90, x > 20 ? 120 : 255]));
    const placements = Float32Array.of(20, 20, 40, 40, 80, 50, 30, 30);
    const draw = (own?: (PhotoAdjustments | undefined)[]) => {
      stage.renderer.setCollage(collageOf(120, 90, { background: WHITE_BACKGROUND, cornerRadius: 8 }), ids(2), placements, undefined, undefined, { index: 0, placement: [10, 20, 60, 40] }, own);
      return stage.pixels();
    };
    const [expected, other] = [draw(), draw([undefined, STRONG])];
    for (let y = 0; y < 90; y++) for (let x = 0; x < 78; x++) for (let i = 0; i < 4; i++) expectEqual(other[(y * 120 + x) * 4 + i], expected[(y * 120 + x) * 4 + i], `pixel ${x},${y}`);
    if (other.every((value, i) => value === expected[i])) throw new Error("the other photo kept its colors");
  },

  async "adjusted colors stay in place while panning, and move no photo"() {
    const stage = openStage(100, 80);
    await stage.set("photo-0", photo(64, 64, (x, y) => [x * 3, 120, y * 3, 255]));
    const before = show(stage, { adjustments: STRONG }, Float32Array.of(10, 10, 64, 64));
    stage.renderer.setView({ scale: 1, offsetX: 7, offsetY: -5 });
    const moved = stage.pixels();
    for (let y = 15; y < 70; y++) for (let x = 12; x < 70; x++) expectEqual(moved[((y - 5) * 100 + x + 7) * 4], before[(y * 100 + x) * 4], `pixel ${x},${y}`);
  },

  async "a slow sky keeps the colors between two steps"() {
    const stage = openStage(256, 128);
    await stage.set("photo-0", photo(128, 64, (x) => [90 + (x >> 4), 140 + (x >> 4), 210, 255]));
    const pixels = show(stage, { adjustments: change({ contrast: -60, brightness: 10 }), background: [0, 0, 0, 1] }, Float32Array.of(0, 0, 256, 128));
    const means = Array.from({ length: 8 }, (_, step) => {
      let sum = 0;
      for (let y = 0; y < 128; y++) for (let x = step * 32 + 8; x < step * 32 + 24; x++) sum += pixels[(y * 256 + x) * 4]!;
      return sum / (128 * 16);
    });
    if (Math.max(...means.map((mean) => Math.abs(mean - Math.round(mean)))) < 0.2) throw new Error(`only whole steps: ${means}`);
    for (let i = 1; i < 8; i++) expectNear(means[i]! - means[i - 1]!, (means[7]! - means[0]!) / 7, 0.3, `step ${i}`);
  },

  async "a slider uploads no photo and stays two draws, one of them for the shadows, and the colors return after a lost context"() {
    const stage = openStage(200, 150);
    for (const id of ids(20)) await stage.set(id, photo(16, 16, () => GREEN));
    const placements = grid(20, 5, 34, 30, 4);
    const photoStyle: Collage["photoStyle"] = { shadow: { strength: 0.4, softness: 8, distance: 3 } };
    const before = show(stage, { adjustments: STRONG, photoStyle }, placements);
    const calls = countCalls(stage.gl, ["texImage2D", "texSubImage2D", "texSubImage3D", "texStorage2D", "texStorage3D", "createTexture", "drawArraysInstanced"]);
    for (let i = 1; i <= 5; i++) show(stage, { adjustments: change({ brightness: i * 10 }), photoStyle }, placements);
    expectEqual(calls.drawArraysInstanced, 10, "draws");
    for (const name of Object.keys(calls)) if (name !== "drawArraysInstanced") expectEqual(calls[name], 0, name);
    expectSame(show(stage, { adjustments: STRONG, photoStyle }, placements), before);
    await loseAndRestore(stage);
    expectSame(stage.pixels(), before);
  },

  async "preparing the colors changes nothing on screen, and the first change then builds nothing"() {
    const placements = grid(4, 2, 30, 26, 4);
    for (const photoStyle of [{}, { shadow: { strength: 0.4, softness: 8, distance: 3 } }] satisfies Collage["photoStyle"][]) {
      const greenPhotos = async () => {
        const stage = openStage(70, 60);
        for (const id of ids(4)) await stage.set(id, photo(16, 16, () => GREEN));
        return stage;
      };
      const changed = show(await greenPhotos(), { photoStyle, adjustments: STRONG }, placements);
      const stage = await greenPhotos();
      const plain = show(stage, { photoStyle }, placements);
      const kinds = ["Framebuffer", "Renderbuffer"];
      const calls = countCalls(stage.gl, ["linkProgram", "fenceSync", "deleteSync", ...kinds.flatMap((kind) => [`create${kind}`, `delete${kind}`])]);
      await stage.renderer.prepareAdjustments();
      await stage.renderer.prepareAdjustments();
      expectEqual(calls.linkProgram, 1, "programs built ahead");
      expectEqual(calls.deleteSync, calls.fenceSync, "deleted fences");
      for (const kind of kinds) expectEqual(calls[`delete${kind}`], calls[`create${kind}`], `deleted ${kind}s`);
      expectSame(show(stage, { photoStyle }, placements), plain);
      expectSame(show(stage, { photoStyle, adjustments: STRONG }, placements), changed);
      show(stage, { photoStyle: photoStyle.shadow ? {} : { shadow: { strength: 0.4, softness: 8, distance: 3 } }, adjustments: STRONG }, placements);
      expectEqual(calls.linkProgram, photoStyle.shadow ? 1 : 2, "programs after a change with and without a style"); // The one for shadows comes with the styles.
    }
  },

  async "colors change right after preparing began, and a lost context meanwhile does no harm"() {
    const placements = grid(4, 2, 30, 26, 4);
    const stage = openStage(70, 60);
    for (const id of ids(4)) await stage.set(id, photo(16, 16, () => GREEN));
    const calls = countCalls(stage.gl, ["linkProgram"]);
    const preparing = stage.renderer.prepareAdjustments();
    const changed = show(stage, { adjustments: STRONG }, placements);
    await preparing;
    expectEqual(calls.linkProgram, 1, "programs");
    expectSame(show(stage, { adjustments: STRONG }, placements), changed);
    show(stage, { photoStyle: { shadow: { strength: 0.4, softness: 8, distance: 3 } } }, placements); // It has a program of its own.
    const lost = stage.renderer.prepareAdjustments();
    await loseAndRestore(stage, () => stage.renderer.prepareAdjustments());
    await lost;
    show(stage, {}, placements);
    await stage.renderer.prepareAdjustments();
    expectSame(show(stage, { adjustments: STRONG }, placements), changed);
  },

  async "photos with changed colors go into a shape and out of it without building anything, once that is prepared"() {
    const placements = grid(4, 2, 30, 26, 4), heart = { layout: { kind: "shape", form: "heart" } } as const;
    const stage = openStage(70, 60);
    for (const id of ids(4)) await stage.set(id, photo(16, 16, () => GREEN));
    expectEqual(stage.renderer.isShapeDue, false, "due before");
    show(stage, { adjustments: STRONG }, placements);
    expectEqual(stage.renderer.isShapeDue, true, "due with colors");
    await stage.renderer.prepareShapes();
    expectEqual(stage.renderer.isShapeDue, false, "due once prepared");
    const calls = countCalls(stage.gl, ["linkProgram"]);
    show(stage, heart, placements);
    show(stage, { ...heart, adjustments: STRONG }, placements);
    show(stage, { adjustments: STRONG }, placements);
    expectEqual(calls.linkProgram, 0, "programs built by the presses");
  },

  async "the picture from before stays until the program for a shape is built, and only where it can"() {
    const placements = grid(4, 2, 30, 26, 4), heart = { layout: { kind: "shape", form: "heart" } } as const;
    const filled = async (stage: Stage) => {
      for (const id of ids(4)) await stage.set(id, photo(16, 16, () => GREEN));
      return stage;
    };
    const expected = await filled(openStage(70, 60));
    const [before, inHeart, inColors] = [{}, heart, { ...heart, adjustments: STRONG }].map((look) => show(expected, look, placements));
    let readyCount = 0;
    const isReady = async (count: number) => {
      for (let i = 0; i < 500 && readyCount < count; i++) await new Promise((resolve) => setTimeout(resolve, 20));
      expectEqual(readyCount, count, "times it was ready");
    };
    const stage = await filled(openStage(70, 60, 1, undefined, false, { onShapeReady: () => void readyCount++ }));
    expectSame(show(stage, {}, placements), before!);
    expectSame(show(stage, heart, placements), before!); // The same task, so the element still has it.
    expectEqual(stage.renderer.isUpToDate, false, "up to date while it waits");
    await isReady(1);
    expectSame(stage.pixels(), inHeart!);
    // Another one is chosen before the first is built. That isn't called for twice.
    expectSame(show(stage, { ...heart, adjustments: STRONG }, placements), inHeart!);
    expectSame(show(stage, {}, placements), before!);
    expectSame(show(stage, { ...heart, adjustments: STRONG }, placements), before!);
    await isReady(2);
    expectSame(stage.pixels(), inColors!);

    // Nothing is there that could stay: at the start, with another size, and where light is read from the element at once.
    for (const change of ["start", "size", "clear"]) {
      const other = await filled(openStage(change === "size" ? 80 : 70, 60, 1, undefined, false, { onShapeReady() { throw new Error("nobody waits"); } }));
      if (change !== "start") show(other, {}, placements);
      if (change === "size") other.renderer.resize(70, 60, 1);
      const look = change === "clear" ? { ...heart, background: { kind: "transparent" } as const } : heart;
      show(other, look, placements);
      expectEqual(other.renderer.isUpToDate, true, `drawn at once: ${change}`);
      if (change !== "clear") expectSame(other.pixels(), inHeart!);
    }
  },
};
