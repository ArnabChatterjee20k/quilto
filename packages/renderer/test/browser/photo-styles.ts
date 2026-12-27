import { coverCrop, drawingFrom, figuresOf, isInOutline, outsideFigures, photoArea, photoShadow, placePhotos, stackLevels, wholePhotoPlacement, type Collage, type PhotoFrame, type PhotoShadow, type PhotoStyle, type WordDrawing } from "@quilto/engine";
import {
  BLUE, collageOf, countCalls, expectEqual, expectNear, expectPixel, expectSame, giveCopy, GREEN, grid, ids, loseAndRestore, openStage, photo, RED, WHITE, YELLOW, type Color, type Stage,
} from "./stage.ts";

const SHADOW: PhotoShadow = { strength: 0.5, softness: 16, distance: 6 };
const BORDER: PhotoFrame = { kind: "border", width: 10, color: [0, 1, 0, 1] };
const PRINT: PhotoFrame = { kind: "print", width: 10 };
const PAPER: PhotoFrame = { kind: "paper", width: 8 };
const DOUBLE: PhotoFrame = { kind: "double", width: 10, color: [0, 1, 0, 1] };
const FRAMED: PhotoFrame = { kind: "framed", width: 14, color: [0, 1, 0, 1] };
const FILM: PhotoFrame = { kind: "film", width: 14 };
const STAMP: PhotoFrame = { kind: "stamp", width: 10 };
const TAPE: PhotoFrame = { kind: "tape", width: 10, color: [0, 1, 0, 1] };
const MAGNET: PhotoFrame = { kind: "magnet", width: 10, color: [0, 1, 0, 1] };
const TORN: PhotoFrame = { kind: "torn", width: 10 };
/** The background shows through these. */
const GAPS: ReadonlySet<string> = new Set(["double", "film", "stamp", "tape", "torn"]);
const LATER_FRAMES = [DOUBLE, FRAMED, FILM, STAMP, TAPE, MAGNET, TORN];
const LIGHT: Collage["background"] = [1, 1, 1, 1];

function show(
  stage: Stage, photoStyle: PhotoStyle | undefined, placements: ArrayLike<number>, changes: Partial<Collage> = {}, angles?: number[], photoIds = ids(placements.length / 4),
): Uint8Array {
  const { width, height } = stage.element;
  stage.renderer.setCollage(
    collageOf(width, height, { background: LIGHT, gap: 1, ...changes, ...(photoStyle ? { photoStyle } : {}) }), photoIds, Float32Array.from(placements),
    angles && Float32Array.from(angles));
  return stage.pixels();
}

const plain = (color: Color) => photo(32, 32, () => color);

/** How far outside a hexagon around 0 a point is, measured from the lines through its sides. Negative inside. */
export function outsideHexagon(x: number, y: number, width: number, height: number): number {
  const slanted = (Math.abs(x) * height / 2 + Math.abs(y) * width - width * height / 2) / Math.hypot(width, height / 2);
  return Math.max(Math.abs(x) - width / 2, slanted);
}

function blurredShape(halfWidth: number, halfHeight: number, radius: number, deviation: number): (x: number, y: number) => number {
  return blurred((x, y) => {
    const pastX = Math.abs(x) - halfWidth + radius, pastY = Math.abs(y) - halfHeight + radius;
    return Math.hypot(Math.max(0, pastX), Math.max(0, pastY)) + Math.min(0, Math.max(pastX, pastY)) - radius;
  }, deviation);
}

/** The part of a shape that a blur leaves at each point, added up from small squares. */
function blurred(outsideOf: (x: number, y: number) => number, deviation: number): (x: number, y: number) => number {
  const step = 0.5;
  const reach = deviation * 4;
  return (x, y) => {
    let sum = 0;
    let total = 0;
    for (let dy = -reach + step / 2; dy < reach; dy += step) {
      for (let dx = -reach + step / 2; dx < reach; dx += step) {
        const weight = Math.exp(-(dx * dx + dy * dy) / (2 * deviation * deviation));
        total += weight;
        const outside = outsideOf(x + dx, y + dy);
        sum += weight * Math.min(1, Math.max(0, 0.5 - outside / step)); // squares on the edge count partly
      }
    }
    return sum / total;
  };
}

export const photoStyleChecks: Record<string, () => Promise<void>> = {
  async "without a visible shadow or frame everything is drawn as before"() {
    const stage = openStage(120, 90);
    for (const id of ids(6)) await stage.set(id, photo(48, 32, (x, y) => [x * 5, y * 7, 90, x > 40 ? 120 : 255]));
    const placements = grid(6, 3, 36.5, 40.25, 3);
    const drawn: number[] = [];
    const draw = stage.gl.drawArraysInstanced.bind(stage.gl);
    stage.gl.drawArraysInstanced = (mode, first, vertices, instances) => { drawn.push(vertices, instances); draw(mode, first, vertices, instances); };
    const changes = { cornerRadius: 5 };
    const angles = [0, 20, 90, 0, -7, 0];
    const expected = show(stage, undefined, placements, changes, angles);
    for (const style of [{}, { shadow: { ...SHADOW, strength: 0 } }, { frame: { ...PRINT, width: 0 } }]) {
      expectSame(show(stage, style, placements, changes, angles), expected);
      // And again after a style was drawn.
      show(stage, { shadow: SHADOW, frame: PAPER }, placements, changes, angles);
      expectSame(show(stage, style, placements, changes, angles), expected);
    }
    // Shadows are drawn on their own, one time for each level, and so are the framed photos on it.
    const together = drawn.filter((_, i) => i % 2 === 0).flatMap((vertices, i, all) => (vertices === 10 && all[i - 1] === 10 ? [] : [vertices, vertices === 4 ? 6 : 12]));
    const styled = drawn.reduce((sum, count, i) => (i % 2 === 1 && drawn[i - 1] === 10 ? sum + count : sum), 0);
    expectEqual(styled, 3 * 12, "shadows and framed photos drawn");
    expectEqual(together.join(), [4, 6, ...[1, 2, 3].flatMap(() => [4, 6, 10, 12, 4, 6])].join(), "vertices and instances drawn");
  },

  async "a shadow is exactly the blurred shape of its tile, also turned, round, sharp or zoomed"() {
    for (const [width, height, cornerRadius, softness, distance, angle, scale] of [
      [100, 70, 0, 16, 5, 0, 1], [100, 70, 18, 16, 5, 0, 1], [80, 80, 40, 20, 6, 0, 1], [100, 70, 9, 16, 5, 15, 1], [100, 70, 10, 16, 5, 0, 1], [120, 60, 12, 12, 4, 33, 1], [100, 70, 35, 3, 5, -60, 1], [50, 35, 9, 8, 2.5, 20, 2],
    ] as const) {
      const stage = openStage(200, 200);
      await stage.set("photo-0", plain(RED));
      const shadow = { strength: 0.8, softness, distance };
      stage.renderer.setView({ scale, offsetX: 0, offsetY: 0 });
      const canvas = { width: 200 / scale, height: 200 / scale };
      const pixels = show(stage, { shadow }, [canvas.width / 2 - width / 2, canvas.height / 2 - height / 2, width, height], { canvas, cornerRadius }, [angle]);
      const drawn = photoShadow(width, height, shadow);
      const shape = blurredShape(width * scale / 2, height * scale / 2, cornerRadius * scale, Math.hypot(drawn.deviation * scale, 0.29));
      const [cos, sin] = [Math.cos(angle * Math.PI / 180), Math.sin(angle * Math.PI / 180)];
      for (let y = 1; y < 200; y += 11) {
        for (let x = 1; x < 200; x += 11) {
          const turned = (dx: number, dy: number) => [dx * cos + dy * sin, dy * cos - dx * sin] as const;
          const [tileX, tileY] = turned(x + 0.5 - 100, y + 0.5 - 100);
          if (Math.abs(tileX) < width * scale / 2 + 1 && Math.abs(tileY) < height * scale / 2 + 1) continue; // the photo, or too near it
          const expected = 255 * (1 - 0.8 * shape(...turned(x + 0.5 - 100, y + 0.5 - 100 - drawn.distance * scale)));
          expectNear(pixels[(y * 200 + x) * 4]!, expected, 1.5, `${width} x ${height}, radius ${cornerRadius}, turned ${angle}: pixel ${x},${y}`);
        }
      }
    }
  },

  async "a print that lies on something is lit from the upper left, touches it, and curls up at one lower corner"() {
    const [side, width, height] = [300, 120, 90];
    const shadow = { strength: 0.5, softness: 20, distance: 6, lying: true } as const;
    for (const angle of [-5, 5]) for (const scale of [1, 2]) {
      const stage = openStage(side, side);
      await stage.set("photo-0", plain(RED));
      stage.renderer.setView({ scale, offsetX: 0, offsetY: 0 });
      const [wide, tall] = [width / scale, height / scale], canvas = { width: side / scale, height: side / scale };
      const own = { ...shadow, softness: shadow.softness / scale, distance: shadow.distance / scale };
      const pixels = show(stage, { shadow: own, frame: { ...PRINT, width: 6 / scale } }, [(canvas.width - wide) / 2, (canvas.height - tall) / 2, wide, tall], { canvas }, [angle]);
      const [cos, sin] = [Math.cos(angle * Math.PI / 180), Math.sin(angle * Math.PI / 180)];
      /** So far right and down from the middle, along the print's sides. How dark it is, up to 255. */
      const darkness = (right: number, down: number) => 255 - pixels[(Math.round(side / 2 + right * sin + down * cos) * side + Math.round(side / 2 + right * cos - down * sin)) * 4]!;
      const name = `turned ${angle}, at ${scale}`;
      const [left, up] = [-width / 2, -height / 2];
      if (darkness(0, -up + 3) < darkness(0, up - 3) + 25) throw new Error(`${name}: below it is ${darkness(0, -up + 3)}, above ${darkness(0, up - 3)}`);
      if (darkness(-left + 3, 0) < darkness(left - 3, 0) + 15) throw new Error(`${name}: at the right it is ${darkness(-left + 3, 0)}, at the left ${darkness(left - 3, 0)}`);
      // Straight below, the corner that curls up throws its shadow farther than the one that lies.
      const raised = angle > 0 ? 1 : -1, far = 16;
      const [under, beside] = [darkness(raised * width * 0.44, -up + far), darkness(-raised * width * 0.44, -up + far)];
      if (under < beside + 3) throw new Error(`${name}: under the raised corner it is ${under}, under the other ${beside}`);
      const { reach } = photoShadow(wide, tall, own);
      for (let i = 0; i < side; i++) for (const [x, y] of [[i, 0], [i, side - 1], [0, i], [side - 1, i]] as const) {
        const past = Math.max(Math.abs((x - side / 2) * cos + (y - side / 2) * sin) - width / 2, Math.abs((y - side / 2) * cos - (x - side / 2) * sin) - height / 2);
        if (past > reach * scale && pixels[(y * side + x) * 4] !== 255) throw new Error(`${name}: ${x},${y} is shaded, ${past} pixels away`);
      }
    }
  },

  async "a hexagon's shadow is exactly its blurred shape, also turned, stretched or zoomed"() {
    for (const [width, height, softness, angle, scale] of [[87, 100, 16, 0, 1], [87, 100, 6, 0, 1], [60, 69, 60, 0, 1], [110, 80, 16, 25, 1], [45, 52, 9, -90, 2]] as const) {
      const stage = openStage(200, 200);
      await stage.set("photo-0", plain(RED));
      const shadow = { strength: 0.8, softness, distance: 5 };
      stage.renderer.setView({ scale, offsetX: 0, offsetY: 0 });
      const side = 200 / scale;
      const pixels = show(stage, { shadow }, [side / 2 - width / 2, side / 2 - height / 2, width, height], { canvas: { width: side, height: side }, outline: "hexagon" }, [angle]);
      const drawn = photoShadow(width, height, shadow);
      const shape = blurred((x, y) => outsideHexagon(x, y, width * scale, height * scale), Math.hypot(drawn.deviation * scale, 0.29));
      const [cos, sin] = [Math.cos(angle * Math.PI / 180), Math.sin(angle * Math.PI / 180)];
      const turned = (dx: number, dy: number) => [dx * cos + dy * sin, dy * cos - dx * sin] as const;
      for (let y = 1; y < 200; y += 9) {
        for (let x = 1; x < 200; x += 9) {
          if (outsideHexagon(...turned(x + 0.5 - 100, y + 0.5 - 100), width * scale, height * scale) < 1) continue;
          const expected = 255 * (1 - 0.8 * shape(...turned(x + 0.5 - 100, y + 0.5 - 100 - drawn.distance * scale)));
          expectNear(pixels[(y * 200 + x) * 4]!, expected, 1.5, `${width} x ${height}, softness ${softness}, turned ${angle}: pixel ${x},${y}`);
        }
      }
    }
  },

  async "hexagons and circles keep an even frame, and don't shade each other"() {
    for (const kind of ["honeycomb", "circles"] as const) {
      const stage = openStage(300, 260);
      for (const id of ids(5)) await stage.set(id, plain(RED));
      const collage = collageOf(300, 260, { layout: { kind }, margin: 10, gap: 6, background: LIGHT });
      const input = ids(5).map((id) => ({ id, width: 32, height: 32 }));
      const placements = placePhotos(input, collage);
      const pixels = show(stage, { shadow: { strength: 1, softness: 12, distance: 4 }, frame: { ...BORDER, width: 5 } }, placements, collage);
      const outline = kind === "circles" ? "circle" : "hexagon";
      const isIn = (i: number, x: number, y: number, smaller: number) => {
        const [left, top, width, height] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
        // What is `smaller` away from the edge, straight across every side.
        const smallerHeight = outline === "hexagon" ? smaller * Math.hypot(width, height / 2) / width : smaller;
        return isInOutline(x - left - width / 2, y - top - height / 2, width - smaller * 2, height - smallerHeight * 2, outline);
      };
      const edge = photoArea(placements[2]!, placements[3]!, 1e9, { ...BORDER, width: 5 }, outline).x;
      let photoPixels = 0, framePixels = 0;
      for (let y = 0; y < 260; y++) {
        for (let x = 0; x < 300; x++) {
          for (const i of input.keys()) {
            if (isIn(i, x + 0.5, y + 0.5, edge + 0.8)) { expectPixel(stage, pixels, x, y, RED); photoPixels++; }
            else if (isIn(i, x + 0.5, y + 0.5, 0.8) && !isIn(i, x + 0.5, y + 0.5, edge - 0.8)) { expectPixel(stage, pixels, x, y, GREEN); framePixels++; }
          }
        }
      }
      if (photoPixels < 10_000 || framePixels < 1500) throw new Error(`${kind}: only ${photoPixels} pixels of photos and ${framePixels} of frames`);
    }
  },

  async "a sharp shadow is whole, however far it lies from its softness"() {
    const stage = openStage(200, 200);
    await stage.set("photo-0", plain(RED));
    for (const angle of [0, 90, 180, -90]) {
      const pixels = show(stage, { shadow: { strength: 1, softness: 0, distance: 1000 } }, [50, 50, 100, 100], {}, [angle]);
      for (const x of [51, 100, 148]) {
        for (const y of [151, 154, 156]) expectPixel(stage, pixels, x, y, [0, 0, 0, 255]);
        for (const y of [47, 160]) expectPixel(stage, pixels, x, y, WHITE);
      }
    }
  },

  async "a shadow falls on photos further down and on the background, never on photos on the same level"() {
    const stage = openStage(200, 120);
    for (const [i, color] of [RED, GREEN, BLUE, YELLOW].entries()) await stage.set(`photo-${i}`, plain(color));
    for (const gap of [0, 1]) {
      const side = show(stage, { shadow: SHADOW }, grid(4, 4, 30, 30, gap), { gap });
      [RED, GREEN, BLUE, YELLOW].forEach((color, i) => {
        for (const x of [1, 15, 28]) for (const y of [1, 28]) expectPixel(stage, side, i * (30 + gap) + x, y, color);
      });
      if (side[(34 * 200 + 15) * 4]! > 230) throw new Error("no shadow on the background");
    }
    // Blue lies on red and next to green. Yellow lies on nothing.
    const piled = show(stage, { shadow: SHADOW }, [10, 10, 60, 60, 130, 60, 60, 50, 50, 40, 60, 60, 80, 5, 40, 30]);
    if (piled[(60 * 200 + 46) * 4]! > 230) throw new Error("no shadow on the photo below");
    expectPixel(stage, piled, 60, 50, BLUE);
    expectPixel(stage, piled, 12, 12, RED);
    expectPixel(stage, piled, 132, 62, GREEN);
    // The photos are stacked as without shadows.
    const bare = show(stage, {}, [10, 10, 60, 60, 130, 60, 60, 50, 50, 40, 60, 60, 80, 5, 40, 30]);
    for (const [x, y] of [[65, 65], [90, 20], [100, 90], [185, 100]] as const) {
      const at = (y * 200 + x) * 4;
      expectPixel(stage, piled, x, y, [bare[at]!, bare[at + 1]!, bare[at + 2]!, 255]);
    }
  },

  async "a raised photo shades lower photos next to it, also when they only touch, and they never shade it"() {
    const stage = openStage(400, 300);
    for (const [i, color] of [RED, GREEN, BLUE].entries()) await stage.set(`photo-${i}`, plain(color));
    const [under, beside, raised] = [[40, 40, 120, 120], [160, 100, 120, 120], [40, 100, 120, 120]];
    const style = { shadow: { strength: 0.5, softness: 40, distance: 14 } };
    const shadeOfGreen = (tiles: number[][], photoIds: string[]) => {
      const pixels = show(stage, style, tiles.flat(), {}, undefined, photoIds);
      expectPixel(stage, pixels, 155, 170, BLUE);
      return pixels[(170 * 400 + 163) * 4 + 1]!;
    };
    // Blue lies on red. Green is on the canvas, before or after blue in the stack.
    for (const shade of [
      shadeOfGreen([under!, beside!, raised!], ids(3)), shadeOfGreen([under!, raised!, beside!], ["photo-0", "photo-2", "photo-1"]),
    ]) expectNear(shade, 255 * 0.77, 12, "green next to the raised blue");
    expectEqual(shadeOfGreen([beside!, raised!], ["photo-1", "photo-2"]), 255, "green next to blue on the same level");
  },

  async "white paper has a darker rim that shows on white"() {
    const stage = openStage(200, 160);
    await stage.set("photo-0", plain(RED));
    for (const frame of [PRINT, PAPER]) {
      const pixels = show(stage, { frame }, [20, 20, 160, 120]);
      const [edge, middle] = [pixels[(80 * 200 + 20) * 4]!, pixels[(80 * 200 + 22) * 4]!];
      if (edge > 240 || edge < 215) throw new Error(`${frame.kind}: the rim is ${edge}`);
      if (middle < 250) throw new Error(`${frame.kind}: the paper is ${middle}`);
    }
  },

  async "no light line shows between a photo and its shadow"() {
    const stage = openStage(140, 140);
    await stage.set("photo-0", plain([0, 0, 0, 255]));
    // Each edge covers half a pixel. A black photo can only make that darker than the shadow next to it.
    for (const angle of [0, 30]) {
      const pixels = show(stage, { shadow: { strength: 0.6, softness: 20, distance: 0 } }, [20.5, 20.5, 99, 99], {}, [angle]);
      for (let x = 0; x < 69; x++) {
        const [here, next] = [pixels[(70 * 140 + x) * 4]!, pixels[(70 * 140 + x + 1) * 4]!];
        if (next > here + 1) throw new Error(`turned ${angle}: pixel ${x + 1} is ${next}, lighter than ${here} before it`);
      }
      const edge = pixels.findIndex((value, i) => i >= 70 * 560 && i % 4 === 0 && value < 110) / 4 - 70 * 140;
      const beside = pixels[(70 * 140 + edge - 1) * 4]!;
      if (angle === 0) expectNear(pixels[(70 * 140 + edge) * 4]!, beside / 2, 5, "the edge");
    }
  },

  async "a see-through photo shows no shadow through it, and paper only when it has some"() {
    const stage = openStage(140, 140);
    await stage.set("photo-0", photo(32, 32, () => [0, 0, 0, 0]));
    const at = [20, 20, 100, 100];
    for (const [style, color] of [
      [{ shadow: SHADOW }, WHITE], [{ shadow: SHADOW, frame: BORDER }, WHITE], [{ shadow: SHADOW, frame: PAPER }, [251, 249, 242, 255]],
    ] as const) {
      const pixels = show(stage, style, at);
      for (const [x, y] of [[40, 40], [70, 70], [100, 90]] as const) expectPixel(stage, pixels, x, y, color, 2);
      if (pixels[(122 * 140 + 70) * 4]! > 220) throw new Error("no shadow outside");
    }
    // Close to the edge as well, where the shadow is drawn.
    const edges = show(stage, { shadow: SHADOW }, at, { cornerRadius: 30 });
    for (const [x, y] of [[21, 70], [70, 21], [70, 118], [30, 30], [109, 109]] as const) expectPixel(stage, edges, x, y, WHITE);
    stage.renderer.setCollage(collageOf(140, 140, { background: LIGHT, gap: 1, photoStyle: { frame: BORDER } }), ids(1), Float32Array.from(at));
    stage.renderer.drawUnderPhotos(0);
    const under = new Uint8Array(4);
    stage.gl.readPixels(70, 70, 1, 1, stage.gl.RGBA, stage.gl.UNSIGNED_BYTE, under);
    expectEqual(under.join(), WHITE.join(), "what lies under a photo in a border");
  },

  async "each frame has its shape and color, shows the right part of the photo and follows the tile"() {
    const stage = openStage(260, 260);
    // Its left half is red. The top tenth is white.
    await stage.set("photo-0", photo(100, 100, (x, y) => y < 10 ? WHITE : x < 50 ? RED : BLUE), { width: 1000, height: 1000 });
    const [width, height] = [200, 160];
    for (const frame of [BORDER, PRINT, PAPER]) {
      for (const angle of [0, 90, 180, 25]) {
        for (const gap of [0, 1]) {
          const pixels = show(stage, { frame }, [30, 50, width, height], { gap, background: [0, 0, 0, 1] }, [angle]);
          const [cos, sin] = [Math.cos(angle * Math.PI / 180), Math.sin(angle * Math.PI / 180)];
          const expectAt = (x: number, y: number, color: Color, tolerance = 2) => {
            const [dx, dy] = [x - width / 2, y - height / 2];
            expectPixel(stage, pixels, Math.floor(130 + dx * cos - dy * sin), Math.floor(130 + dx * sin + dy * cos), color, tolerance);
          };
          const area = photoArea(width, height, 0, frame, "rectangle");
          const color: Color = frame.kind === "border" ? GREEN : frame.kind === "print" ? WHITE : [251, 249, 242, 255];
          const [left, top, right, bottom] = [area.x, area.y, width - area.x - area.width, height - area.y - area.height];
          if (left < 7 || bottom < left || (frame.kind === "paper") !== bottom > left * 3) throw new Error("the frame has another shape");
          for (const part of [0.2, 0.5, 0.8]) {
            for (const [x, y] of [[left / 2, part * height], [width - right / 2, part * height], [part * width, top / 2], [part * width, height - bottom / 2]] as const) expectAt(x, y, color);
          }
          for (const y of [0.4, 0.95]) {
            expectAt(area.x + 3, area.y + area.height * y, RED);
            expectAt(area.x + area.width / 2 - 3, area.y + area.height * y, RED);
            expectAt(area.x + area.width / 2 + 3, area.y + area.height * y, BLUE);
            expectAt(area.x + area.width - 3, area.y + area.height * y, BLUE);
          }
          // The crop is that of the photo's area: how much of the white top is left.
          const [, cropY, , cropHeight] = coverCrop(100, 100, area.width, area.height, undefined, "rectangle");
          const whiteUntil = Math.max(0, (10 - cropY) / cropHeight * area.height);
          expectAt(area.x + 20, area.y + whiteUntil + 4, RED);
          if (whiteUntil > 5) expectAt(area.x + 20, area.y + whiteUntil - 4, WHITE);
        }
      }
    }
  },

  async "film has holes on its long sides, a stamp has bites in its edge, tape lies on the paper, and none of them touches the photo"() {
    const stage = openStage(260, 260);
    await stage.set("photo-0", plain(RED));
    /** Colors along a line through the tile. Its ends are measured from the tile's top left corner before it is turned. */
    const along = (frame: PhotoFrame, width: number, height: number, angle: number, from: readonly [number, number], to: readonly [number, number], changes: Partial<Collage> = {}) => {
      const pixels = show(stage, { frame }, [130 - width / 2, 130 - height / 2, width, height], { background: [0, 0, 1, 1], ...changes }, [angle]);
      const [cos, sin] = [Math.cos(angle * Math.PI / 180), Math.sin(angle * Math.PI / 180)];
      return Array.from({ length: 400 }, (_, i) => {
        const x = from[0] + (to[0] - from[0]) * i / 399 - width / 2, y = from[1] + (to[1] - from[1]) * i / 399 - height / 2;
        const at = (Math.floor(130 + x * sin + y * cos) * 260 + Math.floor(130 + x * cos - y * sin)) * 4;
        return [...pixels.subarray(at, at + 3)] as [number, number, number];
      });
    };
    /** More blue than anything that a frame or the photo has. */
    const isBackground = ([red, green, blue]: readonly number[]) => red! < 128 && green! < 128 && blue! > 128;
    const changesIn = (colors: readonly (readonly number[])[]) => colors.filter((color, i) => i > 0 && isBackground(color) !== isBackground(colors[i - 1]!)).length;
    for (const angle of [0, 25, 90]) {
      for (const [width, height] of [[200, 140], [140, 200]] as const) {
        const { x, y } = photoArea(width, height, 0, FILM, "rectangle");
        const [edge, side, isWide] = [Math.max(x, y), Math.min(x, y), width > height];
        for (const across of [edge / 2, 140 - edge / 2]) {
          const holes = along(FILM, width, height, angle, isWide ? [1, across] : [across, 1], isWide ? [width - 1, across] : [across, height - 1]);
          expectNear(changesIn(holes), Math.round(200 / (edge * 0.86)) * 2, 1, `${width} x ${height} film turned ${angle}: edges of holes`);
        }
        const between = along(FILM, width, height, angle, isWide ? [side / 2, edge] : [edge, side / 2], isWide ? [side / 2, height - edge] : [width - edge, side / 2]);
        expectEqual(changesIn(between), 0, "edges of holes in the short sides of film");
      }
      const bites = along(STAMP, 200, 140, angle, [2, 1], [198, 1]);
      const width = photoArea(200, 140, 0, STAMP, "rectangle").x;
      expectNear(changesIn(bites), Math.round(200 / (width * 0.85)) * 2, 4, `edges of bites in a stamp turned ${angle}`);
      const tape = along(TAPE, 200, 140, angle, [100, 0], [100, 40]);
      const edge = photoArea(200, 140, 0, TAPE, "rectangle").x;
      const isTape = ([red, green, blue]: readonly number[]) => green! > 180 && red! < 80 && blue! < 80;
      expectNear(tape.findIndex(isTape) / 10, edge * 0.26, 1.6, "where the tape begins");
      if (!tape.slice(Math.ceil((edge * 2 + 1.5) * 10)).every(([red, green]) => red > 250 && green < 5)) throw new Error("something covers the photo below the tape");
      expectEqual(isBackground(along(TAPE, 200, 140, angle, [12, edge / 2], [14, edge / 2])[200]!), true, "the background beside the tape");
      const underMagnet = along(MAGNET, 200, 140, angle, [100, -4], [100, 36]), paper = photoArea(200, 140, 0, MAGNET, "rectangle").x;
      if (!underMagnet.some(isTape)) throw new Error(`no magnet turned ${angle}`);
      if (!underMagnet.slice(0, 30).every((color) => isBackground(color) || color.every((value) => value > 200))) throw new Error("the magnet reaches past its paper");
      if (!underMagnet.slice(Math.ceil((4 + paper * 3 + 1.5) * 10)).every(([red, green]) => red! > 250 && green! < 5)) throw new Error("the magnet reaches over the photo");
      if (changesIn(along(TORN, 200, 140, angle, [4, 3], [196, 3])) < 6) throw new Error(`the torn edge turned ${angle} is straight`);
    }
    for (const outline of ["circle", "hexagon"] as const) {
      const pixels = show(stage, { frame: STAMP }, [50, 50, 160, 160], { background: [0, 0, 1, 1], outline });
      const edge = Array.from({ length: 2000 }, (_, i) => {
        const [x, y] = [Math.cos(i * Math.PI / 1000), Math.sin(i * Math.PI / 1000)];
        const reach = 78.5 / (outline === "circle" ? 1 : Math.max(Math.abs(x), Math.abs(x) * 0.5 + Math.abs(y)));
        const at = (Math.floor(130 + y * reach) * 260 + Math.floor(130 + x * reach)) * 4;
        return [...pixels.subarray(at, at + 3)];
      });
      if (changesIn(edge) < 60) throw new Error(`a ${outline} has only ${changesIn(edge)} edges of bites`);
    }
    expectEqual(along(FILM, 200, 140, 0, [1, 1], [3, 1], { cornerRadius: 30 }).some(isBackground), false, "a round corner of film");
    expectEqual(changesIn(along(FILM, 200, 140, 0, [1, 133], [199, 133], { captionStrips: { heights: Float32Array.of(24), sizes: Float32Array.of(12), color: [1, 1, 1, 1] } })), 0, "edges of holes behind a caption");
  },

  async "the shadow of cut or taped paper is also in the bites and beside the tape"() {
    const stage = openStage(200, 200);
    await stage.set("photo-0", plain([0, 0, 0, 255]));
    const darkestAlong = (frame: PhotoFrame, angle: number, y: number, from: number, to: number) => {
      const pixels = show(stage, { shadow: { strength: 1, softness: 12, distance: 0 }, frame }, [30, 30, 140, 140], {}, [angle]);
      const [cos, sin] = [Math.cos(angle * Math.PI / 180), Math.sin(angle * Math.PI / 180)];
      const values = Array.from({ length: to - from }, (_, i) => {
        const [dx, dy] = [from + i - 70, y - 70];
        return pixels[(Math.floor(100 + dx * sin + dy * cos) * 200 + Math.floor(100 + dx * cos - dy * sin)) * 4 + 1]!;
      });
      return { darkest: Math.min(...values), lightest: Math.max(...values) };
    };
    for (const angle of [0, 20]) {
      expectNear(darkestAlong(STAMP, angle, 1, 20, 120).darkest, 128, 60, `the shadow in the bites of a stamp turned ${angle}`);
      const edge = photoArea(140, 140, 0, TAPE, "rectangle").x;
      const beside = darkestAlong(TAPE, angle, edge - 2, 15, 25);
      if (beside.lightest > 215) throw new Error(`turned ${angle}: beside the tape, just above the paper, it is ${beside.lightest}`);
    }
  },

  async "a turned photo in paper gets a sharper copy only where it is seen, not where its paper is"() {
    const stage = openStage(200, 200);
    await stage.set("photo-0", photo(64, 64, () => RED), { width: 4096, height: 4096 });
    const { y: narrow, height } = photoArea(200, 200, 0, PAPER, "rectangle");
    const wide = 200 - narrow - height;
    // The wide edge of the paper is below the photo, and turned by half a circle above it.
    for (const [angle, above, below] of [[0, narrow, wide], [180, wide, narrow]] as const) {
      show(stage, { frame: PAPER }, [0, 0, 200, 200], {}, [angle]);
      for (const [edge, isAtTop] of [[above, true], [below, false]] as const) {
        const seen = (narrow + wide) / 2; // Only past the narrow edge there is some of the photo.
        const scale = 200 / seen;
        stage.renderer.setView({ scale, offsetX: -90 * scale, offsetY: isAtTop ? 0 : -(200 - seen) * scale });
        stage.renderer.draw();
        expectEqual(stage.renderer.updateSharperCopies().length, edge < seen ? 1 : 0, `copies asked for at ${angle} degrees at the ${isAtTop ? "top" : "bottom"}`);
      }
      stage.renderer.setView({ scale: 1, offsetX: 0, offsetY: 0 });
    }
  },

  async "a framed photo's sharper copy fits what the frame leaves"() {
    const stage = openStage(400, 300);
    const draw = (x: number, y: number): Color => [x >> 2 & 255, y >> 2 & 255, (x >> 5) + (y >> 5) & 1 ? 255 : 0, 255];
    await stage.set("photo-0", photo(256, 192, (x, y) => draw(x * 4, y * 4)), { width: 1024, height: 768 });
    const style = { frame: PAPER, shadow: SHADOW };
    const blurry = show(stage, style, [20, 20, 360, 250]);
    const [copy] = stage.renderer.updateSharperCopies();
    if (!copy) throw new Error("no sharper copy asked for");
    const bitmap = await photo(copy.copyWidth, copy.copyHeight, (x, y) => draw(copy.x + (x + 0.5) * copy.width / copy.copyWidth | 0, copy.y + (y + 0.5) * copy.height / copy.copyHeight | 0));
    await giveCopy(stage.renderer, copy, bitmap);
    const sharp = stage.pixels();
    // Nothing moves: red and green tell the place in the photo.
    for (let y = 40; y < 230; y += 13) {
      for (let x = 40; x < 360; x += 13) for (const channel of [0, 1]) {
        const at = (y * 400 + x) * 4 + channel;
        expectNear(sharp[at]!, blurry[at]!, 3, `pixel ${x},${y}`);
      }
    }
    expectEqual(stage.renderer.updateSharperCopies().length, 0, "copies still asked for");
    // It asks for what a tile of the photo's own size would.
    const wide = photoArea(360, 100, 0, PAPER, "rectangle");
    const [framed, alone] = [[style, [20, 20, 360, 100]], [undefined, [20, 20, wide.width, wide.height]]].map(([photoStyle, tile]) => {
      stage.renderer.removeThumbnail("photo-0");
      stage.renderer.setThumbnail("photo-0", bitmap, { width: 4096, height: 3072 });
      show(stage, photoStyle as PhotoStyle | undefined, tile as number[]);
      return stage.renderer.updateSharperCopies()[0]!;
    });
    for (const side of ["x", "y", "width", "height", "copyWidth", "copyHeight"] as const) expectNear(framed![side], alone![side], 1, `the copy's ${side}`);
  },

  async "drawing under the photos and then the photos gives the same picture"() {
    const stage = openStage(220, 180);
    const colors = [RED, BLUE, YELLOW, [200, 90, 40, 255]] as const;
    for (const [i, color] of colors.entries()) await stage.set(`photo-${i}`, plain(color));
    const placements = Float32Array.of(15, 20, 100, 80, 80, 60, 90, 90, 150, 10, 60, 45, 40, 110, 70, 60);
    const angles = [0, 14, 0, -8];
    const levels = stackLevels(placements, Float32Array.from(angles));
    expectEqual(new Set(levels).size > 1, true, "photos overlap");
    for (const frame of [undefined, BORDER, PRINT, PAPER, ...LATER_FRAMES]) {
      for (const cornerRadius of [0, 14]) {
        const style = { shadow: SHADOW, ...(frame ? { frame } : {}) };
        const expected = show(stage, style, placements, { cornerRadius, background: [0.8, 0.9, 1, 1] }, angles);
        const picture = new OffscreenCanvas(220, 180).getContext("2d", { willReadFrequently: true })!;
        for (let level = 0; level <= Math.max(...levels); level++) {
          // In tiles, as a graphics card can't draw a large picture at once.
          for (const [x, y] of [[0, 0], [110, 0], [0, 90], [110, 90]] as const) {
            stage.renderer.resize(110, 90, 1);
            stage.renderer.setView({ scale: 1, offsetX: -x, offsetY: -y });
            stage.renderer.drawUnderPhotos(level);
            picture.drawImage(stage.element, x, y);
          }
          levels.forEach((of, i) => {
            if (of !== level) return;
            const [x, y, width, height] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
            const area = photoArea(width, height, cornerRadius, frame, "rectangle");
            picture.save();
            picture.translate(x + width / 2, y + height / 2);
            picture.rotate(angles[i]! * Math.PI / 180);
            picture.fillStyle = `rgb(${colors[i]!.slice(0, 3).join(" ")})`;
            picture.beginPath();
            picture.roundRect(area.x - width / 2, area.y - height / 2, area.width, area.height, area.cornerRadius);
            picture.fill();
            picture.restore();
          });
        }
        stage.renderer.resize(220, 180, 1);
        stage.renderer.setView({ scale: 1, offsetX: 0, offsetY: 0 });
        expectSame(stage.pixels(), expected);
        const actual = picture.getImageData(0, 0, 220, 180).data;
        // The browser smooths slanted edges a little differently, so each value is between those around it.
        // A line can be thinner than a pixel. Then no pixel around it has its whole color, and the difference shows in a few.
        // How many depends on the graphics driver: slanted edges are up to 0.03 pixels apart.
        const mostOff = frame && ["double", "framed", "tape"].includes(frame.kind) ? 40 : 3;
        let off = 0;
        for (let y = 1; y < 179; y++) {
          for (let x = 4; x < 219 * 4; x++) {
            const at = y * 880 + x;
            const around = [-880, 0, 880].flatMap((row) => [-4, 0, 4].map((column) => expected[at + row + column]!));
            const past = Math.max(Math.min(...around) - actual[at]!, actual[at]! - Math.max(...around));
            if (past > 3) off++;
            if (past > mostOff || off > 100) {
              throw new Error(`${frame?.kind}, radius ${cornerRadius}: pixel ${x >> 2},${y} is ${actual[at]}, expected ${expected[at]}`);
            }
          }
        }
      }
    }
  },

  async "each photo keeps the color of its magnet wherever it lies, until one is chosen for all"() {
    const stage = openStage(400, 100);
    const names = Array.from({ length: 12 }, (_, i) => `photo ${i}`);
    for (const id of names) await stage.set(id, plain(RED));
    /** The colors at the magnets, by photo. */
    const colors = (frame: PhotoFrame, shown: readonly string[]) => {
      const pixels = show(stage, { frame }, shown.flatMap((_, i) => [(i % 12) * 33, 0, 32, 90]), {}, undefined, [...shown]);
      return new Map(shown.map((id, i) => {
        const { x } = photoArea(32, 90, 0, frame, "rectangle");
        const at = (Math.floor(x * 1.9) * 400 + i * 33 + 16) * 4;
        return [id, pixels.slice(at, at + 3).join()] as const;
      }));
    };
    const mixed: PhotoFrame = { kind: "magnet", width: 80 };
    const before = colors(mixed, names);
    if (new Set(before.values()).size < 3) throw new Error(`the magnets have only the colors ${[...new Set(before.values())].join(" and ")}`);
    const after = colors(mixed, [...names].reverse());
    for (const id of names) expectEqual(after.get(id), before.get(id), `the magnet of ${id}`);
    expectEqual(new Set(colors({ ...mixed, color: [0, 0, 1, 1] }, names).values()).size, 1, "colors when one is chosen");
  },

  async "a photo shown whole goes past its frame and the canvas, and its frame and shadow stay at its tile"() {
    const stage = openStage(200, 200);
    await stage.set("photo-0", photo(64, 64, (x) => (x % 32 < 16 ? RED : BLUE)), { width: 64, height: 64 });
    await stage.set("photo-1", plain(YELLOW));
    stage.renderer.setView({ scale: 1, offsetX: 40, offsetY: 40 });
    for (const angle of [0, 30]) {
      // Turned, it covers its neighbor a little. Usually the later one is on top.
      const index = angle === 0 ? 0 : 1;
      const inOrder = <T>(shown: T, neighbor: T) => (index === 0 ? [shown, neighbor] : [neighbor, shown]);
      for (const frame of [undefined, BORDER, PRINT, PAPER, ...LATER_FRAMES]) {
        for (const shadow of [undefined, SHADOW]) {
          const collage = collageOf(120, 120, { gap: 1, background: LIGHT, photoStyle: { ...(frame && { frame }), ...(shadow && { shadow }) } });
          const crop = { zoom: 1.5, x: 0.6, y: 0.5 };
          const area = photoArea(80, 60, 0, frame, "rectangle");
          const [sin, cos] = [Math.sin(angle * Math.PI / 180), Math.cos(angle * Math.PI / 180)];
          const [offX, offY] = [area.x + area.width / 2 - 40, area.y + area.height / 2 - 30];
          const middle = [40 + offX * cos - offY * sin, 50 + offX * sin + offY * cos] as const;
          const whole = wholePhotoPlacement(
            { id: "photo-0", width: 64, height: 64, crop }, [middle[0] - area.width / 2, middle[1] - area.height / 2, area.width, area.height], angle, "rectangle");
          const draw = (isWhole: boolean) => {
            stage.renderer.setCollage(
              collage, inOrder("photo-0", "photo-1"), Float32Array.from(inOrder([0, 20, 80, 60], [80, 20, 40, 60]).flat()), Float32Array.from(inOrder(angle, 0)),
              inOrder(crop, undefined), isWhole ? { index, placement: whole } : undefined);
            return stage.pixels();
          };
          const [aloneOnWhite, aloneOnBlack] = [LIGHT, [0, 0, 0, 1] as const].map((background) => {
            stage.renderer.setCollage({ ...collage, background }, ["photo-0"], Float32Array.of(0, 20, 80, 60), Float32Array.of(angle), [crop]);
            return stage.pixels();
          }) as [Uint8Array, Uint8Array];
          const usual = draw(false), pixels = draw(true);
          expectSame(draw(false), usual);
          const at = (picture: Uint8Array, x: number, y: number) => [...picture.subarray((y * 200 + x) * 4, (y * 200 + x) * 4 + 4)];
          let outside = 0;
          for (let y = 1; y < 200; y += 3) {
            for (let x = 1; x < 200; x += 3) {
              const place = `${frame?.kind}, ${shadow ? "shadow" : "no shadow"}, turned ${angle}: pixel ${x},${y}`;
              const along = (toX: number, toY: number) => [(x + 0.5 - toX) * cos + (y + 0.5 - toY) * sin, (y + 0.5 - toY) * cos - (x + 0.5 - toX) * sin] as const;
              const isOnCanvas = x >= 40 && x < 160 && y >= 40 && y < 160;
              const [tileX, tileY] = along(80, 90), [wholeX, wholeY] = along(40 + whole[0] + whole[2] / 2, 40 + whole[1] + whole[3] / 2);
              const past = Math.max(Math.abs(tileX) - 40, Math.abs(tileY) - 30), pastWhole = Math.max(Math.abs(wholeX) - whole[2] / 2, Math.abs(wholeY) - whole[3] / 2);
              const [red, green, blue] = at(pixels, x, y) as [number, number, number];
              // Through a gap in the frame one sees the photo, as beside the frame.
              const isGap = isOnCanvas && at(aloneOnWhite, x, y).some((value, i) => Math.abs(value - at(aloneOnBlack, x, y)[i]!) > 2);
              if (isOnCanvas && past < -1 && isGap) expectEqual(!!frame && GAPS.has(frame.kind) && green <= at(usual, x, y)[1]! + 6, true, `${place} is ${red},${green},${blue}: the gap`);
              else if (isOnCanvas && past < -1) at(usual, x, y).forEach((value, i) => expectNear(at(pixels, x, y)[i]!, value, 6, place));
              else if (pastWhole > 1 && !isOnCanvas) expectPixel(stage, pixels, x, y, [0, 0, 0, 0]);
              else if (pastWhole < -1 && (!isOnCanvas || past > 1)) {
                outside++;
                // Only the shadow darkens it, and only on the canvas.
                if (green > 2) throw new Error(`${place} is ${red},${green},${blue}: not the photo`);
                if (!(isOnCanvas && shadow)) expectNear(red + blue, 255, 2, place);
              }
            }
          }
          if (outside < 100) throw new Error(`only ${outside} pixels of the photo show past its tile`);
        }
      }
    }
  },

  async "a style is one draw for the shadows and one for the photos, uploads no pixels, and comes back after a lost context"() {
    const stage = openStage(200, 150);
    for (const id of ids(20)) await stage.set(id, plain(RED));
    const style = { shadow: SHADOW, frame: PAPER };
    const placements = grid(20, 5, 34, 30, 4);
    const before = show(stage, style, placements);
    const calls = countCalls(stage.gl, ["texImage2D", "texSubImage2D", "texSubImage3D", "texStorage2D", "createTexture", "drawArraysInstanced", "bufferData"]);
    for (let i = 1; i <= 5; i++) show(stage, { shadow: { ...SHADOW, softness: i * 3 }, frame: { ...PAPER, width: i } }, placements);
    expectEqual(calls.drawArraysInstanced, 10, "draws");
    calls.bufferData = 0;
    show(stage, style, placements);
    const uploads = calls.bufferData;
    for (let i = 0; i < 5; i++) {
      stage.renderer.setView({ scale: 1 + i / 10, offsetX: i, offsetY: -i });
      stage.renderer.draw();
    }
    expectEqual(calls.bufferData, uploads, "uploads while panning");
    for (const name of ["texImage2D", "texSubImage2D", "texSubImage3D", "texStorage2D", "createTexture"]) expectEqual(calls[name], 0, name);
    stage.renderer.setView({ scale: 1, offsetX: 0, offsetY: 0 });
    await loseAndRestore(stage);
    expectSame(stage.pixels(), before);
  },

  async "preparing shadows and frames changes nothing on screen, the first style then builds nothing, and a lost context meanwhile does no harm"() {
    const placements = grid(4, 2, 30, 26, 4);
    const greenPhotos = async () => {
      const stage = openStage(70, 60);
      for (const id of ids(4)) await stage.set(id, photo(16, 16, () => GREEN));
      return stage;
    };
    const style = { shadow: SHADOW, frame: PAPER };
    const styled = show(await greenPhotos(), style, placements);
    const stage = await greenPhotos();
    const plain = show(stage, {}, placements);
    const calls = countCalls(stage.gl, ["linkProgram"]);
    await stage.renderer.prepareStyles();
    await stage.renderer.prepareStyles();
    await stage.renderer.prepareShadows();
    expectSame(show(stage, {}, placements), plain);
    expectSame(show(stage, style, placements), styled);
    expectEqual(calls.linkProgram, 2, "programs");
    expectSame(show(stage, { shadow: SHADOW }, placements), show(await greenPhotos(), { shadow: SHADOW }, placements));
    expectEqual(calls.linkProgram, 2, "programs with a shadow alone");
    const other = await greenPhotos();
    const lost = other.renderer.prepareStyles();
    await loseAndRestore(other, () => other.renderer.prepareStyles());
    await lost;
    await other.renderer.prepareStyles();
    expectSame(show(other, style, placements), styled);
  },

  async "on the page, the first shadows wait for one program, and look the same once they have their own"() {
    const placements = grid(4, 2, 30, 26, 4);
    for (const style of [{ shadow: SHADOW, frame: PAPER }, { shadow: SHADOW }]) {
      const stage = openStage(70, 60, 1, undefined, false, { onShapeReady() {} });
      for (const id of ids(4)) await stage.set(id, photo(16, 16, () => GREEN));
      const calls = countCalls(stage.gl, ["linkProgram", "drawArraysInstanced"]);
      const first = show(stage, style, placements);
      expectEqual(calls.linkProgram, 1, "programs");
      const draws = calls.drawArraysInstanced;
      await stage.renderer.prepareShadows();
      expectEqual(calls.linkProgram, 2, "programs with that for shadows");
      calls.drawArraysInstanced = 0;
      stage.renderer.setView({ scale: 1, offsetX: 0, offsetY: 0 });
      stage.renderer.draw();
      expectEqual(calls.drawArraysInstanced, draws! + 1, "draws");
      expectSame(stage.pixels(), first);
      expectSame(show(stage, style, placements), first);
      expectEqual(calls.linkProgram, 2, "programs in the end");
    }
  },

  async "preparing sharper copies changes nothing, leaves nothing behind, and a lost context meanwhile does no harm"() {
    const placements = grid(4, 2, 30, 26, 4);
    const stage = openStage(70, 60);
    for (const id of ids(4)) await stage.set(id, photo(16, 16, () => GREEN));
    const expected = show(stage, {}, placements);
    const kinds = ["Framebuffer", "Texture"];
    const calls = countCalls(stage.gl, ["fenceSync", "deleteSync", ...kinds.flatMap((kind) => [`create${kind}`, `delete${kind}`])]);
    await stage.renderer.prepareSharperCopies();
    expectEqual(calls.deleteSync, calls.fenceSync, "deleted fences");
    for (const kind of kinds) expectEqual(calls[`delete${kind}`], calls[`create${kind}`], `deleted ${kind}s`);
    expectSame(show(stage, {}, placements), expected);
    const lost = stage.renderer.prepareSharperCopies(); // Not awaited: the context is lost meanwhile.
    await loseAndRestore(stage, () => stage.renderer.prepareSharperCopies());
    await lost;
    expectSame(show(stage, {}, placements), expected);
  },

  async "a word that a font drew cuts photos exactly along its map, also zoomed, with an edge, and after a lost context"() {
    const stage = openStage(240, 180);
    await stage.set("photo-0", plain(RED));
    // A ring and a dot above it, in a box that the map fills to its very edge.
    const [columns, lines] = [60, 80];
    const words = [0, 6].map((over) => drawingFrom({ columns, lines, distances: Float32Array.from({ length: columns * lines }, (_, i) => {
      const [x, y] = [i % columns + 0.5, Math.floor(i / columns) + 0.5];
      return Math.min(Math.abs(Math.hypot(x - 30, y - 50) - 22) - 8, Math.hypot(x - 30 - over, y - 8) - 8);
    }) }));
    const check = (drawn: WordDrawing, scale: number, edge: number) => {
      const collage = collageOf(200, 160, { background: LIGHT, layout: { kind: "shape", form: "letters", words: "\u0995", drawn }, ...(edge > 0 && { photoStyle: { frame: { kind: "border", width: 1, edge, color: [0, 1, 0, 1] } } }) });
      stage.renderer.setView({ scale, offsetX: 7, offsetY: 5 });
      stage.renderer.setCollage(collage, ["photo-0"], Float32Array.of(0, 0, 200, 160));
      const pixels = stage.pixels(), figures = figuresOf(collage)!;
      let cut = 0;
      for (let y = 6; y < Math.min(180, 160 * scale + 4); y++) for (let x = 8; x < Math.min(240, 200 * scale + 6); x++) {
        const outside = outsideFigures(figures, (x + 0.5 - 7) / scale, (y + 0.5 - 5) / scale) * scale;
        const covered = Math.min(1, Math.max(0, 0.5 - outside));
        if (covered > 0 && covered < 1) cut++;
        // With an edge, green is there from the outline inward.
        const at = (y * 240 + x) * 4, [red, green] = [pixels[at]!, pixels[at + 1]!];
        const isEdge = edge > 0 && outside > -edge * scale + 1, isPhoto = edge === 0 || outside < -edge * scale - 1;
        if (!isEdge && !isPhoto) continue;
        expectNear(isEdge ? red : green, 255 * (1 - covered), 4, `at ${x}, ${y} with scale ${scale}`);
        expectNear(isEdge ? green : red, 255, 4, `at ${x}, ${y} with scale ${scale}`);
      }
      if (cut < 100) throw new Error("no outline to be seen");
    };
    for (const scale of [0.5, 1, 1.3]) for (const edge of [0, 6]) check(words[0]!, scale, edge);
    check(words[1]!, 1, 0);
    await loseAndRestore(stage);
    await stage.set("photo-0", plain(RED));
    check(words[1]!, 1, 0);
    // Letters with parts of their own have nothing of it left.
    const plainLetters = collageOf(200, 160, { background: LIGHT, layout: { kind: "shape", form: "letters", words: "I" } });
    stage.renderer.setCollage(plainLetters, ["photo-0"], Float32Array.of(0, 0, 200, 160));
    const pixels = stage.pixels(), figures = figuresOf(plainLetters)!;
    for (const [x, y] of [[100, 80], [60, 80], [140, 40]] as const) expectPixel(stage, pixels, x + 7, y + 5, outsideFigures(figures, x, y) < 0 ? RED : WHITE);
  },
};
