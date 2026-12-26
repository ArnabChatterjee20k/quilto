import type { SurfaceName } from "@quilto/engine";

/*
 * Real things to lay photos on. Each is worked out for every pixel, so it is as sharp on a poster as on a phone, and it is a
 * shader of its own that is only built when it is needed. Lengths are in centimeters of the real thing, with y downward.
 */

const COMMON = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec2 startPx; // the target's first pixel, from the canvas's top left corner
uniform float scale; // pixels per canvas pixel
uniform vec2 canvasSize;
uniform vec2 turn; // cosine and sine
uniform float centimeter; // in canvas pixels
uniform int sampleCount; // 1 or 4
out vec4 result;

float pixel; // in centimeters

/** What there is at one place. */
struct Mat {
  vec3 albedo; // linear light, as everything here
  vec2 tilt; // how steep it is, along x and y
  float gloss;
  float sharpness; // of what gloss reflects
  float shade; // 1 where nothing keeps the light away
  float takesColor; // 0 for parts that stay as they are when the surface gets another color
};

uint mixed(uint h) {
  h ^= h >> 16u;
  h *= 0x7feb352du;
  h ^= h >> 15u;
  h *= 0x846ca68bu;
  h ^= h >> 16u;
  return h;
}

/** Three numbers from 0 to 1, the same for a cell each time. */
vec3 rnd(ivec2 cell, uint salt) {
  uint h = mixed(uint(cell.x) * 0x9e3779b1u ^ mixed(uint(cell.y) * 0x85ebca77u ^ salt * 0xc2b2ae3du));
  return vec3(h >> 8u, mixed(h + 1u) >> 8u, mixed(h + 2u) >> 8u) / 16777216.0;
}

float corner(ivec2 cell, vec2 inCell, ivec2 aside, uint salt) {
  // The first two numbers of rnd.
  cell += aside;
  uint h = mixed(uint(cell.x) * 0x9e3779b1u ^ mixed(uint(cell.y) * 0x85ebca77u ^ salt * 0xc2b2ae3du));
  return dot(vec2(h >> 8u, mixed(h + 1u) >> 8u) / 8388608.0 - 1.0, inCell - vec2(aside));
}

/** Smooth, from about -0.5 to 0.5, one bump per unit. */
float noise(vec2 p, uint salt) {
  vec2 c = floor(p), f = p - c, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  ivec2 i = ivec2(c);
  return 1.35 * mix(mix(corner(i, f, ivec2(0), salt), corner(i, f, ivec2(1, 0), salt), u.x), mix(corner(i, f, ivec2(0, 1), salt), corner(i, f, ivec2(1), salt), u.x), u.y);
}

/** What comes this often in a centimeter fades to its average before it is smaller than a pixel. */
float shown(float often) { return 1.0 - smoothstep(0.3, 0.75, often * pixel); }

/** Noise with finer and finer noise in it. */
float fbm(vec2 p, float often, int count, uint salt) {
  float strength = 0.5, sum = 0.0;
  for (int i = 0; i < count; i++) {
    float see = shown(often);
    if (see <= 0.0) break;
    sum += strength * see * noise(p * often + float(i) * 17.3, salt + uint(i));
    often *= 2.03;
    strength *= 0.5;
  }
  return sum;
}

/** 1 inside, where outside is negative, with an edge of one pixel. */
float edge(float outside) { return clamp(0.5 - outside / pixel, 0.0, 1.0); }
float soft(float outside, float width) { return 1.0 - smoothstep(-width, width, outside); }

vec3 lin(float red, float green, float blue) {
  vec3 color = vec3(red, green, blue) / 255.0;
  return mix(color / 12.92, pow((color + 0.055) / 1.055, vec3(2.4)), vec3(greaterThan(color, vec3(0.04045))));
}

mat2 rot(float angle) { return mat2(cos(angle), sin(angle), -sin(angle), cos(angle)); }

/** How far p is from the line from a to b. */
float seg(vec2 p, vec2 a, vec2 b) {
  vec2 way = b - a;
  return length(p - a - way * clamp(dot(p - a, way) / dot(way, way), 0.0, 1.0));
}

/** How steep something smooth is at p, where it is this high. The pixels beside this one say it, because working out the height again takes several times as long. */
vec2 slope(float height, vec2 p) {
  vec2 across = dFdx(p), down = dFdy(p);
  return dFdx(height) * across / dot(across, across) + dFdy(height) * down / dot(down, down);
}

/** From the surface's own directions to those of the canvas, where the light doesn't turn with it. */
vec2 turned(vec2 way) { return mat2(turn.x, turn.y, -turn.y, turn.x) * way; }
`;

const WOOD = `
/* A board cut out of a trunk: rings around a middle that wanders, along y. */
Mat board(vec2 p, vec3 light, vec3 mid, vec3 dark, float seed, float figure, float pores, float gloss) {
  p += vec2(seed * 7.31, seed * 13.7);
  float along = p.y * 0.055;
  vec2 q = p;
  q.x += 0.9 * noise(vec2(p.x * 0.10, along * 1.5), 1u) + 0.12 * noise(vec2(p.x * 0.55, along * 6.0), 2u);
  float middle = seed * 7.31 + 5.0 + 1.6 * noise(vec2(along * 1.1, seed), 3u);
  float depth = 1.1 + 3.2 * noise(vec2(along * 0.75 + seed * 3.1, 4.5), 4u) + 0.35 * noise(vec2(q.x * 0.25, along * 5.0), 5u);
  float r = length(vec2((q.x - middle) * 0.75, depth)) * figure * (1.0 + 0.10 * noise(vec2(q.x * 0.4, seed), 17u)) +
            0.10 * noise(vec2(q.x * 2.2, along * 14.0), 6u);
  float year = floor(r), f = r - year;
  vec3 one = rnd(ivec2(int(year), int(seed * 91.0)), 7u);
  float w = figure * pixel;
  float late = smoothstep(0.05, 0.86, f) * (1.0 - smoothstep(0.86, 1.0, f));
  late *= late * 0.6 + 0.4 * late;
  late = mix(late, 0.42, smoothstep(0.35, 0.9, w)) * (0.55 + 0.6 * one.x);
  float fibre = fbm(vec2(p.x * 1.0, p.y * 0.022), 9.0, 5, 8u);
  float streak =
    0.5 * noise(vec2(p.x * 0.22, along * 0.5), 13u) + noise(vec2(p.x * 0.8, along * 0.8), 9u) * 0.5 + noise(vec2(q.x * 2.6, along * 2.0), 10u) * 0.35;
  vec3 c = mix(light, mid, clamp(0.42 + 0.75 * streak + 0.5 * fibre, 0.0, 1.0));
  c = mix(c, dark, clamp(late * (0.44 + 0.5 * streak + 0.5 * fibre), 0.0, 1.0));
  c *= 1.0 + 0.30 * fibre;
  /* Pores: short dark dashes, most of them where a ring starts. */
  float holes = 0.0;
  for (int k = 0; k < 2; k++) {
    vec2 g = vec2((p.x + 0.018 * noise(vec2(p.x * 5.0, p.y * 1.3), 18u)) * (k == 0 ? 26.0 : 41.0), p.y * (k == 0 ? 1.7 : 2.9));
    float col = floor(g.x);
    g.y += rnd(ivec2(int(col), k), 11u).x * 9.0;
    vec3 h = rnd(ivec2(int(col), int(floor(g.y))), 12u + uint(k));
    vec2 t = fract(g) - vec2(0.5, 0.5 + 0.2 * (h.y - 0.5));
    float want = 0.30 + 0.45 * (1.0 - smoothstep(0.0, 0.5, f));
    float s = length(t / vec2(0.18 + 0.32 * h.z, 0.12 + 0.38 * h.x));
    holes += step(h.y, want) * (0.65 + 0.5 * h.z) * (1.0 - smoothstep(0.35, 1.0, s)) * shown(k == 0 ? 20.0 : 32.0);
  }
  c *= 1.0 - pores * clamp(holes, 0.0, 1.0);
  c *= 1.0 + 0.10 * noise(p * vec2(0.11, 0.03), 14u) + 0.05 * noise(p * vec2(1.5, 0.35), 15u);
  return Mat(c, vec2(0.06 * fibre - 0.03 * holes, 0.012 * noise(p * vec2(3.0, 0.5), 16u)), gloss * (1.0 - 0.5 * late), 22.0, 1.0, 1.0);
}
Mat boards(vec2 p, float wide, vec3 light, vec3 mid, vec3 dark, float figure, float pores, float gloss, float gap) {
  float col = floor(p.x / wide + 0.13), x = p.x / wide + 0.13 - col;
  vec3 one = rnd(ivec2(int(col), 3), 21u);
  float jointAt = one.y * 60.0 + 14.0;
  float row = floor((p.y + jointAt) / 64.0);
  vec3 own = rnd(ivec2(int(col), int(row) + 9), 22u);
  Mat m = board(p, light, mid, dark, floor(own.x * 40.0) + 1.0, figure * (0.85 + 0.35 * own.y), pores, gloss);
  m.albedo *= 0.86 + 0.24 * own.z;
  m.albedo *= mix(vec3(1), vec3(1.04, 1.0, 0.93), own.y);
  float d = min(min(x, 1.0 - x) * wide, min(fract((p.y + jointAt) / 64.0), 1.0 - fract((p.y + jointAt) / 64.0)) * 64.0);
  float side = x < 0.5 ? 1.0 : -1.0;
  bool isSide = min(x, 1.0 - x) * wide <= d + 1e-4;
  if (gap > 0.0) {
    m.shade *= 1.0 - 0.88 * soft(d - gap, 0.022);
    m.shade *= 1.0 - 0.22 * exp(-d / 0.10);
    m.tilt += (isSide ? vec2(side, 0) : vec2(0, 1)) * 0.55 * exp(-pow((d - gap) / 0.05, 2.0));
  }
  return m;
}
`;

const VEINS = `
/* Veins that all go about one way, each broken and of its own width. How near the next one is, in cm, and how strong it is. */
vec2 vein(vec2 p, float wide, float bent, uint s) {
  float y = p.y + bent * (fbm(p, 0.040, 2, s) * 5.0 + fbm(p + 11.0, 0.16, 3, s + 9u) * 1.5 + fbm(p + 5.0, 1.1, 4, s + 19u) * 0.16);
  y /= wide;
  float c = floor(y);
  vec2 best = vec2(9, 0);
  for (int k = -1; k <= 1; k++) {
    vec3 r = rnd(ivec2(int(c) + k, 1), s + 30u);
    float d = abs(y - (c + float(k) + 0.15 + 0.7 * r.x)) * wide;
    float strong = (0.25 + 0.75 * r.y) * smoothstep(-0.42, 0.30, noise(vec2(p.x * 0.055 + r.z * 70.0, r.y * 9.0), s + 31u));
    if (d < best.x) best = vec2(d, strong);
  }
  return best;
}
`;

const FOLDS = `
/* Soft folds of cloth that lies on a table. */
float folds(vec2 p, float deep, uint s) {
  p += vec2(2.0, 5.0);
  vec2 q = rot(-0.50) * p;
  q += 2.6 * vec2(noise(q * vec2(0.05, 0.09), s), noise(q * vec2(0.045, 0.07) + 3.0, s + 1u));
  q += 0.35 * vec2(noise(q * 0.3, s + 8u), noise(q * 0.3 + 3.0, s + 9u));
  float h = 0.0;
  for (int i = 0; i < 3; i++) {
    float f = i == 0 ? 0.105 : i == 1 ? 0.19 : 0.36;
    float y = q.y * f + float(i) * 0.37 + 0.25 * noise(q * vec2(0.03, 0.05), s + 10u + uint(i));
    float k = floor(y), t = y - k;
    vec3 r = rnd(ivec2(int(k), i), s + 20u);
    float len = smoothstep(-0.35, 0.35, noise(vec2(q.x * (0.05 + 0.03 * float(i)) + r.x * 40.0, k * 3.7), s + 30u));
    float at = 0.3 + 0.4 * r.y, w = 0.13 + 0.09 * r.z, e = (t - at) / w;
    e *= e < 0.0 ? 1.7 : 0.8;
    h += (i == 0 ? 1.15 : i == 1 ? 0.55 : 0.15) * len * exp(-e * e) * smoothstep(0.0, 0.22, t) * smoothstep(1.0, 0.78, t);
  }
  return deep * h + 0.35 * noise(p * 0.12, s + 40u);
}
`;

const WEAVE = `
/* Threads over and under each other. at: across and along the upper one, body: how high it is there, fibre: what it is twisted out of. */
struct Weave {
  vec2 at;
  vec2 cell;
  bool isWarp;
  float body;
  float gap;
  float fibre;
};
Weave woven(vec2 q, float N, int upper, int period, float uneven, uint s) {
  vec2 g = q * N;
  g += uneven * vec2(noise(vec2(q.x * N * 0.9, q.y * 1.3), s), noise(vec2(q.x * 1.3, q.y * N * 0.9), s + 1u));
  vec2 c = floor(g), f = g - c - 0.5;
  float phase = mod(c.x + c.y, float(period));
  bool isWarp = phase < float(upper) - 0.5;
  float run = isWarp ? phase : phase - float(upper), n = float(isWarp ? upper : period - upper);
  float along = ((run + 0.5 + (isWarp ? f.y : f.x)) / n - 0.5) * 2.0;
  float across = isWarp ? f.x : f.y;
  float thick = clamp(0.85 + uneven * (0.9 * noise(isWarp ? vec2(c.x * 0.77, q.y * 0.9) : vec2(q.x * 0.9, c.y * 0.77), s + 2u) +
                                        0.6 * (rnd(ivec2(int(isWarp ? c.x : c.y), isWarp ? 1 : 2), s + 3u).x - 0.5)),
    0.5, 1.2);
  float body = sqrt(max(0.0, 1.0 - pow(across / (0.56 * thick), 2.0))) * (1.0 - 0.68 * pow(abs(along), 2.6));
  vec2 way = (isWarp ? q : q.yx) * N;
  float fibre = 0.7 * noise(vec2(way.x * 5.5 + way.y * 2.0, way.y * 0.6), s + 4u) * shown(N * 5.5) +
                0.8 * noise(vec2(way.x * 2.7 + way.y * 1.1, way.y * 0.5), s + 5u) * shown(N * 2.7);
  return Weave(vec2(across, along), c, isWarp, body, 1.0 - smoothstep(0.0, 0.42, body), fibre);
}
vec2 threadTilt(Weave w, float strong) { return w.isWarp ? vec2(-w.at.x, -0.35 * w.at.y) * strong : vec2(-0.35 * w.at.y, -w.at.x) * strong; }
`;

/** What each surface is made of, at a place in centimeters. */
const surfaces: Readonly<Record<SurfaceName, string>> = {
  oak: `${WOOD}
Mat surface(vec2 p) { return boards(p, 9.5, lin(226., 190., 143.), lin(203., 161., 111.), lin(160., 115., 72.), 3.4, 0.30, 0.10, 0.028); }`,
  walnut: `${WOOD}
Mat surface(vec2 p) {
  Mat m = boards(rot(1.5708) * p, 13.0, lin(112., 76., 52.), lin(74., 48., 33.), lin(42., 27., 20.), 2.7, 0.42, 0.30, 0.012);
  m.tilt = m.tilt * rot(1.5708);
  return m;
}`,
  whitewashed: `${WOOD}
Mat surface(vec2 p) {
  Mat m = boards(p, 11.0, lin(196., 168., 134.), lin(168., 140., 108.), lin(116., 90., 66.), 2.6, 0.45, 0.02, 0.05);
  float worn = fbm(p * vec2(1.0, 0.10), 1.4, 6, 830u) * 1.3 + 0.7 * fbm(p * vec2(1.0, 0.35), 0.35, 4, 838u);
  float col = floor(p.x / 11.0 + 0.13);
  worn += 0.20 * (rnd(ivec2(int(col), 4), 845u).x - 0.5);
  float x = abs(fract(p.x / 11.0 + 0.13 + 0.5) - 0.5) * 11.0;
  worn += 0.45 * exp(-x / 0.25);
  float bare = smoothstep(0.16, 0.46, worn);
  vec3 paint = lin(236., 234., 228.) * (1.0 + 0.09 * fbm(p * vec2(1.0, 0.05), 6.0, 5, 846u) + 0.05 * noise(p * 0.3, 851u));
  m.albedo = mix(paint * mix(vec3(1), m.albedo / lin(172., 144., 112.), 0.34), m.albedo * 1.05, 0.80 * bare);
  m.tilt *= 1.4;
  return m;
}`,
  herringbone: `${WOOD}
Mat surface(vec2 p) {
  const float W = 3.1, N = 5.0;
  vec2 g = rot(0.7854) * p / W;
  vec2 c = floor(g), f = g - c;
  float m = mod(c.x - c.y, 2.0 * N);
  vec2 q, id;
  bool isAcross = m < N;
  if (isAcross) {
    q = vec2(f.y, f.x + m);
    id = vec2(c.x - m, c.y);
  } else {
    float k = 2.0 * N - 1.0 - m;
    q = vec2(f.x, f.y + k);
    id = vec2(c.x, c.y - k) + 500.0;
  }
  vec3 r = rnd(ivec2(id), 860u);
  vec2 at = q * W;
  at.x = r.x < 0.5 ? at.x : W - at.x;
  Mat b = board(at + vec2(r.y * 5.0, 0), lin(206., 163., 112.), lin(180., 135., 88.), lin(128., 86., 52.), floor(r.z * 60.0) + 1.0, 3.2, 0.30, 0.16);
  b.albedo *= 0.80 + 0.34 * r.y;
  b.albedo *= mix(vec3(1), vec3(1.05, 0.99, 0.90), r.x);
  vec2 d2 = min(q, vec2(1.0, N) - q) * W;
  float d = min(d2.x, d2.y);
  b.shade *= 1.0 - 0.72 * soft(d - 0.012, 0.022);
  b.shade *= 1.0 - 0.16 * exp(-d / 0.09);
  vec2 n = d2.x < d2.y ? vec2(q.x < 0.5 ? 1.0 : -1.0, 0) : vec2(0, q.y < N * 0.5 ? 1.0 : -1.0);
  b.tilt += n * 0.30 * exp(-pow((d - 0.03) / 0.04, 2.0));
  if (isAcross) b.tilt = b.tilt.yx;
  b.tilt = rot(-0.7854) * b.tilt;
  return b;
}`,
  marble: `${VEINS}
Mat surface(vec2 p) {
  vec2 a = rot(0.72) * p + vec2(3.0, 45.0), b = rot(0.38) * p + vec2(40.0, 7.0);
  float cloud = fbm(a * vec2(0.45, 1.0) + 1.4 * vec2(noise(a * 0.11, 30u), noise(a * 0.11 + 4.0, 31u)), 0.12, 6, 32u);
  vec3 c = mix(lin(247., 246., 243.), lin(216., 217., 219.), clamp(0.28 + 1.5 * cloud, 0.0, 1.0));
  vec2 v1 = vein(a, 12.0, 1.0, 40u), v2 = vein(b, 8.0, 0.9, 90u);
  float flow = 0.5 + 0.8 * noise(a * vec2(0.18, 0.9), 180u), side = 0.5 + 0.7 * noise(a * vec2(0.09, 0.25), 182u);
  c = mix(c, lin(158., 163., 170.),
    0.85 * v1.y * exp(-v1.x / (0.45 + 2.2 * max(side, 0.0))) * clamp(0.7 + 0.8 * noise(a * vec2(0.25, 1.4), 184u), 0.0, 1.0));
  c = mix(c, lin(96., 100., 108.), 0.85 * v1.y * exp(-v1.x / (0.06 + 0.42 * v1.y * clamp(flow, 0.0, 1.0) * max(side, 0.1))));
  c = mix(c, lin(198., 184., 160.), 0.30 * v1.y * exp(-v1.x / 0.5) * smoothstep(0.0, 0.4, noise(p * 0.17, 183u)));
  c = mix(c, lin(150., 154., 161.), 0.75 * v2.y * exp(-v2.x / (0.05 + 0.12 * max(flow, 0.0))));
  c *= 1.0 + 0.05 * fbm(p, 2.0, 6, 72u);
  return Mat(c, vec2(0), 0.20, 60.0, 1.0, 1.0);
}`,
  "black-marble": `${VEINS}
Mat surface(vec2 p) {
  p += vec2(60.0, 23.0);
  vec2 a = rot(0.62) * p, b = rot(0.95) * p + vec2(40.0, 7.0);
  float cloud = fbm(a * vec2(0.6, 1.0) + 1.4 * vec2(noise(a * 0.11, 30u), noise(a * 0.11 + 4.0, 31u)), 0.16, 6, 32u);
  vec3 c = mix(lin(29., 30., 33.), lin(56., 58., 62.), clamp(0.3 + 1.5 * cloud, 0.0, 1.0));
  vec2 v1 = vein(a, 9.0, 1.1, 40u), v2 = vein(b, 5.0, 1.0, 90u);
  float flow = 0.45 + 0.8 * noise(a * vec2(0.3, 1.2), 180u);
  c = mix(c, lin(104., 104., 106.), 0.45 * v1.y * exp(-v1.x / 0.6));
  c = mix(c, lin(234., 230., 222.), 0.88 * v1.y * exp(-v1.x / (0.02 + 0.13 * v1.y * clamp(flow, 0.05, 1.0))));
  c = mix(c, lin(196., 150., 84.), 0.5 * v1.y * exp(-v1.x / 0.16) * smoothstep(0.05, 0.4, noise(p * 0.2, 183u)));
  c = mix(c, lin(176., 174., 170.), 0.6 * v2.y * exp(-v2.x / 0.035));
  c *= 1.0 + 0.10 * fbm(p, 2.0, 6, 72u);
  return Mat(c, vec2(0), 0.08, 50.0, 1.0, 1.0 - clamp(1.2 * v1.y * exp(-v1.x / 0.16) + 0.8 * v2.y * exp(-v2.x / 0.05), 0.0, 1.0));
}`,
  concrete: `
Mat surface(vec2 p) {
  float big = fbm(p + 1.5 * vec2(noise(p * 0.15, 300u), noise(p * 0.15 + 3.0, 301u)), 0.10, 5, 302u), fine = fbm(p, 2.2, 6, 303u),
        trowel = fbm(rot(0.35) * p * vec2(0.22, 1.0), 0.6, 5, 304u);
  vec3 c = mix(lin(186., 184., 180.), lin(150., 149., 147.), clamp(0.5 + 1.1 * big + 0.35 * trowel, 0.0, 1.0));
  c *= 1.0 + 0.16 * fine;
  c *= 1.0 + 0.11 * noise(p * 30.0, 305u) * shown(30.0) + 0.07 * noise(p * 71.0, 306u) * shown(71.0);
  vec2 tilt = 0.10 * vec2(fbm(p + 0.05, 1.5, 6, 306u), fbm(p + 9.0, 1.5, 6, 307u));
  float shade = 1.0;
  for (int k = 0; k < 3; k++) {
    float f = k == 0 ? 0.55 : k == 1 ? 1.7 : 4.5;
    vec2 g = p * f + float(k) * 3.3;
    ivec2 i = ivec2(floor(g));
    vec3 r = rnd(i, 310u + uint(k)), s = rnd(i, 320u + uint(k));
    float R = (k == 0 ? 0.055 : 0.04) * (0.35 + s.x * s.x) * (k == 2 ? 0.5 : 1.0);
    vec2 to = (fract(g) - 0.15 - 0.7 * r.xy) / f;
    to = rot(s.y * 3.0) * to * vec2(1.0, 1.0 + 0.6 * s.z);
    float d = length(to) + 0.012 * noise(p * 22.0, 330u) - R;
    if (r.z < (k == 2 ? 0.4 : 0.55)) {
      float inside = soft(d, max(0.008, pixel * 0.6));
      shade *= 1.0 - inside * (0.62 - 0.35 * dot(normalize(to + 1e-5), vec2(0.6, 0.65)));
      c *= 1.0 + 0.10 * exp(-max(d, 0.0) / 0.03) * (1.0 - inside) * dot(normalize(to + 1e-5), vec2(0.6, 0.65));
    }
  }
  vec2 q = p + 0.5 * vec2(noise(p * 0.45, 340u), noise(p * 0.45 + 6.0, 341u)) + 0.10 * vec2(noise(p * 2.6, 342u), noise(p * 2.6 + 2.0, 343u));
  float line = abs(q.x * 0.32 + q.y - 21.5 - 0.6 * sin(q.x * 0.33));
  float crack = soft(line - 0.010 - 0.012 * noise(p * 1.7, 344u), max(0.010, pixel * 0.6)) * smoothstep(1.0, 5.0, p.x + noise(p * 0.5, 345u));
  shade *= 1.0 - 0.62 * crack;
  return Mat(c, tilt, 0.04, 14.0, shade, 1.0);
}`,
  terrazzo: `
Mat surface(vec2 p) {
  vec3 c = lin(238., 232., 222.) * (1.0 + 0.05 * fbm(p, 1.4, 7, 700u));
  c *= 1.0 - 0.12 * smoothstep(0.22, 0.42, noise(p * 14.0, 701u)) * shown(14.0) + 0.05 * noise(p * 40.0, 702u) * shown(40.0);
  float isGround = 1.0;
  /* Small stones first, larger ones over them. Each is a cell with straight sides, a little smaller than its place. */
  for (int k = 0; k < 4; k++) {
    float f = k == 0 ? 3.4 : k == 1 ? 1.9 : k == 2 ? 1.0 : 0.52;
    vec2 g = p * f + float(k) * 7.7;
    ivec2 o = ivec2(floor(g));
    ivec2 best = o;
    vec2 near = vec2(9);
    float dist = 99.0;
    for (int j = -1; j <= 1; j++)
      for (int i = -1; i <= 1; i++) {
        ivec2 n = o + ivec2(i, j);
        vec2 to = vec2(n) + 0.1 + 0.8 * rnd(n, 710u + uint(k)).xy - g;
        float d = dot(to, to);
        if (d < dist) {
          dist = d;
          near = to;
          best = n;
        }
      }
    vec3 r = rnd(best, 720u + uint(k)), s = rnd(best, 730u + uint(k));
    if (r.x > (k == 3 ? 0.34 : k == 2 ? 0.40 : 0.40)) continue;
    float d = 9.0;
    float sum = 0.0;
    for (int j = -2; j <= 2; j++)
      for (int i = -2; i <= 2; i++) {
        ivec2 n = best + ivec2(i, j);
        if (n == best) continue;
        vec2 to = vec2(n) + 0.1 + 0.8 * rnd(n, 710u + uint(k)).xy - g;
        {
          float e = dot(0.5 * (near + to), normalize(to - near));
          sum += exp(-e * 22.0);
        }
      }
    vec2 own = rot(s.x * 6.283185307) * -near;
    sum += exp(-(0.30 + 0.16 * s.y - abs(own.x)) * 22.0) + exp(-(0.40 - abs(own.y + 0.35 * own.x)) * 22.0);
    d = -log(sum) / 22.0;
    d = (d - 0.05 - 0.10 * s.z) / f + 0.030 * noise(p * 2.6, 740u) + 0.012 * noise(p * 9.0, 741u);
    vec3 st = r.y < 0.20   ? lin(196., 122., 96.)
              : r.y < 0.36 ? lin(112., 130., 122.)
              : r.y < 0.50 ? lin(214., 170., 120.)
              : r.y < 0.64 ? lin(92., 90., 94.)
              : r.y < 0.82 ? lin(190., 184., 178.)
                           : lin(226., 196., 182.);
    st *= 0.86 + 0.28 * r.z;
    st *= 1.0 + 0.30 * fbm(rot(s.x * 5.0) * p * vec2(1.0, 1.0 + 2.0 * s.y), 1.5, 5, 745u + uint(best.x & 7));
    st = mix(st, st * 1.5 + 0.05, 0.35 * exp(-abs(noise(rot(s.y * 6.0) * p * vec2(1.6, 0.6), 760u)) / 0.03) * step(0.55, s.z));
    c = mix(c, st, edge(-d));
    isGround = min(isGround, 1.0 - edge(-d));
    c *= 1.0 - 0.10 * exp(-pow(d / 0.02, 2.0));
  }
  return Mat(c, vec2(0), 0.18, 70.0, 1.0, isGround);
}`,
  denim: `
Mat surface(vec2 p) {
  p = rot(0.10) * p;
  const float N = 13.5;
  float seam = p.x - 12.4 - 0.05 * noise(vec2(p.y * 0.5, 1.0), 600u);
  float pucker = noise(vec2(p.x * 0.35, p.y * 1.05), 601u) * exp(-abs(seam + 0.4) / 1.1);
  vec2 q = p;
  q += 0.05 * vec2(noise(p * 0.9, 602u), noise(p * 0.9 + 3.0, 603u));
  if (seam > 0.0) q.y += 0.37;
  vec2 g = q * vec2(N, N);
  g.x += 0.30 * noise(vec2(q.x * 5.0, q.y * 0.8), 604u);
  vec2 c = floor(g), f = g - c - 0.5;
  float see = shown(N * 0.7);
  float phase = mod(c.x + c.y, 3.0);
  bool isWarp = phase > 0.5;
  float slub = 0.55 * noise(vec2(c.x * 0.71, q.y * 0.55), 605u) + 0.65 * (rnd(ivec2(int(c.x), 5), 606u).x - 0.5) +
               0.30 * noise(vec2(q.x * 9.0, q.y * 3.0), 607u);
  float wear = clamp(0.36 + 0.75 * fbm(p, 0.10, 4, 608u) + 0.55 * pucker +
                       0.30 * exp(-pow((abs(seam + 0.42) - 0.62) / 0.16, 2.0)) * (0.5 + noise(vec2(p.x, p.y * 1.4), 609u)),
    0.0, 1.0);
  vec3 indigo = mix(lin(38., 54., 86.), lin(98., 124., 162.), wear);
  indigo *= 1.0 + 0.42 * slub;
  vec3 weft = mix(lin(120., 134., 156.), lin(196., 204., 214.), 0.35 + 0.5 * wear);
  float y3 = (phase - 1.5 + f.y);
  float body = isWarp ? sqrt(max(0.0, 1.0 - pow(f.x / 0.56, 2.0))) * (1.0 - 0.45 * pow(abs(y3), 2.4))
                      : 0.78 * sqrt(max(0.0, 1.0 - pow(f.y / 0.6, 2.0))) * (1.0 - 1.9 * pow(abs(f.x), 2.6));
  /* Up close, each thread is twisted out of fibres. */
  vec2 way = isWarp ? q : q.yx;
  float fibre = 0.55 * noise(vec2(way.x * 70.0 + way.y * 26.0, way.y * 9.0), 613u) * shown(70.0) +
                0.6 * noise(vec2(way.x * 34.0 + way.y * 12.0, way.y * 7.0), 614u) * shown(34.0);
  vec3 col = mix(mix(indigo, weft, 0.24), (isWarp ? indigo : weft * 0.82) * (0.36 + 0.74 * body) * (1.0 + 0.42 * fibre), see);
  vec2 t = see * (isWarp ? vec2(f.x * 0.55, y3 * 0.12) : vec2(0.05, f.y * 0.4));
  float dg = (q.x + q.y) * N / 3.0;
  col *= 1.0 + (1.0 - see) * 0.10 * sin(dg * 6.283185307) * shown(N / 3.0);
  float shade = 1.0, isCloth = 1.0;
  t += vec2(0.20 * noise(p * vec2(0.13, 0.08), 610u), 0.20 * noise(p * vec2(0.09, 0.12) + 3.0, 611u)) + 0.34 * pucker * vec2(0.3, 1.0);
  /* The seam: the left side is folded over the right one, with two rows of stitches. */
  shade *= seam > 0.0 ? 1.0 - 0.62 * exp(-seam / 0.10) - 0.15 * exp(-seam / 0.5) : 1.0;
  t.x += seam < 0.0 ? 0.75 * exp(seam / 0.05) - 0.24 * exp(-pow((seam + 0.92) / 0.14, 2.0)) : 0.0;
  if (seam < 0.0) col *= 1.0 + 0.45 * exp(seam / 0.045);
  for (int i = 0; i < 2; i++) {
    float x = seam + 0.17 + 0.52 * float(i);
    float k = p.y / 0.34 + 0.4 * float(i);
    float n = floor(k), y = (k - n - 0.5) * 0.34;
    vec2 to = vec2(x + 0.015 * (rnd(ivec2(int(n), i), 612u).x - 0.5), y);
    to = rot(0.10) * to;
    float d = seg(to, vec2(0, -0.105), vec2(0, 0.105)) - 0.040;
    shade *= 1.0 - 0.42 * exp(-pow(x / 0.07, 2.0));
    shade *= 1.0 - 0.55 * soft(seg(to - vec2(0.025, 0.03), vec2(0, -0.105), vec2(0, 0.105)) - 0.04, 0.03);
    float cover = edge(d);
    if (cover > 0.0) {
      float twist = 0.5 + 0.5 * sin((to.y * 1.0 + to.x * 1.1) * 95.0);
      vec3 thread = mix(lin(176., 112., 44.), lin(232., 172., 92.), 0.6 * twist * shown(12.0) + 0.4 * (0.5 - to.x / 0.09));
      col = mix(col * shade, thread * (1.0 - 0.45 * pow(abs(to.x) / 0.042, 3.0)), cover);
      shade = mix(shade, 1.0, cover);
      isCloth = min(isCloth, 1.0 - cover);
      t = mix(t, vec2(0), cover);
    }
  }
  return Mat(col, t, 0.0, 10.0, shade, isCloth);
}`,
  canvas: `${WEAVE}
Mat surface(vec2 p) {
  Weave w = woven(p, 8.0, 1, 2, 0.42, 870u);
  float see = shown(6.5);
  vec3 c = lin(226., 214., 190.) * (1.0 + 0.05 * noise(p * 0.3, 875u));
  float slub = noise(w.isWarp ? vec2(w.cell.x * 0.9, p.y * 0.7) : vec2(p.x * 0.7, w.cell.y * 0.9), 876u);
  c *= 1.0 + 0.16 * slub;
  float fibre = fbm(w.isWarp ? p * vec2(1.0, 0.25) : p * vec2(0.25, 1.0), 26.0, 3, 877u);
  c *= 1.0 + 0.22 * fibre;
  c *= mix(0.86, (1.0 - 0.45 * w.gap) * (0.60 + 0.46 * w.body) * (1.0 + 0.34 * w.fibre), see);
  vec2 t = see * threadTilt(w, 0.75) + 0.10 * vec2(noise(p * 0.16, 881u), noise(p * 0.16 + 4.0, 882u));
  return Mat(c, t, 0.0, 10.0, 1.0, 1.0);
}`,
  velvet: `${FOLDS}
float heightAt(vec2 p) {
  vec2 q = p * 0.66;
  q += 1.8 * vec2(noise(q * 0.12, 893u), noise(q * 0.12 + 4.0, 894u));
  return 1.5 * folds(q + 41.0, 1.6, 890u) + 1.3 * noise(q * vec2(0.12, 0.2), 895u);
}
Mat surface(vec2 p) {
  vec2 t = slope(heightAt(p), p);
  t += 0.16 * vec2(noise(p * 0.35, 891u), noise(p * 0.35 + 4.0, 892u));
  vec2 facing = turned(t);
  vec3 n = normalize(vec3(-t, 1.0));
  /* Pile is bright where one looks along it: at the sides of a fold, most of all at the one away from the lamp's, and dark where one looks into it.
   */
  float graze = pow(1.0 - n.z, 0.72), to = 0.5 + 0.5 * dot(normalize(facing + 1e-4), vec2(0.55, 0.83));
  float nap = noise(p * 0.20 + 0.7 * noise(p * 0.45, 896u), 897u) * 0.6 + 0.35 * noise(rot(0.5) * p * vec2(0.3, 1.2), 898u);
  float glow = 0.10 + 1.25 * graze * (0.25 + 0.95 * to) + 0.16 * nap;
  float pile = fbm(p, 15.0, 4, 899u) + 0.7 * noise(p * 40.0, 889u) * shown(40.0);
  glow = max(0.02, glow * (1.0 + 0.45 * pile));
  vec3 c = mix(lin(52., 8., 24.), lin(204., 58., 96.), clamp(glow, 0.0, 1.0));
  c += vec3(0.20, 0.10, 0.13) * pow(clamp(glow - 0.45, 0.0, 1.0), 2.0);
  return Mat(c, 0.06 * t, 0.0, 10.0, 1.0, 1.0);
}`,
  satin: `${FOLDS}
float heightAt(vec2 p) {
  vec2 q = p * 0.62;
  q += 1.6 * vec2(noise(q * 0.13, 905u), noise(q * 0.13 + 4.0, 906u));
  return 1.5 * folds(q + 12.0, 2.0, 900u) + 0.8 * folds(rot(0.55) * q * 1.25 + 70.0, 1.0, 940u) + 1.6 * noise(q * vec2(0.10, 0.16), 907u);
}
Mat surface(vec2 p) {
  vec2 t = slope(heightAt(p), p);
  vec3 n = normalize(vec3(-turned(t), 1.0));
  /* A window on the left and a wall on the right are in it, both soft. */
  float a = pow(max(dot(n, normalize(vec3(-0.34, -0.40, 0.85))), 0.0), 16.0), b = pow(max(dot(n, normalize(vec3(0.42, 0.26, 0.87))), 0.0), 10.0),
        core = pow(a, 5.0);
  vec3 base = lin(226., 190., 172.);
  vec3 c = base * (0.52 + 0.62 * a + 0.20 * b) + vec3(0.30, 0.28, 0.26) * core;
  c = mix(c, c * c / base, 0.10 * (1.0 - a));
  float thread = fbm(rot(-0.5) * p * vec2(1.0, 0.03), 20.0, 3, 960u) + 0.4 * fbm(rot(-0.5) * p * vec2(0.03, 1.0), 20.0, 3, 964u);
  c *= 1.0 + 0.09 * thread;
  return Mat(c * 1.18, 0.12 * t, 0.0, 10.0, 1.0, 1.0);
}`,
  knit: `
/* Stockinette: rows of stitches, each two strands that lean to each other like a V and come out of the row below. */
Mat surface(vec2 p) {
  p *= 0.72;
  const float W = 0.60, H = 0.46;
  vec2 q = p + 0.07 * vec2(noise(p * 0.6, 970u), noise(p * 0.6 + 3.0, 971u));
  float col = floor(q.x / W);
  float x = q.x / W - col - 0.5;
  float s = x < 0.0 ? -1.0 : 1.0;
  float near = 99.0;
  vec2 hit = vec2(0);
  float row = 0.0;
  q.y += 0.07 * (rnd(ivec2(int(col), 2), 972u).x - 0.5);
  float base = floor(q.y / H);
  for (int k = -2; k <= 2; k++) {
    float r = base + float(k);
    vec3 one = rnd(ivec2(int(col), int(r)), 973u);
    vec2 l = vec2((abs(x) - 0.245) * W, q.y - (r + 0.5) * H);
    l = rot(-(0.40 + 0.08 * (one.x - 0.5))) * l;
    l.x += 0.34 * l.y * l.y - 0.012;
    float wide = 0.150 * (0.95 + 0.14 * one.y) * (1.0 - 0.30 * smoothstep(0.05, 0.42, l.y));
    vec2 e = l / vec2(wide, 0.44);
    float d = sqrt(e.x * e.x + pow(abs(e.y), 3.0));
    if (d < 1.0) {
      near = d;
      hit = vec2(l.x / wide, l.y);
      row = r;
      break;
    }
  }
  vec3 c = lin(222., 208., 186.);
  if (near > 90.0) return Mat(c * 0.16, vec2(0), 0.0, 10.0, 1.0, 1.0);
  vec3 one = rnd(ivec2(int(col), int(row)), 974u);
  float u = clamp(hit.x, -1.0, 1.0), v = hit.y / 0.44;
  float body = sqrt(max(0.0, 1.0 - u * u));
  /* Each strand is three threads twisted around each other, with hairs that stand off. */
  float turns = hit.y * 5.2 + asin(u) * 0.62 + one.x;
  float ply = abs(fract(turns) - 0.5) * 2.0;
  ply = 1.0 - pow(1.0 - ply, 2.2);
  vec2 along = rot(0.40 * s) * p;
  float fuzz = fbm(p, 20.0, 4, 975u), hair = fbm(rot(0.7 * s) * p * vec2(1.0, 0.22), 24.0, 3, 978u),
        stray = smoothstep(0.24, 0.42, noise(rot(1.1 + 2.0 * noise(p * 0.8, 979u)) * p * vec2(26.0, 3.0), 980u)) * shown(24.0);
  c *= 1.0 + 0.07 * (one.z - 0.5) + 0.06 * noise(p * 0.4, 976u);
  c *= (0.42 + 0.62 * body) * (1.0 - 0.42 * pow(abs(v), 2.6));
  c *= mix(0.86, 0.60 + 0.42 * ply, shown(9.0));
  c *= 1.0 + 0.26 * fuzz + 0.30 * hair;
  c = mix(c, lin(236., 226., 208.), 0.22 * stray);
  vec2 n = rot(0.40) * vec2(-u * 0.80, -v * 0.30 + 0.16 * (fract(turns) - 0.5) * shown(9.0));
  n.x *= s;
  return Mat(c, n, 0.0, 10.0, 1.0, 1.0);
}`,
  linen: `${FOLDS}
Mat surface(vec2 p) {
  float h = folds(p, 1.0, 200u);
  vec2 t = slope(h, p);
  vec2 q = rot(0.05) * p + 0.10 * t;
  q += 0.05 * vec2(noise(p * 0.8, 250u), noise(p * 0.8 + 4.0, 251u));
  const float N = 15.0;
  vec2 g = q * N;
  g += 0.35 * vec2(noise(vec2(q.x * N * 0.9, q.y * 1.3), 252u), noise(vec2(q.x * 1.3, q.y * N * 0.9), 253u));
  vec2 c = floor(g), f = g - c - 0.5;
  bool isOver = mod(c.x + c.y, 2.0) < 1.0;
  float see = shown(N * 0.8);
  float warpThick = 0.75 + 0.5 * noise(vec2(c.x * 0.77, q.y * 0.9), 254u) + 0.35 * noise(vec2(c.x * 5.1, 2.0), 255u),
        weftThick = 0.75 + 0.5 * noise(vec2(q.x * 0.9, c.y * 0.77), 256u) + 0.35 * noise(vec2(c.y * 5.1, 7.0), 257u);
  float across = isOver ? f.x : f.y, down = isOver ? f.y : f.x, thick = clamp(isOver ? warpThick : weftThick, 0.45, 1.25);
  float roundness = sqrt(max(0.0, 1.0 - pow(across / (0.56 * thick), 2.0))) * cos(down * 2.7);
  float gap = 1.0 - smoothstep(0.0, 0.42, roundness);
  float slub = 0.5 * noise(vec2(q.x * 7.0, q.y * 0.45), 258u) + 0.5 * noise(vec2(q.x * 0.45, q.y * 7.0), 259u);
  /* Up close, each thread is twisted out of fibres. */
  vec2 way = isOver ? q : q.yx;
  float fibre = 0.6 * noise(vec2(way.x * 80.0 + way.y * 24.0, way.y * 8.0), 261u) * shown(80.0) +
                0.6 * noise(vec2(way.x * 38.0 + way.y * 12.0, way.y * 6.0), 262u) * shown(38.0);
  vec3 col = lin(233., 226., 214.) * (1.0 + 0.10 * slub * (1.0 - 0.3 * see)) * (1.0 + 0.04 * noise(p * 0.5, 260u)) * (isOver ? 1.02 : 0.98);
  col *= 1.0 + see * (0.16 * fibre + 0.22 * (roundness - 0.8));
  col *= 1.0 - see * 0.34 * gap + (1.0 - see) * -0.05;
  t += see * (isOver ? vec2(across * -0.42, down * -0.15) : vec2(down * -0.15, across * -0.42));
  /* Less of the room is seen from between two folds. */
  return Mat(col, t, 0.0, 10.0, 1.0 - 0.10 * exp(-max(h, 0.0) * 4.0), 1.0);
}`,
  felt: `
Mat surface(vec2 p) {
  vec3 c = lin(96., 120., 112.) * (1.0 + 0.10 * fbm(p, 0.5, 5, 985u));
  float f = 0.0, pale = 0.0;
  for (int k = 0; k < 7; k++) {
    float a = float(k) * 0.9 + 0.4;
    vec2 q = rot(a) * p;
    q += 0.35 * vec2(noise(q * 0.9, 986u + uint(k)), noise(q * 0.9 + 5.0, 987u + uint(k)));
    float n = noise(q * vec2(13.0, 1.5) + float(k) * 9.0, 990u + uint(k));
    f += n * shown(12.0);
    pale = max(pale, (1.0 - smoothstep(0.02, 0.07, abs(n - 0.05))) * smoothstep(0.1, 0.5, noise(q * vec2(1.5, 0.7), 1000u + uint(k))));
  }
  c *= 1.0 + 0.16 * f;
  c = mix(c, c * 1.7 + 0.02, 0.22 * pale * shown(16.0));
  c *= 1.0 + 0.16 * fbm(p, 7.0, 4, 1010u);
  return Mat(c, 0.16 * vec2(fbm(p, 4.0, 5, 1015u), fbm(p + 3.0, 4.0, 5, 1016u)) + 0.05 * vec2(noise(p * 0.2, 1020u), noise(p * 0.2 + 3.0, 1021u)),
    0.0, 10.0, 1.0, 1.0);
}`,
  tartan: `${WEAVE}
/* The same stripes for the threads that run down and those that run across. */
vec4 stripes(float at) {
  const vec3 red = vec3(0.42, 0.018, 0.026), green = vec3(0.018, 0.085, 0.050), navy = vec3(0.012, 0.022, 0.068), white = vec3(0.72, 0.69, 0.62),
             gold = vec3(0.62, 0.36, 0.05);
  float x = abs(fract(at / 9.6) - 0.5) * 9.6;
  if (x < 0.10) return vec4(white, 0);
  if (x < 1.15) return vec4(red, 1);
  if (x < 1.33) return vec4(navy, 0);
  if (x < 1.52) return vec4(red, 1);
  if (x < 2.60) return vec4(navy, 0);
  if (x < 3.60) return vec4(green, 0);
  if (x < 3.72) return vec4(gold, 0);
  if (x < 4.55) return vec4(green, 0);
  return vec4(red, 1);
}
Mat surface(vec2 p) {
  p += vec2(1.7, 2.2);
  Weave w = woven(p, 11.0, 2, 4, 0.22, 1030u);
  float see = shown(5.0);
  vec2 at = (w.cell + 0.5) / 11.0;
  vec4 down = stripes(at.x), across = stripes(at.y);
  if (see < 1.0) {
    down = mix(stripes(p.x), down, see);
    across = mix(stripes(p.y), across, see);
  }
  vec4 own = w.isWarp ? down : across;
  vec3 c = mix((down.rgb + across.rgb) * 0.5, own.rgb * (0.38 + 0.96 * w.body) * (1.0 + 0.55 * w.fibre), see);
  float slub = noise(w.isWarp ? vec2(w.cell.x * 0.9, p.y * 0.8) : vec2(p.x * 0.8, w.cell.y * 0.9), 1036u);
  c *= 1.0 + 0.16 * slub + 0.30 * fbm(p, 19.0, 3, 1037u);
  c += 0.012 * (0.5 + fbm(p, 12.0, 3, 1040u));
  vec2 t = see * threadTilt(w, 0.45) + 0.16 * vec2(noise(p * vec2(0.12, 0.08), 1044u), noise(p * vec2(0.08, 0.12) + 4.0, 1045u));
  return Mat(c, t, 0.0, 10.0, 1.0, mix((down.a + across.a) * 0.5, own.a, see));
}`,
  notebook: `${WOOD}
Mat page(vec2 p) {
  vec3 c = lin(250., 247., 238.);
  c *= 1.0 + 0.045 * fbm(p, 1.1, 7, 80u) + 0.02 * noise(p * 0.12, 81u);
  float wob = 0.006 * noise(p * vec2(0.7, 1.3), 82u);
  float ink = 0.75 + 0.35 * noise(p * vec2(4.0, 60.0), 83u);
  float y = (p.y - 3.4) / 0.8, line = abs(fract(y + 0.5) - 0.5) * 0.8 + wob;
  float isBelow = step(-0.5, y);
  c = mix(c, lin(126., 168., 208.), 0.72 * ink * isBelow * edge(line - 0.018));
  c = mix(c, lin(226., 112., 118.), 0.78 * ink * edge(abs(p.x - 3.55 + wob) - 0.02));
  float bend = 0.05 * noise(vec2(p.x * 0.10, p.y * 0.05), 84u);
  vec2 t = vec2(0.10 * noise(p * vec2(0.13, 0.06), 85u) - 0.16 * exp(-(p.x - 0.9) * 0.9), 0.05 * noise(p * vec2(0.07, 0.11) + 7.0, 86u)) +
           0.03 * vec2(fbm(p, 5.0, 4, 87u), fbm(p + 5.0, 5.0, 4, 88u));
  return Mat(c, t, 0.0, 20.0, 1.0, 1.0);
}
Mat surface(vec2 p) {
  const float left = 1.25, pitch = 0.86, hole = left + 0.62;
  Mat under = boards(p + vec2(3.0, 0), 14.0, lin(112., 75., 50.), lin(80., 51., 34.), lin(40., 25., 18.), 1.25, 0.42, 0.2, 0.012);
  float d = left - p.x; /* > 0: beside the page */
  under.shade *= 1.0 - 0.75 * exp(-max(d, 0.0) / 0.10);
  Mat m = page(p);
  float k = floor(p.y / pitch), y = p.y - (k + 0.5) * pitch;
  vec2 fromHole = vec2(p.x - hole, y);
  float holed = length(max(abs(fromHole) - vec2(0.09, 0.12), 0.0)) - 0.08;
  float isHole = edge(holed);
  Mat below = under;
  below.shade *= 0.28;
  below.albedo = mix(below.albedo, lin(210., 205., 196.), 0.45);
  float isPage = edge(d);
  m.shade *= 1.0 - 0.35 * exp(-max(holed, 0.0) / 0.03);
  if (isHole > 0.5) m = below;
  Mat r = under;
  if (isPage > 0.5) r = m;
  r.albedo = mix(under.albedo * under.shade, m.albedo * m.shade, isPage);
  r.shade = 1.0;
  if (isPage > 0.5 && d > -0.05) r.albedo *= 1.12;
  /* Two wires come out of each hole and go around the back. */
  float shadow = 1.0;
  for (int i = 0; i < 2; i++) {
    float o = i == 0 ? -0.085 : 0.085;
    float t = clamp((p.x - (left - 0.42)) / (hole - left + 0.42), 0.0, 1.0), up = sin(t * 3.14159) * 0.42;
    float bow = 0.05 * (1.0 - t);
    float inRange = step(left - 0.42, p.x) * step(p.x, hole + 0.02);
    float yy = p.y - 0.26 * up - (k + 0.5) * pitch - o - bow;
    float yy2 = yy + pitch;
    float ds = min(abs(yy), abs(yy2));
    shadow *= 1.0 - 0.5 * inRange * soft(ds - 0.045, 0.02 + 0.10 * up);
  }
  r.albedo *= shadow;
  r.takesColor = isPage;
  for (int i = 0; i < 2; i++) {
    float o = i == 0 ? -0.085 : 0.085;
    float t = clamp((p.x - (left - 0.42)) / (hole - left + 0.42), 0.0, 1.0);
    float bow = 0.05 * (1.0 - t);
    vec2 a = vec2(left - 0.42, o + 0.05), b = vec2(hole, o);
    float dd = seg(vec2(p.x, y), a, b);
    const float R = 0.052;
    float v = (y - mix(a.y, b.y, t)) / R;
    float cover = edge(dd - R);
    float n = clamp(v, -1.0, 1.0);
    float turn = (t - 0.4) * 2.2;
    float shine = pow(max(0.0, 1.0 - abs(n + 0.42)), 5.0) * (0.45 + 0.75 * exp(-turn * turn * 3.0)) + 0.18 * pow(max(0.0, 1.0 - abs(n - 0.75)), 6.0);
    vec3 metal = mix(lin(64., 66., 70.), lin(150., 152., 156.), 0.5 - 0.5 * n) * (0.55 + 0.6 * (1.0 - abs(turn))) + shine * 0.9;
    if (cover > 0.0) {
      r.albedo = mix(r.albedo, metal, cover);
      r.takesColor *= 1.0 - cover;
      if (cover > 0.5) {
        r.tilt = vec2(0);
        r.gloss = 0.0;
      }
    }
  }
  return r;
}`,
  kraft: `
/* Paper that was crumpled and smoothed again: straight folds in all directions, each of which ends somewhere. Between two of them it leans its own
 * way. */
Mat surface(vec2 p) {
  vec2 w = p + 0.16 * vec2(noise(p * 0.5, 150u), noise(p * 0.5 + 4.0, 152u)) + 0.03 * vec2(noise(p * 2.7, 153u), noise(p * 2.7 + 4.0, 154u));
  vec2 t = vec2(0);
  float ridge = 0.0, valley = 0.0;
  for (int i = 0; i < 15; i++) {
    vec3 o = rnd(ivec2(i, 1), 100u);
    float turn = float(i) * 2.399963 + 0.5 * o.x;
    vec2 n = vec2(cos(turn), sin(turn)), a = vec2(-n.y, n.x);
    float wide = i < 5 ? 6.5 + 4.0 * o.y : i < 10 ? 3.6 + 2.0 * o.y : 1.7 + 1.2 * o.y, strong = i < 5 ? 0.115 : i < 10 ? 0.105 : 0.085;
    float x = dot(w, n) / wide + o.z * 9.0, y = dot(w, a);
    float c = floor(x);
    float here = 0.0, far = 9.0, which = 0.0;
    for (int k = -1; k <= 1; k++) {
      float at = c + float(k) + 0.15 + 0.7 * rnd(ivec2(int(c) + k, i), 101u).x;
      float d = (x - at) * wide;
      if (abs(d) < abs(far)) {
        far = d;
        which = c + float(k);
      }
    }
    /* A fold is there for a part of its line only. */
    vec3 r = rnd(ivec2(int(which), i), 102u);
    float there = smoothstep(0.02, 0.30, noise(vec2(y / (wide * 0.95) + r.y * 50.0, which * 3.3), 103u + uint(i)));
    float dir = r.x < 0.55 ? 1.0 : -1.0, lean = -dir * sign(far) * exp(-abs(far) / (wide * 0.26));
    lean *= smoothstep(0.0, 0.035, abs(far));
    t += n * lean * strong * there * (0.5 + r.z);
    float line = there * exp(-pow(far / (0.018 + 0.010 * r.z), 2.0)) *
                 (i < 5     ? 1.0
                   : i < 10 ? 0.8
                            : 0.55) *
                 (0.35 + 0.65 * smoothstep(-0.3, 0.3, noise(vec2(y * 1.9, which), 130u)));
    if (dir > 0.0) ridge += line;
    else valley += line;
  }
  t += 0.05 * vec2(noise(p * 0.35, 145u), noise(p * 0.35 + 5.0, 146u));
  vec3 col = lin(201., 161., 116.);
  col *= 1.0 + 0.05 * noise(p * 0.3, 142u);
  float fibres = fbm(rot(0.3) * p * vec2(1.0, 0.16), 14.0, 4, 143u) + 0.8 * fbm(rot(-0.9) * p * vec2(1.0, 0.2), 10.0, 4, 147u);
  col *= 1.0 + 0.15 * fibres;
  for (int k = 0; k < 2; k++) {
    vec2 g = p * (k == 0 ? 3.1 : 5.7);
    vec3 fl = rnd(ivec2(floor(g)), 151u + uint(k));
    float fleck =
      step(fl.z, 0.16) * edge(seg(fract(g), vec2(0.35), vec2(0.35) + 0.3 * vec2(cos(fl.x * 6.283185307), sin(fl.x * 6.283185307))) / 5.5 - 0.006);
    col = mix(col, fl.y < 0.6 ? lin(130., 92., 58.) : lin(232., 204., 166.), 0.45 * fleck);
  }
  col = mix(col, lin(240., 214., 178.), 0.62 * clamp(ridge, 0.0, 1.0));
  col *= 1.0 - 0.34 * clamp(valley, 0.0, 1.0);
  return Mat(col, 1.5 * t + 0.05 * vec2(fibres), 0.03, 10.0, 1.0, 1.0);
}`,
  sand: `
float dunes(vec2 p) {
  vec2 q = rot(-0.20) * p;
  q.y += 1.5 * noise(q * vec2(0.075, 0.12), 400u) + 0.40 * noise(q * vec2(0.28, 0.33), 401u) + 0.08 * noise(q * vec2(1.1, 0.9), 402u);
  q.x += 0.9 * noise(q * 0.09 + 8.0, 403u);
  float t = q.y * 0.45 + 0.42 * noise(vec2(q.x * 0.15, q.y * 0.11), 404u) + 0.16 * noise(q * vec2(0.42, 0.30), 407u), f = fract(t);
  float a = 0.72 + 0.95 * noise(vec2(q.x * 0.14, floor(t) * 1.9), 405u) * smoothstep(0.0, 0.12, f) * smoothstep(1.0, 0.88, f);
  float rise = f < 0.66 ? smoothstep(0.0, 0.66, f) : 1.0 - smoothstep(0.66, 1.0, f);
  return 0.38 * a * rise + 0.10 * noise(p * 0.2, 406u);
}
Mat surface(vec2 p) {
  float h = dunes(p);
  vec2 t = slope(h, p);
  t += 0.55 * vec2(fbm(p, 6.0, 4, 410u), fbm(p + 4.0, 6.0, 4, 411u));
  vec3 c = lin(226., 200., 160.) * (0.92 + 0.3 * h) * (1.0 + 0.06 * noise(p * 0.35, 412u));
  for (int k = 0; k < 2; k++) {
    float f = k == 0 ? 24.0 : 41.0, see = shown(f * 0.55);
    vec2 g = p * f;
    g.x += 0.5 * mod(floor(g.y), 2.0);
    vec3 r = rnd(ivec2(floor(g)), 420u + uint(k));
    vec2 to = fract(g) - 0.5 - 0.3 * (r.xy - 0.5);
    float body = 1.0 - smoothstep(0.36, 0.54, length(to));
    vec3 tint = r.z < 0.06 ? lin(120., 92., 70.) : r.z > 0.95 ? lin(255., 250., 240.) : r.z < 0.22 ? lin(214., 170., 120.) : lin(236., 212., 174.);
    c = mix(c, tint * (0.94 + 0.3 * h), see * body * (k == 0 ? 0.40 : 0.32));
    c *= 1.0 - see * 0.16 * (1.0 - body);
    t += see * body * to * 0.55;
  }
  return Mat(c, t, 0.0, 10.0, 0.82 + 0.5 * clamp(h, 0.0, 0.4), 1.0);
}`,
  grass: `
/* Blades in layers, the lower ones darker. Each one throws a shadow on what is below. */
Mat surface(vec2 p) {
  vec3 c = lin(30., 42., 16.) * (1.0 + 0.6 * fbm(p, 1.6, 3, 500u));
  for (int i = 0; i < 28; i++) {
    float z = float(i) / 27.0;
    vec3 o = rnd(ivec2(i, 1), 501u);
    vec2 wide = vec2(0.62 + 0.22 * o.y, 3.0 + 1.6 * o.z);
    float turn = 2.5 * (fract(float(i) * 0.618034) - 0.5) + 0.15;
    mat2 way = rot(turn);
    vec2 q = way * p + vec2(o.y, o.x) * 31.0;
    q.x += 0.07 * sin(q.y * 0.9 + 9.0 * o.x) + 0.05 * sin(q.y * 1.7 + q.x * 0.7);
    vec2 g = q / wide;
    float col = floor(g.x);
    g.y += rnd(ivec2(int(col), i), 510u).x * 5.0;
    ivec2 cell = ivec2(int(col), int(floor(g.y)));
    vec3 r = rnd(cell, 520u + uint(i));
    if (r.z > 0.93) continue;
    vec2 f = fract(g);
    float along = clamp((f.y - 0.03) / 0.94, 0.0, 1.0);
    if (r.y < 0.5) along = 1.0 - along;
    vec3 r2 = fract(r * 97.0 + r.zxy * 13.0);
    float bend = (r.x - 0.5) * 0.5, middle = 0.5 + 0.34 * (r2.z - 0.5) + bend * (along * along * 1.6 - 0.6) + 0.34 * (r2.x - 0.5) * (along - 0.5),
          wideHere = (0.085 + 0.055 * r2.x) * pow(max(0.0, 1.0 - along), 0.55) * smoothstep(0.0, 0.10, along), x = (f.x - middle) * wide.x,
          d = abs(x) - wideHere;
    float under = abs(x - (way * vec2(0.09, 0.11)).x) - wideHere;
    c *= 1.0 - 0.42 * soft(under, 0.045) * smoothstep(0.02, 0.2, along) * smoothstep(1.0, 0.9, along);
    float cover = edge(d);
    if (cover <= 0.0) continue;
    float v = x / max(wideHere, 1e-3);
    vec3 green = mix(lin(62., 96., 28.), lin(134., 168., 62.), clamp(0.15 + 0.62 * r2.y + 0.30 * (z - 0.5), 0.0, 1.0));
    if (r2.y > 0.975) green = lin(190., 176., 104.);
    green *= (0.42 + 0.62 * z) * (0.72 + 0.42 * along);
    green *= 1.0 + 0.20 * v * (turn > 0.0 ? -1.0 : 1.0) - 0.16 * exp(-v * v * 40.0) + 0.05 * sin(v * 14.0) * shown(16.0) +
             0.06 * sin(q.y * 5.0 + r.x * 40.0 + x * 60.0) * shown(12.0);
    float sheen = pow(max(0.0, 1.0 - abs(along - 0.45 - 0.3 * (r.x - 0.5)) * 2.6), 2.0) * r2.x * z;
    c = mix(c, mix(green, lin(206., 224., 150.), 0.30 * sheen), cover);
  }
  c *= 1.0 + 0.22 * noise(p * 0.22, 595u) + 0.12 * noise(p * 0.6, 596u);
  return Mat(c, vec2(0), 0.0, 10.0, 1.0, 1.0);
}`,
  mat: `
Mat surface(vec2 p) {
  vec2 q = p - vec2(1.0, 1.4);
  vec3 c = lin(38., 104., 84.);
  c *= 1.0 + 0.10 * noise(p * 0.10, 800u) + 0.05 * fbm(p, 1.2, 4, 801u);
  vec2 t = 0.30 * vec2(fbm(p, 11.0, 3, 802u), fbm(p + 3.0, 11.0, 3, 803u));
  c *= 1.0 + 0.10 * fbm(p, 11.0, 3, 804u);
  float ink = 0.80 + 0.20 * noise(p * 6.0, 805u);
  vec3 pale = lin(196., 216., 176.);
  vec2 one = abs(fract(q + 0.5) - 0.5), five = abs(fract(q / 5.0 + 0.5) - 0.5) * 5.0, tenth = abs(fract(q * 10.0 + 0.5) - 0.5) / 10.0;
  float thin = max(edge(one.x - 0.011), edge(one.y - 0.011)), thick = max(edge(five.x - 0.024), edge(five.y - 0.024));
  c = mix(c, pale, ink * 0.42 * thin);
  c = mix(c, pale, ink * 0.72 * thick);
  float ticks = max(edge(tenth.x - 0.008) * edge(five.y - 0.075), edge(tenth.y - 0.008) * edge(five.x - 0.075));
  c = mix(c, pale, ink * 0.6 * ticks);
  float across = abs(dot(q - vec2(0, 25), vec2(0.7071, 0.7071))), other = abs(dot(q - vec2(0, 10), vec2(0.866, -0.5)));
  c = mix(c, pale, ink * 0.5 * max(edge(across - 0.013), edge(other - 0.013)));
  /* Cuts from earlier work. */
  for (int k = 0; k < 9; k++) {
    vec3 r = rnd(ivec2(k, 1), 810u), s = rnd(ivec2(k, 2), 811u);
    vec2 a = r.xy * vec2(26, 40) - 3.0;
    float turn = s.x < 0.65 ? floor(s.y * 4.0) * 1.5708 + 0.03 * (s.z - 0.5) : s.y * 6.283185307;
    vec2 e = a + (3.0 + 11.0 * r.z) * vec2(cos(turn), sin(turn));
    vec2 dir = normalize(e - a), nrm = vec2(-dir.y, dir.x);
    if (dot(nrm, vec2(-0.6, -0.65)) < 0.0) nrm = -nrm;
    float d = seg(p, a, e), side = dot(p - a, nrm);
    float w = 0.010 + 0.006 * s.z;
    c *= 1.0 - 0.45 * soft(d - w * 0.5, max(0.006, pixel * 0.5));
    c += 0.05 * soft(abs(side + w * 1.8) + max(0.0, d - w * 3.0) * 4.0 - w * 0.6, max(0.006, pixel * 0.5));
  }
  return Mat(c, t, 0.05, 9.0, 1.0, 1.0);
}`,
};

const LIGHT = `
/** One lamp up on the left, a little nearer to that corner, and the light of the room. */
vec3 lit(Mat m, vec2 inCanvas) {
  const vec3 lamp = vec3(-0.52, -0.60, 0.61);
  vec3 up = normalize(vec3(-turned(m.tilt), 1.0));
  float direct = max(dot(up, lamp), 0.0) / lamp.z;
  float shine = m.gloss * pow(max(dot(up, normalize(lamp + vec3(0, 0, 1))), 0.0), m.sharpness);
  float near = mix(1.13, 0.80, smoothstep(0.0, 1.15, length(inCanvas - vec2(0.18, 0.12))));
  vec3 light = 0.66 * direct * near * vec3(1.03, 1.0, 0.95) + 0.36 * (0.85 + 0.15 * up.z) * mix(1.0, near, 0.6) * vec3(0.90, 0.96, 1.08);
  return m.albedo * m.shade * light + 0.25 * shine * near;
}

void main() {
  pixel = 1.0 / (scale * centimeter);
  result = vec4(0);
  for (int i = 0; i < sampleCount; i++) {
    vec2 aside = sampleCount == 1 ? vec2(0) : i == 0 ? vec2(-0.125, -0.375) : i == 1 ? vec2(0.375, -0.125) : i == 2 ? vec2(0.125, 0.375) : vec2(-0.375, 0.125);
    vec2 point = (gl_FragCoord.xy + startPx + aside) / scale; // Top row first.
    // The middle of the canvas is at a place that shows what is typical.
    Mat m = surface((point - canvasSize * 0.5) * mat2(turn.x, turn.y, -turn.y, turn.x) / centimeter + vec2(8.0, 10.6));
    result += vec4(clamp(lit(m, point / canvasSize), 0.0, 1.0), m.takesColor);
  }
  result /= float(sampleCount);
  result.rgb *= 1.0 + 0.012 * (rnd(ivec2(gl_FragCoord.xy + startPx), 990u).x - 0.5); // Hides the steps between colors.
}
`;

/** Draws the surface as linear light. Alpha is the share that takes on another color. */
export const surfaceFragmentShader = (name: SurfaceName): string => `${COMMON}${surfaces[name]}${LIGHT}`;
