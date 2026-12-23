import { LAYER_SIZE, MAX_CHUNKS, MIP_LEVELS, SLOT_SIZE } from "./thumbnail-atlas.ts";

// Lengths ending in Px are device pixels. The view uniforms turn canvas pixels into them.
export const VERTEX_SHADER = `#version 300 es
layout(location = 0) in vec4 cell;
layout(location = 1) in vec4 crop;
layout(location = 2) in vec2 chunkAndLayer;
uniform vec2 elementPx;
uniform vec3 viewPx;
uniform float cornerRadius;
uniform bool softEdges;
out vec2 fromCenterPx;
out vec2 atlasPoint;
flat out vec2 halfSizePx;
flat out float radiusPx;
flat out vec2 slotOrigin;
flat out float mipLevel;
flat out int chunk;
flat out float layer;

void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 sizePx = cell.zw * viewPx.x;
  // Room for the half pixel of antialiasing outside the edge.
  float marginPx = softEdges ? 0.5 : 0.0;
  vec2 cellPoint = corner + (corner * 2.0 - 1.0) * marginPx / max(sizePx, 1e-6);
  vec2 screenPx = (cell.xy + cellPoint * cell.zw) * viewPx.x + viewPx.yz;
  gl_Position = min(cell.z, cell.w) > 0.0
    ? vec4((screenPx / elementPx * 2.0 - 1.0) * vec2(1, -1), 0, 1)
    : vec4(2, 2, 2, 1);

  fromCenterPx = (cellPoint - 0.5) * sizePx;
  halfSizePx = sizePx * 0.5;
  radiusPx = min(cornerRadius * viewPx.x, min(halfSizePx.x, halfSizePx.y));
  atlasPoint = crop.xy + cellPoint * crop.zw;
  slotOrigin = floor((crop.xy + crop.zw * 0.5) / ${SLOT_SIZE}.0) * ${SLOT_SIZE}.0;
  mipLevel = clamp(log2(crop.z / sizePx.x), 0.0, ${MIP_LEVELS - 1}.0);
  chunk = int(chunkAndLayer.x);
  layer = chunkAndLayer.y;
}`;

export const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray chunks[${MAX_CHUNKS}];
uniform bool softEdges;
in vec2 fromCenterPx;
in vec2 atlasPoint;
flat in vec2 halfSizePx;
flat in float radiusPx;
flat in vec2 slotOrigin;
flat in float mipLevel;
flat in int chunk;
flat in float layer;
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

void main() {
  vec2 pastCornerCenter = abs(fromCenterPx) - halfSizePx + radiusPx;
  float outsidePx = length(max(pastCornerCenter, 0.0)) + min(max(pastCornerCenter.x, pastCornerCenter.y), 0.0) - radiusPx;
  bool inCorner = min(pastCornerCenter.x, pastCornerCenter.y) > 0.0;
  float coverage = softEdges || inCorner ? clamp(0.5 - outsidePx, 0.0, 1.0) : 1.0;
  color = thumbnailColor() * coverage;
}`;
