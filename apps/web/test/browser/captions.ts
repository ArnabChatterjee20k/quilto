import { captionLimits, collagePresets, placeLayout, textFonts } from "@quilto/engine";
import { collageFrom, startingChoices } from "../../src/collage-choices.ts";
import type { CaptionSize, CollageChoices } from "../../src/collage-choices.ts";
import { createShowEverybody } from "../../src/everybody.ts";
import type { Freeform } from "../../src/freeform.ts";
import type { LayoutPlaces } from "../../src/layout-places.ts";
import type { PhotoLibrary } from "../../src/photo-library.ts";
import type { CaptionStrips, Collage, PhotoFrame } from "@quilto/engine";
import { captionInDrag, captionStrips, drawCaptions, placeCaptions } from "../../src/captions.ts";
import type { CaptionSide, CaptionsOfPhotos, PlacedCaption } from "../../src/captions.ts";
import { HARD_TO_READ, isSizeInVain, sizeGroupsOf, stripsInDrag } from "../../src/caption-strips.ts";
import { inFont, loadTextFonts } from "../../src/text-fonts.ts";
import { drawCollageFrame, drawnFrame, startingFrame } from "../../src/collage-frame.ts";

const CANVAS = { width: 1200, height: 800 };
const collage: Collage = { canvas: CANVAS, layout: { kind: "grid", columns: 2 }, gap: 0, margin: 0, cornerRadius: 0, background: [1, 1, 1, 1] };
const big = [100, 100, 600, 600];

const captioned = (changes: Partial<CaptionsOfPhotos> = {}): CaptionsOfPhotos => ({
  collage, placements: Float32Array.from(big), angles: undefined, captions: ["Grandma"], captionFont: "montserrat", hasOneSize: false, captionSides: [], faces: [], ...changes,
});

async function placed(photos: CaptionsOfPhotos) {
  await loadTextFonts([{ ...inFont(photos.captionFont), words: "Aя" }]);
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

const withStrips = (photos: CaptionsOfPhotos): CaptionsOfPhotos => ({ ...photos, collage: { ...photos.collage, captionStrips: captionStrips(photos) } });

const lowerEdge = ({ y, height }: PlacedCaption) => y + height / 2;

function expect(holds: boolean, what: string): void {
  if (!holds) throw new Error(what);
}

/** Whether it lies on more than an edge of one, as an oval. */
function isOnFace({ x, y, width, height, angle }: PlacedCaption, faces: readonly { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number }[]): boolean {
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  const points = Array.from({ length: 900 }, (_, i) => [((i % 30) + 0.5) / 15 - 1, (Math.floor(i / 30) + 0.5) / 15 - 1] as const).filter(([across, down]) => across ** 2 + down ** 2 <= 1);
  const under = faces.flatMap(({ left, right, top, bottom }) => points.filter(([across, down]) => {
    const [fromX, fromY] = [(left + right + across * (right - left)) / 2 - x, (top + bottom + down * (bottom - top)) / 2 - y];
    return Math.abs(fromX * cos + fromY * sin) < width / 2 && Math.abs(fromY * cos - fromX * sin) < height / 2;
  }));
  return under.length > points.length * 0.05;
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
    expect(long!.lines[0]!.words.endsWith("dog") && long!.size < short!.size && long!.size >= short!.size * 0.7, `${long!.lines[0]!.words} at ${long!.size}, not ${short!.size}`);
    expect(/^Two weeks.*[^ ]…$/.test(longest!.lines[0]!.words) && Math.abs(longest!.size - short!.size * 0.7) < 0.01, `${longest!.lines[0]!.words} at ${longest!.size}`);
    for (const { x, width } of [long!, longest!]) expect(x - width / 2 >= 100 && x + width / 2 <= 700, `it is ${width} wide`);
  },
  "captions: words on a print get smaller or take two lines before they lose their end, and on a window they stay in one line": async () => {
    await loadTextFonts([{ font: "caveat", words: "Aя" }, { font: "montserrat", words: "Aя" }]);
    const writtenOn = (kind: "print" | "mac", canvas: { width: number; height: number }, title: string, width?: number) => {
      const context = new OffscreenCanvas(canvas.width, canvas.height).getContext("2d")!, lines: { words: string; size: number; top: number; bottom: number }[] = [];
      const fillText = context.fillText.bind(context);
      context.fillText = (words, x, y) => {
        const { a, d, f } = context.getTransform(), { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = context.measureText(words);
        lines.push({ words, size: a, top: f + (y - up) * d, bottom: f + (y + down) * d });
        fillText(words, x, y);
      };
      const paper = { kind: "solid", color: [1, 1, 1, 1], grain: 0 } as const, frame = startingFrame(kind, paper);
      drawCollageFrame(context, drawnFrame({ ...frame, ...(width !== undefined && { width }) }, { title }, paper), canvas, 1);
      return lines;
    };
    const long = "Our long journey through the mountains and back";
    for (const canvas of [{ width: 1620, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }]) {
      const what = `${canvas.width} x ${canvas.height}`;
      const [short] = writtenOn("print", canvas, "Mia"), lines = writtenOn("print", canvas, long), said = lines.map(({ words }) => words).join(" ");
      expect(said === long, `${what}: ${said}`);
      expect(lines[0]!.size > short!.size * 0.5 && lines[0]!.size < short!.size, `${what}: ${lines[0]!.size}, not ${short!.size}`);
      for (const [i, { top }] of lines.entries()) expect(i === 0 || top > lines[i - 1]!.bottom - lines[0]!.size * 10, `${what}: the lines touch`);
      const widest = writtenOn("print", canvas, "Summer in Lisbon", 120).map(({ words }) => words).join(" ");
      expect(widest === "Summer in Lisbon", `${what}, with the widest frame: ${widest}`);
      const most = writtenOn("print", canvas, "W".repeat(captionLimits.length));
      expect(most.length === 1 && most[0]!.words.endsWith("…"), `${what}: ${most[0]!.words}`);
    }
    const [bar, ...others] = writtenOn("mac", { width: 1080, height: 1920 }, `${long}, twice`), [usual] = writtenOn("mac", { width: 1080, height: 1920 }, "Mia");
    expect(others.length === 0 && bar!.words.endsWith("…") && bar!.size === usual!.size, `on a window: ${bar!.words}`);
  },
  "captions: a cut one never ends in half an emoji": async () => {
    const [caption] = await placed(captioned({ captions: ["👍🏽".repeat(20)], placements: Float32Array.from([0, 0, 100, 600]) }));
    expect(/^(👍🏽)+…$/u.test(caption!.lines[0]!.words), caption!.lines[0]!.words);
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
  "captions: while the gap is dragged, hardly any is suddenly larger or smaller": async () => {
    const words = ["Mia", "Grandma & Mia", "Two weeks by the sea with everyone we love", "Sommerfest"];
    await loadTextFonts([{ font: "montserrat", words: words.join("") }]);
    for (const isUnder of [false, true]) {
      let [anew, inDrags] = [0, 0];
      for (let seed = 1; seed <= 40; seed++) {
        const photos = Array.from({ length: 5 + (seed % 14) }, (_, i) => ({ id: `${i}`, width: 400 + ((i * 97 + seed * 31) % 500), height: 400 + ((i * 53 + seed * 71) % 400) }));
        const drag = Array.from({ length: 41 }, (_, gap) => {
          const look: Collage = { ...collage, layout: seed % 2 ? { kind: "mosaic", seed } : { kind: "masonry", columns: 3 }, gap };
          return captioned({ collage: look, placements: placeLayout(photos, look).placements, captions: photos.map((_, i) => words[(i + seed) % 4]), hasOneSize: true, captionSize: "medium" });
        });
        const sizeGroups = sizeGroupsOf(drag[0]!);
        for (const inDrag of [false, true]) {
          let before: readonly PlacedCaption[] = [];
          let strips: CaptionStrips | undefined;
          let jumps = 0;
          for (const step of drag) {
            const photos = inDrag ? { ...step, sizeGroups } : step;
            if (isUnder) strips = captionStrips(photos, inDrag ? strips : undefined);
            const now = placeCaptions({ ...photos, collage: { ...step.collage, captionStrips: strips } }, before);
            jumps += now.filter((one) => before.some((other) => other.index === one.index && Math.max(one.size / other.size, other.size / one.size) > 1.12)).length;
            before = now;
          }
          if (inDrag) inDrags += jumps;
          else anew += jumps;
        }
      }
      // A long one can still get smaller by two steps at once, when its own photo gets too narrow for its words.
      expect(anew > 5 && inDrags * 10 < anew, `${isUnder ? "under" : "on"} photos ${inDrags} jump in a drag, and ${anew} without the groups from its start`);
    }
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
  "captions: one to six photos have room for theirs in every look, on and under them, also where Show everybody made the photos smaller": async () => {
    const words = ["Grandma", "Mia and Tom", "By the sea", "Ida", "Our garden", "Summer"];
    const problems: string[] = [];
    let fittedCount = 0;
    for (const { id, layout, photoStyle, margin, gap } of collagePresets)
      for (let count = 1; count <= 6; count++)
        for (const isFitted of [false, true]) {
          if (layout.kind === "photomosaic" || layout.kind === "shape") continue;
          const photos = Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: i % 3 ? 640 : 480, height: i % 2 ? 480 : 640 }));
          const plain = collageFrom({ ...startingChoices, layout, photoStyle, margin, gap } as never, count);
          const shape = (plain.canvas.width - 2 * plain.margin) / (plain.canvas.height - 2 * plain.margin);
          const look: Collage = isFitted ? { ...plain, layout: { ...layout, fit: { photos: count, shape, width: 0.8, height: 0.7 } } as Collage["layout"] } : plain;
          const { placements, angles } = placeLayout(photos, look);
          if (isFitted) fittedCount += JSON.stringify([...placements]) === JSON.stringify([...placeLayout(photos, plain).placements]) ? 0 : 1;
          const all = captioned({ collage: look, placements, angles, captions: words.slice(0, count), hasOneSize: true, captionSize: "medium" });
          const on = await placed(all);
          for (const [where, captions] of [["on", on], ["under", placeCaptions(withStrips(all))]] as const) {
            const isGood = captions.length === count && captions.every(({ x, y, size, index, isCut, height }) => {
              const [left, top, width, high] = placements.subarray(index * 4, index * 4 + 4) as unknown as [number, number, number, number];
              return !isCut && size >= HARD_TO_READ * Math.sqrt(look.canvas.width * look.canvas.height) * 0.999 && Math.hypot(x - left - width / 2, y - top - high / 2) <= Math.hypot(width, high) / 2 - height / 4;
            });
            if (!isGood) problems.push(`${id} with ${count}${isFitted ? " fitted" : ""}: ${captions.length} ${where}`);
          }
        }
    expect(problems.length === 0 && fittedCount > 30, `${fittedCount} fitted; ${problems.join("; ")}`);
  },
  "captions: they have one size, in which the longest one fits, and only one that is much too long is smaller": async () => {
    const [width, height] = [200, 150];
    const grid = (count: number) => Float32Array.from(Array.from({ length: count }, (_, i) => [(i % 6) * width, Math.floor(i / 6) * height, width, height]).flat());
    const sizesOf = async (words: string[], isUnder: boolean, hasOneSize = true) => {
      const photos = captioned({ captions: words, placements: grid(words.length), hasOneSize });
      await placed(photos);
      return placeCaptions(isUnder ? withStrips(photos) : photos).map(({ size }) => size);
    };
    const short = ["Mia", "Grandma", "Space camp", "Oslo"];
    for (const isUnder of [false, true]) {
      const [alone] = await sizesOf(["Mia"], isUnder);
      const same = await sizesOf([...short, "The three brothers in Oslo 2026"], isUnder);
      expect(new Set(same).size === 1 && same[0]! < alone!, `${isUnder}: ${same}, and alone ${alone}`);
      const withLong = await sizesOf([...short, "Two weeks by the sea with everyone we love, and the dog, and the cat, and Mia"], isUnder);
      expect(new Set(withLong.slice(0, 4)).size === 1 && withLong[0]! >= alone! * 0.69 && withLong[4]! < withLong[0]!, `${isUnder}: ${withLong}, and alone ${alone}`);
    }
    expect(new Set(await sizesOf([...short, "The three brothers in Oslo 2026"], false, false)).size === 2, "an older collage has one size");
    // On tiny photos they can still be read in the saved picture.
    for (const isUnder of [false, true]) {
      const photos = captioned({ captions: ["Mia"], placements: Float32Array.of(0, 0, 40, 40), hasOneSize: true });
      expect(placeCaptions(isUnder ? withStrips(photos) : photos)[0]!.size > 5, "letters are too small");
    }
  },
  "captions: with a chosen size, photos of about the same size share it, and a small one changes nothing for a large one": async () => {
    const leasts = [0.0125, 0.0165, 0.0215].map((part) => part * Math.sqrt(CANVAS.width * CANVAS.height));
    const sizes = async (captionSize: CaptionSize, isUnder: boolean, withSmall = true) => {
      const all = [[0, 0, 400, 400], [400, 0, 340, 400], [740, 0, 200, 200], [940, 0, 60, 60]].slice(0, withSmall ? 4 : 2);
      const photos = captioned({ captions: ["Mia", "Tom", "Ida", "Bo"].slice(0, all.length), placements: Float32Array.from(all.flat()), hasOneSize: true, captionSize });
      await placed(photos);
      return placeCaptions(isUnder ? withStrips(photos) : photos).map(({ size }) => size);
    };
    for (const isUnder of [false, true]) {
      const [small, medium, large] = [await sizes("small", isUnder), await sizes("medium", isUnder), await sizes("large", isUnder)];
      for (const [i, [one, other, little, tiny]] of [small, medium, large].entries()) {
        expect(one === other && one! >= little! && little! >= leasts[i]! * 0.999 && tiny! < leasts[i]!, `${isUnder}: ${small}; ${medium}; ${large}`);
      }
      const near = captioned({ captions: ["Mia", "Tom"], placements: Float32Array.of(0, 0, 240, 240, 400, 0, 200, 200), hasOneSize: true, captionSize: "large" });
      const [one, other] = placeCaptions(isUnder ? withStrips(near) : near);
      expect(one!.size === other!.size, `${isUnder}: photos of 240 and 200 have ${one!.size} and ${other!.size}`);
      expect(small[0]! < medium[0]! && medium[0]! < large[0]!, `${small[0]}, ${medium[0]}, ${large[0]}`);
      expect((await sizes("medium", isUnder, false))[0] === medium[0], "a small photo makes the letters on a large one smaller");
    }
  },
  "captions: with a chosen size a long one takes two lines, then smaller letters, and ends in … only in the least ones": async () => {
    const least = 0.0115 * Math.sqrt(CANVAS.width * CANVAS.height);
    const on = async (words: string, changes: Partial<CaptionsOfPhotos> = {}, isUnder = false) => {
      const photos = captioned({ captions: [words], placements: Float32Array.of(100, 100, 300, 300), hasOneSize: true, captionSize: "medium", ...changes });
      await loadTextFonts([{ ...inFont(photos.captionFont), words }]);
      return (await placed(isUnder ? withStrips(photos) : photos))[0]!;
    };
    const outlines = [undefined, "circle", "hexagon"] as const;
    for (const isUnder of [false, true]) {
      for (const outline of isUnder ? [undefined] : outlines) {
        const shaped = { collage: { ...collage, ...(outline && { outline }) } };
        const what = `${outline} ${isUnder}`;
        const [short, two, long] = [await on("Mia", shaped, isUnder), await on("Two weeks by the sea", shaped, isUnder), await on("Two weeks by the sea with everyone we love, and the dog, and the cat, and Mia and all the others who came later", shaped, isUnder)];
        expect(two.lines.length === 2 && !two.isCut && (outline !== undefined || two.size === short.size), `${what}: ${JSON.stringify(two)}`);
        expect(long.lines.length === 2 && long.isCut && long.lines[1]!.words.endsWith("…") && Math.abs(long.size - least) < 0.01, `${what}: ${JSON.stringify(long)}`);
        expect(two.width <= 300 && long.width <= 300, `${what} is wider than its photo`);
        // Right to left, and without spaces.
        for (const words of ["أسبوعان على البحر مع كل من نحب", "שבועיים ליד הים עם כולם", "海辺で過ごした二週間、みんなと犬"]) {
          const other = await on(words, shaped, isUnder);
          expect(other.lines.length === 2 && (other.isCut || other.lines.map((line) => line.words).join("").replaceAll(" ", "") === words.replaceAll(" ", "")), `${what}: ${JSON.stringify(other.lines)}`);
        }
      }
      const word = await on("Sommerfest", { placements: Float32Array.of(100, 100, 108, 300) }, isUnder);
      expect(!word.isCut && word.lines.length === 1 && word.size > least && word.size < least * 1.4, `a long word is ${JSON.stringify(word)}`);
    }
    for (const captionFont of textFonts) {
      const caption = await on("ĂẤỆ (Qyjg) and Ångström", { captionFont });
      const { darkTop, darkBottom, darkWidth } = await drawn(captioned({ captions: ["ĂẤỆ (Qyjg) and Ångström"], placements: Float32Array.of(100, 100, 300, 300), hasOneSize: true, captionSize: "medium", captionFont }));
      expect(darkTop > caption.y - caption.height / 2 && darkBottom < lowerEdge(caption) && darkWidth < caption.width, `in ${captionFont} the letters are from ${darkTop} to ${darkBottom}`);
    }
  },
  "captions: with a chosen size no more faces are covered than with the small letters from before, and in Snapshots all stay on their strip": async () => {
    const words = ["Us", "Aunt Grace", "Uncle Raj and Tom", "Sommerfest", "First day at work", "Our neighbors", "Grandma's 80th birthday in the garden", "We laughed until it was dark and nobody wanted to go home", "Oslo", "Dinner at Luigi's"];
    const shapes = [[1200, 800], [800, 1200], [1000, 1000], [1200, 900], [900, 1200]] as const;
    /** Parts of the photo: one near, two, four in a row, one low, and nobody. */
    const people = [[[0.3, 0.2, 0.4, 0.6]], [[0.15, 0.3, 0.25, 0.4], [0.55, 0.25, 0.25, 0.4]], [[0.05, 0.35, 0.15, 0.28], [0.28, 0.3, 0.15, 0.28], [0.52, 0.33, 0.15, 0.28], [0.76, 0.36, 0.15, 0.28]], [[0.3, 0.45, 0.4, 0.4]], []] as const;
    const album = Array.from({ length: 20 }, (_, i) => ({ id: `${i}`, width: shapes[i % 5]![0], height: shapes[i % 5]![1] }));
    const covered = { before: 0, small: 0, medium: 0, large: 0 };
    for (const id of ["classic", "prints", "snapshots", "beehive", "pebbles", "living-room"]) {
      const { layout, photoStyle, margin, gap, corners } = collagePresets.find((preset) => preset.id === id)!;
      const look = collageFrom({ ...startingChoices, layout, photoStyle, margin, gap, corners } as never, album.length);
      const { placements, angles } = placeLayout(album, look);
      const faces = album.map((photo, i) => {
        const [x, y, width, height] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
        const scale = Math.max(width / photo.width, height / photo.height);
        const [left, top] = [x + (width - photo.width * scale) / 2, y + (height - photo.height * scale) / 2];
        const at = (across: number, down: number) => [left + across * photo.width * scale, top + down * photo.height * scale] as const;
        return people[(i * 3) % 5]!.map(([across, down, wide, high]) => ({ left: at(across, 0)[0], right: at(across + wide, 0)[0], top: at(0, down)[1], bottom: at(0, down + high)[1] }));
      });
      for (const name of ["before", "small", "medium", "large"] as const) {
        const photos = captioned({ collage: look, placements, angles, faces, captions: album.map((_, i) => words[i % words.length]), hasOneSize: true, ...(name !== "before" && { captionSize: name }) });
        await loadTextFonts([{ font: "montserrat", words: "A" }]);
        const captions = placeCaptions(id === "snapshots" ? withStrips(photos) : photos);
        expect(captions.length === album.length, `${id}, ${name}: ${captions.length} captions`);
        if (id === "snapshots") expect(captions.every(({ isOnPaper }) => isOnPaper), `${id}, ${name}: ${captions.filter(({ isOnPaper }) => !isOnPaper).map(({ index }) => index)} are on their photos`);
        const over = captions.filter((caption) => !caption.isOnPaper && isOnFace(caption, faces[caption.index]!));
        covered[name] += over.length;
        if (name !== "before") expect(over.every(({ hidesFace }) => hidesFace), `${id}, ${name}: a caption doesn't know that it covers a face`);
      }
    }
    expect(["small", "medium", "large"].every((name) => covered[name as CaptionSize] <= covered.before), JSON.stringify(covered));
  },
  "captions: one beside faces gets smaller, or loses its end, before it covers one, and says so when it has to": async () => {
    const at = async (words: string, faces: CaptionsOfPhotos["faces"], captionSides: CaptionsOfPhotos["captionSides"] = []) =>
      (await placed(captioned({ captions: [words], placements: Float32Array.of(100, 100, 300, 300), hasOneSize: true, captionSize: "medium", faces, captionSides })))[0]!;
    const face = (top: number, bottom: number) => [[{ left: 80, right: 420, top, bottom }]];
    const free = await at("Mia", []);
    const beside = await at("Mia", face(60, 372));
    expect(!isOnFace(beside, face(60, 372)[0]!) && beside.size < free.size && !beside.hidesFace, `${beside.size} of ${free.size} at ${beside.y}`);
    const crowd = [Array.from({ length: 25 }, (_, i) => ({ left: 75 + (i % 5) * 75, right: 175 + (i % 5) * 75, top: 75 + Math.floor(i / 5) * 75, bottom: 175 + Math.floor(i / 5) * 75 }))];
    const sentence = "All of us by the sea in our last summer together";
    expect((await at(sentence, crowd)).hidesFace && !(await at(sentence, crowd, ["bottom"])).hidesFace, "it doesn't say that it covers a face, or does where the person put it");
    // Dragging a slider doesn't move it or change its size.
    const photos = captioned({ captions: ["Mia"], placements: Float32Array.of(100, 100, 300, 300), hasOneSize: true, captionSize: "medium", faces: face(60, 372) });
    const [again] = placeCaptions({ ...photos, faces: [] }, [beside]);
    expect(Math.abs(again!.size - beside.size) < 0.01 && Math.abs(again!.y - beside.y) < 1, `${again!.size} at ${again!.y}, before ${beside.size} at ${beside.y}`);
    const dragged = captionInDrag(photos, beside, { x: 250, y: 250, width: 300, height: 300, angle: 0 })!;
    expect(Math.abs(dragged.size - beside.size) < 0.01, `it is ${dragged.size} when a drag starts, not ${beside.size}`);
  },
  "captions: under a photo with round corners the letters stay within them": async () => {
    const radius = 80;
    const photos = withStrips(captioned({ collage: { ...collage, cornerRadius: radius }, captions: ["Our neighbour who always brings the best cake"], placements: Float32Array.of(100, 100, 300, 300), hasOneSize: true, captionSize: "medium" }));
    const [caption] = await placed(photos);
    const { darkBottom, darkWidth } = await drawn(photos);
    const [long] = await placed(captioned({ captions: ["Grandmother's birthday"], placements: Float32Array.of(100, 100, 110, 300), hasOneSize: true, captionSize: "medium" }));
    expect(long!.lines.every(({ words }) => "Grandmother's birthday".split(" ").includes(words)) || long!.lines.length === 1, `a word is broken: ${long!.lines.map(({ words }) => words).join(" / ")}`);
    const [across, down] = [darkWidth / 2, darkBottom - 100 - 300 + radius];
    expect(caption!.isOnPaper && Math.hypot(Math.max(0, across - 150 + radius), Math.max(0, down)) < radius, `they are ${darkWidth} wide and end at ${darkBottom}`);
  },
  "captions: a size that no photo has room for is known": async () => {
    const isInVain = async (words: string, captionSize: CaptionSize, width: number) => {
      const photos = captioned({ captions: [words], placements: Float32Array.of(100, 100, width, 300), hasOneSize: true, captionSize });
      return isSizeInVain(photos, await placed(photos));
    };
    for (const size of ["small", "medium", "large"] as const) expect(!(await isInVain("Mia", size, 300)), `${size} has room`);
    expect(await isInVain("Sommerfest", "large", 90) && await isInVain("Sommerfest", "small", 90), "a word on a narrow photo has room for more");
    expect(!isSizeInVain(captioned(), await placed(captioned())), "without a chosen size there is nothing to say");
  },
  "captions: resized in Freeform, one with a chosen size ends as large as it is after that": async () => {
    for (const isUnder of [false, true]) {
      const at = (width: number) => {
        const photos = captioned({ captions: ["Mia", "Tom"], placements: Float32Array.of(0, 100, width, 300, 700, 100, 300, 300), hasOneSize: true, captionSize: "medium" });
        return isUnder ? withStrips(photos) : photos;
      };
      const twoSmall = captioned({ captions: ["Mia", "Tom"], placements: Float32Array.of(100, 100, 100, 100, 700, 100, 80, 80), hasOneSize: true, captionSize: "medium" });
      await placed(twoSmall);
      const small = isUnder ? withStrips(twoSmall) : twoSmall;
      const [before] = placeCaptions(small);
      const moved = captionInDrag(small, before!, { x: 160, y: 150, width: 100, height: 100, angle: 0 })!;
      expect(Math.abs(moved.size - before!.size) < 0.01, `${isUnder}: on a small photo that is only moved it is ${moved.size}, not ${before!.size}`);
      await placed(at(300));
      const [start] = placeCaptions(at(300));
      const still = captionInDrag(at(300), start!, { x: 150, y: 250, width: 300, height: 300, angle: 0 })!;
      expect(Math.abs(still.size - start!.size) < 0.01, `${isUnder}: it is ${still.size} at the start, not ${start!.size}`);
      const narrow = captionInDrag(at(300), start!, { x: 90, y: 250, width: 180, height: 300, angle: 0 })!;
      expect(Math.abs(narrow.size - placeCaptions(at(180))[0]!.size) < 0.01, `${isUnder}: it is ${narrow.size} at the end, and then ${placeCaptions(at(180))[0]!.size}`);
    }
  },
  "captions: 1,000 with a chosen size are worked out in less than 50 ms": async () => {
    for (const isUnder of [false, true]) {
      const steps = Array.from({ length: 8 }, (_, step) => captioned({
        captions: Array.from({ length: 1000 }, (_, i) => (i % 4 ? `Photo ${i}` : `Two weeks by the sea with everyone ${i}`)), hasOneSize: true, captionSize: "medium",
        placements: Float32Array.from(Array.from({ length: 1000 }, (_, i) => [(i % 40) * 30, Math.floor(i / 40) * 32, 29 - step / 10, 31 - step / 10]).flat()),
      }));
      await placed(steps[0]!);
      const times = steps.map((photos) => {
        const start = performance.now();
        placeCaptions(isUnder ? withStrips(photos) : photos);
        return performance.now() - start;
      }).sort((a, b) => a - b);
      console.log(`1,000 captions ${isUnder ? "under" : "on"} photos: ${times.map((time) => time.toFixed(1))} ms`);
      expect(times[0]! < 50, `${isUnder} takes ${times.map(Math.round)} ms`); // Other programs can only make it slower.
    }
  },
  "captions: under a photo they are in their strip, in every font": async () => {
    for (const captionFont of textFonts)
      for (const words of ["Oslo", "ĂẤỆ (Qyjg) and the three brothers at the lake", "Donaudampfschifffahrtsgesellschaftskapitän", "海辺で過ごした二週間、みんなと犬と一緒に"])
        for (const angle of [0, 180]) {
          await loadTextFonts([{ font: captionFont, words }]);
          const photos = withStrips(captioned({ captionFont, captions: [words], hasOneSize: true, angles: Float32Array.of(angle) }));
          const [caption] = await placed(photos);
          const strip = photos.collage.captionStrips!.heights[0]!;
          const { darkTop, darkBottom, darkWidth } = await drawn(photos);
          const [top, bottom] = angle === 0 ? [700 - strip, 700] : [100, 100 + strip];
          const what = `${words} in ${captionFont} at ${angle}`;
          expect(caption!.isOnPaper && caption!.lines.length <= 2 && caption!.lines.map(({ words: line }) => line).join("").replaceAll(" ", "") === words.replaceAll(" ", ""), `${what} is ${JSON.stringify(caption!.lines)}`);
          expect(darkTop > top && darkBottom < bottom && darkWidth < 600, `${what} is from ${darkTop} to ${darkBottom}, and its strip from ${top} to ${bottom}`);
          expect(strip <= 150, `${what} takes ${strip}`);
        }
    // Too long for two lines in the smallest letters.
    const [cut] = await placed(withStrips(captioned({ captions: ["Two weeks by the sea with everyone we love and the dog"], placements: Float32Array.of(0, 0, 80, 200), hasOneSize: true })));
    expect(cut!.lines.length === 2 && cut!.lines[0]!.words.startsWith("Two weeks") && cut!.lines[1]!.words.endsWith("…"), JSON.stringify(cut!.lines));
  },
  "captions: a strip goes as high as another photo covers it, and the caption on the photo where that isn't enough": async () => {
    const photos = (...over: number[]) => withStrips(captioned({ placements: Float32Array.from([...big, ...over]), hasOneSize: true }));
    const stripOf = ({ collage: { captionStrips: strips } }: CaptionsOfPhotos) => strips!.heights[0]!;
    await placed(photos());
    const free = stripOf(photos());
    const raised = stripOf(photos(0, 620, 1200, 180));
    expect(raised >= free + 80 && raised < free + 80 + free / 4, `${free} high it is ${raised} where 80 are covered`);
    const [caption] = await placed(photos(0, 620, 1200, 180));
    expect(caption!.isOnPaper && lowerEdge(caption!) <= 620, `it ends at ${lowerEdge(caption!)}`);
    const covered = photos(0, 380, 1200, 420);
    const [onPhoto] = await placed(covered);
    expect(stripOf(covered) === 0 && !onPhoto!.isOnPaper && lowerEdge(onPhoto!) <= 380, "it isn't on the photo");
    // While something is dragged it stays, also where it is covered, and doesn't come back before the end.
    const { captionStrips: before } = photos().collage;
    expect(captionStrips(covered, before).heights[0]! > 0 && captionStrips(photos(), covered.collage.captionStrips).heights[0] === 0, "it changes its place during a drag");
    const narrow = photos(100, 300, 180, 500, 520, 300, 180, 500);
    expect(stripOf(narrow) > 0 && (await placed(narrow))[0]!.width < 240, "there is no smaller one between two photos");
  },
  "captions: in a drag a photo keeps its caption under it in the same size, on a strip as high as its lines": async () => {
    const photos = withStrips(captioned({ captions: ["The three brothers at the lake", "Mia"], placements: Float32Array.from([...big, 750, 100, 400, 300]), hasOneSize: true }));
    const [caption, other] = await placed(photos);
    for (const [width, height, lines] of [[600, 600, 1], [330, 500, 2]] as const) {
      const tile = { x: 500, y: 400, width, height, angle: 90 };
      const { heights } = stripsInDrag(photos, 0, tile);
      const moved = captionInDrag(photos, caption!, tile)!;
      expect(moved.lines.length === lines && Math.abs(moved.size - caption!.size) < 0.01, `${width} wide it has ${moved.lines.length} lines in ${moved.size}, not ${caption!.size}`);
      expect(Math.abs(500 - moved.x - (height / 2 - heights[0]! / 2)) < 0.01 && moved.y === 400 && moved.angle === 90, `it is at ${moved.x},${moved.y}`);
      expect(heights[1] === photos.collage.captionStrips!.heights[1] && other!.size > 0, "another strip changes");
    }
  },
  "captions: photos that end at the same line do so with strips, too": async () => {
    const heightsOf = async (captions: (string | undefined)[], placements?: number[], angles?: number[]) => {
      const photos = captioned({ captions, placements: Float32Array.from(placements ?? captions.flatMap((_, i) => [i * 200, 100, 200, 300])), hasOneSize: true, ...(angles && { angles: Float32Array.from(angles) }) });
      await placed(photos);
      return Array.from(captionStrips(photos).heights);
    };
    const long = "The three brothers on their first day at the lake";
    const even = await heightsOf(["Mia", undefined, long]);
    expect(even[0]! > 0 && new Set(even).size === 1, `${even}`);
    const few = await heightsOf(["Mia", undefined, undefined, undefined, long]);
    expect(few[0]! > 0 && few[0] === few[4] && few[1] === 0, `${few}`);
    const otherLine = await heightsOf(["Mia", undefined], [0, 100, 200, 300, 200, 100, 200, 310]);
    expect(otherLine[1] === 0, `${otherLine}`);
    expect((await heightsOf(["Mia", undefined], undefined, [0, 5]))[1] === 0, "a turned photo isn't in a row");
    expect((await heightsOf([long, undefined], [0, 100, 200, 300, 200, 380, 200, 20]))[1] === 0, "a strip takes a whole small photo");
  },
  "captions: on a strip the letters are dark or white, whichever can be read, and the strip has the color of a plain background": async () => {
    const lookOn = async (background: Collage["background"], frame?: PhotoFrame) => {
      const photos = withStrips(captioned({ collage: { ...collage, background, photoStyle: { ...(frame && { frame }) } }, hasOneSize: true }));
      return [(await placed(photos))[0]!.ink, photos.collage.captionStrips!.color.slice(0, 3).join()];
    };
    const [dark, light] = [[0.1, 0.1, 0.2, 1], [1, 0.9, 0.6, 1]] as const;
    expect(`${await lookOn(dark)}` === "#ffffff,0.1,0.1,0.2" && `${await lookOn({ kind: "solid", color: light, grain: 0.2 })}` === "#1b1b1c,1,0.9,0.6", "a plain background");
    expect((await lookOn(light, { kind: "border", width: 10, color: dark }))[0] === "#ffffff" && (await lookOn(dark, { kind: "print", width: 10 }))[0] === "#1b1b1c", "a frame");
    for (const background of [{ kind: "transparent" }, { kind: "photo", photoId: "a", blur: 0, color: dark, grain: 0 }, [0, 0, 0, 0.5]] as const) expect(`${await lookOn(background)}` === "#1b1b1c,1,1,1", JSON.stringify(background));
  },
  "captions: Show everybody knows what the strips cut off, in a row also from a photo without a caption": async () => {
    const photos = ["cut", "captioned", "whole", "plain"].map((id) => ({ id, width: 800, height: 800 }));
    const choices: CollageChoices = { ...startingChoices, photoIds: photos.map(({ id }) => id), captions: { captioned: { words: "The three brothers on their first day at the lake" } }, captionLook: { place: "under" } };
    await loadTextFonts([{ font: "montserrat", words: "A" }]);
    const faces = [0.02, 0.84].map((y) => ({ x: 0.4, y, width: 0.14, height: 0.14 }));
    const places = { place: (_: unknown, { photoIds }: CollageChoices) => ({ photoIds, placements: Float32Array.from(photoIds.flatMap((_, i) => [(i % 2) * 700, Math.floor(i / 2) * 700, 600, 600])), angles: undefined }) } as unknown as LayoutPlaces;
    const { showEverybody: show } = createShowEverybody(places, {} as Freeform, { photosOf: (ids: readonly string[]) => ids.map((id) => photos.find((photo) => photo.id === id)!) } as unknown as PhotoLibrary, (id) => (id === "cut" ? { zoom: 1, faces } : undefined));
    const { photoIds } = show(choices, 10_000);
    expect(photoIds.indexOf("cut") >= 2 && photoIds.indexOf("captioned") < 2, `they are in the order ${photoIds}`);
    const onPhotos = { ...choices, captionLook: { place: "photo" } } as const;
    expect(show(onPhotos, 10_000) === onPhotos, "photos move although nobody is cut off");
  },
  "captions: with 1,000 photos, 200 captions under them are worked out well within a frame": async () => {
    for (const id of ["gallery", "snapshots"]) {
      const { layout, photoStyle, margin } = collagePresets.find((preset) => preset.id === id)!;
      const steps = Array.from({ length: 12 }, (_, step) => {
        const all = Array.from({ length: 1000 }, (_, i) => ({ id: `${i}`, width: i % 3 ? 640 : 480, height: 480 }));
        const many = collageFrom({ ...startingChoices, layout, photoStyle, margin: margin + step } as never, 1000);
        const { placements, angles } = placeLayout(all, many);
        return captioned({ collage: many, placements, angles, captions: all.map((_, i) => (i % 5 ? undefined : `The three brothers ${i}`)), hasOneSize: true });
      });
      await placed(steps[0]!);
      const times = steps.map((photos) => {
        const start = performance.now();
        placeCaptions(withStrips(photos));
        return performance.now() - start;
      }).sort((a, b) => a - b);
      expect(times[0]! < 25, `${id} takes ${times.map(Math.round)} ms`); // Other programs can only make it slower.
    }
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
  "captions: a frame around the collage makes none smaller than can be read in the whole picture, and without one nothing changes": async () => {
    const inside = { width: 480, height: 320 }, readable = HARD_TO_READ * Math.sqrt(CANVAS.width * CANVAS.height) * 0.999;
    const photos = captioned({ placements: Float32Array.of(0, 0, 240, 160, 240, 0, 240, 160, 0, 160, 240, 160, 240, 160, 240, 160), captions: ["Mia", "Grandma and Mia by the sea", "Summer by the sea", "Ida"], hasOneSize: true, captionSize: "small", collage: { ...collage, canvas: inside } });
    const framed = { ...photos, collage: { ...photos.collage, within: { canvas: CANVAS, x: 360, y: 240, corners: [0, 0] as const } } };
    const [asPicture, small] = [await placed(framed), await placed(photos)];
    expect(asPicture.length === 4 && asPicture.every(({ size }) => size >= readable) && small.every(({ size }) => size < readable), `${asPicture.map(({ size }) => size)} with a frame, ${small.map(({ size }) => size)} in a small picture`);
    expect(asPicture.every(({ x, y, width, height }) => x - width / 2 >= 0 && x + width / 2 <= inside.width && y - height / 2 >= 0 && y + height / 2 <= inside.height), "one reaches out of the frame's inside");
    const round = await placed({ ...framed, collage: { ...framed.collage, within: { ...framed.collage.within, corners: [120, 120] as const } } });
    const lost = round.filter(({ x, y, width, height }) => [-1, 1].some((across) => [-1, 1].some((down) => {
      const [fromSide, fromEnd] = [Math.min(x + (across * width) / 2, inside.width - x - (across * width) / 2), Math.min(y + (down * height) / 2, inside.height - y - (down * height) / 2)];
      return fromSide < 120 && fromEnd < 120 && Math.hypot(120 - fromSide, 120 - fromEnd) > 120.01;
    })));
    expect(round.length === 4 && lost.length === 0 && round.some(({ y }, i) => y < asPicture[i]!.y - 1), `round corners cut off ${lost.length} of ${round.length}`);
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
