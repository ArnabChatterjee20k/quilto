import { collagePresets, lookOf, placeLayout, textFonts, textLimits } from "@quilto/engine";
import type { Color, CollageText, TextBacking } from "@quilto/engine";
import { canvasSizes, collageFrom, startingChoices, textsOf } from "../../src/collage-choices.ts";
import type { CollageChoices } from "../../src/collage-choices.ts";
import { drawTexts, isWordCutOff, textFrame, wordFrames } from "../../src/text-drawing.ts";
import { drawShrunk } from "../../src/picture-shrinking.ts";
import { cssFont, loadTextFonts } from "../../src/text-fonts.ts";
import { placeTitle } from "../../src/title-strip.ts";

const CANVAS = { width: 1200, height: 800 };
/** As in page.ts. */
const isChromium = navigator.userAgent.includes("Chrome/");
const DARK: Color = [0.1, 0.1, 0.1, 1];
const backings: TextBacking[] = [
  { kind: "none" }, { kind: "shadow", color: [0, 0, 0, 0.8] }, { kind: "outline", color: DARK }, { kind: "box", color: [0.2, 0.3, 0.6, 0.7] },
];

const plain: CollageText = {
  id: "plain", words: "Two weeks by the sea with everyone we love", x: 0.5, y: 0.5, width: 0.7, size: 0.08, angle: 0,
  font: "montserrat", color: [1, 1, 1, 1], align: "center", backing: { kind: "none" },
};

/** All fonts, backings and alignments, several languages, emoji and turns. Some hang over the canvas's edge. */
export const mixedTexts = textFonts.map((font, i): CollageText => ({
  ...plain, font, id: font, backing: backings[i % 4]!, align: (["left", "center", "right"] as const)[i % 3]!,
  words: ["Zażółć gęślą jaźń", "Две недели у моря", "שלום 2026", "Party 🎂 👨‍👩‍👧‍👦", "海辺の二週間", "Đặng Thị Hồng", "أسبوعان على البحر", "Two\n\nlines"][i]!,
  x: (i % 3) / 2, y: (i + 0.5) / 8, width: 0.4, size: 0.05 + (i % 4) * 0.02, angle: i * 23 - 60,
}));

async function drawn(texts: readonly CollageText[], scale = 1, band = { top: 0, rows: Math.round(CANVAS.height * scale) }): Promise<Uint8ClampedArray> {
  await loadTextFonts(texts);
  const width = Math.round(CANVAS.width * scale);
  const context = new OffscreenCanvas(width, band.rows).getContext("2d", { willReadFrequently: true })!;
  drawTexts(context, texts, CANVAS, { scale, offsetX: 0, offsetY: -band.top });
  return context.getImageData(0, 0, width, band.rows).data;
}

/** How many pixels differ by more than `tolerance`, as they look: clear pixels have no color. */
function different(a: Uint8ClampedArray, b: Uint8ClampedArray, tolerance: number): number {
  if (a.length !== b.length) throw new Error(`sizes differ: ${a.length} and ${b.length}`);
  let count = 0;
  for (let i = 0; i < a.length; i += 4) {
    const [alphaA, alphaB] = [a[i + 3]!, b[i + 3]!];
    if ([0, 1, 2].some((at) => Math.abs(a[i + at]! * alphaA - b[i + at]! * alphaB) > tolerance * 255) || Math.abs(alphaA - alphaB) > tolerance) count++;
  }
  return count;
}

/** The smallest rectangle around everything drawn, in canvas pixels. */
function inkOf(pixels: Uint8ClampedArray): { left: number; top: number; right: number; bottom: number } {
  const ink = { left: Infinity, top: Infinity, right: -1, bottom: -1 };
  for (let i = 3, at = 0; i < pixels.length; i += 4, at++) {
    if (pixels[i]! < 8) continue;
    const [x, y] = [at % CANVAS.width, Math.floor(at / CANVAS.width)];
    ink.left = Math.min(ink.left, x);
    ink.right = Math.max(ink.right, x + 1);
    ink.top = Math.min(ink.top, y);
    ink.bottom = Math.max(ink.bottom, y + 1);
  }
  return ink;
}

/** How many pixels of the title lie on a photo, 600 pixels wide. */
function touchedLetters(choices: CollageChoices, photos: Parameters<typeof placeLayout>[0]): number {
  const canvas = canvasSizes[choices.size as string]!;
  const scale = 600 / canvas.width;
  const [width, height] = [600, Math.round(canvas.height * scale)];
  const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })!;
  drawTexts(context, textsOf(choices), canvas, { scale, offsetX: 0, offsetY: 0 });
  const { placements, angles } = placeLayout(photos, collageFrom(choices, photos.length));
  const all = new Path2D();
  angles.forEach((angle, i) => {
    const [x, y, wide, high] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
    const tile = new Path2D();
    tile.rect(-wide / 2, -high / 2, wide, high);
    all.addPath(tile, new DOMMatrix().scale(scale).translate(x + wide / 2, y + high / 2).rotate(angle));
  });
  context.globalCompositeOperation = "destination-in";
  context.fill(all, "nonzero");
  const { data } = context.getImageData(0, 0, width, height);
  let count = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]! > 8) count++;
  return count;
}

function expect(holds: boolean, what: string): void {
  if (!holds) throw new Error(what);
}

export const textChecks: Record<string, () => Promise<void>> = {
  "texts: reads only the font files that the words need, from this site": async () => {
    await loadTextFonts([{ font: "oswald", words: "Summer 2026" }]);
    const read = () => performance.getEntriesByType("resource").map(({ name }) => new URL(name))
      .filter(({ pathname, searchParams }) => pathname.includes("fonts/text/") && !searchParams.has("import")); // Vite's own.
    expect(`${read().map(({ pathname }) => pathname.split("/").at(-1))}` === "oswald-latin.woff2", `it read ${read()}`);
    expect(read().every(({ origin }) => origin === location.origin), `it read ${read()}`);
  },
  "texts: yy fonts": async () => {
    const say = (what: string) => console.log(`yy ${what}: ${Array.from(document.fonts).filter(({ family }) => /caveat|shantell/.test(family)).map((face) => `${face.family.replace(/.*-(caveat|shantell).*/, "$1")} ${face.unicodeRange.slice(0, 8)} ${face.status}`).join(", ")}`);
    const tried = async (what: string, run: () => Promise<unknown>) => { const began = performance.now(); const end = await run().then(() => "fine", (error: unknown) => String(error)); say(`${what} ${end} ${Math.round(performance.now() - began)} ms`); };
    const RealFont = window.FontFace;
    window.FontFace = class extends RealFont {
      constructor(family: string, source: string, descriptors: FontFaceDescriptors) {
        super(family, source.includes("latin-ext") ? "url(/not-there.woff2)" : source, descriptors);
      }
    } as typeof FontFace;
    say("start");
    await tried("Hi", () => loadTextFonts([{ font: "caveat", words: "Hi" }]));
    await tried("Zolc", () => loadTextFonts([{ font: "caveat", words: "Żółć" }]));
    await tried("Hi again", () => loadTextFonts([{ font: "caveat", words: "Hi" }]));
    await tried("the browser's Hi", () => document.fonts.load(cssFont("caveat"), "Hi"));
    console.log(`yy check ${document.fonts.check(cssFont("caveat"), "Hi")}`);
    await tried("sea", () => loadTextFonts([{ font: "shantell-sans", words: "Łódź sea" }]));
    window.FontFace = RealFont;
    await tried("wait", () => new Promise((resolve) => setTimeout(resolve, 1000)));
    await tried("Zolc retried", () => loadTextFonts([{ font: "caveat", words: "Żółć" }], true));
    await tried("Zolc retried again", () => loadTextFonts([{ font: "caveat", words: "Żółć" }], true));
    await tried("sea retried", () => loadTextFonts([{ font: "shantell-sans", words: "Łódź sea" }], true));
    const url = Array.from(performance.getEntriesByType("resource")).map(({ name }) => name).filter((name) => name.includes("caveat"));
    console.log(`yy read ${url}`);
    const own = (name: string, source: string) => new FontFace(name, source, { weight: "700" });
    const ext = url.find((name) => name.includes("latin-ext"));
    if (ext) { await tried("own face", () => own("other", `url("${ext}")`).load()); await tried("own face from bytes", async () => new FontFace("other2", await (await fetch(ext)).arrayBuffer()).load()); await tried("own face with a query", () => own("other3", `url("${ext}?x")`).load()); }
  },
  "texts: a font file that can't be read is an error, and the next try works": async () => {
    const RealFont = window.FontFace;
    window.FontFace = class extends RealFont {
      constructor(family: string, source: string, descriptors: FontFaceDescriptors) {
        super(family, source.includes("latin-ext") ? "url(/not-there.woff2)" : source, descriptors);
      }
    } as typeof FontFace;
    try {
      await loadTextFonts([{ font: "caveat", words: "Hi" }]);
      const text = { ...plain, font: "shantell-sans", words: "Łódź and a week by the sea with everyone", backing: backings[3]! } as const;
      const canvas = () => new OffscreenCanvas(CANVAS.width, CANVAS.height).getContext("2d", { willReadFrequently: true })!;
      const pixelsNow = (text: CollageText) => {
        const context = canvas();
        drawTexts(context, [text], CANVAS, { scale: 1, offsetX: 0, offsetY: 0 });
        return context.getImageData(0, 0, CANVAS.width, CANVAS.height).data;
      };
      pixelsNow(text);
      const failed = await loadTextFonts([{ font: "caveat", words: "Żółć" }, text]).then(() => false, () => true);
      await document.fonts.load(cssFont("shantell-sans"), "sea").catch(() => undefined); // The file that can be read. Firefox fails for the other one here, too.
      // The space can't be seen, but nothing is kept for these words.
      expect(different(pixelsNow(text), pixelsNow({ ...text, words: `${text.words} ` }), 8) === 0, "the lines are still those of the device's font");
      window.FontFace = RealFont;
      expect(failed, "it went on without the font");
      const nextTry = loadTextFonts([{ font: "caveat", words: "Żółć" }, text], true); // The later checks need both fonts.
      expect(document.fonts.check(cssFont("caveat"), "Hi"), "letters that were there are gone during the next try");
      await nextTry;
      expect(document.fonts.check(cssFont("caveat"), "Żółć"), "the letters are still missing");
    } finally {
      window.FontFace = RealFont; // The later checks need it.
    }
  },
  "texts: one that was drawn before its font was there gets new lines when it is": async () => {
    const text = { ...plain, font: "pacifico", words: "Two weeks by the sea with everyone we love", backing: backings[1]! } as const;
    drawTexts(new OffscreenCanvas(1, 1).getContext("2d")!, [text], CANVAS, { scale: 1, offsetX: -CANVAS.width / 2, offsetY: -CANVAS.height / 2 });
    const after = await drawn([text]);
    const fresh = await drawn([{ ...text, words: `${text.words} ` }]); // The space can't be seen, but nothing is kept for these words.
    expect(different(after, fresh, 8) === 0, "old lines or an old shadow are still used");
  },
  "texts: another width for one of as many as there can be makes only its own shadow again": async () => {
    const texts = Array.from({ length: textLimits.texts }, (_, i) => ({ ...plain, id: `${i}`, words: `Text ${i}`, y: i / 50, backing: backings[1]! }));
    await drawn(texts);
    const RealCanvas = window.OffscreenCanvas;
    let made = 0;
    window.OffscreenCanvas = class extends RealCanvas {
      constructor(width: number, height: number) {
        super(width, height);
        made++;
      }
    };
    for (let i = 1; i <= 20; i++) await drawn(texts.with(7, { ...texts[7]!, width: 0.7 + i / 100 }));
    window.OffscreenCanvas = RealCanvas;
    expect(made === 40, `it made ${made} canvases for 20 pictures and 20 shadows`);
  },
  "texts: every font is drawn as itself, not as the device's font": async () => {
    const lettersIn = (cssFont: string) => {
      const context = new OffscreenCanvas(1200, 200).getContext("2d", { willReadFrequently: true })!;
      context.font = cssFont;
      context.fillText("Żółć hamburger", 10, 130);
      return context.getImageData(0, 0, 1200, 200).data;
    };
    const seen: Uint8ClampedArray[] = [];
    for (const font of textFonts) {
      await loadTextFonts([{ font, words: "Żółć hamburger" }]);
      const letters = lettersIn(cssFont(font));
      // Typewriter fonts are often equally wide, so the letters themselves are compared.
      for (const other of [lettersIn(cssFont(font).replace(`quilto-${font}`, "not-there")), ...seen])
        expect(different(letters, other, 128) > 500, `${font} looks like the fallback or an earlier font`);
      seen.push(letters);
    }
  },
  "texts: a worker draws the same pixels as the page": async () => {
    const worker = new Worker(new URL("./text-worker.ts", import.meta.url), { type: "module" });
    try {
      const pixels = await new Promise<Uint8ClampedArray>((resolve, reject) => {
        worker.onmessage = ({ data }) => resolve(data);
        worker.onerror = ({ message }) => reject(new Error(message));
        worker.postMessage({ texts: mixedTexts, canvas: CANVAS });
      });
      const count = different(pixels, await drawn(mixedTexts), isChromium ? 1 : 40);
      expect(count <= (isChromium ? 0 : 100), `${count} pixels differ`);
    } finally {
      worker.terminate();
    }
  },
  "texts: drawn in bands, they are the same as drawn at once": async () => {
    const whole = await drawn(mixedTexts);
    const rows = 100;
    let count = 0;
    for (let top = 0; top < CANVAS.height; top += rows)
      count += different(await drawn(mixedTexts, 1, { top, rows }), whole.slice(top * CANVAS.width * 4, (top + rows) * CANVAS.width * 4), 40);
    // Chromium smooths the edge of a turned box a little differently when only a part of it is on the canvas.
    expect(count === 0, `${count} pixels differ`);
  },
  "texts: at every scale the same letters are in the same place": async () => {
    // Each is shrunk to the size of the smaller one. Their edges are smoothed differently: a few hundred pixels. Letters moved by a tenth of a pixel give thousands.
    for (const [small, large] of [[0.4, 1], [1, 2], [1, 3]] as const) {
      const [smaller, larger] = [await drawn(mixedTexts, small), await drawn(mixedTexts, large)];
      const width = CANVAS.width * large;
      const source = new OffscreenCanvas(width, CANVAS.height * large);
      source.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(larger), width), 0, 0);
      const context = new OffscreenCanvas(CANVAS.width * small, CANVAS.height * small).getContext("2d", { willReadFrequently: true })!;
      context.imageSmoothingQuality = "high";
      const picture = source.transferToImageBitmap();
      drawShrunk(picture, large / small, (from) => context.drawImage(from, 0, 0, context.canvas.width, context.canvas.height));
      picture.close();
      const count = different(context.getImageData(0, 0, context.canvas.width, context.canvas.height).data, smaller, 90);
      expect(count < (isChromium ? 1000 : 3000), `at ${small} and ${large}, ${count} pixels differ`);
    }
  },
  "texts: the largest shadow in the largest picture looks as on screen": async () => {
    const canvas = { width: 4961, height: 3508 }; // A3. A large print has twice as many pixels.
    for (const size of [0.08, 0.5]) {
      const text = { ...plain, words: "Me", size, width: 1, font: "oswald", angle: 5, backing: backings[1]! } as const;
      await loadTextFonts([text]);
      const [onScreen, inFile] = [800 / canvas.width, 2];
      const [width, rows] = [canvas.width * inFile, 1500];
      const middle = (canvas.height * inFile) / 2;
      const screen = new OffscreenCanvas(800, Math.round((rows * onScreen) / inFile)).getContext("2d", { willReadFrequently: true })!;
      drawTexts(screen, [text], canvas, { scale: onScreen, offsetX: 0, offsetY: ((rows / 2 - middle) * onScreen) / inFile });
      const file = new OffscreenCanvas(width, rows).getContext("2d", { willReadFrequently: true })!;
      drawTexts(file, [text], canvas, { scale: inFile, offsetX: 0, offsetY: rows / 2 - middle });
      const shrunk = new OffscreenCanvas(screen.canvas.width, screen.canvas.height).getContext("2d", { willReadFrequently: true })!;
      shrunk.imageSmoothingQuality = "high";
      shrunk.drawImage(file.canvas, 0, 0, screen.canvas.width, screen.canvas.height);
      const [a, b] = [screen, shrunk].map((context) => context.getImageData(0, 0, screen.canvas.width, screen.canvas.height).data) as [Uint8ClampedArray, Uint8ClampedArray];
      expect(a.some((value, i) => i % 4 === 3 && value > 30 && value < 60), "there is no soft shadow");
      const count = different(a, b, 40);
      expect(count < a.length / 4 / (isChromium ? 200 : 60), `at size ${size}, ${count} of ${a.length / 4} pixels differ`);
    }
  },
  "texts: a shadow fades out instead of ending at an edge": async () => {
    // The second one is so long that its shadow is kept coarser.
    for (const [words, size] of [["Me", 0.2], ["Me and you ".repeat(40), 0.03]] as const) {
      const text = { ...plain, words, size, width: 0.8 };
      const [shadow, letters] = [inkOf(await drawn([{ ...text, backing: { kind: "shadow", color: [0, 0, 0, 1] } }])), inkOf(await drawn([text]))];
      const reach = (letters.left - shadow.left) / (size * CANVAS.width);
      expect(reach > (isChromium ? 0.32 : 0.3) && reach < 0.5, `at size ${size} it reaches ${reach} times the text's size`);
      const shadowPixels = await drawn([{ ...text, backing: { kind: "shadow", color: [0, 0, 0, 1] } }]);
      const darkest = Array.from({ length: CANVAS.width }, (_, x) => Math.max(...Array.from({ length: CANVAS.height }, (_, y) => shadowPixels[(y * CANVAS.width + x) * 4 + 3]!)));
      const outermost = darkest.find((opacity) => opacity > 0)!;
      expect(outermost <= 4, `at size ${size} it ends at an edge, ${outermost} of 255 dark`);
    }
  },
  "texts: another shadow color or alignment, or the turn, gets a shadow of its own": async () => {
    const text = { ...plain, id: "changed", words: "One long line and then some", width: 0.5, backing: backings[1]! } as const;
    const never = (text: CollageText) => ({ ...text, words: `${text.words} ` }); // The space can't be seen, but nothing is kept for these words.
    await drawn([text]);
    for (const change of [{ align: "left" }, { align: "right" }, { backing: { kind: "shadow", color: [1, 0, 0, 1] } }] as const) {
      const changed = { ...text, ...change };
      expect(different(await drawn([changed]), await drawn([never(changed)]), 8) === 0, `the old shadow stays after ${JSON.stringify(change)}`);
    }
    // Upside down, "OXO" looks the same, so its shadow has to as well.
    const [upright, turned] = [inkOf(await drawn([{ ...text, words: "OXO" }])), inkOf(await drawn([{ ...text, words: "OXO", angle: 180 }]))];
    const [letters, turnedLetters] = [inkOf(await drawn([{ ...plain, words: "OXO" }])), inkOf(await drawn([{ ...plain, words: "OXO", angle: 180 }]))];
    const fall = (shadow: typeof upright, letters: typeof upright) => shadow.top + shadow.bottom - letters.top - letters.bottom;
    expect(fall(upright, letters) > 0 && Math.abs(fall(upright, letters) - fall(turned, turnedLetters)) <= (isChromium ? 2 : 3), `it falls ${fall(upright, letters)}, turned ${fall(turned, turnedLetters)}`);
  },
  "texts: Hebrew and Arabic are written from right to left": async () => {
    // The mark after the last word is on the left, so the letters stay where they are without one.
    for (const words of ["שלום", "مرحبا"]) {
      const text = { ...plain, words: `${words}!`, align: "right" } as const;
      const [withMark, alone] = [await drawn([text]), await drawn([{ ...text, words }])];
      const { left } = inkOf(alone);
      expect(inkOf(withMark).left < left - 5, "there is no mark on the left");
      const ofLetters = (pixels: Uint8ClampedArray) => pixels.filter((_, i) => Math.floor(i / 4) % CANVAS.width >= left);
      const count = different(ofLetters(withMark), ofLetters(alone), 128);
      expect(count < 50, `${count} pixels of the letters moved`);
    }
  },
  "texts: letters, outlines and boxes stay inside the frame": async () => {
    for (const font of textFonts)
      for (const backing of backings.filter(({ kind }) => kind !== "shadow"))
        for (const align of ["left", "center", "right"] as const) {
          const text = { ...plain, font, backing, align };
          const { left, top, right, bottom } = inkOf(await drawn([text]));
          const frame = textFrame(text, CANVAS);
          const over = Math.max(frame.x - frame.width / 2 - left, right - frame.x - frame.width / 2, frame.y - frame.height / 2 - top, bottom - frame.y - frame.height / 2);
          expect(over <= 1, `${font} with ${backing.kind} at the ${align} reaches ${over} pixels out`);
          if (backing.kind === "box") expect(bottom - top >= frame.height - 2, `the box is ${bottom - top} of ${frame.height} high`);
          if (align === "left") expect(left - (frame.x - frame.width / 2) < 50, `it starts ${left} from the left`);
          if (align === "right") expect(frame.x + frame.width / 2 - right < 50, `it ends at ${right}`);
        }
  },
  "texts: one counts as cut off when something of its letters is": async () => {
    const [size, early] = [0.06, new Map<string, number>()];
    for (const font of textFonts)
      for (const angle of [0, 10, 30, 45, 90, -160])
        for (const [backing, words] of [[0, "Wave ẤQ"], [2, "Wave"], [3, "Seaside"], [3, "Way\n\nat the sea\nfly"]] as const) {
          const text = { ...plain, font, angle, words, size, width: 0.5, backing: backings[backing]!, align: "left" } as const;
          // A box without a letter in it can be cut off.
          const ink = inkOf(await drawn([backing === 3 ? { ...text, backing: backings[0]! } : text]));
          const sides = [["x", ink.left, -1], ["x", ink.right - CANVAS.width, 1], ["y", ink.top, -1], ["y", ink.bottom - CANVAS.height, 1]] as const;
          for (const [axis, from, side] of sides) {
            const isCutWith = (over: number) => {
              const by = -from + side * over;
              const moved = { ...text, [axis]: text[axis] + by / (axis === "x" ? CANVAS.width : CANVAS.height) };
              return wordFrames(moved, CANVAS).some((word) => isWordCutOff(moved, word, CANVAS));
            };
            const what = `${font}, ${JSON.stringify(words)}, turned by ${angle}, ${axis} ${side}`;
            const cut = isChromium ? 3 : 5;
            expect(isCutWith(cut), `cut by ${cut} pixels, but not said: ${what}`);
            let free = 0;
            while (isCutWith(-free)) free++;
            early.set(what, free / (size * CANVAS.width));
          }
        }
    for (const [what, free] of early) expect(free < 0.06, `said ${free} of the text's size too early: ${what}`);
  },
  "texts: a title is whole, between the canvas's edge and the photos": async () => {
    const margin = 40;
    for (const font of textFonts)
      for (const words of ["ĂẤ Việt Nam", "ÅÉÎÖ gypsy", "Two\nlines, Ấ"])
        for (const size of [0.05, 0.14])
          for (const titleAt of ["top", "bottom"] as const) {
            await loadTextFonts([{ font, words }]);
            const { text, room } = placeTitle({ ...plain, font, words, size, titleAt }, CANVAS, margin);
            const { top, bottom } = inkOf(await drawn([text]));
            const strip = margin + room.height;
            const [from, to] = titleAt === "top" ? [0, strip] : [CANVAS.height - strip, CANVAS.height];
            expect(top > from && bottom < to, `${font}, ${JSON.stringify(words)} at the ${titleAt} is from ${top} to ${bottom}, and its strip from ${from} to ${to}`);
          }
  },
  "texts: a title that was whole keeps the height it had in kept collages": async () => {
    const canvas = { width: 2400, height: 2400 }; // What the photos left free in 66e8225, with 7 photos.
    for (const [font, words, height, backing, size = 0.07, margin = 46.08] of [
      ["montserrat", "Lake days", 275.5, 0], ["montserrat", "Lake days", 275.5, 2], ["pacifico", "Summer 2026", 322.6, 0], ["caveat", "Été à Évian", 285.6, 0],
      ["caveat", "Party 🎉", 285.6, 0], ["cormorant-garamond", "Lake days", 289, 2],
      ["caveat", "Party 🎉", 349, 2, 0.09, 52.8], ["caveat", "Party 🎉", 489.1, 2, 0.13, 52.8],
      ["caveat", "Party 🎉", 594.24, 2, 0.16, 52.8], ["caveat", "Party 🎉", 664.32, 0, 0.18, 52.8], // The first just fits, and only the empty edge of the second emoji reaches out.
    ] as const) {
      await loadTextFonts([{ font, words }]);
      const title: CollageText = { ...plain, font, words, size, titleAt: "top", backing: backings[backing]! };
      const strip = placeTitle(title, canvas, margin).room.height;
      expect(Math.abs(strip - height) < 0.1, `the strip of ${words} in ${font} is ${strip} high, not ${height}`);
    }
    // For other fonts and words: the lines, and what was free beside them.
    for (const font of textFonts)
      for (const words of ["Été à Évian", "Party 🎉", "gypsy Ж", "ĂẤ Việt Nam", "שלום"])
        for (const [backing, size] of [[0, 0.07], [2, 0.07], [0, 0.13], [2, 0.13]] as const) {
          const title: CollageText = { ...plain, font, words, size, titleAt: "top", backing: backings[backing]! };
          await loadTextFonts([title]);
          const { text, room } = placeTitle(title, CANVAS, 40);
          const before = textFrame(text, CANVAS).height + 2 * 26;
          if (Math.abs(room.height + 40 - before) < 0.01) continue;
          const { top, bottom } = inkOf(await drawn([{ ...text, y: 0.5 }]));
          const reach = Math.max(CANVAS.height / 2 - top, bottom - CANVAS.height / 2);
          expect(reach * 2 > before - 2, `the strip of ${words} in ${font} got higher, but its letters take only ${reach * 2} of ${before}`);
        }
  },
  "texts: no turned photo touches a letter of a new title": async () => {
    const piles = collagePresets.filter(({ layout }) => layout.kind === "scatter");
    expect(piles.length > 1, "there are presets with turned photos");
    let touchedBefore = 0;
    for (const font of textFonts)
      for (const words of ["Jgpy", "Jgpy\nJgpy"])
        for (const size of ["Story 9:16", "Square", "Photo 3:2", "50 × 70 cm"])
          for (const titleAt of ["top", "bottom"] as const)
            for (const preset of piles)
              for (const count of [2, 6, 12]) {
                const photos = Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: i % 2 ? 900 : 1200, height: i % 2 ? 1200 : 900 }));
                const look = lookOf(preset, { ids: photos.map(({ id }) => id), colors: [] });
                const title: CollageText = { ...plain, font, words, size: 0.07, titleAt, backing: backings[count === 6 ? 2 : 0]! };
                await loadTextFonts([title]);
                const touchedWith = (title: CollageText) => touchedLetters({ ...startingChoices, ...look, size, photoIds: photos.map(({ id }) => id), texts: [title] }, photos);
                const touched = touchedWith({ ...title, clearOfApps: true });
                expect(touched === 0, `${touched} pixels of ${JSON.stringify(words)} in ${font} are on photos: ${preset.name}, ${count} photos, ${size}, ${titleAt}`);
                if (count === 6 && words === "Jgpy") touchedBefore += touchedWith(title);
              }
    expect(touchedBefore > 0, "titles without the mark can be touched, so this check sees it");
  },
  "texts: emoji are words of their own": async () => {
    for (const [words, parts] of [["Mira🎂🎈 & 1️⃣ 2026", "Mira,e,&,e,2026"], ["👨‍👩‍👧‍👦 👍🏽🇫🇷", "e,e"], ["12 #1", "12,#1"], ["❤️ ❤", "e,❤"], ["☝🏽🧑‍🚀 ★ ©", "e,★,©"]] as const) {
      const found = wordFrames({ ...plain, words, width: 1, size: 0.03 }, CANVAS);
      const kinds = parts.split(",").map((part) => part === "e");
      expect(`${found.map(({ hasEmoji }) => hasEmoji)}` === `${kinds}`, `${words} has ${found.map(({ hasEmoji }) => hasEmoji)}`);
    }
  },
  "texts: nothing is drawn off the canvas, or for a text without words": async () => {
    const context = new OffscreenCanvas(1600, 1000).getContext("2d")!;
    drawTexts(context, [{ ...plain, x: 1, y: 1, size: 0.3, backing: backings[3]! }, { ...plain, words: " \n ", backing: backings[3]! }], CANVAS, { scale: 1, offsetX: 100, offsetY: 100 });
    const { data } = context.getImageData(0, 0, 1600, 1000);
    const outside = data.findIndex((value, i) => i % 4 === 3 && value > 0 && ((i >> 2) % 1600 >= 1300 || (i >> 2) % 1600 < 100 || i / 6400 < 100 || i / 6400 >= 901));
    expect(outside < 0, `pixel ${outside >> 2} is drawn`);
    expect(data[(850 * 1600 + 1250) * 4 + 3]! > 0, "the corner has no text");
    expect(data[(500 * 1600 + 700) * 4 + 3] === 0, "the text without words is drawn");
  },
};
