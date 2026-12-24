import { captionLimits, collagePresets, placeLayout } from "@quilto/engine";
import { collageFrom, startingChoices } from "../../src/collage-choices.ts";
import type { Collage } from "@quilto/engine";
import { drawCaptions, drawCaptionsOver, placeCaptions } from "../../src/captions.ts";
import type { CaptionsOfPhotos } from "../../src/captions.ts";
import { loadTextFonts } from "../../src/text-fonts.ts";

const CANVAS = { width: 1200, height: 800 };
const collage: Collage = { canvas: CANVAS, layout: { kind: "grid", columns: 2 }, gap: 0, margin: 0, cornerRadius: 0, background: [1, 1, 1, 1] };
const big = [100, 100, 600, 600];

const captioned = (changes: Partial<CaptionsOfPhotos> = {}): CaptionsOfPhotos => ({
  collage, placements: Float32Array.from(big), angles: undefined, captions: ["Grandma"], captionFont: "montserrat", faces: [], ...changes,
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
  let [left, right, top, bottom] = [Infinity, -1, Infinity, -1];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! > 128) count++;
    if (data[i + 3]! <= 128 || data[i]! >= 100) continue;
    dark++;
    const [x, y] = [(i / 4) % CANVAS.width, Math.floor(i / 4 / CANVAS.width)];
    [left, right, top, bottom] = [Math.min(left, x), Math.max(right, x + 1), Math.min(top, y), Math.max(bottom, y + 1)];
  }
  return { count, dark, darkWidth: right - left, darkHeight: bottom - top, isDrawn: (x: number, y: number) => data[at(x, y) + 3]! > 128 };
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
    const over = [caption!.x, 90, 310, 620]; // The left half of the photo is too narrow for the words.
    const { isDrawn } = await drawn(captioned({ placements: Float32Array.from([...big, ...over]) }));
    const { x, y, width } = caption!;
    expect(isDrawn(x - width / 2 + 3, y) && !isDrawn(x + width / 2 - 3, y) && !isDrawn(x + 3, y - 5), "the upper photo is under it");
    const under = await drawn(captioned({ placements: Float32Array.from([...over, ...big]), captions: [undefined, "Grandma"] }));
    expect(under.isDrawn(x + width / 2 - 3, y), "a photo below it covers it");
  },
  "captions: one that would be covered goes up, just far enough and past faces": async () => {
    const [usual] = await placed(captioned());
    const over = [0, 600, 1200, 200];
    const photos = captioned({ placements: Float32Array.from([...big, ...over]) });
    const [moved] = await placed(photos);
    const below = (caption: typeof moved) => caption!.y + caption!.height / 2;
    expect(moved!.coveredBy.length === 0 && moved!.x === usual!.x && below(moved) <= 600 && below(moved) > 600 - moved!.height / 2, `it ends at ${below(moved)}`);
    const face = { left: 350, right: 450, top: 400, bottom: 590 };
    const [pastFace] = await placed({ ...photos, faces: [[face]] });
    expect(below(pastFace) <= 400 && below(pastFace) > 400 - moved!.height / 2, `with a face down to 400 it ends at ${below(pastFace)}`);
    const [onFace] = await placed({ ...photos, faces: [[{ left: 0, right: 1200, top: 0, bottom: 800 }]] });
    expect(onFace!.y === moved!.y, "with faces everywhere it isn't at the lowest place");
    const [atEdge] = await placed(captioned({ faces: [[{ left: 0, right: 1200, top: 0, bottom: 800 }]] }));
    expect(atEdge!.y === usual!.y, "a face alone moves it");
    const [alone] = await placed(captioned({ placements: Float32Array.from([...big, 0, 0, 1200, 800]) }));
    expect(alone!.y === usual!.y && alone!.coveredBy.length === 1, "without a place it isn't at the edge");
    // On paper it leaves the border.
    const [onPhoto] = await placed({ ...photos, collage: { ...collage, photoStyle: { frame: { kind: "paper", width: 30 } } } });
    expect(!onPhoto!.isOnPaper && onPhoto!.coveredBy.length === 0, "it stays on the covered paper");
  },
  "captions: in Snapshots nearly all can be read whole": async () => {
    const words = ["Grandma", "Mia & Tom", "Two weeks by the sea with everyone we love, and the dog", "שלום 2026", "海辺"];
    const { layout, photoStyle, margin } = collagePresets.find(({ id }) => id === "snapshots")!;
    const [outcomes, readable]: [string[], number[]] = [[], []];
    for (const count of [6, 9, 14, 30, 60]) {
      const photos = Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: i % 3 ? 640 : 480, height: 480 + (i % 12) * 20 }));
      const snapshots = collageFrom({ ...startingChoices, layout, photoStyle, margin } as never, count);
      const { placements, angles } = placeLayout(photos, snapshots);
      const captions = await placed(captioned({ collage: snapshots, placements, angles, captions: photos.map((_, i) => words[i % 5]) }));
      const whole = captions.filter(({ coveredBy }) => coveredBy.length === 0).length;
      readable.push(whole / count);
      outcomes.push(`${whole} of ${count}`);
    }
    expect(readable.every((part) => part > 0.85), outcomes.join("; "));
  },
  "captions: turned, round and six-sided photos cover only what they lie on": async () => {
    const [caption] = await placed(captioned());
    const { x, y } = caption!;
    /** Leaves no place above a caption. */
    const lidOver = ({ x, y, height }: { x: number; y: number; height: number }) => [x - 800, y - height / 2 - 601, 1600, 600];
    const besideDiamond = async (left: number) => {
      const { isDrawn } = await drawn(captioned({ placements: Float32Array.from([...big, x + left - 50, y - 110, 100, 100, ...lidOver(caption!)]), angles: Float32Array.from([0, 45, 0]) }));
      return isDrawn(x, y);
    };
    expect(!(await besideDiamond(0)), "the corner of a turned photo doesn't cover it");
    expect(await besideDiamond(60), "a turned photo covers more than itself");
    for (const outline of ["circle", "hexagon"] as const) {
      const shaped = { ...collage, outline };
      const [here] = await placed(captioned({ collage: shaped }));
      const isSeenUnder = async (left: number, top: number) => {
        const { isDrawn } = await drawn(captioned({ collage: shaped, placements: Float32Array.from([...big, here!.x + left, here!.y + top, 200, 200, ...lidOver(here!)]) }));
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
  "captions: instead of letters too small to read there is a line as long as they are": async () => {
    for (const frame of [undefined, { kind: "paper", width: 30 }] as const)
      for (const angle of [0, 90]) {
        const photos = captioned({ collage: { ...collage, photoStyle: { frame } }, captions: ["Grandma & Mia"], angles: Float32Array.of(angle) });
        const [caption] = await placed(photos);
        const least = caption!.size + 1;
        const [line, letters, saved] = [await drawn(photos, least), await drawn(photos, least - 2), await drawn(photos)];
        const [long, high] = angle === 0 ? [line.darkWidth, line.darkHeight] : [line.darkHeight, line.darkWidth];
        const lettersLong = angle === 0 ? letters.darkWidth : letters.darkHeight;
        const what = `${frame?.kind} at ${angle}: a line of ${long} x ${high} for ${lettersLong} of letters`;
        expect(Math.abs(long - lettersLong) <= caption!.size * 0.3 && high >= 1 && high <= caption!.size * 0.4, what);
        expect(line.dark > long * high * 0.9, `${what} with gaps`);
        expect(line.isDrawn(caption!.x, caption!.y), `${what} is somewhere else`);
        expect(saved.dark === letters.dark, "a saved picture has something else than letters");
        expect((line.count > line.dark) === (frame === undefined), `${what}, with ${line.count - line.dark} pixels of a box`);
      }
  },
  "captions: on paper there is no box": async () => {
    const paper: Collage = { ...collage, photoStyle: { frame: { kind: "paper", width: 30 } } };
    const [caption] = await placed(captioned({ collage: paper }));
    if (!caption!.isOnPaper) throw new Error("this paper has no room for it");
    const { count, dark } = await drawn(captioned({ collage: paper }));
    expect(count > 0 && dark / count > 0.9, `${dark} of ${count} pixels are dark`);
  },
};
