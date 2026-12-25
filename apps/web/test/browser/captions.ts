import { captionLimits, collagePresets, placeLayout, textFonts } from "@quilto/engine";
import { collageFrom, startingChoices } from "../../src/collage-choices.ts";
import type { Collage } from "@quilto/engine";
import { drawCaptions, placeCaptions } from "../../src/captions.ts";
import type { CaptionSide, CaptionsOfPhotos, PlacedCaption } from "../../src/captions.ts";
import { loadTextFonts } from "../../src/text-fonts.ts";

const CANVAS = { width: 1200, height: 800 };
const collage: Collage = { canvas: CANVAS, layout: { kind: "grid", columns: 2 }, gap: 0, margin: 0, cornerRadius: 0, background: [1, 1, 1, 1] };
const big = [100, 100, 600, 600];

const captioned = (changes: Partial<CaptionsOfPhotos> = {}): CaptionsOfPhotos => ({
  collage, placements: Float32Array.from(big), angles: undefined, captions: ["Grandma"], captionFont: "montserrat", captionSides: [], faces: [], ...changes,
});

async function placed(photos: CaptionsOfPhotos) {
  await loadTextFonts([{ font: photos.captionFont, words: "Aя" }]);
  return placeCaptions(photos);
}

/** Alpha of the pixels, one per canvas pixel. */
async function drawn(photos: CaptionsOfPhotos, least = 0, scale = 1) {
  const context = new OffscreenCanvas(CANVAS.width, CANVAS.height).getContext("2d", { willReadFrequently: true })!;
  drawCaptions(context, await placed(photos), photos.captionFont, { scale, offsetX: 0, offsetY: 0 }, least);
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
  return { count, dark, darkTop: top, darkBottom: bottom, darkWidth: right - left, darkHeight: bottom - top, isDrawn: (x: number, y: number) => data[at(x, y) + 3]! > 128 };
}

const lowerEdge = ({ y, height }: PlacedCaption) => y + height / 2;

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
    const [short, long, longest] = (await Promise.all(["Mia", "Two weeks by the sea with Mia and the dog", "Two weeks by the sea with everyone we love, and the dog, and the cat".slice(0, captionLimits.length)]
      .map((words) => placed(captioned({ captions: [words] }))))).flat();
    expect(long!.line.words.endsWith("dog") && long!.size < short!.size && long!.size >= short!.size * 0.7, `${long!.line.words} at ${long!.size}, not ${short!.size}`);
    expect(/^Two weeks.*[^ ]…$/.test(longest!.line.words) && Math.abs(longest!.size - short!.size * 0.7) < 0.01, `${longest!.line.words} at ${longest!.size}`);
    for (const { x, width } of [long!, longest!]) expect(x - width / 2 >= 100 && x + width / 2 <= 700, `it is ${width} wide`);
  },
  "captions: a cut one never ends in half an emoji": async () => {
    const [caption] = await placed(captioned({ captions: ["👍🏽".repeat(20)], placements: Float32Array.from([0, 0, 100, 600]) }));
    expect(/^(👍🏽)+…$/u.test(caption!.line.words), caption!.line.words);
  },
  "captions: one that would be covered goes up just far enough, and is hidden where there is no place": async () => {
    const [usual] = await placed(captioned());
    const lid = [0, 600, 1200, 200];
    const photos = captioned({ placements: Float32Array.from([...big, ...lid]) });
    const [moved] = await placed(photos);
    expect(moved!.x === usual!.x && lowerEdge(moved!) <= 600 && lowerEdge(moved!) > 600 - moved!.height / 2, `it ends at ${lowerEdge(moved!)}`);
    const [above] = await placed(captioned({ placements: Float32Array.from([...lid, ...big]), captions: [undefined, "Grandma"] }));
    expect(above!.y === usual!.y, "a photo below it moves it");
    for (const over of [[0, 0, 1200, 800], [usual!.x, 90, 310, 620]]) // The left half of the photo is too narrow for the words.
      expect((await placed(captioned({ placements: Float32Array.from([...big, ...over]) }))).length === 0, "there is a scrap of it");
    // On paper it leaves the border.
    const [onPhoto] = await placed({ ...photos, collage: { ...collage, photoStyle: { frame: { kind: "paper", width: 30 } } } });
    expect(!onPhoto!.isOnPaper && lowerEdge(onPhoto!) <= 600, "it stays on the covered paper");
    // In Freeform a photo can reach out of the collage.
    const [inside] = await placed(captioned({ placements: Float32Array.of(100, 300, 600, 600) }));
    expect(lowerEdge(inside!) <= 800 && lowerEdge(inside!) > 800 - inside!.height / 2, "it is cut off where the collage ends");
    expect((await placed(captioned({ placements: Float32Array.of(-450, 100, 600, 600) }))).length === 0, "half of it is outside the collage");
  },
  "captions: the box is high enough for its letters in every font": async () => {
    for (const captionFont of textFonts) {
      for (const words of ["ĂẤỆ", "Ångström", "(Qyjg)", "สวัสดีปีใหม่ที่นี่", "مُحَمَّدٌ"]) {
        const photos = captioned({ captionFont, captions: [words] });
        await loadTextFonts([{ font: captionFont, words }]);
        const [caption] = await placed(photos);
        const { darkTop, darkBottom } = await drawn(photos);
        const [top, bottom] = [caption!.y - caption!.height / 2, lowerEdge(caption!)];
        expect(darkTop > top && darkBottom < bottom && bottom < 700, `${words} in ${captionFont} is from ${darkTop} to ${darkBottom}, and its box from ${top} to ${bottom}`);
      }
    }
  },
  "captions: they go off faces, or where they hide least, except where the person wants them": async () => {
    const face = (top: number, bottom: number) => ({ left: 100, right: 700, top, bottom });
    const everywhere = { left: -400, right: 1200, top: -400, bottom: 1200 };
    const [usual] = await placed(captioned());
    const place = async (faces: ReturnType<typeof face>[], side?: CaptionSide, more: number[] = []) => (await placed(captioned({ placements: Float32Array.from([...big, ...more]), faces: [faces], captionSides: [side] })))[0]!;
    expect((await place([face(150, 600)])).y === usual!.y, "a face that it isn't on moves it");
    const past = await place([face(400, 700)]);
    expect(lowerEdge(past) <= 400 && lowerEdge(past) > 400 - past.height / 2, `with a face from 400 on it ends at ${lowerEdge(past)}`);
    const atTop = await place([face(160, 700)]);
    expect(lowerEdge(atTop) <= 160 && atTop.y - atTop.height / 2 >= 100, `with a face from 160 on it ends at ${lowerEdge(atTop)}`);
    const least = await place([face(130, 700)]);
    expect(least.y - least.height / 2 < 130 && least.y < usual!.y, "it isn't where it hides least");
    expect((await place([everywhere])).y === usual!.y, "with a face everywhere it isn't at the edge");
    const forehead = await place([everywhere, face(200, 750)]);
    expect(forehead.y - forehead.height / 2 < 130, "above eyes and mouth it isn't at the upper edge");
    const top = await place([face(100, 300)], "top");
    expect(Math.abs(top.y - 100 - (700 - usual!.y)) < 0.01, "at the top it isn't as far from the edge as at the bottom");
    expect((await place([face(400, 700)], "bottom")).y === usual!.y, "a face moves one that is wanted at the bottom");
    const belowLid = await place([], "top", [0, 0, 1200, 300]);
    expect(belowLid.y - belowLid.height / 2 >= 300 && belowLid.y < 400, "one that is wanted at the top isn't just below what covers that");
    for (const outline of ["circle", "hexagon"] as const) {
      const [round] = await placed(captioned({ collage: { ...collage, outline }, captionSides: ["top"] }));
      const { isDrawn } = await drawn(captioned({ collage: { ...collage, outline }, captionSides: ["top"] }));
      expect(round!.y < 250 && isDrawn(round!.x - round!.width / 2 + 2, round!.y), `it isn't at the top of a ${outline}`);
    }
  },
  "captions: with a face as high as the photo they go beside it, at the left or right edge": async () => {
    const [usual] = await placed(captioned());
    const [left, right] = [(caption: PlacedCaption) => caption.x - caption.width / 2, (caption: PlacedCaption) => caption.x + caption.width / 2];
    const fromEdge = 700 - lowerEdge(usual!);
    const place = async (from: number, to: number, changes: Partial<CaptionsOfPhotos> = {}) => (await placed(captioned({ faces: [[{ left: from, right: to, top: -200, bottom: 1000 }]], ...changes })))[0]!;
    const isAt = (one: number, other: number) => Math.abs(one - other) < 0.01;
    const besideRight = await place(280, 700);
    expect(isAt(left(besideRight), 100 + fromEdge) && besideRight.y === usual!.y, `it begins at ${left(besideRight)}, ${besideRight.y} high`);
    expect(isAt(right(await place(100, 520)), 700 - fromEdge), "it isn't at the right edge");
    expect(isAt(left(await place(300, 500)), 100 + fromEdge), "with room on both sides it isn't at the left");
    expect((await place(280, 700, { captionSides: ["bottom"] })).x === 400, "a face moves one that is wanted at the bottom");
    expect((await place(-400, 1200)).x === 400, "with a face everywhere it isn't in the middle");
    const chin = [{ left: 150, right: 650, top: 50, bottom: 690 }];
    const cheek = (await placed(captioned({ faces: [chin] })))[0]!;
    expect(cheek.y === usual!.y && isAt(left(cheek), 100 + fromEdge), "the corner beside a chin counts as face");
    const long = { captions: ["Two weeks by the sea with Mia and the dog"] };
    const [wide, wideUsual] = [await place(280, 700, long), (await placed(captioned(long)))[0]!];
    expect(isAt(wide.x, wideUsual.x), "one that is too wide for a side isn't in the middle");
    const underLid = await place(280, 700, { placements: Float32Array.from([...big, 0, 600, 300, 200]) });
    expect(lowerEdge(underLid) <= 600 && left(underLid) < 200, `beside the face it is under another photo, at ${lowerEdge(underLid)}`);
    const turned = await place(0, 0, { angles: Float32Array.from([20]), faces: [[{ left: 330, right: 800, top: 0, bottom: 800 }]] });
    expect(right(turned) < 340 && turned.angle === 20, `in a turned photo it ends at ${right(turned)}`);
  },
  "captions: beside a small person at the bottom they stand in a corner, not above the head": async () => {
    const [usual] = await placed(captioned());
    const place = async (from: number, to: number, top: number, bottom: number, more: number[] = []) =>
      (await placed(captioned({ faces: [[{ left: from, right: to, top, bottom }]], placements: Float32Array.from([...big, ...more]) })))[0]!;
    for (const [from, to] of [[330, 470], [380, 520], [280, 420]] as const) {
      const corner = await place(from, to, 560, 700);
      expect(corner.y === usual!.y && (corner.x + corner.width / 2 <= from || corner.x - corner.width / 2 >= to), `with a person from ${from} to ${to} it is at ${corner.x},${corner.y}`);
    }
    const justAbove = await place(380, 420, usual!.y, 700);
    expect(justAbove.x === 400 && justAbove.y < usual!.y, "a little higher in the middle isn't better than a corner");
    const [height, lid] = [usual!.height, 400];
    const underLid = await place(330, 470, 300, 700, [100, lid, 600, 300]);
    expect(underLid.y + height / 2 <= 300 || underLid.x !== 400, "it is on the face");
    const equallyHigh = await place(330, 470, lid, 700, [100, lid, 600, 300]);
    expect(equallyHigh.x === 400 && lowerEdge(equallyHigh) <= lid, "with everything below covered it isn't in the middle");
  },
  "captions: while photos change their size, they stay where they are on them, unless they get covered": async () => {
    let seed = 7;
    const random = (from: number, to: number) => from + (to - from) * ((seed = (seed * 48271) % 2147483647) / 2147483647);
    const jumpsOf = (steps: readonly (readonly [CaptionsOfPhotos, PlacedCaption])[]) => {
      const spots = steps.map(([{ placements }, caption]) => {
        const [x, y, width, height] = placements as unknown as [number, number, number, number];
        return [(caption.x - x - width / 2) / width, (caption.y - y - height / 2) / height] as const;
      });
      return spots.filter(([x, y], i) => i > 0 && Math.hypot(x - spots[i - 1]![0], y - spots[i - 1]![1]) > 0.04).length;
    };
    await loadTextFonts([{ font: "montserrat", words: "Mia" }]);
    let [anew, atEnd] = [0, 0];
    for (let i = 0; i < 400; i++) {
      const [width, height, faceX, faceY, size] = [random(300, 700), random(300, 700), random(0.3, 0.7), random(0.3, 0.7), random(0.5, 1.1)];
      const drag = Array.from({ length: 60 }, (_, step) => {
        const [wide, high] = [width - step * 2, height - step * 2];
        const [x, y, side] = [60 + step + wide * faceX, 60 + step + high * faceY, Math.min(wide, high) * size];
        return captioned({ captions: ["Mia"], placements: Float32Array.of(60 + step, 60 + step, wide, high), faces: [[{ left: x - side * 0.4, right: x + side * 0.4, top: y - side / 2, bottom: y + side / 2 }]] });
      });
      anew += jumpsOf(drag.map((photos) => [photos, placeCaptions(photos)[0]!]));
      let before: readonly PlacedCaption[] = [];
      const steps = drag.map((photos) => [photos, (before = placeCaptions(photos, before))[0]!] as const);
      expect(jumpsOf(steps) === 0, `caption ${i} jumps while its photo gets smaller`);
      atEnd += jumpsOf([steps.at(-1)!, [drag.at(-1)!, placeCaptions(drag.at(-1)!)[0]!]]);
    }
    expect(anew > 20 && atEnd > 0, `placed anew in each step they jump ${anew} times, and ${atEnd} at the end of a drag`);
    // One in the usual place stays there too, until another photo comes over it.
    const [usual] = await placed(captioned());
    const withFace = captioned({ faces: [[{ left: 100, right: 700, top: 400, bottom: 900 }]] });
    expect(placeCaptions(withFace, [usual!])[0]!.y === usual!.y && placeCaptions(withFace)[0]!.y < usual!.y, "it leaves its place for a face");
    const covered = placeCaptions(captioned({ placements: Float32Array.from([...big, 0, 600, 1200, 200]) }), [usual!])[0]!;
    expect(lowerEdge(covered) <= 600, "it stays under another photo");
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
      readable.push(captions.length / count);
      outcomes.push(`${captions.length} of ${count}`);
    }
    expect(readable.every((part) => part > 0.85), outcomes.join("; "));
  },
  "captions: turned, round and six-sided photos cover only what they lie on": async () => {
    const [caption] = await placed(captioned());
    const { x, y, width } = caption!;
    /** Leaves no other place than the usual one. */
    const lidOver = ({ x, y, height }: { x: number; y: number; height: number }) => [x - 800, y - height / 2 - 601, 1600, 600];
    const besideDiamond = async (left: number) => {
      const { isDrawn } = await drawn(captioned({ placements: Float32Array.from([...big, x + left - 50, y - 110, 100, 100, ...lidOver(caption!)]), angles: Float32Array.from([0, 45, 0]) }));
      return isDrawn(x, y);
    };
    expect(!(await besideDiamond(0)), "the corner of a turned photo doesn't cover it");
    expect(await besideDiamond(width / 2 + 35), "a turned photo covers more than itself");
    const pointed = captioned({ collage: { ...collage, outline: "hexagon" } });
    const [whole] = await placed(pointed);
    // Its lowest corner is in the box, between the points along the upper side.
    const tip = [whole!.x + whole!.width / 16 - 100, whole!.y - whole!.height / 2 + 5 - 1000, 200, 1000];
    const [offTip] = await placed({ ...pointed, placements: Float32Array.from([...big, ...tip]) });
    expect(offTip?.y !== whole!.y, "the corner of a hexagon lies on it");
    for (const outline of ["circle", "hexagon"] as const) {
      const shaped = { ...collage, outline };
      const [here] = await placed(captioned({ collage: shaped }));
      const isSeenUnder = async (left: number, top: number) => {
        const { isDrawn } = await drawn(captioned({ collage: shaped, placements: Float32Array.from([...big, here!.x + left, here!.y + top, 200, 200, ...lidOver(here!)]) }));
        return isDrawn(here!.x, here!.y);
      };
      expect(await isSeenUnder(here!.width / 2 - 25, -195), `a ${outline} covers more than itself`);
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
    expect(captions.some(({ movedTo }) => movedTo) && captions.some(({ movedTo }) => !movedTo), "they don't lie on each other");
    const green = (rows: number) => {
      const context = new OffscreenCanvas(CANVAS.width, rows).getContext("2d", { willReadFrequently: true })!;
      context.fillStyle = "#20a040";
      context.fillRect(0, 0, CANVAS.width, rows);
      return context;
    };
    const [layer, onScreen, saved] = [new OffscreenCanvas(CANVAS.width, CANVAS.height).getContext("2d", { willReadFrequently: true })!, green(CANVAS.height), green(CANVAS.height)];
    drawCaptions(layer, captions, photos.captionFont, { scale: 1, offsetX: 0, offsetY: 0 });
    onScreen.drawImage(layer.canvas, 0, 0);
    for (const [top, rows] of [[0, 333], [333, CANVAS.height - 333]] as const) {
      const band = green(rows);
      drawCaptions(band, captions, photos.captionFont, { scale: 1, offsetX: 0, offsetY: -top });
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
