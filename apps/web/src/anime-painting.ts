import type { FaceBox } from "@quilto/engine";

/** The longer side of a painted photo, in pixels. Less than most photos have, so that small things in them are gone for good. */
export const ANIME_SIZE = 1280;

type Color = readonly [red: number, green: number, blue: number];
type Context = OffscreenCanvasRenderingContext2D;

const lightOf = (red: number, green: number, blue: number) => 0.299 * red + 0.587 * green + 0.114 * blue;

/** Paints everything as flat areas with ink lines, in place. `pixels` is as `getImageData` gives it. */
export function paintFlat(pixels: Uint8ClampedArray, width: number, height: number): void {
  const reach = Math.max(2, Math.round(Math.max(width, height) / 250));
  smoothIntoAreas(pixels, width, height, reach);
  smoothIntoAreas(pixels, width, height, Math.max(2, Math.round(reach * 0.6)));
  const ink = inkLines(pixels, width, height);
  for (let i = 0, at = 0; i < width * height; i++, at += 4) {
    const [red, green, blue] = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!];
    const light = lightOf(red, green, blue) / 255;
    // A few steps of light with short ways between them, and a little brighter in the middle, as painted backgrounds are.
    const steps = light * 7, whole = Math.floor(steps), part = steps - whole;
    const stepped = (whole + Math.min(1, Math.max(0, (part - 0.3) / 0.4))) / 7;
    const aim = Math.pow(0.35 * light + 0.65 * stepped, 0.84);
    const shade = (1 - ink[i]! * 0.72) * 255;
    for (let channel = 0; channel < 3; channel++) pixels[at + channel] = (aim + (pixels[at + channel]! / 255 - light) * 1.4) * shade;
  }
}

/** Each pixel takes the mean of the calmest of the four squares around it, so areas get flat and their edges stay sharp. */
function smoothIntoAreas(pixels: Uint8ClampedArray, width: number, height: number, reach: number): void {
  const across = width + 1;
  // Sums of all that is above and to the left. They run over, and differences between them are right all the same.
  const sums = Array.from({ length: 4 }, () => new Uint32Array(across * (height + 1)));
  for (let y = 0, at = 0; y < height; y++) {
    const row = [0, 0, 0, 0];
    for (let x = 0; x < width; x++, at += 4) {
      const [red, green, blue] = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!];
      const light = Math.round(lightOf(red, green, blue));
      row[0]! += red; row[1]! += green; row[2]! += blue; row[3]! += light * light;
      const here = (y + 1) * across + x + 1;
      for (let i = 0; i < 4; i++) sums[i]![here] = sums[i]![here - across]! + row[i]!;
    }
  }
  const [reds, greens, blues, squares] = sums as [Uint32Array, Uint32Array, Uint32Array, Uint32Array];
  for (let y = 0, at = 0; y < height; y++) for (let x = 0; x < width; x++, at += 4) {
    let calmest = Infinity;
    for (let square = 0; square < 4; square++) {
      const left = square & 1 ? x : Math.max(0, x - reach), right = square & 1 ? Math.min(width, x + reach + 1) : x + 1;
      const top = square & 2 ? y : Math.max(0, y - reach), bottom = square & 2 ? Math.min(height, y + reach + 1) : y + 1;
      const a = top * across + left, b = top * across + right, c = bottom * across + left, d = bottom * across + right;
      const count = (right - left) * (bottom - top);
      const red = ((reds[d]! - reds[b]! - reds[c]! + reds[a]!) >>> 0) / count;
      const green = ((greens[d]! - greens[b]! - greens[c]! + greens[a]!) >>> 0) / count;
      const blue = ((blues[d]! - blues[b]! - blues[c]! + blues[a]!) >>> 0) / count;
      const unrest = ((squares[d]! - squares[b]! - squares[c]! + squares[a]!) >>> 0) / count - lightOf(red, green, blue) ** 2;
      if (unrest >= calmest) continue;
      calmest = unrest;
      pixels[at] = red; pixels[at + 1] = green; pixels[at + 2] = blue;
    }
  }
}

/** From 0 to 1, where something darker begins. */
function inkLines(pixels: Uint8ClampedArray, width: number, height: number): Float32Array {
  const light = new Float32Array(width * height);
  for (let i = 0; i < light.length; i++) light[i] = lightOf(pixels[i * 4]!, pixels[i * 4 + 1]!, pixels[i * 4 + 2]!);
  const near = blurred(light, width, height, 1), far = blurred(light, width, height, Math.max(2, Math.round(Math.max(width, height) / 420)));
  for (let i = 0; i < light.length; i++) light[i] = Math.min(1, Math.max(0, (far[i]! - near[i]! - 5) / 14));
  return light;
}

function blurred(values: Float32Array, width: number, height: number, reach: number): Float32Array {
  let from = values;
  for (const [step, length, next, lines] of [[1, width, width, height], [width, height, 1, width]] as const) {
    const to = new Float32Array(values.length);
    for (let line = 0; line < lines; line++) {
      const start = line * next, valueAt = (i: number) => from[start + Math.min(length - 1, Math.max(0, i)) * step]!;
      let sum = 0;
      for (let i = -reach; i <= reach; i++) sum += valueAt(i);
      for (let i = 0; i < length; i++) {
        to[start + i * step] = sum / (2 * reach + 1);
        sum += valueAt(i + reach + 1) - valueAt(i - reach);
      }
    }
    from = to;
  }
  return from;
}

const css = (color: Color, opacity = 1) => `rgb(${color.map(Math.round).join(" ")} / ${opacity})`;
const mixed = (one: Color, other: Color, part: number) => one.map((value, i) => value + (other[i]! - value) * part) as unknown as Color;
const INK: Color = [44, 26, 40];
const EYES: readonly Color[] = [[74, 128, 214], [64, 156, 120], [150, 92, 190], [176, 104, 52], [58, 150, 176], [196, 82, 110]];

/** The color that most of this part has: the mean of its middle half by light. Undefined outside the picture. */
function usualColor(pixels: Uint8ClampedArray, width: number, height: number, part: FaceBox): Color | undefined {
  const found: [light: number, color: Color][] = [];
  const [left, top, right, bottom] = [Math.max(0, part.x), Math.max(0, part.y), Math.min(width, part.x + part.width), Math.min(height, part.y + part.height)];
  const step = Math.max(1, Math.sqrt(Math.max(0, right - left) * Math.max(0, bottom - top)) / 24);
  for (let y = top; y < bottom; y += step) for (let x = left; x < right; x += step) {
    const at = (Math.floor(y) * width + Math.floor(x)) * 4;
    const color: Color = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!];
    found.push([lightOf(...color), color]);
  }
  if (found.length < 4) return undefined;
  const middle = found.sort(([one], [other]) => one - other).slice(Math.floor(found.length / 4), Math.ceil(found.length * 0.75));
  return [0, 1, 2].map((i) => middle.reduce((sum, [, color]) => sum + color[i]!, 0) / middle.length) as unknown as Color;
}

export interface FaceColors {
  readonly skin: Color;
  readonly hair: Color;
}

/** Only these two come from the person. Everything else of the new face is made up. */
export function colorsOfFace(pixels: Uint8ClampedArray, width: number, height: number, { x, y, width: wide, height: high }: FaceBox): FaceColors {
  const skin = usualColor(pixels, width, height, { x: x + wide * 0.2, y: y + high * 0.42, width: wide * 0.6, height: high * 0.34 }) ?? [200, 160, 135];
  const above = usualColor(pixels, width, height, { x: x + wide * 0.25, y: y - high * 0.16, width: wide * 0.5, height: high * 0.14 }) ?? [70, 50, 45];
  // Without hair, or with very bright light behind, the head above is no color for hair.
  const isLikeSkin = above.reduce((sum, value, i) => sum + Math.abs(value - skin[i]!), 0) < 60;
  return { skin, hair: isLikeSkin ? mixed(skin, INK, 0.72) : above };
}

/** `box` is in pixels, from the forehead to the chin. Faces with the same `variety` look alike, whoever it was. */
export function drawAnimeFace(context: Context, box: FaceBox, { skin, hair }: FaceColors, variety: number): void {
  const high = Math.max(box.height, box.width * 1.15) * 1.1;
  const wide = Math.max(box.width, box.height * 0.76) * 1.16;
  context.save();
  context.translate(box.x + box.width / 2, box.y + box.height / 2 + high * 0.01);
  context.scale(wide / 2, high / 2); // From here on the face reaches from -1 to 1.
  context.lineJoin = context.lineCap = "round";
  const painted = mixed(skin, [255, 238, 226], 0.16), skinShade = mixed(painted, [150, 60, 80], 0.24);
  const line = mixed(skin, INK, 0.78), hairShade = mixed(hair, INK, 0.45), hairShine = mixed(hair, [255, 255, 255], 0.34);
  const shape = (draw: () => void, fill?: string | CanvasGradient, stroke?: string, lineWidth = 0.035) => {
    context.beginPath();
    draw();
    if (fill) { context.fillStyle = fill; context.fill(); }
    if (stroke) { context.strokeStyle = stroke; context.lineWidth = lineWidth; context.stroke(); }
  };
  const outline = () => {
    context.moveTo(-0.97, -0.5);
    context.bezierCurveTo(-1.02, 0.1, -0.9, 0.5, -0.55, 0.78);
    context.quadraticCurveTo(-0.22, 1.03, 0, 1.03);
    context.quadraticCurveTo(0.22, 1.03, 0.55, 0.78);
    context.bezierCurveTo(0.9, 0.5, 1.02, 0.1, 0.97, -0.5);
    context.bezierCurveTo(0.9, -1.25, -0.9, -1.25, -0.97, -0.5);
  };
  // All the hair, so that nothing of the person's own is left around the face.
  shape(() => {
    context.moveTo(-1.02, 0.72);
    context.quadraticCurveTo(-1.34, 0.5, -1.3, -0.3);
    context.bezierCurveTo(-1.26, -1.72, 1.26, -1.72, 1.3, -0.3);
    context.quadraticCurveTo(1.34, 0.5, 1.02, 0.72);
    context.quadraticCurveTo(0.7, 0.5, 0, 0.5);
    context.quadraticCurveTo(-0.7, 0.5, -1.02, 0.72);
  }, css(mixed(hair, INK, 0.16)), css(hairShade), 0.05);
  shape(outline, css(painted), css(line), 0.045);
  context.save();
  shape(outline);
  context.clip();
  // The shadow of the hair, and a softer one at one side.
  shape(() => { context.moveTo(-1.2, -1.3); context.lineTo(1.2, -1.3); context.lineTo(1.1, -0.1); context.quadraticCurveTo(0, -0.42, -1.1, -0.1); }, css(skinShade, 0.8));
  shape(() => { context.moveTo(1.1, -0.4); context.quadraticCurveTo(0.72, 0.4, 0.3, 1.1); context.lineTo(1.2, 1.1); }, css(skinShade, 0.45));
  for (const side of [-1, 1]) {
    const blush = context.createRadialGradient(side * 0.58, 0.42, 0, side * 0.58, 0.42, 0.26);
    blush.addColorStop(0, css([240, 96, 110], 0.5));
    blush.addColorStop(1, css([240, 96, 110], 0));
    shape(() => context.ellipse(side * 0.58, 0.42, 0.26, 0.17, 0, 0, Math.PI * 2), blush);
  }
  context.restore();

  const isLaughing = variety % 4 === 2;
  for (const side of [-1, 1]) drawEye(context, shape, side, EYES[variety % EYES.length]!, mixed(hair, INK, 0.5), isLaughing);
  shape(() => { context.moveTo(0.02, 0.36); context.quadraticCurveTo(0.07, 0.43, -0.01, 0.45); }, undefined, css(line, 0.7), 0.035);
  if (variety % 3 === 0 || isLaughing) {
    shape(() => { context.moveTo(-0.2, 0.6); context.quadraticCurveTo(0, 0.67, 0.2, 0.6); context.quadraticCurveTo(0.14, 0.86, 0, 0.86); context.quadraticCurveTo(-0.14, 0.86, -0.2, 0.6); }, css([150, 42, 56]), css(line), 0.035);
    shape(() => context.ellipse(0, 0.8, 0.09, 0.045, 0, 0, Math.PI * 2), css([240, 120, 124]));
  } else shape(() => { context.moveTo(-0.16, 0.66); context.quadraticCurveTo(0, 0.77, 0.16, 0.66); }, undefined, css(line), 0.045);

  drawFringe(context, shape, variety, css(hair), css(hairShade), css(hairShine, 0.75));
  context.restore();
  if (Math.max(...skin) - Math.min(...skin) > 8) return;
  context.save(); // In a black and white photo, the face is that, too.
  context.globalCompositeOperation = "saturation";
  context.fillStyle = "#808080";
  context.fillRect(box.x + box.width / 2 - wide * 0.7, box.y + box.height / 2 - high * 0.9, wide * 1.4, high * 1.5);
  context.restore();
}

type Shape = (draw: () => void, fill?: string | CanvasGradient, stroke?: string, lineWidth?: number) => void;

function drawEye(context: Context, shape: Shape, side: number, iris: Color, lash: Color, isClosed: boolean): void {
  const [x, y] = [side * 0.44, 0.13];
  shape(() => { context.moveTo(x - 0.2, y - 0.37); context.quadraticCurveTo(x + side * 0.02, y - 0.46, x + 0.2, y - 0.37); }, undefined, css(lash), 0.05);
  if (isClosed) return shape(() => { context.moveTo(x - 0.22, y + 0.06); context.quadraticCurveTo(x, y - 0.2, x + 0.22, y + 0.06); }, undefined, css(lash), 0.075);
  const white = () => context.ellipse(x, y, 0.225, 0.27, 0, 0, Math.PI * 2);
  shape(white, "#fffdfb");
  context.save();
  shape(white);
  context.clip();
  const color = context.createLinearGradient(0, y - 0.25, 0, y + 0.27);
  color.addColorStop(0, css(mixed(iris, INK, 0.72)));
  color.addColorStop(0.55, css(iris));
  color.addColorStop(1, css(mixed(iris, [255, 255, 255], 0.55)));
  shape(() => context.ellipse(x - side * 0.02, y + 0.02, 0.165, 0.245, 0, 0, Math.PI * 2), color, css(mixed(iris, INK, 0.75)), 0.025);
  shape(() => context.ellipse(x - side * 0.02, y + 0.02, 0.07, 0.11, 0, 0, Math.PI * 2), css(mixed(iris, INK, 0.88)));
  shape(() => context.rect(x - 0.3, y - 0.3, 0.6, 0.12), css(INK, 0.3));
  context.restore();
  shape(() => context.ellipse(x - 0.06, y - 0.09, 0.055, 0.07, 0, 0, Math.PI * 2), "#fff");
  shape(() => context.ellipse(x + 0.06, y + 0.12, 0.028, 0.035, 0, 0, Math.PI * 2), "#fff");
  shape(() => { // The upper lashes, thicker to the outside.
    context.moveTo(x - side * 0.22, y - 0.1);
    context.quadraticCurveTo(x - side * 0.05, y - 0.35, x + side * 0.2, y - 0.17);
    context.lineTo(x + side * 0.31, y - 0.15);
    context.lineTo(x + side * 0.235, y - 0.02);
    context.quadraticCurveTo(x + side * 0.08, y - 0.25, x - side * 0.22, y - 0.1);
  }, css(lash), css(lash), 0.02);
}

/** Strands over the forehead and beside the cheeks. Each one ends in a point. */
const FRINGES: readonly (readonly (readonly [x: number, y: number])[])[] = [
  [[-0.72, -0.05], [-0.46, -0.42], [-0.3, -0.12], [-0.06, -0.46], [0.12, -0.1], [0.34, -0.44], [0.56, -0.1], [0.78, -0.4]],
  [[-0.66, -0.2], [-0.5, -0.48], [-0.1, -0.16], [-0.02, -0.56], [0.1, -0.62], [0.46, -0.3], [0.7, -0.12], [0.8, -0.36]],
  [[-0.74, -0.16], [-0.56, -0.38], [-0.44, -0.18], [-0.22, -0.4], [-0.02, -0.2], [0.2, -0.4], [0.42, -0.18], [0.76, -0.34]],
];

function drawFringe(context: Context, shape: Shape, variety: number, hair: string, shade: string, shine: string): void {
  const points = FRINGES[variety % FRINGES.length]!, mirror = variety % 2 === 0 ? 1 : -1;
  context.scale(mirror, 1);
  shape(() => {
    context.moveTo(-1.1, -0.55);
    context.quadraticCurveTo(-1.16, 0.1, -0.98, 0.5); // The lock beside the cheek.
    context.quadraticCurveTo(-0.92, 0.1, -0.86, -0.3);
    for (let i = 0; i < points.length; i += 2) {
      const [tip, between] = [points[i]!, points[i + 1]!];
      context.quadraticCurveTo(tip[0] - 0.1, tip[1] - 0.16, tip[0], tip[1]);
      context.quadraticCurveTo(tip[0] + 0.02, tip[1] - 0.2, between[0], between[1]);
    }
    context.quadraticCurveTo(0.92, 0.1, 0.98, 0.5);
    context.quadraticCurveTo(1.16, 0.1, 1.1, -0.55);
    context.bezierCurveTo(1.06, -1.6, -1.06, -1.6, -1.1, -0.55);
  }, hair);
  shape(() => {
    for (const [x, y] of points.filter((_, i) => i % 2 === 1)) { context.moveTo(x, y); context.quadraticCurveTo(x * 0.85, y - 0.24, x * 0.62, y - 0.5); }
  }, undefined, shade, 0.03);
  shape(() => { context.moveTo(-0.76, -0.78); context.quadraticCurveTo(-0.1, -1.14, 0.6, -0.86); }, undefined, shine, 0.07);
}
