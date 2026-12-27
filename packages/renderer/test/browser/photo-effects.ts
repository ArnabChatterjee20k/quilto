import { addEffect, coverCrop, effectColorCounts, effectOf, noAdjustments, photoArea, photoEffects, softCopyOf, speckSize, type Collage, type PhotoAdjustments, type PhotoEffectKind } from "@quilto/engine";
import { collageOf, expectEqual, expectSame, ids, loseAndRestore, openStage, photo, type Color } from "./stage.ts";

const withEffect = (effect: PhotoEffectKind | "none", effectStrength = 70): PhotoAdjustments => ({ ...noAdjustments, effect, effectStrength });
/** Soft hills of light with some color, as in a photo. */
const hills = (x: number, y: number, opacity = 255): Color => [128 + 110 * Math.sin(x / 13) * Math.cos(y / 17), 120 + 100 * Math.sin((x + y) / 23), 110 + 100 * Math.cos(x / 19), opacity].map(Math.round) as unknown as Color;
/** Of a photo of 128 by 96. */
const sampleOf = (opacity = 255) => ({ width: 48, height: 36, pixels: Uint8ClampedArray.from({ length: 48 * 36 * 4 }, (_, i) => hills(((i >> 2) % 48) * (128 / 48), Math.floor(i / 192) * (128 / 48), opacity)[i % 4]!) });
const crop = { zoom: 1.5, x: 0.2, y: 0.8 };
function partOf({ width, height }: { width: number; height: number }) {
  const [x, y, partWidth, partHeight] = coverCrop(128, 96, width, height, crop, "rectangle");
  return [x / 128, y / 96, partWidth / 128, partHeight / 96] as const;
}
const canvas = { width: 2600, height: 2000 };

export const photoEffectChecks: Record<string, () => Promise<void>> = {
  async "effects are on screen as in a saved picture, also with chosen colors, of turned, framed and cropped photos and at other sizes"() {
    const stage = openStage(260, 200);
    const sample = sampleOf();
    await stage.set("photo-0", photo(128, 96, hills), undefined, sample);
    const [x, y, width, height] = [500, 300, 1500, 1200];
    const problems: string[] = [];
    const colorful = photoEffects.flatMap(({ id }) => (effectColorCounts[id] ? [{ id, effectColors: ([[0.18, 0.48, 1, 1], [1, 0.71, 0.18, 1]] as const).slice(0, effectColorCounts[id]) }] : []));
    if (colorful.length !== 6) problems.push(`${colorful.length} effects with colors`);
    for (const { id: effect, effectColors } of [...photoEffects.map(({ id }) => ({ id, effectColors: undefined })), ...colorful]) {
      const adjustments = { ...withEffect(effect, 100), ...(effectColors && { effectColors }) }, name = effectColors ? `${effect} in color` : effect;
      let worst = 0, sum = 0, count = 0, off = 0;
      for (const [angle, scale, offsetX, offsetY] of [[0, 0.1, 0, 0], [30, 0.1, 0, 0], [90, 0.1, 3, 5], [-75, 0.073, 20, 11], [12, 0.6, -500, -300]] as const)
        for (const photoStyle of [undefined, { frame: { kind: "print", width: 90 } }] as Collage["photoStyle"][]) {
          const show = (adjustments: PhotoAdjustments) => {
            stage.renderer.setCollage(collageOf(canvas.width, canvas.height, { background: { kind: "transparent" }, gap: 1, adjustments, ...(photoStyle ? { photoStyle } : {}) }), ids(1), Float32Array.of(x, y, width, height), Float32Array.of(angle), [crop]);
            stage.renderer.setView({ scale, offsetX, offsetY });
            return stage.pixels();
          };
          const [before, drawn] = [show(noAdjustments), show(adjustments)];
          const area = photoArea(width, height, 0, photoStyle?.frame, "rectangle");
          const turn = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)] as const;
          const [right, down] = [area.x + area.width / 2 - width / 2, area.y + area.height / 2 - height / 2];
          const middleX = (x + width / 2 + right * turn[0] - down * turn[1]) * scale, middleY = (y + height / 2 + right * turn[1] + down * turn[0]) * scale;
          const [halfWidth, halfHeight] = [(area.width / 2) * scale, (area.height / 2) * scale];
          const expected = Uint8ClampedArray.from(before);
          addEffect(expected, 260, -offsetX, -offsetY, effectOf(adjustments, undefined, "photo-0")!, { middleX, middleY, halfWidth, halfHeight, turn, speckPx: speckSize(canvas) * scale },
            { soft: softCopyOf(sample), part: partOf(area) });
          for (let i = 0; i < drawn.length; i += 4) {
            const fromX = ((i >> 2) % 260) + 0.5 - offsetX - middleX, fromY = Math.floor(i / 1040) + 0.5 - offsetY - middleY;
            if (Math.min(halfWidth - Math.abs(fromX * turn[0] + fromY * turn[1]), halfHeight - Math.abs(fromY * turn[0] - fromX * turn[1])) < 1.5) continue;
            const by = Math.max(...[0, 1, 2].map((channel) => Math.abs(drawn[i + channel]! - expected[i + channel]!)));
            count++;
            sum += by;
            worst = Math.max(worst, by);
            if (by > 4) off++;
          }
        }
      if (count < 40_000) problems.push(`${name}: only ${count} pixels compared`);
      if (off > count * 0.002 || sum > count * 1.2) problems.push(`${name}: ${off} of ${count} are off, ${(sum / count).toFixed(2)} on average, ${worst} at most`);
    }
    if (problems.length > 0) throw new Error(problems.join("; "));
  },
};
