import type { Collage, Color, Photo } from "@quilto/engine";
import type { Renderer } from "@quilto/renderer";

/** Its longer side. The graphics card has no more of a photo. */
const SMALL_PICTURE = 256;

/** The whole photo as the graphics card has it, without filters. */
export async function smallPictureOf(renderer: Pick<Renderer, "drawApart">, { id, width: across, height: down }: Photo, background: Color): Promise<ImageData | undefined> {
  const scale = SMALL_PICTURE / Math.max(across, down);
  const [width, height] = [Math.max(1, Math.round(across * scale)), Math.max(1, Math.round(down * scale))];
  const collage: Collage = { canvas: { width, height }, layout: { kind: "grid", columns: 1 }, margin: 0, gap: 0, cornerRadius: 0, background };
  return renderer.drawApart(width, height, collage, [id], new Float32Array([0, 0, width, height]));
}
