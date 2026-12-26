/**
 * The colors of a photo changed as `adjustPixels` in the engine does it, step by step. That one is used for saved
 * pictures, so keep both the same. A check compares them.
 */
export const ADJUSTING = `
flat in vec4 adjustment; // warmth, how much light brightness gives, contrast and saturation
flat in vec4 fadeAndMore; // fade, highlights, shadows and tint. Fade is below 0 when nothing about this photo changes.
flat in vec4 toning; // the colors added to what is dark and to what is light
flat in vec4 deepBluesAndMore; // deep blues, vignette, grain, and how much skin is kept
uniform vec4 grainLevels; // see the engine's function of this name
uniform float speckPx;
uniform vec2 elementPx;

/** Under half a step either way, by the place on the canvas: it keeps smooth skies from showing steps. */
float roundingAt(ivec2 place) {
  uint hash = uint(place.x) * 0x9e3779b1u ^ uint(place.y) * 0x85ebca77u;
  hash = (hash ^ hash >> 15) * 0x2c1b3c6du;
  hash = (hash ^ hash >> 12) * 0x297a2d39u;
  return (float(hash >> 16) / 65536.0 - 0.5) * 0.98 / 255.0;
}

float speckAt(ivec2 at, int seed) {
  uint hash = uint(at.x + seed * 7919) * 0x9e3779b1u ^ uint(at.y) * 0x85ebca77u;
  hash = (hash ^ hash >> 15) * 0x2c1b3c6du;
  hash = (hash ^ hash >> 12) * 0x297a2d39u;
  return float(hash >> 16) / 32768.0 - 1.0;
}

float specksAt(vec2 point, int seed) {
  ivec2 at = ivec2(floor(point));
  vec2 between = fract(point);
  return mix(mix(speckAt(at, seed), speckAt(at + ivec2(1, 0), seed), between.x), mix(speckAt(at + ivec2(0, 1), seed), speckAt(at + 1, seed), between.x), between.y);
}

/** Takes and gives a premultiplied color. The place is in the photo, from -1 to 1, and the photo's short side in pixels. */
vec4 adjusted(vec4 photo, vec2 inPhoto, float shortSidePx) {
  if (photo.a == 0.0 || placeInAtlas < 0 || fadeAndMore.x < 0.0) return photo;
  float fade = fadeAndMore.x;
  vec3 color = min(photo.rgb / photo.a, 1.0);
  color = mix(color / 12.92, pow((color + 0.055) / 1.055, vec3(2.4)), vec3(greaterThan(color, vec3(0.04045))));
  vec3 cones = pow(max(mat3(
    0.4122214708, 0.2119034982, 0.0883024619, 0.5363325363, 0.6806995451, 0.2817188376, 0.0514459929, 0.1073969566, 0.6299787005) * color, 0.0), vec3(1.0 / 3.0));
  float lightness = dot(cones, vec3(0.2104542553, 0.793617785, -0.0040720468));
  vec2 ab = vec2(dot(cones, vec3(1.9779984951, -2.428592205, 0.4505937099)), dot(cones, vec3(0.0259040371, 0.7827717662, -0.808675766)))
    + (vec2(0.018, 0.055) * adjustment.x + vec2(0.045, -0.015) * fadeAndMore.w) * lightness;

  float lift = adjustment.y;
  float outward = min(1.0, dot(inPhoto, inPhoto) * 0.5);
  float base = lightness * (1.0 + 1.6 * deepBluesAndMore.x * min(0.0, ab.y)) * (1.0 - 0.6 * deepBluesAndMore.y * outward * outward);
  float light = base * lift / (1.0 + (lift - 1.0) * base);
  light += adjustment.z * 1.6 * light * (1.0 - light) * (light - 0.55);
  light += light * light * (1.0 - light) * (3.0 * fadeAndMore.z * (1.0 - light) * (1.0 - light) + 0.8 * fadeAndMore.y * light);
  ivec2 place = ivec2(gl_FragCoord.x, elementPx.y - gl_FragCoord.y) - ivec2(floor(viewPx.yz));
  float grain = deepBluesAndMore.z * clamp((shortSidePx / speckPx - 50.0) / 60.0, 0.0, 1.0); // roomForGrain in the engine
  if (grain > 0.0) {
    vec2 onCanvas = vec2(gl_FragCoord.x, elementPx.y - gl_FragCoord.y) - viewPx.yz;
    float specks = 0.0;
    if (grainLevels.z > 0.0) specks += grainLevels.z * specksAt(onCanvas / grainLevels.x, 1);
    if (grainLevels.w > 0.0) specks += grainLevels.w * specksAt(onCanvas / grainLevels.y, 2);
    light += grain * 0.6 * specks * light * (1.0 - light);
  }
  ab *= lightness > 0.0001 ? light / lightness : 1.0;
  float chroma = length(ab), saturation = adjustment.w;
  if (saturation < 0.0) ab *= 1.0 + saturation;
  else if (saturation > 0.0 && chroma > 0.0) {
    float likeSkin = clamp((dot(ab, vec2(0.574, 0.819)) / chroma - 0.8) * 5.0, 0.0, 1.0);
    ab *= 1.0 + 0.9 * saturation * (1.0 - 0.6 * likeSkin) * max(0.0, 1.0 - chroma / 0.32);
  }
  ab *= 1.0 - 0.25 * fade;
  float dark = 1.0 - light, dark4 = dark * dark * dark * dark, light2 = light * light;
  vec2 shadeAndBright = vec2(15000.0 * light2 * light2 * light * dark4 * dark4 * dark4 * dark4, 2.2 * light2 * light2 * light * dark);
  float inMiddle = max(deepBluesAndMore.w, pow(max(0.0, -saturation), 4.0));
  if (inMiddle > 0.0) {
    float skin = max(0.0, dot(ab, vec2(0.574, 0.819)) - abs(dot(ab, vec2(-0.819, 0.574))));
    float part = light * min(1.0, 4.0 * light) * dark * (1.0 - 0.85 * deepBluesAndMore.w * min(1.0, 18.0 * skin / max(light, 0.0001)));
    shadeAndBright = mix(shadeAndBright, vec2(dark, light) * part, inMiddle);
  }
  ab += toning.xy * shadeAndBright.x + toning.zw * shadeAndBright.y;
  if (fade > 0.0) {
    float added = 0.008 * fade * fade * fade;
    float lit = pow(light * light * light * (1.0 - added) + added, 1.0 / 3.0);
    ab *= light / lit;
    light = 0.14 * fade + lit * (1.0 - 0.18 * fade);
  }

  cones = light + mat2x3(0.3963377774, -0.1055613458, -0.0894841775, 0.2158037573, -0.0638541728, -1.291485548) * ab;
  color = mat3(
    4.0767416621, -1.2684380046, -0.0041960863, -3.3077115913, 2.6097574011, -0.7034186147, 0.2309699292, -0.3413193965, 1.707614701) * (cones * cones * cones);
  color /= max(1.0, max(color.r, max(color.g, color.b)));
  float least = min(color.r, min(color.g, color.b));
  if (least < 0.0) {
    float grey = max(0.0, dot(color, vec3(0.2126, 0.7152, 0.0722)));
    color = grey + (color - grey) * grey / (grey - least);
  }
  color = clamp(color, 0.0, 1.0);
  color = mix(color * 12.92, 1.055 * pow(color, vec3(1.0 / 2.4)) - 0.055, vec3(greaterThan(color, vec3(0.0031308))));
  return vec4(clamp(color + roundingAt(place), 0.0, 1.0) * photo.a, photo.a);
}
`;
