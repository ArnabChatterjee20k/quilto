import { SOFT_SIDE, type PhotoEffectKind } from "@quilto/engine";

/** The place of each effect in this list is its number in the shader, from 1 on. */
export const EFFECT_KINDS = ["warm-light", "pink-light", "leaves", "dust", "glow", "old-paper", "dots", "two-colors", "rainbow", "soft-lights"] as const satisfies readonly PhotoEffectKind[];
const GLOW = EFFECT_KINDS.indexOf("glow") + 1;

/** How many soft copies of photos lie side by side in one slot of the thumbnails. */
export const SOFT_COLUMNS = 5;

/** Reads the effect of a photo from its four packed numbers: see `packedEffect`. */
export const EFFECT_OF_PHOTO = `
flat in vec4 packedEffect;
int effectKind;
int effectSeed;
float effectStrength;
void readEffect() {
  int packed = int(packedEffect.x);
  effectKind = packed & 15;
  effectSeed = packed >> 4 & 4095;
  effectStrength = float(packed >> 16) / 255.0;
}
/** Of the three tones of a chosen color, or the effect's own. A glow has only the one in the middle, because the others' places say where its soft copy is. */
vec3 toneOr(vec3 own, int i) {
  if (packedEffect.w < 0.0) return own;
  int tone = int(i == 0 ? packedEffect.y : i == 1 ? packedEffect.w : packedEffect.z);
  return vec3(tone >> 16, tone >> 8 & 255, tone & 255) / 255.0;
}
bool hasGlow() { return effectKind == ${GLOW} && packedEffect.z >= 0.0; }
`;

/**
 * One of the four places to look up in a photo's soft copy, in pixels of its slot, and how much it counts. Each lies between two pixels in both directions, so together they
 * are the 16 that the engine takes, with the same weights.
 */
export const SOFT_PLACE = `
vec3 softPlace(int i, vec2 inSlot) {
  int packed = int(packedEffect.y);
  vec2 at = inSlot / vec2((packed & 127) + 1, (packed >> 7 & 127) + 1) * ${SOFT_SIDE}.0 - 0.5;
  vec2 t = fract(at), start = floor(at);
  vec2 w0 = (1.0 - t) * (1.0 - t) * (1.0 - t) / 6.0, w1 = (3.0 * t * t * t - 6.0 * t * t + 4.0) / 6.0, w3 = t * t * t / 6.0;
  vec2 first = w0 + w1;
  vec2 isLater = vec2(i & 1, i >> 1);
  vec2 offset = mix(w1 / first - 1.0, w3 / (1.0 - first) + 1.0, isLater);
  vec2 weight = mix(first, 1.0 - first, isLater);
  int index = packed >> 14;
  return vec3(vec2(index % ${SOFT_COLUMNS}, index / ${SOFT_COLUMNS}) * ${SOFT_SIDE}.0 + clamp(start + offset + 0.5, 0.5, ${SOFT_SIDE}.0 - 0.5), weight.x * weight.y);
}
`;

/**
 * The effects as `addEffect` in the engine lays them over a photo. That one is used for saved pictures, so keep both the same. A check compares them.
 * It works out a grid, and this every pixel.
 */
export const EFFECTS = `
// What stays of the photo's color, and what is added.
vec3 keeps;
vec3 adds;

void cover(vec3 color, float part) {
  keeps *= 1.0 - part;
  adds = mix(adds, color, part);
}
void shade(vec3 by) {
  keeps *= by;
  adds *= by;
}
void light(vec3 color, float much) {
  vec3 kept = 1.0 - clamp(color * much, 0.0, 1.0);
  shade(kept);
  adds += 1.0 - kept;
}
void leak(vec3 color, float much) {
  cover(color, 0.42 * much);
  light(color, 0.8 * much);
}

float numberAt(ivec2 at, int seed) {
  uint hash = uint(at.x + seed * 7919) * 0x9e3779b1u ^ uint(at.y) * 0x85ebca77u;
  hash = (hash ^ hash >> 15) * 0x2c1b3c6du;
  hash = (hash ^ hash >> 12) * 0x297a2d39u;
  return float(hash >> 16) / 65536.0;
}
float numberAt(int x, int y, int seed) { return numberAt(ivec2(x, y), seed); }

float hills(float x, float y, int seed) {
  vec2 point = vec2(x, y), start = floor(point), part = point - start;
  ivec2 at = ivec2(start);
  part *= part * (3.0 - 2.0 * part);
  return mix(mix(numberAt(at, seed), numberAt(at + ivec2(1, 0), seed), part.x), mix(numberAt(at + ivec2(0, 1), seed), numberAt(at + 1, seed), part.x), part.y);
}
float rough(float x, float y, int seed) {
  return 0.55 * hills(x, y, seed) + 0.29 * hills(x * 2.1 + 5.0, y * 2.1, seed + 1) + 0.16 * hills(x * 4.3, y * 4.3 + 7.0, seed + 2);
}
float bell(float from) { return exp(-from * from); }
float seenAt(float size, float pixel) { return smoothstep(0.8, 2.4, size / pixel); }

void warmLight(vec2 at, vec2 halfSize, int seed) {
  float along = at.y / halfSize.y, inside = (at.x + halfSize.x) / (2.0 * halfSize.x);
  float reach = 0.3 + 0.2 * hills(along * 1.1 + 3.0, 0.0, seed) + 0.1 * along;
  float streak = bell((inside - reach * 1.5) / 0.05) * 0.22 * hills(along * 1.6, 9.0, seed);
  leak(toneOr(vec3(1, 0.33, 0.12), 1), min(1.0, bell(inside / reach * 1.265) * 0.95 + streak));
  leak(toneOr(vec3(1, 0.72, 0.3), 2), bell(inside / (reach * 0.45) * 1.265) * 0.8);
}

void pinkLight(vec2 at, vec2 halfSize, int seed) {
  vec2 from = (at + halfSize) * 0.5;
  float away = length(from * vec2(0.9, 1.15)) * (0.86 + 0.28 * hills(atan(from.y, from.x + 0.001) * 2.4, 4.0, seed));
  leak(toneOr(vec3(0.62, 0.2, 0.78), 0), bell(away / 0.702) * 0.7);
  leak(toneOr(vec3(1, 0.3, 0.36), 1), bell(away / 0.474) * 0.8);
  leak(toneOr(vec3(1, 0.78, 0.5), 2), bell(away / 0.245) * 0.95);
}

void leaves(vec2 mirrored, vec2 spot, vec2 halfSize, int seed) {
  vec2 at = vec2(mirrored.x * 0.8 + mirrored.y * 0.6, mirrored.y * 0.8 - mirrored.x * 0.6);
  float open = 1.0;
  for (int i = 0; i < 18; i++) {
    float size = i < 9 ? 0.62 : 0.44;
    int here = seed + (i < 9 ? 5 : 12);
    ivec2 cell = ivec2(floor(at / size)) + ivec2(i % 3 - 1, i / 3 % 3 - 1);
    if (numberAt(cell, here) > 0.62) continue;
    float turn = (numberAt(cell, here + 1) - 0.5) * 1.3;
    vec2 from = at / size - vec2(cell) - vec2(numberAt(cell, here + 2), numberAt(cell, here + 3));
    float along = (from.x * cos(turn) + from.y * sin(turn)) / 0.86, across = abs(from.y * cos(turn) - from.x * sin(turn)) / (0.2 + 0.1 * numberAt(cell, here + 4));
    open *= 1.0 - (1.0 - smoothstep(0.25, 1.3, across + along * along)) * 0.85;
  }
  float sun = open * (0.55 + 0.45 * hills(at.x * 0.9, at.y * 0.9, seed + 3));
  float shaded = (1.0 - open) * mix(0.45, 1.0, smoothstep(0.35, 1.0, length(spot / halfSize + vec2(0, 0.12))));
  shade(1.0 - vec3(0.27, 0.23, 0.2) * shaded);
  shade(1.0 + vec3(0.13, 0.03, -0.17) * sun);
  light(vec3(1, 0.8, 0.42), 0.1 * sun);
}

void softLights(vec2 spot, vec2 halfSize, float pixel, int seed) {
  for (int i = 0; i < 18; i++) {
    float size = i < 9 ? 0.62 : 0.36;
    int here = seed + (i < 9 ? 60 : 71);
    ivec2 cell = ivec2(floor(spot / size)) + ivec2(i / 3 % 3 - 1, i % 3 - 1);
    if (numberAt(cell, here) > 0.5) continue;
    vec2 middle = (vec2(cell) + vec2(numberAt(cell, here + 1), numberAt(cell, here + 2))) * size;
    float outward = smoothstep(0.35, 1.05, length(middle / halfSize));
    float radius = size * (0.22 + 0.24 * numberAt(cell, here + 3)), away = distance(spot, middle);
    float disc = (1.0 - smoothstep(radius - 0.025 - pixel, radius + 0.01 + pixel, away)) * (0.7 + 0.45 * smoothstep(radius * 0.6, radius, away));
    leak(mix(toneOr(vec3(1, 0.62, 0.22), 1), toneOr(vec3(1, 0.84, 0.6), 2), numberAt(cell, here + 4)), disc * (packedEffect.w < 0.0 ? 1.0 : 1.45) * (i < 9 ? 0.5 : 0.44) * outward * (0.5 + numberAt(cell, here + 5)));
  }
}

void rainbow(vec2 at, vec2 halfSize, int seed) {
  vec2 inPhoto = at / halfSize;
  float band = (inPhoto.x * 0.72 + inPhoto.y * 0.42 + 0.1 * at.x * at.x - 0.62 - 0.22 * numberAt(5, 5, seed)) / 0.34 + 0.5;
  float fades = mix(0.45, 1.0, hills(at.y * 0.9 + 4.0, 3.0, seed)) * mix(0.4, 1.0, smoothstep(0.3, 0.9, length(inPhoto)));
  light(vec3(bell((band - 0.12) / 0.24) + 0.45 * bell((band - 1.02) / 0.14), 0.92 * bell((band - 0.42) / 0.24), bell((band - 0.8) / 0.24)), 0.72 * fades);
  light(vec3(1, 0.97, 0.92), 0.2 * bell((band - 0.4) / 0.75) * fades);
}

void oldPaper(vec2 spot, vec2 halfSize, float pixel, int seed) {
  float x = spot.x, y = spot.y;
  keeps = vec3(0.87, 0.85, 0.76);
  adds = vec3(0.15, 0.125, 0.105);
  float stains = rough(x * 1.6 + 8.0, y * 1.6, seed + 20);
  float edge = min(halfSize.x - abs(x), halfSize.y - abs(y)) + 0.09 * (rough(x * 5.0, y * 5.0, seed + 21) - 0.5);
  float worn = 1.0 - smoothstep(-0.03, 0.2, edge);
  float fibres = (hills(x * 24.0, y * 6.0, seed + 22) - 0.5) * seenAt(0.042, pixel) + (hills(x * 5.0, y * 21.0, seed + 23) - 0.5) * seenAt(0.048, pixel);
  shade((1.0 - 0.14 * smoothstep(0.45, 0.75, stains) + 0.09 * fibres) * mix(vec3(1, 0.98, 0.89), vec3(0.8, 0.7, 0.54), worn));
  vec2 fold = (vec2(numberAt(1, 1, seed), numberAt(1, 2, seed)) - 0.5) * 0.7 * halfSize + 0.012 * vec2(hills(y * 3.0, 1.0, seed), hills(x * 3.0, 2.0, seed));
  float width = max(0.018, pixel);
  float down = bell((x - fold.x) / width) * smoothstep(0.2, 0.7, hills(y * 4.0, 5.0, seed + 24)), across = bell((y - fold.y) / width) * smoothstep(0.2, 0.7, hills(x * 4.0, 6.0, seed + 24));
  light(vec3(0.9, 0.86, 0.76), 0.3 * max(down, across));
}

float dust(vec2 spot, vec2 halfSize, float pixel, float speck, int seed) {
  float much = mix(0.2, 1.0, smoothstep(120.0, 700.0, 2.0 / speck)), white = 0.0; // roomForDust in the engine
  for (int i = 0; i < 18; i++) {
    float size = i < 9 ? 0.17 : 0.075, wide = i < 9 ? 0.012 : 0.0065;
    int here = seed + (i < 9 ? 30 : 40);
    ivec2 cell = ivec2(floor(spot / size)) + ivec2(i % 3 - 1, i / 3 % 3 - 1);
    if (numberAt(cell, here) > (i < 9 ? 0.34 : 0.2) * much) continue;
    float away = distance(spot, (vec2(cell) + vec2(numberAt(cell, here + 3), numberAt(cell, here + 4))) * size), round = numberAt(cell, here + 5);
    float radius = max(wide * (0.3 + round * round), pixel * 0.5);
    white += (1.0 - smoothstep(radius - pixel * 0.5, radius + pixel * 0.8, away)) * (0.4 + 0.6 * numberAt(cell, here + 6)) * min(1.0, wide / pixel);
  }
  for (int i = 0; i < 2; i++) {
    if (numberAt(2, i, seed + 50) < (i == 0 ? 0.7 : 0.25) * much) {
      vec2 from = spot - (vec2(numberAt(13, i, seed), numberAt(14, i, seed)) * 2.0 - 1.0) * halfSize;
      float radius = 0.07 + 0.12 * numberAt(15, i, seed), turned = abs(fract(atan(from.y, from.x) / 6.2832 + numberAt(16, i, seed) + 1.0) - 0.5) * 2.0;
      float line = 1.0 - smoothstep(0.002, 0.002 + pixel * 1.4, abs(length(from * vec2(1, 1.0 + 0.5 * numberAt(17, i, seed))) - radius));
      white += 0.7 * line * (1.0 - smoothstep(0.3, 0.42, turned));
    }
    if (numberAt(3, i, seed + 50) < (i == 0 ? 0.6 : 0.3) * much) {
      float from = spot.x - (numberAt(18, i, seed) * 2.0 - 1.0) * halfSize.x - 0.012 * hills(spot.y * 1.4, float(i), seed + 51);
      white += 0.45 * (1.0 - smoothstep(0.001, 0.001 + pixel * 1.3, abs(from))) * smoothstep(0.5, 0.72, hills(spot.y * 1.3 + float(i) * 9.0, 2.0, seed + 52));
    }
  }
  return min(0.92, white);
}

vec3 dotted(vec3 color, vec2 spot, float pixel, float speck) {
  float pitch = max(0.034, speck * 5.0), soft = min(1.0, 1.1 * pixel / pitch) + 0.05, lightness = dot(color, vec3(0.299, 0.587, 0.114));
  vec2 from = 2.0 * abs(fract(vec2(spot.x + spot.y, spot.y - spot.x) * 0.70711 / pitch) - 0.5);
  from *= from * (3.0 - 2.0 * from);
  float share = 1.0 - clamp(0.05 + lightness * 1.02, 0.0, 1.0);
  float inked = (1.0 - smoothstep(share - soft, share + soft, 0.5 * (from.x + from.y))) * smoothstep(0.0, 0.08, share);
  if (packedEffect.w >= 0.0) {
    vec3 ink = toneOr(vec3(0), 1);
    return mix(mix(vec3(0.99, 0.97, 0.91), ink, 0.12), ink, inked);
  }
  float strongest = max(max(color.r, color.g), max(color.b, 0.001));
  vec3 pure = mix(vec3(0.42, 0.4, 0.44), color / strongest * (0.3 + 0.7 * color / strongest), smoothstep(0.03, 0.2, strongest));
  return mix(mix(mix(vec3(0.99, 0.97, 0.91), pure, 0.42), pure * vec3(0.5, 0.42, 0.5), inked), color, 0.45 * smoothstep(0.034, 0.07, pitch));
}

vec3 inTwoColors(vec3 color) {
  float lightness = dot(color, vec3(0.299, 0.587, 0.114)), curved = lightness + 0.5 * lightness * (1.0 - lightness) * (1.0 - lightness);
  vec3 middle = toneOr(vec3(0.86, 0.29, 0.46), 1);
  return curved < 0.5 ? mix(toneOr(vec3(0.13, 0.08, 0.36), 0), middle, curved * 2.0) : mix(middle, toneOr(vec3(1, 0.9, 0.74), 2), curved * 2.0 - 1.0);
}

vec3 veiled(vec3 color) { return color * mix(vec3(1), keeps, effectStrength) + adds * effectStrength; }

/** Comes before all changes of the colors, as in a lens. Takes and gives a premultiplied color. */
vec4 glowing(vec4 photo, vec3 own) {
  if (photo.a == 0.0) return photo;
  keeps = vec3(1);
  adds = vec3(0);
  shade(vec3(0.88, 0.87, 0.86));
  vec3 near = packedEffect.w < 0.0 ? own : mix(own, max(max(own.r, own.g), own.b) * toneOr(own, 1), 0.75);
  cover(near, 0.16);
  light(near, 0.15 + 0.6 * smoothstep(0.12, 0.8, dot(own, vec3(0.299, 0.587, 0.114))));
  return vec4(clamp(veiled(photo.rgb / photo.a) + roundingAt(ivec2(gl_FragCoord.x, elementPx.y - gl_FragCoord.y) - ivec2(floor(viewPx.yz))), 0.0, 1.0) * photo.a, photo.a);
}

/** All others. The place is in the photo, from -1 to 1, and half the photo's size in pixels. */
vec4 effected(vec4 photo, vec2 inPhoto, vec2 halfSizeOfPhotoPx) {
  if (photo.a == 0.0 || placeInAtlas < 0 || effectKind == 0 || effectKind == ${GLOW}) return photo;
  float pixel = 1.0 / max(min(halfSizeOfPhotoPx.x, halfSizeOfPhotoPx.y), 1e-3), speck = speckPx * pixel;
  vec2 halfSize = halfSizeOfPhotoPx * pixel, spot = inPhoto * halfSize;
  vec2 mirrored = spot * vec2(numberAt(1, 0, effectSeed) < 0.5 ? -1 : 1, numberAt(2, 0, effectSeed) < 0.5 ? -1 : 1);
  vec3 color = photo.rgb / photo.a;
  keeps = vec3(1);
  adds = vec3(0);
  switch (effectKind) {
    case 1: warmLight(mirrored, halfSize, effectSeed); break;
    case 2: pinkLight(mirrored, halfSize, effectSeed); break;
    case 3: leaves(mirrored, spot, halfSize, effectSeed); break;
    case 4:
      keeps = vec3(0.88, 0.87, 0.855);
      adds = vec3(0.075, 0.07, 0.065);
      break;
    case 6:
      oldPaper(spot, halfSize, pixel, effectSeed);
      color = mix(color, vec3(dot(color, vec3(0.299, 0.587, 0.114))), 0.3 * effectStrength);
      break;
    case 7: color = mix(color, dotted(color, spot, pixel, speck), effectStrength); break;
    case 8: color = mix(color, inTwoColors(color), effectStrength); break;
    case 9: rainbow(mirrored, halfSize, effectSeed); break;
    case 10: softLights(spot, halfSize, pixel, effectSeed); break;
  }
  color = veiled(color);
  if (effectKind == 4) color += (1.0 - color) * vec3(1, 0.97, 0.9) * dust(spot, halfSize, pixel, speck, effectSeed) * effectStrength;
  ivec2 place = ivec2(gl_FragCoord.x, elementPx.y - gl_FragCoord.y) - ivec2(floor(viewPx.yz));
  return vec4(clamp(color + roundingAt(place), 0.0, 1.0) * photo.a, photo.a);
}
`;
