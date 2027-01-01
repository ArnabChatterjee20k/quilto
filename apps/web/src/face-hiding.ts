import type { FaceBox } from "@quilto/engine";

/** Points across a face that is looked at. So few that nothing of the eyes, the nose or the mouth can come through. */
const GRID = 72;
/** What is looked at, in times of the face's box. */
const AROUND = 1.7;

const between = (from: number, to: number, value: number) => {
  const part = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return part * part * (3 - 2 * part);
};

/**
 * Leaves only smooth skin of a face, with the light that lies on it. Hair, neck and clothes stay. `box` is in pixels, from the forehead to the chin.
 * The person's own pixels are written over, so nothing of the face is left in the picture.
 */
export function hideFace(context: OffscreenCanvasRenderingContext2D, box: FaceBox): void {
  const side = Math.max(box.width * 1.25, box.height) * AROUND, left = box.x + box.width / 2 - side / 2, top = box.y + box.height / 2 - side / 2;
  const small = new OffscreenCanvas(GRID, GRID), smallContext = small.getContext("2d", { willReadFrequently: true })!;
  smallContext.imageSmoothingQuality = "high";
  smallContext.drawImage(context.canvas, left, top, side, side, 0, 0, GRID, GRID);
  const image = smallContext.getImageData(0, 0, GRID, GRID), { data } = image;
  const [reachX, reachY] = [box.width / side * GRID * 0.5, box.height / side * GRID * 0.5];
  /** From the middle, 1 at the sides of the box. */
  const farAt = (i: number) => Math.hypot((i % GRID + 0.5 - GRID / 2) / reachX, (Math.floor(i / GRID) + 0.5 - GRID / 2) / reachY);

  // The usual color between the forehead and the mouth, by light and by hue.
  const middle = Array.from({ length: GRID * GRID }, (_, i) => i).filter((i) => data[i * 4 + 3]! > 0 && farAt(i) < 0.75);
  if (middle.length === 0) return;
  const lightAt = (i: number) => 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!;
  const hueAt = (i: number, channel: number) => data[i * 4 + channel]! / (data[i * 4]! + data[i * 4 + 1]! + data[i * 4 + 2]! + 1);
  const usual = (valueAt: (i: number) => number, place: number) => middle.map(valueAt).sort((one, other) => one - other)[Math.floor(middle.length * place)]!;
  const [light, red, blue] = [usual(lightAt, 0.65), usual((i) => hueAt(i, 0), 0.5), usual((i) => hueAt(i, 2), 0.5)];
  const skin = new Float32Array(GRID * GRID);
  for (let i = 0; i < skin.length; i++) {
    if (data[i * 4 + 3] === 0) continue; // Beyond the edge of the photo.
    const away = Math.hypot(hueAt(i, 0) - red, hueAt(i, 2) - blue), lighter = lightAt(i) / Math.max(light, 1);
    skin[i] = (1 - between(0.05, 0.11, away)) * between(0.42, 0.68, lighter) * (1 - between(1.5, 1.9, lighter));
  }

  // Skin from side to side, and from the topmost to the lowest. What lies between is the face, whatever it is: eyes, glasses, a beard.
  const isIn = new Uint8Array(GRID * GRID);
  for (const [step, next] of [[1, GRID], [GRID, 1]] as const) for (let line = 0; line < GRID; line++) {
    const places = Array.from({ length: GRID }, (_, i) => line * next + i * step).filter((i) => skin[i]! > 0.5 && farAt(i) < 1.25);
    if (places.length > 1) for (let i = places[0]!; i <= places.at(-1)!; i += step) isIn[i]!++;
  }
  /** Under the chin, so that the face ends somewhere. */
  const shadows = new Float32Array(GRID * GRID);
  const covers = new Float32Array(GRID * GRID), known = new Float32Array(GRID * GRID);
  for (let i = 0; i < covers.length; i++) {
    const far = farAt(i);
    // All of the box is always covered, also where the skin has another color, as in a reflection, and when something lies before it.
    covers[i] = Math.max(isIn[i] === 2 ? 1 - between(1.14, 1.3, far) : 0, 1 - between(1.06, 1.16, far));
    const low = between(0.35, 0.7, (Math.floor(i / GRID) + 0.5 - GRID / 2) / reachY);
    shadows[i] = low * between(1.08, 1.14, far) * (1 - between(1.34, 1.6, far)) * Math.max(skin[i]!, isIn[i] === 2 ? 1 : 0);
    // Beards and the shadows beside the nose are darker than the skin is.
    known[i] = skin[i]! ** 2 * between(0.7, 1, lightAt(i) / Math.max(light, 1)) * (1 - between(0.95, 1.2, far)) + 1e-5;
  }

  // Each point takes the skin around it, so the light on the face stays and what was in it goes.
  const weights = smoothed(known, GRID * 0.085), cover = smoothed(covers, 0.9), shadow = smoothed(shadows, 0.5);
  const channels = [0, 1, 2].map((channel) => smoothed(known.map((weight, i) => weight * data[i * 4 + channel]!), GRID * 0.085));
  for (let i = 0; i < covers.length; i++) {
    for (let channel = 0; channel < 3; channel++) data[i * 4 + channel] = channels[channel]![i]! / weights[i]! * (1 - 0.3 * shadow[i]!);
    data[i * 4 + 3] = Math.max(between(0.35, 0.65, cover[i]!), shadow[i]!) * 255;
  }
  smallContext.putImageData(image, 0, 0);
  context.save();
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(small, left, top, side, side);
  context.restore();
}

function smoothed(values: Float32Array, deviation: number): Float32Array {
  const reach = Math.ceil(deviation * 2.5), weights = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-0.5 * ((i - reach) / deviation) ** 2));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let from = values;
  for (const [step, next] of [[1, GRID], [GRID, 1]] as const) {
    const to = new Float32Array(values.length);
    for (let line = 0; line < GRID; line++) for (let i = 0; i < GRID; i++) {
      let sum = 0;
      for (let k = -reach; k <= reach; k++) sum += from[line * next + Math.min(GRID - 1, Math.max(0, i + k)) * step]! * weights[k + reach]!;
      to[line * next + i * step] = sum / total;
    }
    from = to;
  }
  return from;
}
