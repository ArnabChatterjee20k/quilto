import { drawnPatterns, isLaterPattern, topPatterns, type TopPattern } from "@quilto/engine";

const KINDS = Object.fromEntries(topPatterns.map((pattern, i) => [pattern, i])) as Readonly<Record<TopPattern, number>>;

/** Pixels along each side of a measured drawing. */
export const MEASURED_SIDE = 128;
/** So much around a drawing is measured too, in hundredths of its side, for what is sprayed past its lines. */
const AROUND = 30;

/**
 * Measures a drawing. Each pixel says how far outside it is, in shares of the drawing's side and negative inside, how far along its line,
 * how far across it from -1 to 1. Where paint has run down from a line, that is measured apart: then the third number is how far outside of it, and
 * the last one is 1.
 */
export const MEASURING_FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D pieces;
uniform int count;
uniform vec2 howKept;
out vec4 result;

void main() {
  vec2 at = gl_FragCoord.xy / ${MEASURED_SIDE}.0 * ${100 + 2 * AROUND}.0 - ${AROUND}.0;
  float outside = 900.0, along = 0.0, across = 0.0, outsideWet = 900.0;
  float nearest = 1.0e9;
  bool isInside = false;
  for (int i = 0; i < count; i++) {
    vec4 place = texelFetch(pieces, ivec2(i, 0), 0);
    vec4 look = texelFetch(pieces, ivec2(i, 1), 0);
    vec2 from = at - place.xy;
    vec2 side = place.zw - place.xy;
    float len = max(length(side), 1.0e-4);
    float reached = dot(from, side) / len;
    float reach = clamp(reached, 0.0, len);
    float away = length(from - side / len * reach);
    if (look.w < 1.5) {
      float halfWidth = look.x + look.y * reach;
      if (look.w > 0.5) outsideWet = min(outsideWet, away - halfWidth);
      else if (away - halfWidth < outside) {
        outside = away - halfWidth;
        along = look.z + reached;
        across = (side.x * from.y - side.y * from.x) / len / halfWidth;
      }
      continue;
    }
    nearest = min(nearest, away);
    if ((place.y > at.y) != (place.w > at.y) && at.x < place.x + side.x * from.y / side.y) isInside = !isInside;
    if (look.x < 0.5) continue;
    float past = isInside ? -nearest : nearest;
    outside = look.w > 2.5 ? max(outside, -past) : min(outside, past);
    nearest = 1.0e9;
    isInside = false;
  }
  bool hasRun = outsideWet < 900.0;
  result = vec4(outside / 100.0 * howKept.x + howKept.y, along / 1000.0, hasRun ? outsideWet / 100.0 * howKept.x + howKept.y : across * 0.25 + 0.5, hasRun ? 1.0 : 0.0);
}`;

/**
 * Draws a pattern over a finished background. Drawings are read from measured pictures of them, so their edges are sharp at any size, and what
 * is uneven about paint comes from random numbers that depend only on the place on the canvas. So nothing repeats, and the parts of a saved
 * picture fit together.
 * Each pattern has a shader of its own, with its layers in one loop: a shader with all of them took many seconds to build without a graphics card.
 */
export const patternFragmentShader = (pattern: TopPattern, later = "") => `#version 300 es
#define KIND ${KINDS[pattern]}
#define IS_SIMPLE ${(drawnPatterns as readonly string[]).includes(pattern) ? 0 : 1}
#define IS_LATER ${isLaterPattern(pattern) ? 1 : 0}
precision highp float;
precision highp int;
precision highp sampler2DArray;
uniform float elementHeightPx;
uniform vec3 viewPx;
uniform vec2 canvasSize;
uniform sampler2DArray drawings;
uniform float drawingCount;
uniform vec2 howKept;
uniform vec3 colors[3]; // straight
uniform float strength;
uniform float spacing;
uniform vec2 patternTurn; // cosine and sine
out vec4 result;

uvec3 hash(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 randomIn(vec2 cell, uint salt) {
  return vec3(hash(uvec3(uvec2(ivec2(floor(cell))), salt))) / 4294967296.0;
}
/** Quiet noise from 0 to 1, about one bump per unit. Too small to see, it is its mean. */
float noise(vec2 at, uint salt, float pixel) {
  vec2 part = smoothstep(0.0, 1.0, fract(at));
  at = floor(at);
  float value = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 corner = vec2(i % 2, i / 2);
    vec2 share = mix(1.0 - part, part, corner);
    value += randomIn(at + corner, salt).x * share.x * share.y;
  }
  return mix(value, 0.5, smoothstep(0.4, 1.0, pixel));
}
mat2 turned(float angle) {
  return mat2(cos(angle), sin(angle), -sin(angle), cos(angle));
}
float covered(float past, float pixel) {
  return clamp(0.5 - past / pixel, 0.0, 1.0);
}
vec4 paintOver(vec4 below, vec3 color, float share) {
  return vec4(color * share, share) + below * (1.0 - share);
}
vec3 colorOf(float random) {
  return colors[int(min(random * 3.0, 2.0))];
}

/** Drops of about this size, more where \`thick\` is larger. */
float specks(vec2 at, float perUnit, float thick, uint salt, float pixel) {
  at *= perUnit;
  pixel *= perUnit;
  vec2 cell = floor(at);
  vec3 random = randomIn(cell, salt);
  vec3 other = randomIn(cell, salt + 50u);
  float radius = 0.12 + 0.34 * other.x * other.x;
  float place = 1.0 - 2.0 * radius;
  radius *= clamp((1.0 - random.z / max(thick, 1.0e-4)) * 4.0, 0.0, 1.0); // Where the spray ends, drops get smaller, or it would cut them.
  // Smaller than a pixel, it is wider and paler, so that there is as much paint at every size.
  float drawn = max(radius, pixel * 0.6);
  float past = length(at - cell - 0.5 - (random.xy - 0.5) * place) - drawn;
  float share = covered(past, pixel) * radius * radius / (drawn * drawn);
  return mix(share, thick * 0.17, smoothstep(0.25, 0.6, pixel));
}

#if IS_SIMPLE == 0 || IS_LATER == 1
/** What was measured at this place in a drawing, which is 1 wide around its middle. */
vec4 drawingAt(vec2 at, float index) {
  vec2 inPicture = at / 1.6 + 0.5;
  vec4 kept = textureLod(drawings, vec3(inPicture, index), 0.0);
  #if KIND == ${KINDS.graffiti}
  float third = (kept.z - howKept.y) / howKept.x;
#else
  float third = kept.z * 4.0 - 2.0;
#endif
  return vec4((kept.x - howKept.y) / howKept.x, kept.y * 10.0, third, kept.w);
}

#endif
#if IS_SIMPLE == 0
#if KIND == ${KINDS.graffiti}
/** Spray paint: thick in the middle, a grainy edge, and a mist of small drops around it. */
float sprayed(vec4 drawing, vec2 at, float scale, float pixel) {
  float past = drawing.x * scale;
  float run = drawing.w > 0.5 ? covered(drawing.z * scale, pixel) : 0.0;
  if (past > 0.18) return run;
  vec3 noises;
  for (int i = 0; i < 3; i++) {
    float perUnit = i == 0 ? 70.0 : i == 1 ? 150.0 : 9.0;
    noises[i] = noise(turned(0.4 + 0.7 * float(i)) * at * perUnit, // Turned, because the grain lies in squares.
      21u + uint(i), pixel * perUnit);
  }
  float grain = noises.x * 0.5 + noises.y * 0.5, cloudy = noises.z;
  float edge = 0.018 + 0.012 * cloudy;
  float thick = 1.0 - smoothstep(-edge, edge * 1.6, past);
  float paint = smoothstep(0.0, 0.7, thick * 1.5 - grain * 0.8 * (1.0 - thick * 0.75));
  // Where the can was quick, the wall shows a little.
  paint *= 0.9 + 0.1 * smoothstep(0.2, 0.6, cloudy + thick * 0.2);
  float away = max(past, 0.0);
  float ends = 1.0 - smoothstep(0.06, 0.18, past); // Or a faint veil would lie over everything.
  float mist = (exp(-away / 0.030) * 0.55 + exp(-away / 0.085) * 0.16) * ends;
  float bare = 1.0; // What the drops leave free. Together they cover more than the largest of them, also where they are too small to see.
  for (int i = 0; i < 3; i++) {
    vec3 look = i == 0 ? vec3(0, 85, mist) : i == 1 ? vec3(7.3, 42, mist * 0.34) : vec3(3.1, 190, min(1.0, mist * 1.5));
    bare *= 1.0 - specks(at + look.x, look.y, look.z, 24u + uint(i), pixel) * (i == 2 ? 0.8 : 1.0);
  }
  float haze = 0.2 * exp(-away / 0.045) * (0.6 + 0.8 * grain) * ends;
  float dry = 1.0 - (1.0 - max(paint, haze)) * bare;
  return max(dry, run);
}

#endif
#if KIND == ${KINDS.strokes}
/** A wide brush with too little paint on it: hairs leave lines, more of them towards the end. */
float brushed(vec4 drawing, vec2 at, float scale, float pixel, float seed) {
  float along = drawing.y;
  float hair = noise(vec2(drawing.z * 9.0 + seed * 40.0, along * 1.4), 31u, pixel * 40.0) * 0.5 + noise(vec2(drawing.z * 24.0 + seed * 90.0, along * 3.0), 32u, pixel * 110.0) * 0.5;
  // The ends are ragged: each hair stops somewhere else.
  float past = drawing.x * scale + (hair - 0.35) * 0.07 * smoothstep(0.5, 1.0, abs(drawing.z));
  float dry = smoothstep(0.0, 1.0, along);
  float grain = noise(at * 60.0, 33u, pixel * 60.0) - 0.5;
  float paint = smoothstep(0.0, 0.16, hair + grain * 0.18 + 0.12 - dry * 0.42 - 0.1 * abs(drawing.z));
  float ends = smoothstep(-0.02, 0.1 + 0.12 * hair, along) * (1.0 - smoothstep(0.86, 1.02, along + (hair - 0.5) * 0.5));
  return covered(past, max(pixel, 0.004)) * paint * ends * (0.86 + 0.14 * hair);
}

#endif

struct Layer { float zoom, moved, smallest, size, turn, shifted, isThere, first, count; uint salt; };

/** The one behind comes first. */
Layer layerAt(int i) {
#if KIND == ${KINDS.graffiti}
  if (i == 0) return Layer(1.0, 0.5, 0.6, 0.85, 0.7, 0.4, 0.75, 0.0, drawingCount, 71u);
  return Layer(1.0, 0.0, 0.85, 1.12, 0.55, 0.3, 1.0, 0.0, drawingCount, 81u);
#elif KIND == ${KINDS.doodles}
  if (i == 0) return Layer(1.0, 0.5, 0.12, 0.2, 6.0, 0.25, 0.9, drawingCount - 4.0, 4.0, 81u);
  return Layer(1.0, 0.0, 0.62, 0.84, 1.1, 0.26, 1.0, 0.0, drawingCount - 4.0, 71u);
#elif KIND == ${KINDS.splashes}
  if (i == 0) return Layer(1.0, 0.5, 0.3, 0.7, 6.28, 0.7, 0.8, 0.0, drawingCount, 71u);
  return Layer(1.0, 0.0, 0.7, 1.35, 6.28, 0.4, 0.85, 0.0, drawingCount, 81u);
#elif KIND == ${KINDS.strokes}
  if (i == 0) return Layer(1.0, 0.5, 0.75, 1.0, 1.4, 0.4, 0.95, 0.0, drawingCount, 71u);
  return Layer(1.0, 0.0, 0.95, 1.2, 1.0, 0.3, 1.0, 0.0, drawingCount, 81u);
#elif KIND == ${KINDS.leaves}
  if (i == 0) return Layer(1.0, 0.5, 0.45, 0.62, 6.28, 0.3, 0.9, 0.0, drawingCount, 71u);
  return Layer(1.0, 0.0, 0.8, 1.0, 6.28, 0.2, 1.0, 0.0, drawingCount, 81u);
#elif KIND == ${KINDS.sparkles}
  if (i == 0) return Layer(2.0, 0.5, 0.12, 0.42, 0.0, 0.9, 0.7, 0.0, drawingCount, 71u);
  return Layer(1.0, 0.0, 0.28, 0.72, 0.0, 0.5, 1.0, 0.0, drawingCount, 81u);
#else
  if (i == 0) return Layer(2.0, 0.5, 0.12, 0.42, 1.4, 0.9, 0.7, 0.0, drawingCount, 71u);
  return Layer(1.0, 0.0, 0.28, 0.72, 1.1, 0.5, 1.0, 0.0, drawingCount, 81u);
#endif
}

/**
 * One drawing in each cell, at another place and turn in each. A drawing reaches less than a cell past the middle of its own, so the four
 * around a point are enough.
 */
vec4 scattered(Layer layer, vec2 at, float pixel) {
  at = at * layer.zoom + layer.moved;
  pixel *= layer.zoom;
  vec4 paint = vec4(0);
  for (int i = 0; i < 4; i++) {
    vec2 cell = floor(at - 0.5) + vec2(i % 2, i / 2);
    vec3 place = randomIn(cell, layer.salt);
    vec3 look = randomIn(cell, layer.salt + 1u);
    vec3 more = randomIn(cell, layer.salt + 2u);
    if (more.x > layer.isThere) continue;
    float scale = mix(layer.smallest, layer.size, look.y);
    vec2 inDrawing = turned((look.z - 0.5) * layer.turn) * (at - cell - 0.5 - (place.xy - 0.5) * layer.shifted) / scale;
    if (max(abs(inDrawing.x), abs(inDrawing.y)) > 0.79) continue; // Nothing was measured there.
#if KIND != ${KINDS.graffiti} && KIND != ${KINDS.doodles}
    if (more.z < 0.5) inDrawing.x = -inDrawing.x;
#endif
    // Neighbors differ: the drawings go by turns from cell to cell, not at random.
    float index = layer.first + mod(floor(place.z * 2.0) + cell.x * 3.0 + cell.y * 5.0 + floor(cell.y / 3.0) * 2.0, layer.count);
    vec4 drawing = drawingAt(inDrawing, index);
    vec3 color = colors[int(mod(cell.x + cell.y * 2.0 + floor(look.x * 1.6) + float(layer.salt), 3.0))];
#if KIND == ${KINDS.graffiti}
    float share = sprayed(drawing, at, scale, pixel);
#elif KIND == ${KINDS.strokes}
    float share = brushed(drawing, at, scale, pixel, look.x);
#elif KIND == ${KINDS.doodles}
    float share = covered(drawing.x * scale + (noise(at * 6.0, 41u, pixel * 6.0) - 0.5) * 0.008, pixel);
#else
    float share = covered(drawing.x * scale, pixel);
#endif
#if KIND == ${KINDS.sparkles}
    share = max(share, 0.28 * exp(-max(drawing.x * scale, 0.0) / 0.035) * step(drawing.x, 1.0));
#endif
#if KIND == ${KINDS.leaves} || KIND == ${KINDS.stars} || KIND == ${KINDS.hearts} || KIND == ${KINDS.sparkles}
    share *= 0.62 + 0.38 * more.y;
#endif
    paint = paintOver(paint, color, share);
  }
  return paint;
}

#if KIND == ${KINDS.graffiti} || KIND == ${KINDS.splashes}
/** Drops that flew off, in groups. */
vec4 spatter(vec2 at, float pixel, uint salt) {
  vec4 paint = vec4(0);
  for (int i = 0; i < 2; i++) {
    float perUnit = i == 0 ? 7.0 : 19.0;
    float near = smoothstep(0.5, 0.85, noise((floor(at * perUnit) + 0.5) / perUnit * 1.3, salt, pixel)); // The same for a whole drop, or it would be cut.
    float share = specks(at, perUnit, near * (i == 0 ? 0.22 : 0.4), salt + 1u + uint(i), pixel);
    paint = paintOver(paint, colorOf(randomIn(at * perUnit, salt + 5u).x), share);
  }
  return paint;
}
#endif
#endif

vec4 inOneColor(float share) {
  return vec4(colors[0] * share, share);
}

${later}
vec4 patternAt(vec2 point) {
  vec2 at = (point - canvasSize * 0.5) * mat2(patternTurn.x, patternTurn.y, -patternTurn.y, patternTurn.x) / spacing;
  float pixel = 1.0 / (spacing * viewPx.x);
#if IS_LATER == 1
  return laterPatternAt(at, pixel);
#endif
#if IS_SIMPLE == 0
  vec4 paint = vec4(0);
#if KIND == ${KINDS.graffiti}
  // Clouds that somebody sprayed to try the can.
  float grain = noise(turned(0.5) * at * 110.0, 63u, pixel * 110.0) * 0.6 + noise(turned(1.1) * at * 48.0, 64u, pixel * 48.0) * 0.4;
  for (int i = 0; i < 4; i++) {
    vec2 wide = at * 0.55 + 11.0;
    vec2 cell = floor(wide - 0.5) + vec2(i % 2, i / 2);
    vec3 place = randomIn(cell, 61u), look = randomIn(cell, 62u);
    float away = length(wide - cell - 0.5 - (place.xy - 0.5) * 0.6) / (0.3 + 0.3 * look.x);
    float thick = exp(-away * away * 2.2) * (0.25 + 0.5 * look.y);
    paint = paintOver(paint, colorOf(look.z), clamp(thick * (0.35 + 1.3 * grain) * smoothstep(0.08, 0.28, thick), 0.0, 1.0) * 0.8);
  }
#endif
  for (int i = 0; i < 2; i++) {
#if KIND == ${KINDS.splashes}
    if (i == 1) {
      vec4 drops = spatter(at, pixel, 91u);
      paint = drops + paint * (1.0 - drops.a);
    }
#endif
    vec4 layer = scattered(layerAt(i), at, pixel);
#if KIND == ${KINDS.graffiti}
    if (i == 0) layer *= 0.62;
#endif
    paint = layer + paint * (1.0 - layer.a);
  }
#if KIND == ${KINDS.graffiti}
  vec4 drops = spatter(at, pixel, 91u);
  paint = drops + paint * (1.0 - drops.a);
#endif
  return paint;
#endif
#if KIND == ${KINDS.halftone}
  const float PER = 11.0;
  vec2 dotted = turned(0.7853982) * at * PER;
  vec2 cell = floor(dotted + 0.5);
  float share = 0.0, tone = 0.0;
  for (int i = 0; i < 9; i++) {
    vec2 other = cell + vec2(i % 3 - 1, i / 3 - 1);
    vec2 middle = other * turned(0.7853982) / PER;
    float here = smoothstep(0.36, 0.72, noise(middle * 0.75 + 5.0, 51u, 0.0) * 0.75 + noise(middle * 1.7, 52u, 0.0) * 0.25);
    if (i == 4) tone = here;
    share = max(share, covered(length(dotted - other) - 0.68 * here, pixel * PER) * step(0.04, here));
  }
  share = mix(share, tone * 0.8, smoothstep(0.4, 0.9, pixel * PER));
  return vec4(colors[0] * share, share);
#elif KIND == ${KINDS.confetti}
  vec4 paint = vec4(0);
  for (int layer = 0; layer < 2; layer++) {
    vec2 here = at * 5.0 + float(layer) * 0.5;
    for (int i = 0; i < 4; i++) {
      vec2 cell = floor(here - 0.5) + vec2(i % 2, i / 2);
      vec3 place = randomIn(cell, 53u + uint(layer) * 3u), look = randomIn(cell, 54u + uint(layer) * 3u);
      if (look.z > 0.7) continue;
      vec2 inPaper = turned(look.x * 6.2831853) * (here - cell - 0.5 - (place.xy - 0.5) * 0.7);
      // Paper that is turned away from us looks narrower.
      vec2 halfSide = vec2(0.2, 0.075) * (0.7 + 0.5 * look.y);
      float past = place.z < 0.35 ? length(inPaper) - 0.11 : max(abs(inPaper.x + inPaper.y * 0.25) - halfSide.x, abs(inPaper.y + (place.z < 0.6 ? sin(inPaper.x * 16.0) * 0.05 : 0.0)) - halfSide.y);
      paint = paintOver(paint, colorOf(randomIn(cell, 55u + uint(layer) * 3u).x), covered(past, pixel * 5.0));
    }
  }
  return paint;
#elif KIND == ${KINDS.dots}
  vec2 dotted = turned(0.7853982) * at * 7.0;
  return inOneColor(covered(length(fract(dotted) - 0.5) - 0.2, pixel * 7.0));
#elif KIND == ${KINDS.lines}
  return inOneColor(covered(abs(fract((at.x + at.y) * 5.0) - 0.5) - 0.11, pixel * 7.07));
#elif KIND == ${KINDS.grid}
  vec2 away = 0.5 - abs(fract(at * 5.0) - 0.5);
  return inOneColor(covered(min(away.x, away.y) - 0.035, pixel * 5.0));
#elif KIND == ${KINDS.waves}
  float slope = cos(at.x * 12.566371) * 1.1;
  return inOneColor(covered((abs(fract(at.y * 5.0 + sin(at.x * 12.566371) * 0.44) - 0.5) - 0.11) / sqrt(1.0 + slope * slope), pixel * 5.0));
#elif KIND == ${KINDS.zigzag}
  return inOneColor(covered((abs(fract(at.y * 5.0 + abs(fract(at.x * 2.5) - 0.5) * 2.0) - 0.5) - 0.14) * 0.7071068, pixel * 5.0));
#elif KIND == ${KINDS.checks}
  vec2 way = abs(fract(at * 2.5) - 0.5) - 0.25;
  float inX = covered(way.x, pixel * 2.5), inY = covered(way.y, pixel * 2.5);
  return inOneColor(inX * (1.0 - inY) + inY * (1.0 - inX));
#endif
}

void main() {
  vec2 at = vec2(gl_FragCoord.x, elementHeightPx - gl_FragCoord.y) - viewPx.yz;
  vec2 endPx = canvasSize * viewPx.x;
  vec2 point = min(max(at, 0.5), max(endPx - 0.5, 0.0)) / viewPx.x;
  vec4 drawn = patternAt(point) * strength;
  drawn += (float(hash(uvec3(uvec2(max(at, 0.0)), 98u)).x) / 4294967296.0 - 0.5) * 0.99 / 255.0 * step(0.004, drawn.a);
  result = clamp(vec4(min(drawn.rgb, drawn.a), drawn.a), 0.0, 1.0);
}`;
