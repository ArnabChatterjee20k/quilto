import { hexagonCorners } from "@quilto/engine";
import type { Outline } from "@quilto/engine";

/** How a photo is cut out, around its middle. `cornerRadius` is from `cornerRadiusOf`, on the same scale as the sides. */
export function outlinePath(outline: Outline, width: number, height: number, cornerRadius: number): Path2D {
  const path = new Path2D();
  if (outline === "hexagon") {
    for (const [x, y] of hexagonCorners) path.lineTo((x * width) / 2, (y * height) / 2);
    path.closePath();
  } else path.roundRect(-width / 2, -height / 2, width, height, Math.min(cornerRadius, width / 2, height / 2));
  return path;
}
