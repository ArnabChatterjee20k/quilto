/** Paints a photo like a frame of an anime: flat areas, ink lines and a few steps of light. Everybody stays who they are. It runs on the graphics card. */

export const animeStyles = ["soft", "nineties", "manga"] as const;
export type AnimeStyle = (typeof animeStyles)[number];


const VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}`;

/** `px` is the size of one pixel, `unit` how many pixels a thousandth of the longer side has. */
const START = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D picture;
uniform sampler2D flow;
uniform vec2 px;
uniform float unit;
out vec4 result;
float lightOf(vec3 color) { return dot(color, vec3(0.299, 0.587, 0.114)); }
vec3 at(vec2 place) { return textureLod(picture, place, 0.0).rgb; }
/** Along the edge here, and how clear its direction is, from 0 to 1. */
vec3 wayAt(vec2 place) {
  vec3 g = textureLod(flow, place, 0.0).xyz;
  float root = sqrt(max((g.x - g.y) * (g.x - g.y) + 4.0 * g.z * g.z, 0.0));
  float most = 0.5 * (g.x + g.y + root), least = 0.5 * (g.x + g.y - root);
  vec2 way = vec2(most - g.x, -g.z);
  way = dot(way, way) > 1e-12 ? normalize(way) : vec2(0.0, 1.0);
  return vec3(way, most + least > 1e-6 ? (most - least) / (most + least) : 0.0);
}
`;

/** How the colors change here, as a structure tensor. */
const TENSOR = `${START}
void main() {
  vec2 uv = gl_FragCoord.xy * px;
  vec3 a = at(uv + px * vec2(-1.0, -1.0)), b = at(uv + px * vec2(0.0, -1.0)), c = at(uv + px * vec2(1.0, -1.0));
  vec3 d = at(uv + px * vec2(-1.0, 0.0)), f = at(uv + px * vec2(1.0, 0.0));
  vec3 g = at(uv + px * vec2(-1.0, 1.0)), h = at(uv + px * vec2(0.0, 1.0)), i = at(uv + px * vec2(1.0, 1.0));
  vec3 across = (c + 2.0 * f + i - a - 2.0 * d - g) * 0.25, down = (g + 2.0 * h + i - a - 2.0 * b - c) * 0.25;
  result = vec4(dot(across, across), dot(down, down), dot(across, down), 1.0);
}`;

const BLUR = `${START}
uniform vec2 along;
uniform float deviation;
void main() {
  vec2 uv = gl_FragCoord.xy * px;
  vec4 sum = vec4(0.0);
  float all = 0.0;
  for (int i = -12; i <= 12; i++) {
    float x = float(i) / 12.0 * 2.5;
    float weight = exp(-0.5 * x * x);
    sum += textureLod(picture, uv + along * px * x * deviation, 0.0) * weight;
    all += weight;
  }
  result = sum / all;
}`;

/**
 * Eight parts of an ellipse that lies along the edge here. The calmest ones count most, so areas get flat and edges stay sharp.
 * After "Anisotropic Kuwahara Filtering with Polynomial Weighting Functions" by Kyprianidis and others.
 */
const AREAS = `${START}
uniform float reach;
void main() {
  vec2 uv = gl_FragCoord.xy * px;
  vec3 way = wayAt(uv);
  float longer = reach * clamp(1.0 + way.z, 1.0, 2.0), shorter = reach / (1.0 + way.z);
  mat2 toCircle = mat2(way.x / longer, -way.y / shorter, way.y / longer, way.x / shorter);
  float zeta = 1.0 / reach, eta = (zeta + 0.92388) / 0.14645;
  vec4 mean0 = vec4(0.0), mean1 = vec4(0.0), mean2 = vec4(0.0), mean3 = vec4(0.0), mean4 = vec4(0.0), mean5 = vec4(0.0), mean6 = vec4(0.0), mean7 = vec4(0.0);
  vec3 square0 = vec3(0.0), square1 = vec3(0.0), square2 = vec3(0.0), square3 = vec3(0.0), square4 = vec3(0.0), square5 = vec3(0.0), square6 = vec3(0.0), square7 = vec3(0.0);
  float spread = longer / 9.0; // Large areas are looked at with gaps.
  for (int y = -9; y <= 9; y++) for (int x = -9; x <= 9; x++) {
    vec2 away = vec2(float(x), float(y)) * max(spread, 1.0);
    vec2 v = toCircle * away;
    float far = dot(v, v);
    if (far <= 1.0) {
      vec3 c = at(uv + away * px), cc = c * c;
      float fall = exp(-3.125 * far);
      vec2 curve = zeta - eta * v * v;
      vec4 one = max(vec4(v.y + curve.x, -v.x + curve.y, -v.y + curve.x, v.x + curve.y), 0.0);
      one *= one;
      vec2 w = 0.70711 * vec2(v.x - v.y, v.x + v.y);
      curve = zeta - eta * w * w;
      vec4 two = max(vec4(w.y + curve.x, -w.x + curve.y, -w.y + curve.x, w.x + curve.y), 0.0);
      two *= two;
      float whole = fall / max(dot(one, vec4(1.0)) + dot(two, vec4(1.0)), 1e-6);
      one *= whole;
      two *= whole;
      mean0 += vec4(c, 1.0) * one.x; square0 += cc * one.x;
      mean2 += vec4(c, 1.0) * one.y; square2 += cc * one.y;
      mean4 += vec4(c, 1.0) * one.z; square4 += cc * one.z;
      mean6 += vec4(c, 1.0) * one.w; square6 += cc * one.w;
      mean1 += vec4(c, 1.0) * two.x; square1 += cc * two.x;
      mean3 += vec4(c, 1.0) * two.y; square3 += cc * two.y;
      mean5 += vec4(c, 1.0) * two.z; square5 += cc * two.z;
      mean7 += vec4(c, 1.0) * two.w; square7 += cc * two.w;
    }
  }
  vec4 sum = vec4(0.0);
${Array.from({ length: 8 }, (_, i) => `  {
    vec3 mean = mean${i}.rgb / max(mean${i}.w, 1e-6), unrest = abs(square${i} / max(mean${i}.w, 1e-6) - mean * mean);
    float weight = 1.0 / (1.0 + pow(1000.0 * (unrest.r + unrest.g + unrest.b), 4.0));
    sum += vec4(mean, 1.0) * max(weight, 1e-9);
  }`).join("\n")}
  result = vec4(sum.rgb / sum.w, 1.0);
}`;

/** Across the edge: how much darker it is here than around. */
const DARKER = `${START}
uniform float width;
void main() {
  vec2 uv = gl_FragCoord.xy * px;
  vec2 way = wayAt(uv).xy, across = vec2(-way.y, way.x) * px;
  float near = 0.0, far = 0.0, allNear = 0.0, allFar = 0.0;
  for (int i = -10; i <= 10; i++) {
    float x = float(i) / 10.0 * 3.2;
    float light = lightOf(at(uv + across * x * width));
    float one = exp(-0.5 * x * x), two = exp(-0.5 * x * x / 2.56);
    near += light * one; allNear += one;
    far += light * two; allFar += two;
  }
  near /= allNear;
  far /= allFar;
  result = vec4((far - near) / (0.25 + far) * 4.0 * 0.5 + 0.5, near, 0.0, 1.0);
}`;

/** Along the edge, so that lines are long and smooth, and specks vanish. */
const LINES = `${START}
uniform float width;
void main() {
  vec2 uv = gl_FragCoord.xy * px;
  float sum = at(uv).r, all = 1.0;
  for (int side = 0; side < 2; side++) {
    vec2 place = uv, before = wayAt(uv).xy * (side == 0 ? 1.0 : -1.0);
    for (int i = 1; i <= 12; i++) {
      vec2 way = wayAt(place).xy;
      way *= dot(way, before) < 0.0 ? -1.0 : 1.0;
      place += way * px * width;
      before = way;
      float weight = exp(-0.5 * float(i * i) / 30.0);
      sum += at(place).r * weight;
      all += weight;
    }
  }
  result = vec4(vec3(sum / all), 1.0);
}`;

const COMPOSE = `${START}
uniform sampler2D lines;
uniform sampler2D glow;
uniform int style; // as in animeStyles
vec3 linear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 srgb(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 labOf(vec3 c) {
  c = linear(c);
  vec3 m = pow(max(vec3(dot(c, vec3(0.4122215, 0.5363325, 0.0514460)), dot(c, vec3(0.2119035, 0.6806995, 0.1073970)), dot(c, vec3(0.0883025, 0.2817188, 0.6299787))), 0.0), vec3(1.0 / 3.0));
  return vec3(dot(m, vec3(0.2104543, 0.7936178, -0.0040720)), dot(m, vec3(1.9779985, -2.4285922, 0.4505937)), dot(m, vec3(0.0259040, 0.7827718, -0.8086758)));
}
vec3 colorOf(vec3 lab) {
  vec3 m = vec3(lab.x + 0.3963378 * lab.y + 0.2158038 * lab.z, lab.x - 0.1055613 * lab.y - 0.0638542 * lab.z, lab.x - 0.0894842 * lab.y - 1.2914855 * lab.z);
  m = m * m * m;
  return srgb(vec3(dot(m, vec3(4.0767417, -3.3077116, 0.2309699)), dot(m, vec3(-1.2684380, 2.6097574, -0.3413194)), dot(m, vec3(-0.0041961, -0.7034186, 1.7076147))));
}
float stepped(float light, float count, float soft) {
  float steps = light * count, whole = floor(steps);
  return (whole + smoothstep(0.5 - soft, 0.5 + soft, steps - whole)) / count;
}
void main() {
  vec2 uv = gl_FragCoord.xy * px;
  vec3 lab = labOf(at(uv));
  float ink = smoothstep(0.522, 0.585, textureLod(lines, uv, 0.0).r);
  if (style == 2) {
    // White, a grey of dots, and black.
    // Half of it is compared with what is around, so that faces keep their shape in bright light and in the dark.
    float around = labOf(textureLod(glow, uv, 0.0).rgb).x, light = lab.x + (0.68 - around) * 0.45;
    vec2 turned = mat2(0.70711, 0.70711, -0.70711, 0.70711) * gl_FragCoord.xy / (unit * 4.2);
    float dots = length(fract(turned) - 0.5);
    float cover = smoothstep(0.74, 0.40, light) * 0.62;
    float dot_ = 1.0 - smoothstep(cover - 0.12, cover + 0.12, dots + 0.06);
    float black = 1.0 - smoothstep(0.30, 0.34, light);
    result = vec4(mix(vec3(0.985), vec3(0.07), max(max(ink, black), dot_ * 0.72)), 1.0);
    return;
  }
  bool isOld = style == 1;
  float light = mix(lab.x, stepped(lab.x, isOld ? 5.0 : 6.0, isOld ? 0.07 : 0.1), isOld ? 0.88 : 0.8);
  light = isOld ? pow(light, 1.02) * 0.97 + 0.02 : pow(light, 0.86);
  float strong = length(lab.yz);
  vec2 color = lab.yz * (isOld ? 1.18 : 1.32) / (1.0 + strong * 0.9);
  // Blue and green are brighter than in life. Skin is not.
  float cold = smoothstep(0.0, 0.06, -lab.y * 0.6 - lab.z);
  color *= 1.0 + 0.25 * cold;
  // Skin, wood and lamps keep the strength they have, or they turn orange.
  float warm = smoothstep(0.02, 0.06, lab.z) * smoothstep(-0.02, 0.02, lab.y) * (1.0 - smoothstep(0.13, 0.18, strong));
  color = mix(color, lab.yz * vec2(1.02, 0.84), warm);
  // Shadows lean to violet, light to a warm white.
  float dark = 1.0 - smoothstep(0.25, 0.7, light);
  color += dark * (isOld ? vec2(0.012, -0.012) : vec2(0.010, -0.026));
  color += smoothstep(0.75, 1.0, light) * (isOld ? vec2(0.003, 0.018) : vec2(0.004, 0.008));
  vec3 drawn = colorOf(vec3(light, color));
  vec3 shine = textureLod(glow, uv, 0.0).rgb;
  float bright = smoothstep(0.55, 1.0, lightOf(shine)) * (isOld ? 0.16 : 0.28);
  drawn = 1.0 - (1.0 - drawn) * (1.0 - shine * bright);
  // Ink in a dark tone of what it lies on.
  vec3 tone = colorOf(vec3(0.16 + 0.10 * light, color * 0.8 + vec2(0.012, -0.006)));
  drawn = mix(drawn, tone, ink * (isOld ? 0.95 : 0.88));
  if (isOld) {
    float speck = fract(sin(dot(floor(gl_FragCoord.xy / max(unit * 0.8, 1.0)), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    drawn += speck * 0.035;
  }
  result = vec4(drawn, 1.0);
}`;

const programs = { tensor: TENSOR, blur: BLUR, areas: AREAS, darker: DARKER, lines: LINES, compose: COMPOSE };
type Program = keyof typeof programs;

interface Target {
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer;
}

/** What draws where there is no graphics card, in Chrome, on Linux and on Windows. */
const STAND_INS = /swiftshader|llvmpipe|softpipe|basic render/i;

/** Throws without WebGL 2, where a processor stands in for the graphics card, or when the graphics stop. */
export function createAnimeFilter() {
  const canvas = new OffscreenCanvas(1, 1);
  const gl = canvas.getContext("webgl2", { antialias: false, depth: false, stencil: false, alpha: false, preserveDrawingBuffer: true, powerPreference: "high-performance", failIfMajorPerformanceCaveat: true });
  if (!gl) throw new Error("WebGL2 is unavailable");
  // The browser doesn't always say so itself.
  const name = String(gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
  if (STAND_INS.test(name)) {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    throw new Error(`The processor stands in for the graphics card: ${name}`);
  }
  if (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) throw new Error("The graphics can't keep fractions");
  gl.getExtension("OES_texture_float_linear");
  gl.bindVertexArray(gl.createVertexArray());
  const built = Object.fromEntries(Object.entries(programs).map(([name, source]) => [name, build(source)])) as Record<Program, WebGLProgram>;

  function build(fragment: string): WebGLProgram {
    const program = gl!.createProgram();
    const shaders = ([[gl!.VERTEX_SHADER, VERTEX], [gl!.FRAGMENT_SHADER, fragment]] as const).map(([type, source]) => {
      const shader = gl!.createShader(type)!;
      gl!.shaderSource(shader, source);
      gl!.compileShader(shader);
      gl!.attachShader(program, shader);
      return shader;
    });
    gl!.linkProgram(program);
    if (!gl!.getProgramParameter(program, gl!.LINK_STATUS)) throw new Error([gl!.getProgramInfoLog(program), ...shaders.map((shader) => gl!.getShaderInfoLog(shader))].join("\n"));
    return program;
  }

  function createTexture(width: number, height: number, format: number): WebGLTexture {
    const texture = gl!.createTexture();
    gl!.bindTexture(gl!.TEXTURE_2D, texture);
    gl!.texStorage2D(gl!.TEXTURE_2D, 1, format, width, height);
    for (const [name, value] of [[gl!.TEXTURE_MIN_FILTER, gl!.LINEAR], [gl!.TEXTURE_MAG_FILTER, gl!.LINEAR], [gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE], [gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE]] as const)
      gl!.texParameteri(gl!.TEXTURE_2D, name, value);
    return texture;
  }

  /** The canvas that is given back is used again for the next photo. */
  function paint(photo: ImageBitmap | OffscreenCanvas, style: AnimeStyle): OffscreenCanvas {
    const { width, height } = photo, unit = Math.max(width, height) / 1000;
    canvas.width = width;
    canvas.height = height;
    gl!.activeTexture(gl!.TEXTURE0);
    const source = createTexture(width, height, gl!.RGBA8);
    gl!.pixelStorei(gl!.UNPACK_FLIP_Y_WEBGL, true);
    gl!.texSubImage2D(gl!.TEXTURE_2D, 0, 0, 0, gl!.RGBA, gl!.UNSIGNED_BYTE, photo);
    const targets = new Map<WebGLTexture, Target>();
    /** Each takes up to 20 MB, so one that nothing needs any more is drawn on again. Deleted ones would stay until the graphics card has drawn everything. */
    const spare: Target[] = [];
    const free = (...textures: WebGLTexture[]) => void spare.push(...textures.map((texture) => targets.get(texture)!));
    const draw = (name: Program, inputs: Readonly<Record<string, WebGLTexture>>, numbers: Readonly<Record<string, number | readonly [number, number]>> = {}, isLast = false): WebGLTexture => {
      const program = built[name];
      let target: Target | undefined;
      if (!isLast) {
        gl!.activeTexture(gl!.TEXTURE0);
        target = spare.pop() ?? { texture: createTexture(width, height, gl!.RGBA16F), framebuffer: gl!.createFramebuffer() };
        targets.set(target.texture, target);
      }
      gl!.bindFramebuffer(gl!.FRAMEBUFFER, target?.framebuffer ?? null);
      if (target) gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, target.texture, 0);
      gl!.viewport(0, 0, width, height);
      gl!.useProgram(program);
      for (const [i, [input, texture]] of Object.entries(inputs).entries()) {
        gl!.activeTexture(gl!.TEXTURE0 + i);
        gl!.bindTexture(gl!.TEXTURE_2D, texture);
        gl!.uniform1i(gl!.getUniformLocation(program, input), i);
      }
      gl!.uniform2f(gl!.getUniformLocation(program, "px"), 1 / width, 1 / height);
      gl!.uniform1f(gl!.getUniformLocation(program, "unit"), unit);
      for (const [number, value] of Object.entries(numbers)) {
        const place = gl!.getUniformLocation(program, number);
        if (typeof value === "number") gl!.uniform1f(place, value);
        else gl!.uniform2f(place, value[0], value[1]);
      }
      if (name === "compose") gl!.uniform1i(gl!.getUniformLocation(program, "style"), animeStyles.indexOf(style));
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
      return target?.texture ?? source;
    };
    /** Draws from a texture that nothing else needs. */
    const drawOn = (name: Program, picture: WebGLTexture, inputs: Readonly<Record<string, WebGLTexture>>, numbers: Parameters<typeof draw>[2]) => {
      const drawn = draw(name, { picture, ...inputs }, numbers);
      free(picture);
      return drawn;
    };
    const blurred = (picture: WebGLTexture, deviation: number) => drawOn("blur", draw("blur", { picture }, { along: [1, 0], deviation }), {}, { along: [0, 1], deviation });

    const edges = drawOn("tensor", blurred(source, unit * 0.6), {}, {}), flow = blurred(edges, unit * 2.2);
    free(edges);
    const areas = drawOn("areas", draw("areas", { picture: source, flow }, { reach: unit * 4.5 }), { flow }, { reach: unit * 4 });
    const fine = draw("areas", { picture: source, flow }, { reach: unit * 1.8 });
    const lines = drawOn("lines", drawOn("darker", fine, { flow }, { width: unit * 0.95 }), { flow }, { width: unit * 0.9 });
    free(flow);
    const glow = blurred(areas, unit * (style === "manga" ? 45 : 14));
    draw("compose", { picture: areas, lines, glow }, {}, true);
    gl!.deleteTexture(source);
    for (const { texture, framebuffer } of targets.values()) {
      gl!.deleteTexture(texture);
      gl!.deleteFramebuffer(framebuffer);
    }
    if (gl!.isContextLost()) throw new Error("The graphics stopped");
    return canvas;
  }

  return { paint };
}
