import { frameRims, LYING, magnetColors, MOST_ALONG_SHAPE, MOST_FIGURE_PARTS, MOST_LETTERS } from "@quilto/engine";
import { ADJUSTING } from "./photo-adjusting.ts";
import { EFFECT_OF_PHOTO, EFFECTS, SOFT_PLACE } from "./photo-effects.ts";
import { SPARE, SHARPER_MIP_LEVELS } from "./sharper-copies.ts";
import { LAYER_SIZE, MAX_CHUNKS, MIP_LEVELS, SLOT_SIZE } from "./thumbnail-atlas.ts";

// Lengths ending in Px are device pixels. The view uniforms turn canvas pixels into them.
// STYLED adds shadows and frames, ADJUSTED changes the colors of photos, TINTED brings them closer to a photomosaic's,
// and EFFECTS lays light, dust or paper over them. SHAPED cuts all photos together, into letters or a heart.
// Without them nothing of that is in the shader, so plain photos cost what they always did. Software graphics work through
// all of a shader for each pixel, also through what isn't used. So with SHADOW there is only a shadow in it.

/** Vertices of one photo or shadow. A shadow is a ring, because nothing of it shows under its own photo. */
export const VERTICES = { plain: 4, styled: 10 };

/** Frames that are more than one even color. The others are 0. */
export const FRAME_SHAPES = { double: 1, framed: 2, film: 3, filmWithCaption: 4, tape: 5, magnet: 6, stamp: 7, torn: 8 } as const;

/** Of all figures together. */
export const MOST_SHAPE_PARTS = MOST_FIGURE_PARTS * MOST_LETTERS;
export const SHAPE_PART = { quad: 1, hole: 2, beginsGroup: 4 } as const;

export interface ShaderParts {
  readonly isStyled: boolean;
  readonly isAdjusted: boolean;
  readonly isTinted: boolean;
  /** Only together with the three others. */
  readonly hasEffects: boolean;
  readonly isShaped: boolean;
  /** Only together with `isStyled`, for the shadows alone. */
  readonly isShadow: boolean;
}

const chunkCases = (lookUp: (chunk: number) => string) => Array.from({ length: MAX_CHUNKS }, (_, i) => `    case ${i}: ${lookUp(i)}`).join("\n");

export function vertexShader({ isStyled, isAdjusted, isTinted, hasEffects }: ShaderParts): string {
  return `#version 300 es
${isStyled ? "#define STYLED" : ""}
${isAdjusted ? "#define ADJUSTED" : ""}
${isTinted ? "#define TINTED" : ""}
${hasEffects ? "#define EFFECTS" : ""}
layout(location = 0) in vec4 cell;
layout(location = 1) in vec4 crop;
layout(location = 2) in vec2 chunkAndLayer;
layout(location = 3) in vec4 sharperPart;
layout(location = 4) in vec4 sharperPixels;
layout(location = 5) in vec2 turn; // cosine and sine, clockwise
uniform vec2 elementPx;
uniform vec3 viewPx;
uniform vec2 canvasSize;
uniform float cornerRadius;
uniform bool softEdges;
uniform bool showsOutside;
#ifdef STYLED
uniform highp float hexagonReach;
#endif
#ifdef STYLED
layout(location = 6) in vec4 photoPart; // x, y, width and height in the tile, in canvas pixels
layout(location = 7) in vec3 styling; // the shadow's deviation and distance, and the photo's corner radius. For a shadow instead how deep its paper can be cut into
flat out vec4 photoAreaPx; // center from the tile's center, and half its size
flat out float photoRadiusPx;
uniform float shadowReach; // in deviations
uniform highp int isLying;
flat out vec2 shadowPx; // deviation and distance; a deviation below 0 draws the photo
#endif
#ifdef ADJUSTED
layout(location = 8) in vec4 adjustmentOfPhoto;
layout(location = 9) in vec4 fadeAndMoreOfPhoto;
layout(location = 12) in vec4 toningOfPhoto; // tint and warmth of what is dark, and of what is light
layout(location = 13) in vec4 deepBluesAndMoreOfPhoto;
flat out vec4 adjustment;
flat out vec4 fadeAndMore;
flat out vec4 toning;
flat out vec4 deepBluesAndMore;
#endif
#ifdef TINTED
layout(location = 10) in vec3 multiplyOfTile;
layout(location = 11) in vec3 screenOfTile;
flat out vec3 multiplyBy;
flat out vec3 screenWith;
#endif
#ifdef EFFECTS
layout(location = 14) in vec4 effectOfPhoto;
flat out vec3 packedEffect;
flat out int middleTone; // beside the other whole numbers, because a fourth float would take a row more than every device has
#endif
out vec2 fromCenterPx;
out vec2 atlasPoint;
out vec2 sharperPoint;
flat out vec4 sharperArea;
flat out vec4 sharperFade;
flat out float sharperMipLevel;
flat out vec2 halfSizePx;
flat out float mipLevel;
flat out int placeInAtlas; // the slot's column and row, 3 bits each, then the layer, 12 bits, then the chunk. Below 0 without a photo
flat out vec2 canvasStartPx;
flat out vec2 tileTurn;
flat out int hasSoftEdges;

void main() {
  int vertex = min(gl_VertexID, 3);
  vec2 corner = vec2(vertex & 1, vertex >> 1);
  vec2 sizePx = cell.zw * viewPx.x;
  // The sides of these tiles run along the pixel rows and columns.
  bool isStraight = turn.x * turn.y == 0.0;
  bool isSoft = softEdges || !isStraight;
  // Room for the half pixel of antialiasing outside the edge. Slanted tiles also need room for the last pixel of the
  // canvas, which shows what is just inside it.
  float marginPx = !isStraight ? 2.0 : isSoft ? 0.5 : 0.0;
  vec2 cellStartPx = cell.xy * viewPx.x + viewPx.yz;
  // What may show past the canvas's edge has no edge to keep to.
  vec2 startPx = showsOutside ? vec2(-1e6) : viewPx.yz;
  vec2 endPx = showsOutside ? vec2(1e6) : canvasSize * viewPx.x + viewPx.yz;
  vec2 centerPx = cellStartPx + sizePx * 0.5;
  vec2 marginsPx = (corner * 2.0 - 1.0) * marginPx;
  bool isTurned = turn != vec2(1, 0);
  vec2 screenPx = isTurned
    ? centerPx + mat2(turn.x, turn.y, -turn.y, turn.x) * ((corner - 0.5) * sizePx + marginsPx)
    : (cell.xy + corner * cell.zw) * viewPx.x + viewPx.yz + marginsPx;
  if (isStraight) {
    // Photos at the side of the canvas reach over all of its last pixel, also when the canvas covers only part of it.
    screenPx = min(screenPx, screenPx * 2.0 - startPx - 1.0);
    screenPx = max(screenPx, screenPx * 2.0 - endPx + 1.0);
  }
  vec2 cellPoint = isTurned
    ? (screenPx - centerPx) * mat2(turn.x, turn.y, -turn.y, turn.x) / max(sizePx, 1e-6) + 0.5
    : (screenPx - cellStartPx) / max(sizePx, 1e-6);
  gl_Position = min(cell.z, cell.w) > 0.0
    ? vec4((screenPx / elementPx * 2.0 - 1.0) * vec2(1, -1), 0, 1)
    : vec4(2, 2, 2, 1);

  // Lengths from the center are along the screen. Only the crop and the corners are worked out along the tile.
  fromCenterPx = isTurned ? screenPx - centerPx : (cellPoint - 0.5) * sizePx;
  tileTurn = turn;
  hasSoftEdges = isSoft ? 1 : 0;
  halfSizePx = sizePx * 0.5;
  canvasStartPx = startPx - cellStartPx - halfSizePx;
#ifdef STYLED
  // From here on the cell is the part of the tile that the photo fills.
  photoAreaPx = vec4((photoPart.xy + photoPart.zw * 0.5 - cell.zw * 0.5) * viewPx.x, photoPart.zw * viewPx.x * 0.5);
  photoRadiusPx = styling.z * viewPx.x;
  cellPoint = (cellPoint * cell.zw - photoPart.xy) / max(photoPart.zw, 1e-6);
  sizePx = photoPart.zw * viewPx.x;
  shadowPx = styling.xy * viewPx.x;
  if (styling.x < 0.0) shadowPx.y = styling.y; // No length for a photo, but which color its magnet has.
#endif
  atlasPoint = crop.xy + cellPoint * crop.zw;
  float thumbnailMipLevel = log2(crop.z / sizePx.x);
  mipLevel = clamp(thumbnailMipLevel, 0.0, ${MIP_LEVELS - 1}.0);
  // The sharper copy covers sharperPart of the cell (x, y, width, height; the cell is 0 to 1).
  // Width 0 turns it off: also when the thumbnail itself has enough pixels.
  sharperArea = thumbnailMipLevel < 0.0 ? sharperPixels : vec4(0);
  if (sharperArea.z > 0.0) {
    // The spare pixels are not blurred away: this little shrinking needs no mipmap.
    vec2 perPx = sharperPixels.zw / (sharperPart.zw * sizePx);
    sharperPoint = (cellPoint - sharperPart.xy) / sharperPart.zw * sharperPixels.zw;
    // Where the cell shows more than the copy holds, the copy fades into the thumbnail. The fade is twice as wide as what
    // is missing, up to a quarter of the copy, so it comes in gradually while a photo is dragged.
    // Each side on its own (left, top, right, bottom), because a moved photo can run past the copy on one side only.
    vec4 missing = vec4(sharperPart.xy, 1.0 - sharperPart.xy - sharperPart.zw) / sharperPart.zwzw;
    sharperFade = min(vec4(0.25), 2.0 * missing) * sharperPixels.zwzw * vec4(greaterThan(missing, vec4(0.001)));
    sharperMipLevel = clamp(log2(max(perPx.x, perPx.y) / ${SPARE}), 0.0, ${SHARPER_MIP_LEVELS - 1}.0);
  } else {
    sharperPoint = vec2(0);
    sharperFade = vec4(0);
    sharperMipLevel = 0.0;
  }
  ivec2 slot = ivec2((crop.xy + crop.zw * 0.5) / ${SLOT_SIZE}.0);
  placeInAtlas = chunkAndLayer.x < 0.0 ? -1 : slot.x | slot.y << 3 | int(chunkAndLayer.y) << 6 | int(chunkAndLayer.x) << 18;
#ifdef ADJUSTED
  adjustment = vec4(adjustmentOfPhoto.x, pow(1.7, adjustmentOfPhoto.y), adjustmentOfPhoto.zw);
  fadeAndMore = fadeAndMoreOfPhoto;
  toning = toningOfPhoto.yyww * vec4(0.12, 0.37, 0.12, 0.37) + toningOfPhoto.xxzz * vec4(0.3, -0.1, 0.3, -0.1);
  deepBluesAndMore = deepBluesAndMoreOfPhoto;
  if (adjustmentOfPhoto == vec4(0) && fadeAndMore == vec4(0) && toningOfPhoto == vec4(0) && deepBluesAndMore.xyz == vec3(0)) fadeAndMore.x = -1.0;
#endif
#ifdef EFFECTS
  packedEffect = effectOfPhoto.xyz;
  middleTone = int(effectOfPhoto.w);
#endif
#ifdef TINTED
  multiplyBy = multiplyOfTile;
  screenWith = screenOfTile;
#endif

#ifdef STYLED
  if (shadowPx.x < 0.0 || min(cell.z, cell.w) <= 0.0) return;
  // A pixel averages over its square, which blurs by this little. It smooths sharp shadows and thin ones far away.
  shadowPx.x = length(vec2(shadowPx.x, 0.29));
  // The paper casts it, and that can be smaller than the tile.
  vec2 toPaperPx = mat2(turn.x, turn.y, -turn.y, turn.x) * photoAreaPx.xy;
  centerPx += toPaperPx;
  canvasStartPx -= toPaperPx;
  halfSizePx = photoAreaPx.zw;
  // A ring from the shadow's last trace to inside the photo's edge. Both follow the turned tile.
  vec2 down = shadowPx.y * vec2(turn.y, turn.x);
  float reachPx = isLying == 1 ? shadowPx.x * shadowReach * float(${LYING.softer}) + shadowPx.y * float(${LYING.farther}) + 1.0 : shadowPx.x * shadowReach + 1.0;
  int aroundIndex = (gl_VertexID >> 1) & 3;
  vec2 around = vec2(aroundIndex == 1 || aroundIndex == 2, aroundIndex >= 2) * 2.0 - 1.0;
  vec2 outer = around * (halfSizePx + reachPx) + max(around * down, 0.0) * around;
  float radiusPx = min(cornerRadius * viewPx.x, min(halfSizePx.x, halfSizePx.y));
  vec2 insidePx = hexagonReach > 0.0 ? halfSizePx * vec2(0.75, 0.625) : halfSizePx - radiusPx * 0.2929;
  vec2 inner = around * max(insidePx - 2.0 - photoRadiusPx, 0.0);
  fromCenterPx = mat2(turn.x, turn.y, -turn.y, turn.x) * ((gl_VertexID & 1) == 0 ? outer : inner);
  gl_Position = vec4(((centerPx + fromCenterPx) / elementPx * 2.0 - 1.0) * vec2(1, -1), 0, 1);
#endif
}`;
}

export function fragmentShader({ isStyled, isAdjusted, isTinted, hasEffects, isShaped, isShadow }: ShaderParts): string {
  return `#version 300 es
${isShaped ? "#define SHAPED" : ""}
${isShadow ? "#define SHADOW" : ""}
${isStyled ? "#define STYLED" : ""}
${isAdjusted ? "#define ADJUSTED" : ""}
${isTinted ? "#define TINTED" : ""}
${hasEffects ? "#define EFFECTS" : ""}
precision highp float;
precision highp int; // Without this a graphics driver may keep only 16 bits of a whole number.
precision highp sampler2DArray;
uniform sampler2DArray chunks[${MAX_CHUNKS}];
uniform sampler2D sharperCopies;
in vec2 fromCenterPx;
in vec2 atlasPoint;
in vec2 sharperPoint;
flat in vec4 sharperArea;
flat in vec4 sharperFade;
flat in float sharperMipLevel;
flat in vec2 halfSizePx;
flat in float mipLevel;
flat in int placeInAtlas;
flat in vec2 canvasStartPx;
uniform vec2 canvasSize;
uniform vec3 viewPx;
uniform bool showsOutside;
uniform vec2 canvasCorners; // how round the canvas is, above and below. Below 0 it ends as its pixels do
uniform float cornerRadius;
flat in vec2 tileTurn;
flat in int hasSoftEdges;
#ifdef STYLED
flat in vec4 photoAreaPx;
flat in float photoRadiusPx;
flat in vec2 shadowPx;
uniform float shadowStrength;
uniform highp int isLying; // as a print on a table
uniform bool hasFrame;
uniform vec4 frameColor; // premultiplied
uniform vec4 secondColor; // premultiplied
uniform int frameShape;
uniform bool isPaper; // it also lies under the photo
uniform bool leavesOutPhotos;
#endif
uniform highp float hexagonReach; // above 0 the outline is a hexagon, and its smoothing ends this far outside, in pixels
#ifdef SHAPED
uniform float edgeAlongShape; // the wider edge of a frame there, on the canvas
uniform int shapeFigureCount; // above 0 these figures cut all photos together
uniform vec4 shapeFigures[${MOST_LETTERS}]; // how far to the right and down it is the nearest, and its first part and the one after its last
uniform vec4 shapeParts[${MOST_SHAPE_PARTS * 2}];
uniform int shapeKinds[${MOST_SHAPE_PARTS}];
uniform highp sampler2D shapeMap; // or instead of parts, how far each cell of this box is outside, in cells
uniform vec4 shapeMapArea; // the box on the canvas. Without a width there is no map
#endif
out vec4 color;

/** How far outside a hexagon around 0 a point is. It stands on a corner and touches all sides of its box. Negative inside. */
float outsideHexagon(vec2 point, vec2 halfSize) {
  point = abs(point);
  vec2 slanted = vec2(halfSize.y * 0.5, halfSize.x);
  return max(point.x - halfSize.x, (dot(point, slanted) - halfSize.x * halfSize.y) / max(length(slanted), 1e-6));
}

${hasEffects ? `${EFFECT_OF_PHOTO}${SOFT_PLACE}
vec3 nearColor; // around this place in the photo, blurred. Only for the glow` : ""}

#ifdef SHAPED
/** How far outside of a side a point is. */
float outsideSide(vec2 point, vec2 from, vec2 to) {
  vec2 along = to - from;
  point -= from;
  return (point.x * along.y - point.y * along.x) / max(length(along), 1e-6);
}

/** How far outside of the nearest figure a point of the canvas is, as in \`outsideFigures\`. Figures stand side by side, in rows from the top. */
float outsideShape(vec2 point) {
  if (shapeMapArea.z > 0.0) {
    float cell = shapeMapArea.w / float(textureSize(shapeMap, 0).y);
    vec2 from = point - shapeMapArea.xy, nearest = clamp(from, vec2(cell * 0.5), shapeMapArea.zw - cell * 0.5);
    return textureLod(shapeMap, nearest / shapeMapArea.zw, 0.0).r * cell + length(from - nearest);
  }
  int figure = 0;
  while (figure < shapeFigureCount - 1 && (point.x > shapeFigures[figure].x || point.y > shapeFigures[figure].y)) figure++;
  float least = 1e6, group = 1e6;
  int end = int(shapeFigures[figure].w);
  for (int i = int(shapeFigures[figure].z); i < end; i++) {
    vec4 first = shapeParts[i * 2], second = shapeParts[i * 2 + 1];
    int kind = shapeKinds[i];
    float outside;
    if ((kind & ${SHAPE_PART.quad}) != 0) {
      outside = max(max(outsideSide(point, first.xy, first.zw), outsideSide(point, first.zw, second.xy)),
        max(outsideSide(point, second.xy, second.zw), outsideSide(point, second.zw, first.xy)));
    } else {
      vec2 from = point - first.xy;
      float radius = from.y > 0.0 ? (from.x > 0.0 ? second.z : second.w) : from.x > 0.0 ? second.y : second.x;
      vec2 past = abs(from) - first.zw + radius;
      outside = length(max(past, 0.0)) + min(max(past.x, past.y), 0.0) - radius;
    }
    if ((kind & ${SHAPE_PART.hole}) != 0) outside = -outside;
    if ((kind & ${SHAPE_PART.beginsGroup}) != 0) {
      least = min(least, group);
      group = outside;
    } else group = max(group, outside);
  }
  return min(least, group);
}
#endif

// A call puts the whole function into the shader once more. Graphics drivers take long to compile the many textures, so
// this one and photoColor are only called in one place.
vec4 thumbnailColor(bool isSeen) {
  const vec4 PLACEHOLDER = vec4(0.14, 0.14, 0.15, 0.28); // premultiplied see-through grey
  // Stay half a texel inside the slot at the coarser mipmap, so filtering never reaches a neighbour.
  float inset = 0.5 * exp2(ceil(mipLevel));
  vec2 slotOrigin = vec2(placeInAtlas & 7, placeInAtlas >> 3 & 7) * ${SLOT_SIZE}.0;
  vec2 inSlot = clamp(atlasPoint, slotOrigin + inset, slotOrigin + ${SLOT_SIZE}.0 - inset);
  vec3 point = vec3(inSlot / ${LAYER_SIZE}.0, placeInAtlas >> 6 & 4095);
${hasEffects ? `  // The glow looks up four more places, in the same call.
  vec4 seen = PLACEHOLDER, found = PLACEHOLDER;
  nearColor = vec3(0);
  int from = isSeen ? 0 : 1, end = hasGlow() ? 5 : 1, chunk = placeInAtlas >> 18, softPhoto = int(packedEffect.z);
  float level = mipLevel, weight = 0.0;
  for (int i = from; i < end; i++) {
    if (i > 0) {
      vec3 place = softPlace(i - 1, atlasPoint - slotOrigin);
      point = vec3((vec2(softPhoto & 7, softPhoto >> 3 & 7) * ${SLOT_SIZE}.0 + place.xy) / ${LAYER_SIZE}.0, softPhoto >> 6 & 4095);
      chunk = softPhoto >> 18;
      level = 0.0;
      weight = place.z;
    }
    switch (chunk) {
${chunkCases((chunk) => `found = textureLod(chunks[${chunk}], point, level); break;`)}
    }
    if (i == 0) seen = found;
    else nearColor += found.rgb * weight;
  }
  return seen;` : `  switch (placeInAtlas >> 18) {
${chunkCases((chunk) => `return textureLod(chunks[${chunk}], point, mipLevel);`)}
  }
  return PLACEHOLDER;`}
}

vec4 photoColor() {
  float copyStrength = 0.0;
  vec4 copyColor = vec4(0);
  if (sharperArea.z > 0.0) {
    vec4 toEdge = vec4(sharperPoint, sharperArea.zw - sharperPoint);
    // Without a fade this is 1, also just outside the copy: that is the smoothed edge of the cell.
    vec4 strength = mix(vec4(1), clamp(toEdge / max(sharperFade, 1e-6), 0.0, 1.0), vec4(greaterThan(sharperFade, vec4(0))));
    copyStrength = min(strength.x, strength.z) * min(strength.y, strength.w);
    // As in the thumbnail: stay half a texel inside.
    float edge = 0.5 * exp2(ceil(sharperMipLevel));
    vec2 inCopy = sharperArea.xy + clamp(sharperPoint, vec2(edge), sharperArea.zw - edge);
    if (copyStrength > 0.0) copyColor = textureLod(sharperCopies, inCopy / vec2(textureSize(sharperCopies, 0)), sharperMipLevel);
  }
${hasEffects ? "  if (copyStrength == 1.0 && !hasGlow()) return copyColor;\n  return mix(thumbnailColor(copyStrength < 1.0), copyColor, copyStrength);"
  : "  return copyStrength == 1.0 ? copyColor : mix(thumbnailColor(true), copyColor, copyStrength);"}
}
${isAdjusted ? `${ADJUSTING}
uniform vec4 tileInWhole; // While a photo is shown beyond its tile: that tile's middle from the photo's, and half its size.` : ""}
${hasEffects ? EFFECTS : ""}
#ifdef TINTED
flat in vec3 multiplyBy;
flat in vec3 screenWith;
/** As in \`cellTint\`, with premultiplied colors. */
vec4 tinted(vec4 photo) {
  vec3 darker = photo.rgb * multiplyBy;
  return vec4(darker + screenWith * (photo.a - darker), photo.a);
}
#endif
#ifdef STYLED
/** How far outside a rounded rectangle or a hexagon around 0 a point is. Negative inside. */
float outsideOf(vec2 point, vec2 halfSize, float radius) {
  if (hexagonReach > 0.0) return outsideHexagon(point, halfSize);
  vec2 past = abs(point) - halfSize + radius;
  return length(max(past, 0.0)) + min(max(past.x, past.y), 0.0) - radius;
}

/** The part of a Gaussian of deviation 1 around 0 that lies before x, to within 0.0003 (Abramowitz and Stegun, 7.1.27). */
float before(float x) {
  float a = abs(x) * 0.70710678;
  float d = 1.0 + a * (0.278393 + a * (0.230389 + a * (0.000972 + a * 0.078108)));
  d *= d;
  return x < 0.0 ? 0.5 / (d * d) : 1.0 - 0.5 / (d * d);
}

float between(float x, float halfLength, float deviation) {
  return before((x + halfLength) / deviation) - before((x - halfLength) / deviation);
}

/**
 * A rounded rectangle or a hexagon blurred by a Gaussian, at a point from its center. The rows between the corners have one width, so
 * their part has a formula. The rows through the corners are added up at 5 places near the point (Gauss-Legendre).
 * Corners that are small for the blur need no sum: what they cut off a sharp rectangle is a spot too small to see its shape.
 */
float shadowAt(vec2 point, vec2 halfSize, float radius, float deviation) {
  bool isHexagon = hexagonReach > 0.0;
  if (!isHexagon && radius < deviation * 1.2) {
    // The spot's area, its middle from the corner and its own deviation, for a radius of 1: 1 - pi / 4 and its moments.
    vec2 corner = halfSize - radius * 0.2234;
    float spread = 1.0 / (deviation * deviation + 0.0352 * radius * radius);
    vec2 near = exp(-0.5 * spread * (point - corner) * (point - corner)) + exp(-0.5 * spread * (point + corner) * (point + corner));
    return between(point.x, halfSize.x, deviation) * between(point.y, halfSize.y, deviation)
      - 0.2146 * radius * radius * spread * 0.15915494 * near.x * near.y;
  }
  float straight = isHexagon ? halfSize.y * 0.5 : halfSize.y - radius;
  float shade = between(point.x, halfSize.x, deviation) * between(point.y, straight, deviation);
  for (int side = -1; side <= 1; side += 2) {
    float y = point.y * float(side);
    float from = max(straight, y - deviation * 3.5);
    float to = min(halfSize.y, y + deviation * 3.5);
    if (from >= to) continue;
    // The slanted sides of a hexagon are long. Those many times as long as the blur take twice as many places.
    float end = to;
    bool isLong = isHexagon && deviation * 7.0 < halfSize.y;
    if (isLong) to = (from + to) * 0.5;
    for (int part = isLong ? 0 : 1; part < 2; part++) {
      float middle = (from + to) * 0.5, reach = (to - from) * 0.5;
      for (int i = -2; i <= 2; i++) {
        float place = i == 0 ? 0.0 : abs(i) == 1 ? 0.53846931 : 0.90617985;
        float weight = i == 0 ? 0.56888889 : abs(i) == 1 ? 0.47862867 : 0.23692689;
        float row = middle + reach * place * float(sign(i));
        float halfWidth = isHexagon ? halfSize.x * 2.0 * (1.0 - row / halfSize.y)
          : halfSize.x - radius + sqrt(max(0.0, radius * radius - (row - straight) * (row - straight)));
        float fromPoint = (row - y) / deviation;
        shade += weight * reach / deviation * 0.39894228 * exp(-0.5 * fromPoint * fromPoint) * between(point.x, halfWidth, deviation);
      }
      from = to;
      to = end;
    }
  }
  return shade;
}

/** How far a place along a side is from the middle of the nearest of many equal parts. They fill the side and are about as long as the pitch. */
float fromPart(float place, float side, float pitch) {
  float part = side / max(1.0, floor(side / pitch + 0.5));
  return (fract(place / part) - 0.5) * part;
}

/** How far a point is from the middle of the nearest hole of a stamp. These are on its edge. */
float toStampHole(vec2 point, vec2 halfSize, float radius, float pitch) {
  vec2 near = abs(point);
  if (hexagonReach > 0.0) {
    vec2 side = vec2(halfSize.x, -halfSize.y * 0.5);
    float sideLength = length(side);
    side /= max(sideLength, 1e-6);
    vec2 fromTop = near - vec2(0, halfSize.y);
    return min(length(vec2(fromPart(dot(fromTop, side), sideLength, pitch), dot(fromTop, vec2(-side.y, side.x)))),
      length(vec2(fromPart(point.y + halfSize.y * 0.5, halfSize.y, pitch), near.x - halfSize.x)));
  }
  if (radius > 0.0) {
    // Along a quarter of the edge, from the middle of the right side to the middle of the upper one.
    vec2 straight = halfSize - radius, past = near - straight;
    float around = past.x > 0.0 && past.y > 0.0 ? straight.y + atan(past.y, past.x) * radius
      : past.x > past.y ? near.y : straight.y + 1.5707963 * radius + straight.x - near.x;
    float quarter = straight.x + straight.y + 1.5707963 * radius;
    return length(vec2(fromPart(around + 0.5 * quarter / max(1.0, floor(quarter / pitch + 0.5)), quarter, pitch), outsideOf(point, halfSize, radius)));
  }
  return min(length(vec2(fromPart(point.x + halfSize.x, halfSize.x * 2.0, pitch), near.y - halfSize.y)),
    length(vec2(fromPart(point.y + halfSize.y, halfSize.y * 2.0, pitch), near.x - halfSize.x)));
}

/** How much is torn off at a place, from 0 to 1. */
float tornOff(vec2 place) {
  float wave = sin(place.x * 0.9 + 2.0 * sin(place.y * 0.37)) + sin(place.y * 1.1 + 2.0 * sin(place.x * 0.31 + 1.0))
    + 0.6 * sin(place.x * 2.9 + place.y * 0.7) + 0.6 * sin(place.y * 3.3 - place.x * 0.5 + 2.0)
    + 0.35 * sin((place.x + place.y) * 7.7) + 0.35 * sin((place.x - place.y) * 8.9);
  return clamp(0.5 + wave * 0.16, 0.0, 1.0);
}

/** How far a point is outside a paper whose edge is cut into. Cuts too small for the pixels fade away. */
float outsideCutPaper(vec2 point, float outsidePx, float radiusPx, float edgePx) {
  if (frameShape == ${FRAME_SHAPES.stamp}) {
    float pitch = max(edgePx * 0.85, 1e-3);
    return max(outsidePx, edgePx * ${frameRims.stamp} * smoothstep(1.5, 3.0, pitch) - toStampHole(point, halfSizePx, radiusPx, pitch));
  }
  return outsidePx + edgePx * ${frameRims.torn} * mix(0.3, tornOff(point / max(edgePx, 1e-3)), smoothstep(1.0, 3.0, edgePx));
}

/** How much of a pixel is film and not a hole. */
float filmAt(vec2 point) {
  vec2 edges = halfSizePx - vec2(photoAreaPx.z, photoAreaPx.w - photoAreaPx.y);
  bool isUpright = edges.x > edges.y;
  float edgePx = max(edges.x, edges.y), pitch = max(edgePx * 0.86, 1e-3);
  vec2 along = isUpright ? point.yx : point, halfSize = isUpright ? halfSizePx.yx : halfSizePx;
  if (frameShape == ${FRAME_SHAPES.filmWithCaption} && !isUpright && along.y > 0.0) return 1.0;
  vec2 past = abs(vec2(fromPart(along.x + halfSize.x, halfSize.x * 2.0, pitch), abs(along.y) - halfSize.y + edgePx * 0.5)) - edgePx * vec2(0.1, 0.17);
  float outsideHole = length(max(past, 0.0)) + min(max(past.x, past.y), 0.0) - edgePx * 0.08;
  return 1.0 - clamp(0.5 - outsideHole, 0.0, 1.0) * smoothstep(1.5, 3.0, pitch);
}

/** The tape across the paper's upper edge, a little askew and with ends like teeth. */
vec4 tapeAt(vec2 point, float edgePx) {
  vec2 fromMiddle = mat2(0.99905, 0.04362, -0.04362, 0.99905) * (point - vec2(0, edgePx - halfSizePx.y));
  float teeth = abs(fract(fromMiddle.y / (edgePx * 0.24)) - 0.5) * 0.16 * edgePx;
  vec2 past = abs(fromMiddle) - vec2(min(halfSizePx.x * 0.4, edgePx * 3.4) - teeth, edgePx * 0.74);
  return secondColor * 0.86 * clamp(0.5 - max(past.x, past.y), 0.0, 1.0);
}

/** How high a print is at a place, from 0 to 1. One of its lower corners curls up. */
float raisedAt(vec2 point) {
  vec2 part = point / max(halfSizePx, 1e-3);
  float toCorner = max(0.0, 0.5 * (part.y + (tileTurn.y > 0.0 ? part.x : -part.x)) - 0.3) / 0.7;
  return min(toCorner * toCorner, 1.0) * min(abs(tileTurn.y) * 12.0, 1.0);
}

/** A round magnet on the paper's upper edge, with a rim, a shine and a little shadow below. */
vec4 magnetAt(vec2 point, float edgePx) {
  if (shadowPx.y < -1.5) return vec4(0);
  const vec3 colors[${magnetColors.length}] = vec3[${magnetColors.length}](${magnetColors.map((color) => `vec3(${color.slice(0, 3).join(", ")})`).join(", ")});
  vec3 color = shadowPx.y < 0.0 ? secondColor.rgb : colors[int(shadowPx.y)];
  float radius = edgePx * 1.05, away; // With its shadow it ends above the photo.
  vec2 fromMiddle = point - vec2(0, edgePx * 1.4 - halfSizePx.y);
  away = length(fromMiddle);
  float shade = 0.38 * (1.0 - smoothstep(radius * 0.8, radius * 1.25, length(fromMiddle - vec2(0.12, 0.25) * radius)));
  vec3 lit = color * (away > radius * 0.72 ? 0.84 : 1.0);
  lit = mix(lit, vec3(1), 0.55 * (1.0 - smoothstep(radius * 0.1, radius * 0.3, length(fromMiddle + vec2(0.28, 0.32) * radius))));
  float disc = clamp(radius - away + 0.5, 0.0, 1.0);
  return vec4(lit * disc, disc + shade * (1.0 - disc));
}

/** The photo in its frame. The point is outsidePx outside the frame's edge and outsidePhotoPx outside the photo's. */
vec4 framedColor(vec4 photo, vec2 point, float outsidePx, float outsidePhotoPx) {
  float inPhoto = clamp(0.5 - outsidePhotoPx, 0.0, 1.0);
  vec4 frame = frameColor;
  if (isPaper) {
    // A thin, slightly darker rim, so white paper can be told from a white background.
    float rimPx = (halfSizePx.x - photoAreaPx.z) * 0.06;
    float inRim = clamp(outsidePx + rimPx + 0.5, 0.0, 1.0) - clamp(outsidePx + 0.5, 0.0, 1.0);
    if (isLying == 1) {
      // The lamp shines on the edges at the upper left. Those on the other side are dark, and the raised corner leans away from it.
      vec2 past = abs(point) - halfSizePx, side = past.x > past.y ? vec2(sign(point.x), 0) : vec2(0, sign(point.y));
      float away = dot(mat2(tileTurn.x, tileTurn.y, -tileTurn.y, tileTurn.x) * side, vec2(0.66, 0.75));
      frame.rgb *= (1.0 - (away > 0.0 ? 0.3 : 0.05) * inRim) * (1.0 - 0.12 * raisedAt(point));
    } else if (frameShape != ${FRAME_SHAPES.framed}) frame.rgb *= 1.0 - 0.16 * inRim;
  }
  float edgePx = halfSizePx.x - photoAreaPx.z;
  if (frameShape == ${FRAME_SHAPES.double}) {
    float linePx = edgePx * ${frameRims.double};
    frame = mix(frame, secondColor, max(clamp(outsidePx + linePx + 0.5, 0.0, 1.0), clamp(linePx - outsidePhotoPx + 0.5, 0.0, 1.0)));
  } else if (frameShape == ${FRAME_SHAPES.framed}) {
    float fromFramePx = -outsidePx - edgePx * ${frameRims.framed};
    frame.rgb *= 1.0 - 0.2 * exp(-max(fromFramePx, 0.0) / max(edgePx * 0.12, 1e-3)) - 0.14 * clamp(edgePx * 0.05 - outsidePhotoPx + 0.5, 0.0, 1.0);
    frame = mix(frame, secondColor, clamp(0.5 - fromFramePx, 0.0, 1.0));
  }
  // The photo drawn on top later has the same smooth edge. A pixel more of the border keeps a line from showing there.
  if (leavesOutPhotos) return isPaper ? frame : frame * clamp(1.5 + outsidePhotoPx, 0.0, 1.0);
  return photo * inPhoto + frame * (1.0 - inPhoto * (isPaper ? photo.a : 1.0));
}
#endif

/** How much of this pixel is on a canvas that ends inside of a frame. */
float onCanvas() {
  // It ends with whole pixels, as in a file, so that nothing shows between it and the frame.
  vec2 startPx = ceil(viewPx.yz - 0.01), halfPx = (floor(viewPx.yz + canvasSize * viewPx.x + 0.01) - startPx) * 0.5;
  vec2 point = fromCenterPx - canvasStartPx + viewPx.yz - startPx - halfPx;
  float radius = min((point.y < 0.0 ? canvasCorners.x : canvasCorners.y) * viewPx.x, min(halfPx.x, halfPx.y));
  vec2 past = abs(point) - halfPx + radius;
  return clamp(0.5 + radius - length(max(past, 0.0)) - min(max(past.x, past.y), 0.0), 0.0, 1.0);
}

void drawPhoto() {
  // The canvas's last pixel shows what is just inside it.
  float radiusPx = min(cornerRadius * viewPx.x, min(halfSizePx.x, halfSizePx.y));
  vec2 canvasEndPx = showsOutside ? vec2(1e6) : canvasStartPx + canvasSize * viewPx.x;
  vec2 pointPx = min(max(fromCenterPx, canvasStartPx + 0.5), canvasEndPx - 0.5);
  vec2 tilePointPx = pointPx * mat2(tileTurn.x, tileTurn.y, -tileTurn.y, tileTurn.x);
  vec2 pastCornerCenter = abs(tilePointPx) - halfSizePx + radiusPx;
  float outsidePx = length(max(pastCornerCenter, 0.0)) + min(max(pastCornerCenter.x, pastCornerCenter.y), 0.0) - radiusPx;
  bool inCorner = radiusPx > 0.0 && min(pastCornerCenter.x, pastCornerCenter.y) > 0.0;
  float coverage = hasSoftEdges == 1 || inCorner ? clamp(0.5 - outsidePx, 0.0, 1.0) : 1.0;
  if (hexagonReach > 0.0) {
    outsidePx = outsideHexagon(tilePointPx, halfSizePx);
    coverage = clamp(hexagonReach - outsidePx, 0.0, 1.0);
  }
#ifdef SHAPED
  float outsideShapePx = -1e6;
  if (shapeFigureCount > 0) {
    outsideShapePx = outsideShape((pointPx - canvasStartPx) / viewPx.x) * viewPx.x;
    outsidePx = max(outsidePx, outsideShapePx);
    coverage = min(coverage, clamp(0.5 - outsideShapePx, 0.0, 1.0));
  }
  bool isWhole = hexagonReach == 0.0 && shapeFigureCount == 0;
#else
  bool isWhole = hexagonReach == 0.0;
#endif
#ifdef STYLED
  if (frameShape >= ${FRAME_SHAPES.stamp}) {
    outsidePx = outsideCutPaper(tilePointPx, outsidePx, radiusPx, shadowPx.x >= 0.0 ? photoRadiusPx : halfSizePx.x - photoAreaPx.z);
    coverage = min(coverage, clamp(0.5 - outsidePx, 0.0, 1.0));
  }
  if (shadowPx.x >= 0.0) {
    // The ring also covers what lies outside a photo with a sharp edge.
    if (hasSoftEdges == 0 && !inCorner && outsidePx >= 0.0) coverage = 0.0;
    // Whole under the smoothed edge: the photo covers its share of that pixel, and less would leave a light line.
    if (coverage == 1.0) discard;
    // The soft one, and for a print the close one where it touches. A corner that curls up is farther from what it shades.
    float raised = isLying == 1 ? raisedAt(tilePointPx) : 0.0, light = 1.0;
    for (int part = 0; part <= isLying; part++) {
      vec2 way = isLying == 0 ? vec2(0, shadowPx.y) : vec2(0.62, 1.0) * shadowPx.y * (part == 0 ? 1.0 + ${(LYING.farther / 1.177 - 1).toFixed(3)} * raised : 0.14);
      float deviation = part == 0 ? shadowPx.x * (1.0 + ${(LYING.softer - 1).toFixed(2)} * raised) : length(vec2(shadowPx.x * 0.13, 0.29));
      float strength = part == 0 ? shadowStrength : min(shadowStrength * 1.25, 1.0) * (1.0 - 0.85 * raised);
      light *= 1.0 - strength * shadowAt((pointPx - way) * mat2(tileTurn.x, tileTurn.y, -tileTurn.y, tileTurn.x), halfSizePx, radiusPx, deviation);
    }
    color = vec4(0, 0, 0, 1.0 - light);
    return;
  }
#endif
#ifndef SHADOW
#ifdef STYLED
  float outsidePhotoPx = hasFrame ? outsideOf(tilePointPx - photoAreaPx.xy, photoAreaPx.zw, photoRadiusPx) : 0.0;
  // Without a frame only the strip under a photo is paper. Everywhere else the photo ends where the tile does, and smoothing that edge twice would show the paper there.
  bool isAboveStrip = photoAreaPx.w >= halfSizePx.y || tilePointPx.y < photoAreaPx.y + photoAreaPx.w - photoRadiusPx;
  if (photoAreaPx.z >= halfSizePx.x && isAboveStrip) outsidePhotoPx = -1e3;
#ifdef SHAPED
  // Where the shape cuts a photo, its frame goes along the cut.
  if (hasFrame) {
    float edgePx = min(edgeAlongShape * viewPx.x, 2.0 * min(halfSizePx.x, halfSizePx.y) * ${MOST_ALONG_SHAPE});
    outsidePhotoPx = max(outsidePhotoPx, outsideShapePx + max(halfSizePx.x - photoAreaPx.z, edgePx));
  }
#endif
  bool showsPhoto = hasFrame ? !leavesOutPhotos && outsidePhotoPx < 0.5 : isWhole || coverage > 0.0;
#else
  // The corners of a hexagon's box are a quarter of it. Looking up the photo there would cost time.
  bool showsPhoto = isWhole || coverage > 0.0;
#endif
  vec4 photo = vec4(0);
#ifdef EFFECTS
  readEffect();
#endif
  if (showsPhoto) photo = photoColor();
#ifdef TINTED
  if (showsPhoto) photo = tinted(photo);
#endif
#ifdef EFFECTS
  if (showsPhoto && hasGlow() && placeInAtlas >= 0) photo = glowing(photo, nearColor);
#endif
#ifdef ADJUSTED
  if (showsPhoto) {
    vec4 area = tileInWhole.z > 0.0 ? tileInWhole : photoAreaPx;
    photo = adjusted(photo, (tilePointPx - area.xy) / max(area.zw, 1e-6), 2.0 * min(area.z, area.w));
#ifdef EFFECTS
    photo = effected(photo, (tilePointPx - area.xy) / max(area.zw, 1e-6), area.zw);
#endif
  }
#endif
#ifdef STYLED
  float tapeEdgePx = frameShape == ${FRAME_SHAPES.tape} || frameShape == ${FRAME_SHAPES.magnet} ? halfSizePx.x - photoAreaPx.z : 0.0;
  if (tapeEdgePx > 0.0) {
    // The paper begins in the middle of the tape.
    if (frameShape == ${FRAME_SHAPES.tape}) outsidePx = max(outsidePx, tapeEdgePx - halfSizePx.y - tilePointPx.y);
    coverage = min(coverage, clamp(0.5 - outsidePx, 0.0, 1.0));
  }
  if (hasFrame) photo = framedColor(photo, tilePointPx, outsidePx, outsidePhotoPx);
  if (frameShape == ${FRAME_SHAPES.film} || frameShape == ${FRAME_SHAPES.filmWithCaption}) coverage *= filmAt(tilePointPx);
#endif
  color = photo * coverage;
#ifdef STYLED
  if (tapeEdgePx > 0.0) {
    vec4 tape = frameShape == ${FRAME_SHAPES.tape} ? tapeAt(tilePointPx, tapeEdgePx) : magnetAt(tilePointPx, tapeEdgePx);
    color = tape + color * (1.0 - tape.a);
  }
#endif
#endif
}

void main() {
  drawPhoto();
  if (canvasCorners.x >= 0.0 && !showsOutside) color *= onCanvas();
}`;
}
