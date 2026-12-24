import { captionLimits } from "@quilto/engine";
import type { Collage } from "@quilto/engine";
import { drawCaptions, drawCaptionsOver, placeCaptions } from "../../src/captions.ts";
import type { CaptionsOfPhotos } from "../../src/captions.ts";
import { loadTextFonts } from "../../src/text-fonts.ts";

const CANVAS = { width: 1200, height: 800 };
const collage: Collage = { canvas: CANVAS, layout: { kind: "grid", columns: 2 }, gap: 0, margin: 0, cornerRadius: 0, background: [1, 1, 1, 1] };
const big = [100, 100, 600, 600];

const captioned = (changes: Partial<CaptionsOfPhotos> = {}): CaptionsOfPhotos => ({
  collage, placements: Float32Array.from(big), angles: undefined, captions: ["Grandma"], captionFont: "montserrat", ...changes,
});

async function placed(photos: CaptionsOfPhotos) {
  await loadTextFonts([{ font: photos.captionFont, words: "Aя" }]);
  return placeCaptions(photos);
}

/** Alpha of the pixels, one per canvas pixel. */
async function drawn(photos: CaptionsOfPhotos, least = 0, scale = 1) {
  const context = new OffscreenCanvas(CANVAS.width, CANVAS.height).getContext("2d", { willReadFrequently: true })!;
  drawCaptions(context, await placed(photos), photos, { scale, offsetX: 0, offsetY: 0 }, least);
  const { data } = context.getImageData(0, 0, CANVAS.width, CANVAS.height);
  const at = (x: number, y: number) => (Math.floor(y) * CANVAS.width + Math.floor(x)) * 4;
  let [count, dark] = [0, 0];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! > 128) count++;
    if (data[i + 3]! > 128 && data[i]! < 100) dark++;
  }
  return { count, dark, isDrawn: (x: number, y: number) => data[at(x, y) + 3]! > 128 };
}

function expect(holds: boolean, what: string): void {
  if (!holds) throw new Error(what);
}

export const captionChecks: Record<string, () => Promise<void>> = {
  "captions: a short one has a box as wide as its words, in the middle of its photo": async () => {
    const [caption] = await placed(captioned());
    const [longer] = await placed(captioned({ captions: ["Grandma and Mia"] }));
    expect(caption!.x === 400 && caption!.width < longer!.width && longer!.width < 400, `${caption!.width} and ${longer!.width} wide at ${caption!.x}`);
    const { isDrawn, dark } = await drawn(captioned());
    const { x, y, width } = caption!;
    expect(isDrawn(x - width / 2 + 2, y) && isDrawn(x + width / 2 - 2, y) && !isDrawn(x - width / 2 - 3, y) && !isDrawn(x + width / 2 + 3, y), "the box is somewhere else");
    expect(dark > 50, "there are no letters");
  },
  "captions: a long one gets smaller, and one that is still too long ends in …": async () => {
    const [short, long, longest] = await placed(captioned({
      placements: Float32Array.from([...big, ...big, ...big]), captions: ["Mia", "Two weeks by the sea with Mia and the dog", "Two weeks by the sea with everyone we love, and the dog, and the cat".slice(0, captionLimits.length)],
    }));
    expect(long!.line.words.endsWith("dog") && long!.size < short!.size && long!.size >= short!.size * 0.7, `${long!.line.words} at ${long!.size}, not ${short!.size}`);
    expect(/^Two weeks.*[^ ]…$/.test(longest!.line.words) && Math.abs(longest!.size - short!.size * 0.7) < 0.01, `${longest!.line.words} at ${longest!.size}`);
    for (const { x, width } of [long!, longest!]) expect(x - width / 2 >= 100 && x + width / 2 <= 700, `it is ${width} wide`);
  },
  "captions: a cut one never ends in half an emoji": async () => {
    const [caption] = await placed(captioned({ captions: ["👍🏽".repeat(20)], placements: Float32Array.from([0, 0, 100, 600]) }));
    expect(/^(👍🏽)+…$/u.test(caption!.line.words), caption!.line.words);
  },
  "captions: a photo that lies on another also covers its caption": async () => {
    const [caption] = await placed(captioned());
    const over = [caption!.x, caption!.y - 100, 300, 200];
    const { isDrawn } = await drawn(captioned({ placements: Float32Array.from([...big, ...over]) }));
    const { x, y, width } = caption!;
    expect(isDrawn(x - width / 2 + 3, y) && !isDrawn(x + width / 2 - 3, y) && !isDrawn(x + 3, y - 5), "the upper photo is under it");
    const under = await drawn(captioned({ placements: Float32Array.from([...over, ...big]), captions: [undefined, "Grandma"] }));
    expect(under.isDrawn(x + width / 2 - 3, y), "a photo below it covers it");
  },
  "captions: turned, round and six-sided photos cover only what they lie on": async () => {
    const [caption] = await placed(captioned());
    const { x, y } = caption!;
    const besideDiamond = async (left: number) => {
      const { isDrawn } = await drawn(captioned({ placements: Float32Array.from([...big, x + left - 50, y - 110, 100, 100]), angles: Float32Array.from([0, 45]) }));
      return isDrawn(x, y);
    };
    expect(!(await besideDiamond(0)), "the corner of a turned photo doesn't cover it");
    expect(await besideDiamond(60), "a turned photo covers more than itself");
    for (const outline of ["circle", "hexagon"] as const) {
      const shaped = { ...collage, outline };
      const [here] = await placed(captioned({ collage: shaped }));
      const isSeenUnder = async (left: number, top: number) => {
        const { isDrawn } = await drawn(captioned({ collage: shaped, placements: Float32Array.from([...big, here!.x + left, here!.y + top, 200, 200]) }));
        return isDrawn(here!.x, here!.y);
      };
      expect(await isSeenUnder(-5, -195), `a ${outline} covers more than itself`);
      expect(!(await isSeenUnder(-100, -100)), `a ${outline} doesn't cover it`);
    }
  },
  "captions: over a saved picture they are as on screen, also in two bands, and nothing else changes": async () => {
    // Many that lie on each other, turned.
    const count = 24;
    const photos = captioned({
      placements: Float32Array.from(Array.from({ length: count }, (_, i) => [(i % 6) * 170, Math.floor(i / 6) * 150, 320, 280]).flat()),
      angles: Float32Array.from({ length: count }, (_, i) => (i % 5) * 7 - 14), captions: Array.from({ length: count }, (_, i) => (i % 7 === 3 ? undefined : `Photo ${i}`)),
    });
    const captions = await placed(photos);
    expect(captions.some(({ coveredBy }) => coveredBy.length > 1) && captions.some(({ coveredBy }) => coveredBy.length === 0), "they don't lie on each other");
    const green = (rows: number) => {
      const context = new OffscreenCanvas(CANVAS.width, rows).getContext("2d", { willReadFrequently: true })!;
      context.fillStyle = "#20a040";
      context.fillRect(0, 0, CANVAS.width, rows);
      return context;
    };
    const [layer, onScreen, saved] = [new OffscreenCanvas(CANVAS.width, CANVAS.height).getContext("2d", { willReadFrequently: true })!, green(CANVAS.height), green(CANVAS.height)];
    drawCaptions(layer, captions, photos, { scale: 1, offsetX: 0, offsetY: 0 });
    onScreen.drawImage(layer.canvas, 0, 0);
    for (const [top, rows] of [[0, 333], [333, CANVAS.height - 333]] as const) {
      const band = green(rows);
      drawCaptionsOver(band, captions, photos, { scale: 1, offsetX: 0, offsetY: -top });
      saved.drawImage(band.canvas, 0, top);
    }
    const [a, b] = [onScreen, saved].map((context) => context.getImageData(0, 0, CANVAS.width, CANVAS.height).data) as [Uint8ClampedArray, Uint8ClampedArray];
    const different = a.reduce((sum, value, i) => sum + (Math.abs(value - b[i]!) > 24 ? 1 : 0), 0);
    expect(different < 100, `${different} values differ`); // Some at edges that are blended twice.
  },
  "captions: letters too small to read are left out, and their box stays": async () => {
    const [caption] = await placed(captioned());
    const least = caption!.size * 0.2 + 0.1;
    const [tiny, readable] = [await drawn(captioned(), least, 0.2), await drawn(captioned(), least - 0.2, 0.2)];
    expect(tiny.count > 0 && tiny.dark === 0 && readable.dark > 0, `${tiny.count} pixels with ${tiny.dark} dark ones, then ${readable.dark}`);
  },
  "captions: on paper there is no box": async () => {
    const paper: Collage = { ...collage, photoStyle: { frame: { kind: "paper", width: 30 } } };
    const [caption] = await placed(captioned({ collage: paper }));
    if (!caption!.isOnPaper) throw new Error("this paper has no room for it");
    const { count, dark } = await drawn(captioned({ collage: paper }));
    expect(count > 0 && dark / count > 0.9, `${dark} of ${count} pixels are dark`);
  },
};
