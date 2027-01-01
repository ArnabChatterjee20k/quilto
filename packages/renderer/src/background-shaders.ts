import { glowForms, type GlowForm } from "@quilto/engine";

/** One triangle over the whole target. The scissor limits it to the canvas. */
export const BACKGROUND_VERTEX_SHADER = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1, 0, 1);
}`;

export const SHAPE_KINDS = { solid: 0, line: 1, circle: 2, mesh: 3, dots: 4, lines: 5, checks: 6, picture: 7, blurred: 8, grid: 9, waves: 10, zigzag: 11, gingham: 12, hearts: 13, stars: 14, scales: 15, confetti: 16, linen: 17, paper: 18, lights: 19, paws: 20, lattice: 21, blossoms: 22, postmarks: 23, mirrors: 24, surface: 25 } as const;

const PRECISION = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D; // Without this a device may round the colors of gradients to 8 bits, which shows as bands.
`;

const LINEAR_LIGHT = `
vec3 linearFromSrgb(vec3 color) {
  return mix(color / 12.92, pow((color + 0.055) / 1.055, vec3(2.4)), vec3(greaterThan(color, vec3(0.04045))));
}
vec3 srgbFromLinear(vec3 color) {
  return mix(color * 12.92, 1.055 * pow(max(color, 0.0), vec3(1.0 / 2.4)) - 0.055, vec3(greaterThan(color, vec3(0.0031308))));
}
vec4 linearLight(vec4 drawn) {
  return drawn.a > 0.0 ? vec4(linearFromSrgb(drawn.rgb / drawn.a) * drawn.a, drawn.a) : vec4(0);
}
`;

const OVER = `
vec4 over(vec4 top, vec4 bottom) {
  return top + bottom * (1.0 - top.a);
}
`;

/** What every program for a background starts with. */
const CANVAS = `
uniform float elementHeightPx;
uniform vec3 viewPx;
uniform vec2 canvasSize;
uniform float grain;
uniform float checkerPx; // side of one check, 0 for no checkerboard
out vec4 result;
${OVER}
// Hash by Mark Jarzynski and Marc Olano, "Hash Functions for GPU Rendering" (pcg3d). Integers, so it never drifts.
uvec3 hash(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}

/** Gaussian with mean 0 and deviation 1, one value per cell of 2^level canvas pixels. */
float speck(vec2 point, float level) {
  vec2 random = vec2(hash(uvec3(uvec2(point * exp2(-level)), uint(level))).xy) / 4294967296.0;
  return sqrt(-2.0 * log(max(random.x, 1e-9))) * cos(6.283185307 * random.y);
}

/** Specks stay with the canvas. Shrunk, larger cells stand for many specks, so they never flicker while panning. */
float grainAt(vec2 point) {
  float shrink = min(1.0, viewPx.x);
  float level = max(0.0, -log2(shrink) - 0.15);
  float next = smoothstep(0.0, 0.25, fract(level));
  float value = speck(point, floor(level));
  if (next > 0.0) value = mix(value, speck(point, floor(level) + 1.0), next) / length(vec2(next, 1.0 - next));
  return value * shrink * 0.1 * grain;
}
`;

/** Draws what backgroundAt returns for a point of the canvas. */
const MAIN = `
void main() {
  // From the canvas's top left corner. Everything below depends only on this, so tiles of an export fit together.
  vec2 at = vec2(gl_FragCoord.x, elementHeightPx - gl_FragCoord.y) - viewPx.yz;
  vec2 endPx = canvasSize * viewPx.x;
  // The canvas's last pixel shows what is just inside it.
  vec2 point = min(max(at, 0.5), max(endPx - 0.5, 0.0)) / viewPx.x;

  vec4 drawn = backgroundAt(point);
  if (grain > 0.0 && drawn.a > 0.0) drawn.rgb = clamp(drawn.rgb / drawn.a + grainAt(point), 0.0, 1.0) * drawn.a;
  if (checkerPx > 0.0) {
    ivec2 check = ivec2(floor(at / checkerPx));
    drawn = over(drawn, vec4(vec3(((check.x + check.y) & 1) == 0 ? 1.0 : 0.88), 1));
  }
  // Under half a step of an 8-bit color: it hides the steps in quiet gradients and leaves plain colors alone.
  drawn += (float(hash(uvec3(uvec2(max(at, 0.0)), 97u)).x) / 4294967296.0 - 0.5) * 0.99 / 255.0;
  result = vec4(min(drawn.rgb, drawn.a), drawn.a);
}
`;

// Colors are premultiplied sRGB from here on, unless a name says otherwise.
const PICTURE = `
uniform sampler2D picture;
uniform vec4 pictureArea; // x, y, width and height of one copy, in canvas pixels
uniform bool isTiled;
uniform vec4 color;
`;

export const BACKGROUND_FRAGMENT_SHADER = `${PRECISION}
${CANVAS}
uniform int kind;
uniform sampler2D colors; // the gradient's ramp, the mesh or the surface
uniform sampler2D blurredPicture;
uniform vec4 blurredArea; // scale and start of a canvas pixel in it
uniform vec4 surfaceArea; // the same for the surface
uniform vec3 surfaceTint; // what its linear light is multiplied by
uniform vec4 gradientLine; // start and end; for a circle its center and radius
uniform vec4 shapeColor;
uniform vec2 patternTurn; // cosine and sine
uniform float spacing;
uniform float shapeSize;
${LINEAR_LIGHT}
${PICTURE}
/** The picture over its color. pxPerCanvasPixel is the scale it is drawn at. */
vec4 pictureAt(vec2 point, float pxPerCanvasPixel) {
  vec2 inArea = point - pictureArea.xy;
  vec2 texelsPerPx = vec2(textureSize(picture, 0)) / (pictureArea.zw * pxPerCanvasPixel);
  vec4 texel = textureLod(picture, inArea / pictureArea.zw, max(0.0, log2(max(texelsPerPx.x, texelsPerPx.y))));
  if (!isTiled) {
    vec2 covered = clamp(min(inArea, pictureArea.zw - inArea) * pxPerCanvasPixel + 0.5, 0.0, 1.0);
    texel *= covered.x * covered.y;
  }
  return over(texel, color);
}

/** Total length of the pieces of width shapeSize, centered on every period-th number, from minus infinity up to x. */
float lengthUpTo(float x, float period) {
  float periods = x / period + 0.5;
  float whole = floor(periods);
  return whole * shapeSize + clamp((periods - whole - 0.5) * period + shapeSize * 0.5, 0.0, shapeSize);
}

/** The share of a pixel around x that those pieces cover. Exact, so pieces that touch show no seam. */
float shareCovered(float x, float period, float pixel) {
  return (lengthUpTo(x + pixel * 0.5, period) - lengthUpTo(x - pixel * 0.5, period)) / pixel;
}

/** Evenly from 0 to 1, the same for a cell each time. */
vec3 randomIn(vec2 cell, uint salt) {
  return vec3(hash(uvec3(uvec2(ivec2(floor(cell))), salt))) / 4294967296.0;
}

/** Quiet noise from 0 to 1 with a mean of a half, about one bump per unit. Too small to see, it is its mean. */
float noise(vec2 at, uint salt, float pixel) {
  vec2 part = smoothstep(0.0, 1.0, fract(at));
  at = floor(at); // Right before a whole number, adding 1 would round up to the one after next.
  float value = mix(
    mix(randomIn(at, salt).x, randomIn(at + vec2(1, 0), salt).x, part.x),
    mix(randomIn(at + vec2(0, 1), salt).x, randomIn(at + 1.0, salt).x, part.x), part.y);
  return mix(value, 0.5, smoothstep(0.4, 1.0, pixel));
}

/** Threads 1 thick, side by side along x, each uneven along its way: how strong here, and 1 for every second one, -1 for the others. */
vec2 threads(vec2 at, uint salt, float pixel) {
  float first = floor(at.x - pixel * 0.5);
  float isNext = clamp((at.x + pixel * 0.5 - first - 1.0) / pixel, 0.0, 1.0);
  float way = at.y * 0.12;
  float part = smoothstep(0.0, 1.0, fract(way));
  way = floor(way); // As in noise.
  vec2 strong = mix(
    vec2(randomIn(vec2(first, way), salt).x, randomIn(vec2(first + 1.0, way), salt).x),
    vec2(randomIn(vec2(first, way + 1.0), salt).x, randomIn(vec2(first + 1.0, way + 1.0), salt).x), part);
  return vec2(mix(strong.x, strong.y, isNext), (1.0 - 2.0 * mod(first, 2.0)) * (1.0 - 2.0 * isNext));
}

/** How far outside a heart that is 1 wide. */
float outsideHeart(vec2 at) {
  at = vec2(abs(at.x), -at.y * 1.02 + 0.44) * 1.21;
  float past = at.x + at.y > 1.0 ? length(at - vec2(0.25, 0.75)) - 0.353553
    : min(length(at - vec2(0, 1)), length(at - 0.5 * max(at.x + at.y, 0.0))) * sign(at.x - at.y);
  return past / 1.21;
}

/** How far outside a star with five points and a width of 1. */
float outsideStar(vec2 at) {
  at.y = 0.05 - at.y; // So that it is as far from the upper as from the lower side of its tile.
  float turn = mod(atan(at.x, at.y) + 0.628318531, 1.256637061) - 0.628318531;
  at = length(at) * vec2(abs(sin(turn)), cos(turn)) - vec2(0, 0.5257);
  // The side from the point to the inner corner, which is 0.45 as far out.
  const vec2 side = vec2(0.13906, -0.33430);
  at -= side * clamp(dot(at, side) / dot(side, side), 0.0, 1.0);
  return length(at) * (at.x < 0.0 ? -1.0 : 1.0); // Never 0 on the line through a point.
}

/** How far outside a paw print that is 1 wide. */
float outsidePaw(vec2 at) {
  at.x = abs(at.x);
  float toes = min(length((at - vec2(0.15, -0.3)) * vec2(1.25, 1)) - 0.155, length((at - vec2(0.39, -0.05)) * vec2(1.25, 1)) - 0.135);
  float pad = max(length(at - vec2(0, 0.2)) - 0.25, -length(at - vec2(0, 0.68)) + 0.3);
  return min(toes, min(pad, length(at - vec2(0.15, 0.3)) - 0.13));
}

/** How far outside a blossom with five round petals that is 1 wide. Its middle is open. */
float outsideBlossom(vec2 at) {
  float turn = mod(atan(at.x, -at.y) + 0.628318531, 1.256637061) - 0.628318531;
  float away = length(at);
  float petal = length(away * vec2(sin(turn), cos(turn)) - vec2(0, 0.29)) - 0.195;
  return max(petal, 0.13 - away);
}

/** How much of a pixel a line covers. away is how far its middle is. Also right for lines thinner than a pixel. */
float lineCovered(float away, float wide, float pixel) {
  return clamp((wide * 0.5 - away) / pixel + 0.5, 0.0, 1.0) - clamp((-wide * 0.5 - away) / pixel + 0.5, 0.0, 1.0);
}

/** How much of a pixel the lines of a postmark cover, round or with four corners, that is 1 wide. */
float postmarkCovered(vec2 at, bool isRound, float pixel) {
  const float line = 0.022;
  float away = isRound ? length(at) - 0.5 : max(abs(at.x) - 0.5, abs(at.y) - 0.3);
  float covered = max(lineCovered(abs(away + line), line, pixel), lineCovered(abs(away + line + 0.14), line, pixel));
  covered = max(covered, lineCovered(abs(abs(at.y) - 0.075), line, pixel) * clamp((-0.2 - away) / pixel + 0.5, 0.0, 1.0));
  if (!isRound) return covered;
  // Short strokes in place of letters between the two lines.
  float stroke = abs(fract(atan(at.y, at.x) * 3.501408748) - 0.5) * 0.13;
  return max(covered, lineCovered(stroke, line, pixel) * lineCovered(abs(away + 0.085), 0.07, pixel));
}

/** Postmarks in tiles. In a case of a switch, Direct3D's compiler on Windows fails on this loop, and the page loses its graphics. */
float postmarksCovered(vec2 at, float pixel, float isMerged) {
  float covered = 0.0;
  for (int i = 0; i < 9; i++) {
    vec2 cell = floor(at) + vec2(i % 3, i / 3) - 1.0;
    vec2 fromCell = at - cell - 0.5;
    if (dot(fromCell, fromCell) > 1.0) continue; // No mark reaches farther.
    vec3 place = randomIn(cell, 15u), look = randomIn(cell, 16u);
    float turn = (place.z - 0.5) * 1.2, wide = shapeSize * (0.7 + 0.3 * look.z);
    vec2 inMark = (fromCell - (place.xy - 0.5) * (1.0 - shapeSize * 0.8)) / max(wide, 1e-3) * mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
    covered = max(covered, (0.35 + 0.65 * look.y) * postmarkCovered(inMark, look.x < 0.65, pixel / max(wide, 1e-3)));
  }
  return mix(covered, 0.078 * shapeSize * shapeSize, isMerged);
}

/** The shapes that came later, in tiles. */
float laterCoverage(vec2 at, float pixel) {
  float isMerged = smoothstep(0.35, 0.7, pixel); // Too small to tell apart, shapes become their average.
  if (kind == ${SHAPE_KINDS.postmarks}) return postmarksCovered(at, pixel, isMerged);
  switch (kind) {
    case ${SHAPE_KINDS.grid}:
    case ${SHAPE_KINDS.gingham}: {
      vec2 both = vec2(shareCovered(at.x, 1.0, pixel), shareCovered(at.y, 1.0, pixel));
      return kind == ${SHAPE_KINDS.grid} ? both.x + both.y - both.x * both.y : (both.x + both.y) * 0.5;
    }
    case ${SHAPE_KINDS.waves}: {
      float turn = fract(at.x) * 6.283185307;
      return shareCovered(at.y - 0.16 * sin(turn), 1.0, pixel * length(vec2(1, 1.00531 * cos(turn))));
    }
    case ${SHAPE_KINDS.zigzag}: return shareCovered(at.y - 0.25 + abs(fract(at.x) - 0.5), 1.0, pixel * 1.414213562);
    case ${SHAPE_KINDS.hearts}:
    case ${SHAPE_KINDS.stars}: {
      float row = floor(at.y + 0.5);
      vec2 inTile = vec2(fract(at.x + 0.5 * mod(row, 2.0) + 0.5) - 0.5, at.y - row) / max(shapeSize, 1e-3);
      float past = kind == ${SHAPE_KINDS.hearts} ? outsideHeart(inTile) : outsideStar(inTile);
      return mix(clamp(0.5 - past * shapeSize / pixel, 0.0, 1.0), (kind == ${SHAPE_KINDS.hearts} ? 0.6 : 0.367) * shapeSize * shapeSize, isMerged);
    }
    case ${SHAPE_KINDS.scales}: {
      float rim = 0.0;
      float first = floor(at.y * 2.0) + 2.0;
      // From the front one back, until one covers what is behind it.
      for (float row = first; row > first - 4.0; row--) {
        float x = fract(at.x + 0.5 * mod(row, 2.0) + 0.5) - 0.5;
        float past = length(vec2(x, at.y - row * 0.5)) - 0.5;
        rim = max(rim, clamp(0.5 - past / pixel, 0.0, 1.0) * clamp((past + shapeSize * 0.25) / pixel + 0.5, 0.0, 1.0));
        if (past < -pixel * 0.5) break;
      }
      return mix(rim, 0.785398163 * shapeSize * (1.0 - shapeSize * 0.25), isMerged);
    }
    case ${SHAPE_KINDS.confetti}: {
      float covered = 0.0;
      // No piece reaches farther than the four cells around a point.
      for (int i = 0; i < 4; i++) {
        vec2 cell = floor(at - 0.5) + vec2(i % 2, i / 2);
        vec3 place = randomIn(cell, 5u);
        vec3 look = randomIn(cell, 6u);
        float turn = place.z * 6.283185307;
        vec2 inPiece = (at - cell - 0.5 - (place.xy - 0.5) * 0.7) * mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
        vec2 reach = shapeSize * 0.5 * (look.x < 0.4 ? vec2(0.55) : vec2(1, 0.38));
        float past = look.x < 0.4 ? length(inPiece) - reach.x : max(abs(inPiece.x) - reach.x, abs(inPiece.y) - reach.y);
        covered = mix(covered, 0.35 + 0.65 * look.y, clamp(0.5 - past / pixel, 0.0, 1.0));
      }
      return mix(covered, 0.23 * shapeSize * shapeSize, isMerged);
    }
    case ${SHAPE_KINDS.lights}: {
      float light = 0.0;
      for (int i = 0; i < 4; i++) {
        vec2 cell = floor(at - 0.5) + vec2(i % 2, i / 2);
        vec3 place = randomIn(cell, 12u);
        float radius = shapeSize * 0.5 * (0.25 + 0.75 * place.z);
        float away = length(at - cell - 0.5 - (place.xy - 0.5) * (1.0 - shapeSize)) / radius;
        float strength = 0.15 + 0.75 * pow(randomIn(cell, 13u).x, 2.0);
        // A bright middle in a wide glow.
        light += strength * (0.55 * (1.0 - smoothstep(0.3, 1.0, away)) + 0.75 * (1.0 - smoothstep(0.24, 0.34 + pixel / radius, away)));
      }
      return mix(min(light, 1.0), 0.042 * shapeSize * shapeSize, isMerged);
    }
    case ${SHAPE_KINDS.paws}: {
      float row = floor(at.y + 0.5), column = floor(at.x + 0.5 * mod(row, 2.0) + 0.5);
      vec2 inTile = vec2(at.x + 0.5 * mod(row, 2.0) - column, at.y - row) / max(shapeSize, 1e-3);
      float turn = mod(row, 2.0) < 0.5 ? 0.4 : -0.35;
      inTile *= mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
      return mix(clamp(0.5 - outsidePaw(inTile) * shapeSize / pixel, 0.0, 1.0), 0.45 * shapeSize * shapeSize, isMerged);
    }
    case ${SHAPE_KINDS.lattice}: {
      // Stars with eight points that touch, each two squares over each other. Crosses are left between them.
      vec2 inTile = abs(fract(at + 0.5) - 0.5);
      float past = min(max(inTile.x, inTile.y), (inTile.x + inTile.y) * 0.707106781) - 0.353553391;
      float lines = max(lineCovered(abs(past), shapeSize, pixel), 0.6 * lineCovered(abs(past + 0.1), shapeSize * 0.6, pixel));
      return mix(lines, min(0.95, (4.1 - 1.4 * shapeSize) * shapeSize), isMerged);
    }
    case ${SHAPE_KINDS.blossoms}: {
      float row = floor(at.y + 0.5), column = floor(at.x + 0.5 * mod(row, 2.0) + 0.5);
      vec3 look = randomIn(vec2(column, row), 14u);
      float turn = look.x * 6.283185307, wide = shapeSize * (0.6 + 0.4 * look.y);
      vec2 inTile = vec2(at.x + 0.5 * mod(row, 2.0) - column, at.y - row) / max(wide, 1e-3) * mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
      return mix(clamp(0.5 - outsideBlossom(inTile) * wide / pixel, 0.0, 1.0), 0.36 * shapeSize * shapeSize, isMerged);
    }
    case ${SHAPE_KINDS.mirrors}: {
      float bright = 0.12 + 0.88 * pow(randomIn(floor(at + 0.5), 17u).x, 4.0);
      return mix(bright, 0.296, isMerged) * shareCovered(at.x, 1.0, pixel) * shareCovered(at.y, 1.0, pixel);
    }
    case ${SHAPE_KINDS.linen}: {
      // Threads as thick as an eighth of a tile, over and under each other.
      vec2 along = threads(at.yx * 8.0, 7u, pixel * 8.0);
      vec2 across = threads(at * 8.0 + 40.0, 8u, pixel * 8.0);
      float contrast = 1.0 - smoothstep(1.0, 2.5, pixel * 8.0);
      return clamp(0.5 + ((along.x + across.x - 1.0) * 0.75 + along.y * across.y * 0.1) * contrast, 0.0, 1.0) * shapeSize;
    }
    case ${SHAPE_KINDS.paper}: {
      float cloud = noise(at * 1.3, 9u, pixel * 1.3) * 0.35 + noise(at * 5.0, 10u, pixel * 5.0) * 0.3 + noise(at * 13.0, 11u, pixel * 13.0) * 0.35;
      return clamp((cloud - 0.5) * 1.5 + 0.4, 0.0, 1.0) * shapeSize;
    }
  }
  return 0.0;
}

float patternCoverage(vec2 point) {
  vec2 fromCenter = (point - canvasSize * 0.5) * mat2(patternTurn.x, patternTurn.y, -patternTurn.y, patternTurn.x) / spacing;
  float pixel = 1.0 / (spacing * viewPx.x);
  vec2 inPair = fromCenter - floor(fromCenter * 0.5) * 2.0; // two tiles, to keep the parity and the precision
  if (kind == ${SHAPE_KINDS.lines}) return shareCovered(inPair.y, 1.0, pixel);
  if (kind == ${SHAPE_KINDS.checks}) {
    vec2 even = vec2(shareCovered(inPair.x, 2.0, pixel), shareCovered(inPair.y, 2.0, pixel));
    vec2 odd = vec2(shareCovered(inPair.x - 1.0, 2.0, pixel), shareCovered(inPair.y - 1.0, 2.0, pixel));
    return even.x * even.y + odd.x * odd.y;
  }
  if (kind != ${SHAPE_KINDS.dots}) return laterCoverage(fromCenter, pixel);
  vec2 inTile = abs(fromCenter - floor(fromCenter + 0.5));
  float radius = shapeSize * 0.5;
  // Dots never overlap, so the ones a pixel touches add up.
  float covered = 0.0;
  for (int i = 0; i < 4; i++) {
    covered += clamp((radius - length(inTile - vec2(i & 1, i >> 1))) / pixel + 0.5, 0.0, 1.0);
  }
  // Dots too small to tell apart become their average.
  return mix(min(covered, 1.0), 0.785398163 * shapeSize * shapeSize, smoothstep(0.35, 0.7, pixel));
}

vec4 backgroundAt(vec2 point) {
  switch (kind) {
    case ${SHAPE_KINDS.line}: {
      vec2 along = gradientLine.zw - gradientLine.xy;
      return texture(colors, vec2(dot(point - gradientLine.xy, along) / dot(along, along), 0.5));
    }
    case ${SHAPE_KINDS.circle}: return texture(colors, vec2(distance(point, gradientLine.xy) / gradientLine.z, 0.5));
    case ${SHAPE_KINDS.mesh}: {
      // The first and last texel are exactly on the edges of the canvas.
      vec2 texels = vec2(textureSize(colors, 0));
      return texture(colors, (point / canvasSize * (texels - 1.0) + 0.5) / texels);
    }
    case ${SHAPE_KINDS.dots}:
    case ${SHAPE_KINDS.lines}:
    case ${SHAPE_KINDS.checks}:
    case ${SHAPE_KINDS.grid}:
    case ${SHAPE_KINDS.waves}:
    case ${SHAPE_KINDS.zigzag}:
    case ${SHAPE_KINDS.gingham}:
    case ${SHAPE_KINDS.hearts}:
    case ${SHAPE_KINDS.stars}:
    case ${SHAPE_KINDS.scales}:
    case ${SHAPE_KINDS.confetti}:
    case ${SHAPE_KINDS.linen}:
    case ${SHAPE_KINDS.paper}:
    case ${SHAPE_KINDS.lights}:
    case ${SHAPE_KINDS.lattice}:
    case ${SHAPE_KINDS.blossoms}:
    case ${SHAPE_KINDS.postmarks}:
    case ${SHAPE_KINDS.mirrors}:
    case ${SHAPE_KINDS.paws}: return over(shapeColor * patternCoverage(point), color);
    case ${SHAPE_KINDS.picture}: return pictureAt(point, viewPx.x);
    case ${SHAPE_KINDS.surface}: {
      vec4 there = texture(colors, point * surfaceArea.xy + surfaceArea.zw);
      vec3 tinted = there.rgb * mix(vec3(1), surfaceTint, there.a);
      // In a lighter color, what would be brighter than white still shows its shape.
      vec3 soft = min(tinted, 0.7) + 0.3 * (1.0 - exp(-max(tinted - 0.7, 0.0) / 0.3));
      float lighter = clamp(max(surfaceTint.r, max(surfaceTint.g, surfaceTint.b)) - 1.0, 0.0, 1.0);
      return vec4(srgbFromLinear(min(mix(tinted, soft, lighter), 1.0)), 1);
    }
    case ${SHAPE_KINDS.blurred}: return texture(blurredPicture, point * blurredArea.xy + blurredArea.zw);
  }
  return color;
}

${MAIN}`;

/**
 * Draws the picture over its color as premultiplied linear light. The target shows the canvas from borderPx on, and
 * around it a continuation of its edge pixels.
 */
export const PICTURE_FRAGMENT_SHADER = `${PRECISION}
uniform vec2 canvasSize;
uniform vec2 canvasPx; // the canvas's size in the target
uniform float borderPx;
uniform int pictureLevel; // the smaller version of the picture to read
out vec4 result;
${LINEAR_LIGHT}
${OVER}
${PICTURE}
void main() {
  // Top row first, so that it samples like a picture.
  vec2 at = clamp(gl_FragCoord.xy - borderPx, vec2(0.5), canvasPx - 0.5);
  vec2 canvasPixelsPerPx = canvasSize / canvasPx;
  ivec2 size = textureSize(picture, pictureLevel);
  vec2 texelsPerCanvasPixel = vec2(size) / pictureArea.zw;
  vec2 inArea = at * canvasPixelsPerPx - pictureArea.xy;
  // Each texel by its share of the pixel, or of a texel's width when enlarging, which mixes the nearest four evenly.
  // The GPU's filters average sRGB, which darkens thin bright lines.
  vec2 reach = max(canvasPixelsPerPx * texelsPerCanvasPixel, 1.0) * 0.5;
  vec2 start = inArea * texelsPerCanvasPixel - reach;
  vec2 end = start + reach * 2.0;
  vec2 covered = vec2(1);
  if (!isTiled) {
    start = max(start, 0.0);
    end = min(end, vec2(size));
    vec2 aside = canvasPixelsPerPx * 0.5;
    covered = clamp((min(inArea + aside, pictureArea.zw) - max(inArea - aside, 0.0)) / canvasPixelsPerPx, 0.0, 1.0);
  }
  ivec2 first = ivec2(floor(start));
  ivec2 last = ivec2(ceil(end)) - 1;
  result = vec4(0);
  for (int y = first.y; y <= last.y; y++) {
    for (int x = first.x; x <= last.x; x++) {
      ivec2 texel = ivec2(x, y);
      vec2 share = (min(end, vec2(texel + 1)) - max(start, vec2(texel))) / (end - start);
      if (isTiled) texel -= ivec2(floor(vec2(texel) / vec2(size))) * size;
      result += linearLight(over(texelFetch(picture, clamp(texel, ivec2(0), size - 1), pictureLevel), color)) * share.x * share.y;
    }
  }
  result = mix(linearLight(color), result, covered.x * covered.y);
}`;

/** Draws only where the picture is not opaque. */
export const SEE_THROUGH_FRAGMENT_SHADER = `${PRECISION}
uniform sampler2D picture;
uniform int pictureLevel;
out vec4 result;
void main() {
  if (texelFetch(picture, ivec2(gl_FragCoord.xy), pictureLevel).a >= 1.0) discard;
  result = vec4(1);
}`;

const SRGB_FROM_LINEAR_LIGHT = `
uniform vec4 colorBehind; // clear when the color is already in the picture
${LINEAR_LIGHT}
vec4 srgbFromLinearLight(vec4 linear) {
  linear += linearLight(colorBehind) * (1.0 - linear.a);
  return linear.a > 0.0 ? vec4(srgbFromLinear(linear.rgb / linear.a) * linear.a, linear.a) : vec4(0);
}
`;

/** Most pairs of reads the blur takes on both sides of the middle one. */
export const MOST_BLUR_PAIRS = 3;

/** Blurs along one direction. */
export const BLUR_FRAGMENT_SHADER = `${PRECISION}
uniform sampler2D source;
uniform vec4 toSource; // scale and start of a target pixel in the source, 0 to 1
uniform float mipLevel;
uniform vec2 direction; // one texel
uniform float middleWeight;
uniform int pairCount;
uniform vec2 pairs[${MOST_BLUR_PAIRS}]; // distance in texels and weight
uniform bool isLast;
out vec4 result;
${SRGB_FROM_LINEAR_LIGHT}
void main() {
  vec2 at = gl_FragCoord.xy * toSource.xy + toSource.zw;
  result = textureLod(source, at, mipLevel) * middleWeight;
  for (int i = 0; i < pairCount; i++) {
    vec2 aside = direction * pairs[i].x;
    result += (textureLod(source, at + aside, mipLevel) + textureLod(source, at - aside, mipLevel)) * pairs[i].y;
  }
  if (isLast) result = srgbFromLinearLight(result);
}`;

/** Enlarges the small blurred picture without its texels showing, and turns it back into sRGB. */
export const ENLARGE_FRAGMENT_SHADER = `${PRECISION}
uniform sampler2D source;
uniform vec4 toSource; // in texels
out vec4 result;
${SRGB_FROM_LINEAR_LIGHT}
void main() {
  // Cubic B-spline: 16 texels in 4 filtered reads. It blurs by a third of a squared texel, the same everywhere.
  vec2 at = gl_FragCoord.xy * toSource.xy + toSource.zw - 0.5;
  vec2 f = fract(at);
  vec2 texel = floor(at) + 0.5;
  vec2 g = 1.0 - f;
  vec2 w0 = g * g * g / 6.0;
  vec2 w1 = 2.0 / 3.0 - f * f * (2.0 - f) * 0.5;
  vec2 w3 = f * f * f / 6.0;
  vec2 low = w0 + w1;
  vec2 size = vec2(textureSize(source, 0));
  vec2 lowAt = (texel - 1.0 + w1 / low) / size;
  vec2 highAt = (texel + 1.0 + w3 / (1.0 - low)) / size;
  result = srgbFromLinearLight(mix(
    mix(texture(source, highAt), texture(source, vec2(lowAt.x, highAt.y)), low.x),
    mix(texture(source, vec2(highAt.x, lowAt.y)), texture(source, lowAt), low.x), low.y));
}`;

export const GLOW_FORMS: Readonly<Record<GlowForm, number>> = Object.fromEntries(glowForms.map((form, i) => [form, i])) as Record<GlowForm, number>;

/** A program of its own: the other backgrounds would take longer to build with it. */
export const GLOW_FRAGMENT_SHADER = `${PRECISION}${CANVAS}
uniform int form;
uniform vec2 turn; // cosine and sine
uniform vec4 glowColors[3]; // the calm area, first and second: OKLab, premultiplied
${LINEAR_LIGHT}
/** 1 at the edge of a light. It ends within about near on one side, and fades over about far on the other. */
float light(float past, float near, float far, float fall) {
  return past < 0.0 ? exp(-(past / near) * (past / near)) : pow(1.0 + (past / far) * (past / far), -fall);
}

/** From 0 to 1, fast at first. A power below 1 would leave a crease along the brightest line. */
float soon(float x, float slowness) {
  return x * (1.0 + slowness) / (x + slowness);
}

/** How much of the light arrives, and how far it is from the first to the second color. In short sides of the canvas, which is box large. */
vec2 glowShare(vec2 at, vec2 box) {
  vec2 part = at / box;
  switch (form) {
    case ${GLOW_FORMS.tide}: {
      float past = (at.y - box.y * 0.8 - 0.1 * sin(part.x * 5.02655 + 0.5)) * 0.93;
      float share = light(past, 0.1, 0.24, 1.6);
      return vec2(share, smoothstep(0.1, 0.95, part.x) * (1.0 - pow(1.0 - share, 1.3)));
    }
    case ${GLOW_FORMS.halo}: {
      vec2 away = pow(abs(part - 0.5) / 0.44, vec2(2.6));
      float past = (pow(away.x + away.y, 1.0 / 2.6) - 1.0) * 0.44;
      vec2 fromCenter = at - box * 0.5 + vec2(0, 1e-5);
      return vec2(light(past, 0.075, 0.085, 1.9), smoothstep(0.1, 0.9, 0.5 + 0.5 * sin(atan(fromCenter.y, fromCenter.x) + 0.9)));
    }
    case ${GLOW_FORMS.flare}: {
      vec2 toCorner = box * vec2(1.05, 1.02) - at;
      float share = light(0.67 * length(box) - length(toCorner), 0.07, 0.26, 1.6);
      return vec2(share, smoothstep(0.12, 0.72, atan(toCorner.y, toCorner.x) / 1.570796) * (1.0 - soon(1.0 - share, 0.2)));
    }
    case ${GLOW_FORMS.ribbon}: {
      float turned = (part.y - 0.5) * 3.92699;
      float steep = box.x * 1.570796 * cos(turned) / box.y;
      float share = light((at.x - box.x * (0.5 + 0.4 * sin(turned))) / sqrt(1.0 + steep * steep), 0.09, 0.19, 1.6);
      return vec2(share, smoothstep(0.1, 0.95, part.y) * (1.0 - pow(1.0 - share, 1.3)));
    }
    case ${GLOW_FORMS.eclipse}: {
      vec2 fromDisk = at - box * vec2(0.7, 0.2);
      float past = length(fromDisk) - 0.36;
      float side = 0.5 + 0.5 * dot(fromDisk / max(length(fromDisk), 1e-5), vec2(-0.588501, 0.808496));
      float share = light(past, 0.03, 0.24, 1.5) * (0.22 + 0.78 * pow(side, 1.3));
      float redness = smoothstep(0.02, 0.3, past) * 0.8;
      return vec2(share, mix(redness, 1.0, soon(1.0 - share, 0.4)));
    }
    case ${GLOW_FORMS.lava}: {
      float angle = atan(at.y, at.x + 1e-5);
      float reach = length(box);
      float inside = 0.6 * reach + 0.055 * sin(angle * 4.4 + 0.6) - length(at) * (1.0 + 0.1 * cos(angle * 2.0));
      return vec2(pow(smoothstep(-0.1, 0.17, inside), 1.15), smoothstep(0.08, 0.55 * reach, inside));
    }
    case ${GLOW_FORMS.beam}: {
      float past = dot(at - box * vec2(0.1, 0.5), vec2(0.965926, 0.258819));
      float share = light(past, 0.1, 0.24, 1.6);
      return vec2(share, smoothstep(0.15, 0.9, part.y) * (1.0 - pow(1.0 - share, 1.3)));
    }
    case ${GLOW_FORMS.horizon}: {
      float radius = 1.5 * box.x;
      float past = distance(at, vec2(box.x * 0.5, box.y * 0.74 + radius)) - radius;
      float aside = part.x - 0.5;
      float share = light(past, 0.04, 0.27, 1.6) * (0.5 + 0.5 * exp(-aside * aside / 0.36));
      return vec2(share, 1.0 - (1.0 - smoothstep(0.02, 0.28, past)) * exp(-aside * aside / 0.2));
    }
    case ${GLOW_FORMS.fold}: {
      float inside = (at.x - box.x * (0.97 - 0.72 * pow(part.y, 1.5)) - 0.05 * sin(part.y * 7.0)) * 0.82;
      return vec2(pow(smoothstep(-0.13, 0.16, inside), 1.15), smoothstep(0.12, 0.12 + 0.62 * box.x, inside + 0.25 * (part.y - 0.5)));
    }
    case ${GLOW_FORMS["stage-light"]}: {
      float past = max(abs(at.x - box.x * 0.5) - box.x * (0.1 + 0.42 * part.y), 0.0) / (0.1 + 0.1 * part.y);
      float share = exp(-past * past / 0.6) * (1.0 - smoothstep(0.35, 1.05, part.y));
      return vec2(share, mix(smoothstep(0.0, 0.7, part.y), 1.0, pow(1.0 - share, 1.3)));
    }
    case ${GLOW_FORMS.arch}: {
      float radius = 0.4 * box.x;
      vec2 fromTop = vec2(at.x - box.x * 0.5, min(at.y - box.y * 0.13 - radius, 0.0));
      return vec2(light(length(fromTop) - radius, 0.045, 0.12, 1.5) * (1.0 - 0.75 * smoothstep(0.35, 1.0, part.y)), smoothstep(0.1, 0.9, part.y));
    }
    case ${GLOW_FORMS["two-corners"]}: {
      vec2 lights = exp(-pow(vec2(length(at), length(box - at)) / (0.32 * length(box)), vec2(2.4)));
      return vec2(1.0 - (1.0 - lights.x) * (1.0 - lights.y), lights.y / (lights.x + lights.y + 1e-9));
    }
  }
  return vec2(0);
}

vec4 backgroundAt(vec2 point) {
  // The box around the canvas that is turned with the form.
  vec2 box = mat2(abs(turn.x), abs(turn.y), abs(turn.y), abs(turn.x)) * canvasSize;
  vec2 at = (point - canvasSize * 0.5) * mat2(turn.x, turn.y, -turn.y, turn.x) + box * 0.5;
  float side = min(box.x, box.y);
  vec2 share = clamp(glowShare(at / side, box / side), 0.0, 1.0);
  vec4 mixed = mix(glowColors[0], mix(glowColors[1], glowColors[2], share.y), share.x);
  if (mixed.a <= 0.0) return vec4(0);
  vec3 lab = mixed.rgb / mixed.a;
  // OKLab by Björn Ottosson, as in the engine's oklab.ts.
  vec3 cones = lab.x + lab.yyy * vec3(0.3963377774, -0.1055613458, -0.0894841775) + lab.zzz * vec3(0.2158037573, -0.0638541728, -1.2914855480);
  cones *= cones * cones;
  vec3 linear = vec3(
    dot(cones, vec3(4.0767416621, -3.3077115913, 0.2309699292)),
    dot(cones, vec3(-1.2684380046, 2.6097574011, -0.3413193965)),
    dot(cones, vec3(-0.0041960863, -0.7034186147, 1.7076147010)));
  return vec4(clamp(srgbFromLinear(linear), 0.0, 1.0) * mixed.a, mixed.a);
}
${MAIN}`;
