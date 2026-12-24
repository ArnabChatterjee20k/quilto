import { SPARE, SHARPER_MIP_LEVELS } from "./sharper-copies.ts";
import { LAYER_SIZE, MAX_CHUNKS, MIP_LEVELS, SLOT_SIZE } from "./thumbnail-atlas.ts";

// Lengths ending in Px are device pixels. The view uniforms turn canvas pixels into them.
export const VERTEX_SHADER = `#version 300 es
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
out vec2 fromCenterPx;
out vec2 atlasPoint;
out vec2 sharperPoint;
flat out vec4 sharperArea;
flat out vec4 sharperFade;
flat out float sharperMipLevel;
flat out vec2 halfSizePx;
flat out float radiusPx;
flat out vec2 slotOrigin;
flat out float mipLevel;
flat out int chunk;
flat out float layer;
flat out vec2 canvasStartPx;
flat out vec2 canvasEndPx;
flat out vec2 tileTurn;
flat out int hasSoftEdges;

void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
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
  canvasEndPx = endPx - cellStartPx - halfSizePx;
  radiusPx = min(cornerRadius * viewPx.x, min(halfSizePx.x, halfSizePx.y));
  atlasPoint = crop.xy + cellPoint * crop.zw;
  slotOrigin = floor((crop.xy + crop.zw * 0.5) / ${SLOT_SIZE}.0) * ${SLOT_SIZE}.0;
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
  chunk = int(chunkAndLayer.x);
  layer = chunkAndLayer.y;
}`;

export const FRAGMENT_SHADER = `#version 300 es
precision highp float;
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
flat in float radiusPx;
flat in vec2 slotOrigin;
flat in float mipLevel;
flat in int chunk;
flat in float layer;
flat in vec2 canvasStartPx;
flat in vec2 canvasEndPx;
flat in vec2 tileTurn;
flat in int hasSoftEdges;
out vec4 color;

vec4 thumbnailColor() {
  // Stay half a texel inside the slot at the coarser mipmap, so filtering never reaches a neighbour.
  float inset = 0.5 * exp2(ceil(mipLevel));
  vec2 inSlot = clamp(atlasPoint, slotOrigin + inset, slotOrigin + ${SLOT_SIZE}.0 - inset);
  vec3 point = vec3(inSlot / ${LAYER_SIZE}.0, layer);
  switch (chunk) {
${Array.from({ length: MAX_CHUNKS }, (_, i) => `    case ${i}: return textureLod(chunks[${i}], point, mipLevel);`).join("\n")}
  }
  return vec4(0.14, 0.14, 0.15, 0.28); // placeholder: premultiplied see-through grey
}

vec4 photoColor() {
  if (sharperArea.z == 0.0) return thumbnailColor();
  vec4 toEdge = vec4(sharperPoint, sharperArea.zw - sharperPoint);
  // Without a fade this is 1, also just outside the copy: that is the smoothed edge of the cell.
  vec4 strength = mix(vec4(1), clamp(toEdge / max(sharperFade, 1e-6), 0.0, 1.0), vec4(greaterThan(sharperFade, vec4(0))));
  float copyStrength = min(strength.x, strength.z) * min(strength.y, strength.w);
  if (copyStrength == 0.0) return thumbnailColor();
  // As in the thumbnail: stay half a texel inside.
  float edge = 0.5 * exp2(ceil(sharperMipLevel));
  vec2 inCopy = sharperArea.xy + clamp(sharperPoint, vec2(edge), sharperArea.zw - edge);
  vec4 copyColor = textureLod(sharperCopies, inCopy / vec2(textureSize(sharperCopies, 0)), sharperMipLevel);
  return copyStrength == 1.0 ? copyColor : mix(thumbnailColor(), copyColor, copyStrength);
}

void main() {
  // The canvas's last pixel shows what is just inside it.
  vec2 pointPx = min(max(fromCenterPx, canvasStartPx + 0.5), canvasEndPx - 0.5);
  vec2 tilePointPx = pointPx * mat2(tileTurn.x, tileTurn.y, -tileTurn.y, tileTurn.x);
  vec2 pastCornerCenter = abs(tilePointPx) - halfSizePx + radiusPx;
  float outsidePx = length(max(pastCornerCenter, 0.0)) + min(max(pastCornerCenter.x, pastCornerCenter.y), 0.0) - radiusPx;
  bool inCorner = radiusPx > 0.0 && min(pastCornerCenter.x, pastCornerCenter.y) > 0.0;
  float coverage = hasSoftEdges == 1 || inCorner ? clamp(0.5 - outsidePx, 0.0, 1.0) : 1.0;
  color = photoColor() * coverage;
}`;
