import type { FaceBox } from "@quilto/engine";

/** Those models give everybody light skin. This gives each person's own tone back, in `painted`, which has the size of `photo`. Faces are in its pixels. */
export function keepSkinTone(photo: OffscreenCanvas, painted: OffscreenCanvas, faces: readonly FaceBox[]): void {
  if (faces.length === 0) return;
  const { width, height } = photo, context = painted.getContext("2d")!;
  // Without its small details, so that the change has soft edges.
  const small = new OffscreenCanvas(Math.ceil(width / 6), Math.ceil(height / 6)), soft = new OffscreenCanvas(width, height);
  const [smallContext, softContext] = [small.getContext("2d")!, soft.getContext("2d", { willReadFrequently: true })!];
  smallContext.imageSmoothingQuality = softContext.imageSmoothingQuality = "high";
  smallContext.drawImage(photo, 0, 0, small.width, small.height);
  softContext.drawImage(small, 0, 0, width, height);
  const before = softContext.getImageData(0, 0, width, height).data, picture = context.getImageData(0, 0, width, height);
  giveSkinToneBack(before, picture.data, width, height, faces);
  context.putImageData(picture, 0, 0);
}

/** As `keepSkinTone`, with the pixels as `getImageData` gives them. */
export function giveSkinToneBack(before: Uint8ClampedArray, after: Uint8ClampedArray, width: number, height: number, faces: readonly FaceBox[]): void {
  const tones = faces.map((face) => toneOf(before, after, width, height, face));
  for (let y = 0, at = 0; y < height; y++) {
    for (let x = 0; x < width; x++, at += 4) {
      let [all, red, green, blue] = [0, 0, 0, 0];
      let most = 0;
      for (const [i, face] of faces.entries()) {
        const tone = tones[i];
        if (!tone) continue;
        const { gain, skin } = tone;
        const [across, down] = [(x - face.x - face.width / 2) / face.width, (y - face.y - face.height / 2) / face.height];
        const far = Math.hypot(across / 0.56, down / 0.56);
        // All of the face, and skin near it, such as the neck and hands.
        const inFace = 1 - between(0.85, 1.1, far);
        const weight = Math.max(inFace, skinLikeness(before, at) * closeness(before, at, skin) * (1 - between(3, 6, far)));
        if (weight <= 0) continue;
        const near = weight / (0.2 + far * far);
        all += near;
        red += gain[0] * near;
        green += gain[1] * near;
        blue += gain[2] * near;
        most = Math.max(most, weight);
      }
      if (all === 0) continue;
      after[at] = after[at]! * (1 + most * (red / all - 1));
      after[at + 1] = after[at + 1]! * (1 + most * (green / all - 1));
      after[at + 2] = after[at + 2]! * (1 + most * (blue / all - 1));
    }
  }
}

type Color = readonly [red: number, green: number, blue: number];

/** The person's own skin, and by how much the drawn one has to change for it. Undefined when no skin was found, as in black and white. */
function toneOf(before: Uint8ClampedArray, after: Uint8ClampedArray, width: number, height: number, face: FaceBox): { readonly skin: Color; readonly gain: Color } | undefined {
  const places: number[] = [];
  for (let y = Math.max(0, Math.round(face.y + face.height * 0.15)); y < Math.min(height, face.y + face.height * 0.85); y++) {
    for (let x = Math.max(0, Math.round(face.x + face.width * 0.2)); x < Math.min(width, face.x + face.width * 0.8); x++) {
      const at = (y * width + x) * 4;
      if (skinLikeness(before, at) >= 0.5) places.push(at);
    }
  }
  if (places.length < 30) return undefined;
  // The lighter half, without beards and shadows.
  const lights = places.map((at) => lightOf(before, at)).sort((one, other) => one - other), middle = lights[lights.length >> 1]!;
  const lit = places.filter((at) => lightOf(before, at) >= middle);
  const mean = (pixels: Uint8ClampedArray, part: number) => lit.reduce((sum, at) => sum + pixels[at + part]!, 0) / lit.length;
  const skin: Color = [mean(before, 0), mean(before, 1), mean(before, 2)];
  const gain = (part: 0 | 1 | 2) => Math.min(1.3, Math.max(0.1, skin[part] / Math.max(1, mean(after, part))));
  return { skin, gain: [gain(0), gain(1), gain(2)] };
}

const lightOf = (pixels: Uint8ClampedArray, at: number) => 0.299 * pixels[at]! + 0.587 * pixels[at + 1]! + 0.114 * pixels[at + 2]!;

/** From 0 to 1, how near a color is to somebody's skin, in light or in shadow. Walls and wood can have the hue of skin, too. */
function closeness(pixels: Uint8ClampedArray, at: number, [red, green, blue]: Color): number {
  const light = lightOf(pixels, at), ownLight = 0.299 * red + 0.587 * green + 0.114 * blue, share = light / ownLight;
  const apart = Math.hypot(pixels[at]! / light - red / ownLight, pixels[at + 2]! / light - blue / ownLight);
  return between(0.3, 0.5, share) * (1 - between(1.2, 1.4, share)) * (1 - between(0.16, 0.3, apart));
}

/** From 0 to 1, by its hue alone, so that it is the same for light and dark skin. */
function skinLikeness(pixels: Uint8ClampedArray, at: number): number {
  const [red, blue] = [pixels[at]!, pixels[at + 2]!];
  const light = lightOf(pixels, at);
  if (light < 25) return 0;
  const [redder, bluer] = [(red - light) / light, (light - blue) / light];
  return between(0.06, 0.14, redder) * (1 - between(0.55, 0.75, redder)) * between(0.05, 0.14, bluer) * (1 - between(0.75, 0.95, bluer));
}

function between(from: number, to: number, value: number): number {
  const part = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return part * part * (3 - 2 * part);
}
