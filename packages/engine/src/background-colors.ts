import type { Color, ColorStop, GradientBackground, MeshBackground } from "./background.ts";
import type { CanvasSize, Point } from "./collage.ts";
import { oklabFromSrgb, srgbFromOklab } from "./oklab.ts";

/**
 * The gradient's colors as a row of premultiplied sRGB RGBA texels, for a linearly filtered float
 * texture: sample it at the gradient position, clamped to its edges. Premultiplied, because
 * filtering averages neighboring texels, and a transparent one must not add its color.
 *
 * Nothing sharper than one texel survives: a hard edge blurs over 1 / texels of the gradient,
 * and a narrower band can be missed.
 *
 * Colors mix in OKLab, on a path halfway between the straight line and the shorter arc around
 * the hue circle. The line alone passes through grey between opposite hues. The arc alone gives
 * a rainbow, and tints quiet pairs such as cream and pale blue with green. Halfway, the middle
 * of two opposites keeps half their chroma, and similar hues mix the same either way. The less
 * color an end has, the straighter the path.
 */
export function gradientRamp(stops: readonly ColorStop[], texels = 256): Float32Array {
  const ramp = new Float32Array(texels * 4);
  let next = 0;
  for (let i = 0; i < texels; i++) {
    const position = (i + 0.5) / texels;
    while (next < stops.length && stops[next]!.position <= position) next++;
    const before = stops[next - 1] ?? stops[next];
    const after = stops[next] ?? before;
    if (!before || !after) break;
    const span = after.position - before.position;
    const [red, green, blue, alpha] =
      span > 0 && next > 0 ? mixColors(before.color, after.color, (position - before.position) / span) : before.color;
    ramp.set([red * alpha, green * alpha, blue * alpha, alpha], i * 4);
  }
  return ramp;
}

function mixColors(from: Color, to: Color, amount: number): Color {
  const alpha = from[3] + (to[3] - from[3]) * amount;
  if (alpha <= 0) return [0, 0, 0, 0];
  // Weighing by alpha keeps the color of a transparent stop from showing.
  const weight = (amount * to[3]) / alpha;
  const [fromLightness, fromA, fromB] = oklabFromSrgb(from[0], from[1], from[2]);
  const [toLightness, toA, toB] = oklabFromSrgb(to[0], to[1], to[2]);
  const fromChroma = Math.hypot(fromA, fromB);
  const toChroma = Math.hypot(toA, toB);
  const fromHue = Math.atan2(fromB, fromA);
  const toHue = Math.atan2(toB, toA);
  const turn = toHue - fromHue - Math.PI * 2 * Math.round((toHue - fromHue) / (Math.PI * 2));

  const mix = (start: number, end: number) => start + (end - start) * weight;
  const lightness = mix(fromLightness, toLightness);
  const arcHue = fromHue + turn * weight;
  const arcChroma = mix(fromChroma, toChroma);
  // The hue of a near-grey end is barely visible, so it must not steer the mix: no arc up to chroma 0.02.
  const arcShare = Math.min(0.5, Math.max(0, (Math.min(fromChroma, toChroma) - 0.02) * 12.5));
  const [red, green, blue] = srgbFromOklab([
    lightness,
    mix(fromA, toA) * (1 - arcShare) + arcChroma * Math.cos(arcHue) * arcShare,
    mix(fromB, toB) * (1 - arcShare) + arcChroma * Math.sin(arcHue) * arcShare,
  ]);
  return [red, green, blue, alpha];
}

/**
 * Where a gradient runs, in canvas pixels. For canvas point p, its position is
 * dot(p - start, end - start) / dot(end - start, end - start) on a line,
 * and distance(p, center) / radius on a circle.
 */
export type GradientExtent =
  | { readonly kind: "line"; readonly start: Point; readonly end: Point }
  | { readonly kind: "circle"; readonly center: Point; readonly radius: number };

export function gradientExtent(gradient: GradientBackground, canvas: CanvasSize): GradientExtent {
  const { width, height } = canvas;
  if (gradient.kind === "radial-gradient") {
    const center = { x: gradient.x * width, y: gradient.y * height };
    const farthest = Math.hypot(Math.max(center.x, width - center.x), Math.max(center.y, height - center.y));
    return { kind: "circle", center, radius: farthest * gradient.radius };
  }
  const angle = (gradient.angle * Math.PI) / 180;
  const across = Math.sin(angle);
  const down = -Math.cos(angle);
  // Long enough that the first and last colors land exactly on two opposite corners.
  const half = (Math.abs(across) * width + Math.abs(down) * height) / 2;
  return {
    kind: "line",
    start: { x: width / 2 - across * half, y: height / 2 - down * half },
    end: { x: width / 2 + across * half, y: height / 2 + down * half },
  };
}

/** Higher keeps mesh colors more apart, lower melts them together. */
export const meshSharpness = 3;

/** Eight floats per point, two vec4: x, y, 0, alpha, then OKLab lightness, a, b and chroma. */
export function meshUniforms(points: MeshBackground["points"]): Float32Array {
  const uniforms = new Float32Array(points.length * 8);
  points.forEach(({ x, y, color }, i) => {
    const [lightness, a, b] = oklabFromSrgb(color[0], color[1], color[2]);
    uniforms.set([x, y, 0, color[3], lightness, a, b, Math.hypot(a, b)], i * 8);
  });
  return uniforms;
}

/**
 * The mesh color at a canvas fraction, straight, not premultiplied like gradientRamp: the
 * reference for a shader that reads the same uniforms.
 *
 * Each point weighs exp(-meshSharpness * distance²) times its alpha. The weighted mean is
 * taken in OKLab, because hues of more than two colors have no order to go around in. Opposite
 * hues cancel out in that mean, so its chroma is then raised toward the mean chroma.
 */
export function meshColorAt(uniforms: Float32Array, x: number, y: number): Color {
  let total = 0;
  let visible = 0;
  let lightness = 0;
  let a = 0;
  let b = 0;
  let chroma = 0;
  for (let i = 0; i < uniforms.length; i += 8) {
    const distanceSquared = (uniforms[i]! - x) ** 2 + (uniforms[i + 1]! - y) ** 2;
    const reach = Math.exp(-meshSharpness * distanceSquared);
    const weight = reach * uniforms[i + 3]!;
    total += reach;
    visible += weight;
    lightness += weight * uniforms[i + 4]!;
    a += weight * uniforms[i + 5]!;
    b += weight * uniforms[i + 6]!;
    chroma += weight * uniforms[i + 7]!;
  }
  if (visible <= 0) return [0, 0, 0, 0];
  // kept is 1 where the hues agree and 0 where they cancel. 2 - kept restores without a jump at 0.
  const kept = chroma > 0 ? Math.hypot(a, b) / chroma : 1;
  const raise = (2 - kept) / visible;
  const [red, green, blue] = srgbFromOklab([lightness / visible, a * raise, b * raise]);
  return [red, green, blue, visible / total];
}
