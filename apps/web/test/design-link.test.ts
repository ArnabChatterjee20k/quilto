import { describe, expect, test, vi } from "vitest";
import { collagePresets, drawingFrom, lookOf, stickerDrawings, surfaceColors, surfaceNames, textFonts } from "@quilto/engine";
import type { CollageSticker, CollageText } from "@quilto/engine";
import { collageFrom, startingChoices } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { createLayoutPlaces } from "../src/layout-places.ts";
import { withPageAdded } from "../src/page-changes.ts";
import { choicesOfPage } from "../src/pages.ts";
import { isDesignLink } from "../src/design-address.ts";
import { changesFromDesign, designLink, hasWords, LONGEST_LINK, lostOf, openDesignLink } from "../src/design-link.ts";
import type { Design } from "../src/design-link.ts";
import { startingFrame } from "../src/collage-frame.ts";
import { collageFrameKinds } from "../src/frame-kinds.ts";
import { startingLight } from "../src/light-and-shadow.ts";

const text = (id: string, more: Partial<CollageText> = {}): CollageText => ({ id, words: "Grandma’s garden", x: 0.25, y: 0.7, width: 0.4, size: 0.05, angle: 8, align: "left", font: "montserrat", color: [1, 1, 1, 1], backing: { kind: "none" }, ...more });
const sticker = (id: string, more: Partial<CollageSticker> = {}): CollageSticker => ({ id, drawing: "heart", x: 0.3, y: 0.4, size: 0.1, angle: 12, color: [1, 0, 0, 1], ...more });
const collage = (more: Partial<CollageChoices> = {}): CollageChoices => ({ ...startingChoices, photoIds: ["photo-3", "photo-4", "photo-5"], ...more });
const full = collage({
  size: "Story 9:16", layout: { kind: "shape", form: "letters", words: "MIA", example: "50" }, gap: 9, margin: 33, spacesFrom: null, corners: 12, cornersFrom: null,
  photoStyle: { frame: { kind: "paper", width: 14 } }, lightAndShadow: startingLight("palm"), adjustments: { ...startingChoices.adjustments, saturation: -40 },
  patternOnTop: { pattern: "stars", colors: "auto", size: 1, strength: 1, angle: 0 }, background: { kind: "solid", color: [0.25, 0.5, 0.75, 1], grain: 0 },
  texts: [text("text-1", { titleAt: "top", color: [1, 0, 0, 1] }), text("text-2")], stickers: [sticker("s1"), sticker("s2", { drawing: "bubble", words: { text: "Hi Ben", font: "oswald" } } as Partial<CollageSticker>)],
  captions: { "photo-3": { words: "Uncle Ben" } }, frameWords: { title: "Our week" }, crops: { "photo-3": { zoom: 2 } }, lockedPhotoIds: ["photo-5"],
});
const open = async (link: string): Promise<Design> => {
  const opened = await openDesignLink(link);
  if (opened.kind !== "design") throw new Error("damaged");
  return opened.design;
};
/** A link as somebody else could have written it. */
async function linkOf(value: unknown): Promise<string> {
  const packed = new Blob([typeof value === "string" ? value : JSON.stringify(value)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return `#design=${Buffer.from(await new Response(packed).arrayBuffer()).toString("base64url")}`;
}
const textIn = async (link: string) => new Response(new Blob([Buffer.from(link.slice("#design=".length), "base64url")]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();

describe("a link to a design", () => {
  test("brings the whole design to another collage, whose photos, words and stickers stay", async () => {
    const design = await open(await designLink(full, true));
    expect([design.lost, design.isFromNewer]).toEqual([[], false]);
    const other = collage({ photoIds: ["photo-90", "photo-91"], texts: [text("own", { words: "Hello" })], stickers: [sticker("mine")], isFreeform: true, captions: { "photo-90": { words: "Sea" } } });
    const next = { ...other, ...changesFromDesign(design, other, 2) };
    expect(next).toMatchObject({
      size: "Story 9:16", gap: 9, margin: 33, corners: 12, photoStyle: full.photoStyle, lightAndShadow: full.lightAndShadow, adjustments: full.adjustments, patternOnTop: full.patternOnTop, background: full.background,
      frameWords: { title: "Our week" }, isFreeform: false, presetId: null, photoIds: other.photoIds, captions: other.captions, layout: { kind: "shape", form: "letters", words: "MIA", example: "50" },
    });
    expect(next.texts.map(({ words }) => words)).toEqual(["Hello", "Grandma’s garden", "Grandma’s garden"]);
    expect(next.texts.slice(1)).toMatchObject(full.texts.map(({ id: _, ...rest }) => rest));
    expect(next.stickers.map(({ drawing, words }) => [drawing, words?.text])).toEqual([["heart", undefined], ["heart", undefined], ["bubble", "Hi Ben"]]);
    const ids = [...next.texts, ...next.stickers].map(({ id }) => id);
    expect(new Set([...ids, "text-1", "text-2", "s1", "s2"]).size).toBe(ids.length + 4); // Used twice, each has its own.
  });

  test("has nobody's words in it without the tick, and never names, photos or places", async () => {
    const drawn = drawingFrom({ columns: 40, lines: 30, distances: Float32Array.from({ length: 1200 }, (_, i) => Math.hypot((i % 40) - 20, Math.floor(i / 40) - 15) - 12) });
    const personal = { ...full, layout: { ...full.layout, drawn } as CollageChoices["layout"], background: { kind: "photo", photoId: "photo-4", blur: 0.5, color: [0.5, 0.5, 0.5, 1], grain: 0 } as const, matching: { strength: 50, photoId: "photo-5" } };
    const without = await textIn(await designLink(personal, false));
    for (const word of ["Grandma", "MIA", "Ben", "Our week", "photo-3", "photo-4", "photo-5", "drawn"]) expect(without, word).not.toContain(word);
    const withWords = await textIn(await designLink(personal, true));
    for (const word of ["Grandma", "MIA", "Hi Ben", "Our week"]) expect(withWords, word).toContain(word);
    for (const word of ["Uncle Ben", "photo-3", "photo-4", "photo-5", "drawn"]) expect(withWords, word).not.toContain(word);
    const { texts, stickers } = await open(await designLink(personal, false));
    expect([texts, stickers.length]).toEqual([[], 2]);
    expect([hasWords(full), hasWords(collage())]).toEqual([true, false]);
  });

  test("changes the open page of several, and the others only in what all pages share", async () => {
    const first = collage({ photoIds: ["photo-1", "photo-2"], texts: [text("own", { words: "Hello" })] });
    const other = { ...withPageAdded(first), photoIds: ["photo-8", "photo-9"] };
    const next = { ...other, ...changesFromDesign(await open(await designLink(full, true)), other, 2) };
    expect(next.photoIds).toEqual(["photo-8", "photo-9"]);
    expect(next.layout.kind).toBe("shape");
    const before = choicesOfPage(next, 0);
    expect(before).toMatchObject({ photoIds: first.photoIds, layout: first.layout, texts: first.texts, stickers: [], background: full.background, size: full.size });
  });

  test("holds every surface, sticker, font and frame", async () => {
    const other = collage();
    const after = async (more: Partial<CollageChoices>) => {
      const design = await open(await designLink(collage(more), true));
      expect(design.lost, JSON.stringify(more).slice(0, 200)).toEqual([]);
      return changesFromDesign(design, other, 3);
    };
    for (const surface of surfaceNames) expect(await after({ background: { kind: "surface", surface, centimeter: 50, angle: 0, color: surfaceColors[surface], grain: 0 } })).toMatchObject({ background: { kind: "surface", surface } });
    const drawings = Object.keys(stickerDrawings) as CollageSticker["drawing"][];
    for (let i = 0; i < drawings.length; i += 50) {
      const some = drawings.slice(i, i + 50);
      expect((await after({ stickers: some.map((drawing, k) => sticker(`s${k}`, { drawing })) })).stickers!.map(({ drawing }) => drawing)).toEqual(some);
    }
    for (const layout of [{ kind: "scatter", prints: true }, { kind: "shape", form: "heart", isNeat: true }, { kind: "justified", rows: 3 }, { kind: "grid", columns: 3, strips: "rows" }] as unknown as CollageChoices["layout"][]) expect(await after({ layout }), JSON.stringify(layout)).toMatchObject({ layout: { kind: layout.kind, ...("prints" in layout && { prints: true }), ...("form" in layout && { form: "heart", isNeat: true }) } });
    expect((await after({ texts: textFonts.map((font, i) => text(`t${i}`, { font })) })).texts!.map(({ font }) => font)).toEqual(textFonts);
    for (const kind of Object.keys(collageFrameKinds) as (keyof typeof collageFrameKinds)[]) expect(await after({ collageFrame: startingFrame(kind, startingChoices.background) }), kind).toMatchObject({ collageFrame: { kind } });
  });

  test("brings the small things of a preset only with what they lie on, and takes away those of the one before", async () => {
    const thing = sticker("thing", { drawing: "pencil", fromPreset: true, findsPlace: true }), own = sticker("own");
    const design = await open(await designLink(collage({ background: { kind: "surface", surface: "oak", centimeter: 50, angle: 0, color: [0.5, 0.4, 0.3, 1], grain: 0 }, stickers: [thing, sticker("star", { drawing: "star" })] }), false));
    const drawingsIn = (more: Partial<CollageChoices>) => {
      const current = collage({ stickers: [own, sticker("former", { drawing: "paper-clip", fromPreset: true })], ...more });
      return changesFromDesign(design, current, 3).stickers!.map(({ drawing }) => drawing);
    };
    expect(drawingsIn({})).toEqual(["heart", "pencil", "star"]);
    expect(drawingsIn({ keepBackground: true })).toEqual(["heart", "star"]);
    expect(drawingsIn({ keepLayout: true, keepBackground: true })).toEqual(["heart", "paper-clip", "star"]);
  });

  test("opened again changes nothing, and another design takes the place of the first, but not of what the person has or wrote", async () => {
    const design = await open(await designLink(full, true)), current = collage({ texts: [text("own", { words: "Hello" })], stickers: [sticker("mine")] });
    const withDesign = (from: CollageChoices, which: Design) => ({ ...from, ...changesFromDesign(which, from, 3) });
    const once = withDesign(current, design), twice = withDesign(once, design);
    const without = ({ texts, stickers, ...rest }: CollageChoices) => ({ ...rest, texts: texts.map(({ id: _, ...one }) => one), stickers: stickers.map(({ id: _, ...one }) => one) });
    expect(without(twice)).toEqual(without(once));
    expect([once.texts.length, once.stickers.length]).toEqual([3, 3]);
    const other = await open(await designLink(collage({ texts: [text("x", { words: "Ben is 5" })] }), true));
    const edited = { ...once, texts: once.texts.map((one, i) => (i === 1 ? { ...one, words: "Grandpa’s garden" } : one)) };
    expect(withDesign(edited, other).texts.map(({ words }) => words)).toEqual(["Hello", "Grandpa’s garden", "Ben is 5"]);
    expect(withDesign(edited, other).stickers.map(({ id }) => id)).toEqual(["mine"]);
  });

  test("has the word that the photos form also in Hindi or Bengali, drawn where it is opened", async () => {
    const drawn = drawingFrom({ columns: 40, lines: 30, distances: Float32Array.from({ length: 1200 }, (_, i) => Math.hypot((i % 40) - 20, Math.floor(i / 40) - 15) - 12) });
    const link = await designLink(collage({ layout: { kind: "shape", form: "letters", words: "मीरा", drawn } }), true), asked: string[] = [];
    const opened = await openDesignLink(link, async (words) => (asked.push(words), drawn));
    if (opened.kind !== "design") throw new Error("damaged");
    expect([asked, opened.design.lost]).toEqual([["मीरा"], []]);
    expect(changesFromDesign(opened.design, collage(), 3).layout).toMatchObject({ form: "letters", words: "मीरा", drawn });
    for (const drawWord of [async () => undefined, () => Promise.reject(new Error("No font"))]) {
      const without = await openDesignLink(link, drawWord);
      expect(without.kind === "design" && [without.design.lost, without.design.look.choices.layout]).toEqual([["word"], { kind: "shape", form: "letters" }]);
    }
  });

  test("leaves out for which space the rows of a shape were found, so that older versions can open it and the photos suit the new collage", async () => {
    const link = await designLink(collage({ layout: { kind: "shape", form: "heart", rowsFor: { x: 0, y: 0, width: 900, height: 700 } } }), false);
    expect(link).toBe(await designLink(collage({ layout: { kind: "shape", form: "heart" } }), false));
  });

  test("leaves out the person's own picture behind the photos", async () => {
    const link = await designLink(collage({ background: { kind: "image", imageId: "image-7", fit: "cover", blur: 0, color: [1, 1, 1, 1], grain: 0 } }), true);
    expect(await textIn(link)).not.toContain("image");
  });

  test("of every preset is short, and gives back what was chosen", async () => {
    for (const preset of collagePresets) {
      const photos = { ids: ["photo-3", "photo-4", "photo-5"], colors: [] };
      const from = collage(lookOf(preset, photos)), link = await designLink(from, true), other = collage({ margin: 111, gap: 77, corners: 3 });
      expect(link.length, preset.id).toBeLessThan(700);
      const changes = changesFromDesign(await open(link), other, 3);
      const near = (value: unknown) => JSON.parse(JSON.stringify(value), (_, each: unknown) => (typeof each === "number" ? expect.closeTo(each, 3) : each));
      expect({ layout: changes.layout, margin: changes.margin, photoStyle: changes.photoStyle }, preset.id).toEqual(near({ layout: from.layout, margin: from.margin, photoStyle: from.photoStyle }));
    }
  });

  test("from today still opens the same later", async () => {
    // Made on 26 December 2026. What it leaves out must keep its meaning.
    const design = await open("#design=LcZJCgMhEAXQu_x1ETSQTR0gl2h6IbaxJQ6hypBBvHtoyOq9gVuT4jrYEvzekg8KHihOYqrgsyXow_mgV2kFXJ85E7Qnfw-i4GUgbWAoCJu4V6oRjD046SC8weZ0IXz-avqGo5bgaszHCb7lJuDFkiFDdp3rnD8");
    expect({ ...design.look.choices, size: design.size, stickers: design.stickers }).toMatchObject({
      layout: { kind: "justified", rows: "auto" }, margin: 21, corners: 0, photoStyle: {}, collageFrame: null, lightAndShadow: null, patternOnTop: null, background: { kind: "solid", color: [1, 1, 1, 1] }, size: "Photo 3:2",
      stickers: [{ drawing: "heart", x: 0.5, y: 0.5, size: 0.1, angle: 0, color: [1, 0, 0, 1] }],
    });
  });
});

describe("a link from a stranger", () => {
  test("that is cut off, changed or something else is damaged, and never throws", async () => {
    const link = await designLink(full, true);
    const broken = [link.slice(0, -9), link.slice(0, 30), `${link.slice(0, 40)}A${link.slice(41)}`, "#design=", "#design=%%%", "#design=<script>", "#design=AAAA", await linkOf("null"), await linkOf("7"), await linkOf("[]"), await linkOf("{}"), await linkOf({ choices: [] }), await linkOf({ choices: null }), await linkOf("{\"choices\":")];
    for (const each of broken) expect(await openDesignLink(each), each.slice(0, 40)).toEqual({ kind: "damaged" });
    expect([isDesignLink(link), isDesignLink("#other"), isDesignLink("")]).toEqual([true, false, false]);
  });

  test("that is too long, unpacks to a lot or goes very deep isn't read", async () => {
    const long = await linkOf({ format: 1, choices: { layout: { kind: "grid", columns: 3 }, extra: Array.from({ length: 1500 }, (_, i) => Math.imul(i + 1, 2654435761)) } });
    expect(long.length).toBeGreaterThan(LONGEST_LINK); // Nothing else is wrong with it.
    expect(await openDesignLink(long)).toEqual({ kind: "damaged" });
    const huge = await linkOf(`{"choices":{"size":"${"x".repeat(5_000_000)}"}}`);
    expect(huge.length).toBeLessThan(LONGEST_LINK); // Short enough, so only unpacking it tells.
    expect(await openDesignLink(huge)).toEqual({ kind: "damaged" });
    expect(await openDesignLink(await linkOf(`{"choices":{"size":${"[".repeat(50_000)}${"]".repeat(50_000)}}}`))).toEqual({ kind: "damaged" });
  });

  test("brings only what a design can have, and says what is lost", async () => {
    const design = await open(await linkOf({
      format: 1, withWords: true, words: "<img src=x onerror=alert(1)>".repeat(40), frameWords: { title: 5, other: "x", __proto__: "y" },
      choices: {
        layout: { kind: "shape", form: "letters" }, size: "https://example.com", background: { kind: "image", imageId: "image-1", blur: 0, color: [1, 1, 1, 1], grain: 0 },
        stickers: [sticker("a"), { ...sticker("b"), x: 1e9 }, { ...sticker("c"), drawing: "constructor" }, 7], texts: [text("t"), { ...text("u"), font: "url(evil)" }],
        photoIds: ["photo-1"], captions: { "photo-1": { words: "Mine" } }, lockedPhotoIds: ["photo-1"], keepLayout: true, crops: {}, presetId: "gallery",
      },
    }));
    const other = collage();
    const next = { ...other, ...changesFromDesign(design, other, 3) };
    expect(next).toMatchObject({ photoIds: other.photoIds, captions: {}, lockedPhotoIds: [], keepLayout: false, crops: {}, size: startingChoices.size, frameWords: {} });
    expect(next.background.kind).not.toBe("image");
    expect(JSON.stringify(next)).not.toMatch(/onerror|example\.com|evil|constructor/);
    expect(design.lost).toContain("some stickers");
    expect(lostOf(design).length).toBeLessThanOrEqual(5);
  });

  test("has no number that breaks the collage, and markup in a text is only letters", async () => {
    const markup = "<img src=x onerror=alert(1)>";
    const design = await open(await linkOf(`{"format":1,"withWords":true,"choices":{"margin":1e300,"gap":-1e300,"corners":1e999,"layout":{"kind":"grid","columns":1e12},"texts":${JSON.stringify([text("t", { words: markup })])}}}`));
    const next = { ...collage(), ...changesFromDesign(design, collage(), 3) };
    expect([next.margin, next.gap, next.corners, next.layout]).toEqual([startingChoices.margin, startingChoices.gap, startingChoices.corners, startingChoices.layout]);
    expect(next.texts[0]?.words).toBe(markup);
  });

  test("can't bring more texts and stickers than a collage can have", async () => {
    const many = collage({ texts: Array.from({ length: 40 }, (_, i) => text(`t${i}`)), stickers: Array.from({ length: 80 }, (_, i) => sticker(`s${i}`)) });
    const next = { ...many, ...changesFromDesign(await open(await designLink(many, true)), many, 3) };
    expect([next.texts.length, next.stickers.length]).toEqual([50, 100]);
    expect(next.texts.slice(0, 40).map(({ id }) => id)).toEqual(many.texts.map(({ id }) => id));
  });

  test("with random damage is refused, or gives a collage that can be drawn", { timeout: 60_000 }, async () => {
    vi.stubGlobal("OffscreenCanvas", class { getContext() { return { font: "", letterSpacing: "", measureText: (words: string) => ({ width: words.length * 50, fontBoundingBoxAscent: 80, fontBoundingBoxDescent: 20, actualBoundingBoxAscent: 70, actualBoundingBoxDescent: 0 }) }; } });
    let seed = 1443;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const oneOf = <T,>(some: readonly T[]) => some[Math.floor(random() * some.length)]!;
    const LETTERS = "ABCXYZabcxyz0189-_%<\u{1F600} ";
    const VALUES = [null, true, -1, 0, 1e308, -1e308, 1e-320, 65535.5, "", "constructor", "__proto__", "<b>", "x".repeat(5000), [], {}, [[]], [NaN], { kind: "shape" }, { kind: "grid", columns: 1e9 }];
    const damageValue = (value: unknown): unknown => {
      if (random() < 0.06) return oneOf(VALUES);
      if (Array.isArray(value)) return value.map(damageValue);
      return typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value).map(([key, each]) => [random() < 0.03 ? "kind" : key, damageValue(each)])) : value;
    };
    const designs = [full, ...["paper-number", "afterglow", "living-room", "gallery", "wooden-desk"].flatMap((id) => collagePresets.filter((preset) => preset.id === id)).map((preset) => collage(lookOf(preset, { ids: full.photoIds, colors: [] })))];
    const photos = Array.from({ length: 12 }, (_, i) => ({ id: `photo-${i + 3}`, width: i % 3 ? 400 : 300, height: 300 }));
    const kinds = { design: 0, damaged: 0 };
    for (let i = 0; i < 1200; i++) {
      const link = await designLink(oneOf(designs), true);
      const at = "#design=".length + Math.floor(random() * (link.length - 8));
      const damaged = i % 3 === 0 ? link.slice(0, at) + oneOf([...LETTERS]) + link.slice(at + Math.floor(random() * 3)) : await linkOf(damageValue(JSON.parse(await textIn(link))) ?? null);
      const opened = await openDesignLink(damaged);
      kinds[opened.kind]++;
      if (opened.kind === "damaged") continue;
      const own = collage({ photoIds: photos.map(({ id }) => id) }), next = { ...own, ...changesFromDesign(opened.design, own, photos.length) };
      const { canvas } = collageFrom(next, photos.length), { placements } = createLayoutPlaces().place(photos, next);
      expect([canvas.width, canvas.height, ...placements].every((each) => Number.isFinite(each) && Math.abs(each) < 1e5), damaged).toBe(true);
      expect([next.photoIds, next.texts.length <= 50, next.stickers.length <= 100], damaged).toEqual([own.photoIds, true, true]);
    }
    expect(Math.min(kinds.design, kinds.damaged)).toBeGreaterThan(100); // Both happen.
    vi.unstubAllGlobals();
  });

  test("brings the anime styles in their order, only those that there are, and says when some are missing", async () => {
    const link = await designLink(collage({ animeStyles: ["soft", "big-eyes"] }), false);
    expect(await textIn(link)).not.toContain("photo-");
    expect(await open(link)).toMatchObject({ animeStyles: ["soft", "big-eyes"], lost: [] });
    expect(await textIn(await designLink(collage(), false))).not.toContain("anime");
    expect((await open(await designLink(collage(), false))).animeStyles).toEqual([]);
    for (const [animeStyles, usable] of [[["sepia", "manga"], ["manga"]], [["__proto__", "constructor", 3, null, ["soft"]], []], [Array(5000).fill("soft"), Array(6).fill("soft")]] as const)
      expect(await open(await linkOf({ format: 1, choices: {}, animeStyles }))).toMatchObject({ animeStyles: usable, lost: ["some anime styles"] });
    for (const animeStyles of ["soft", 7, null, { length: 3 }]) expect(await open(await linkOf({ format: 1, choices: {}, animeStyles }))).toMatchObject({ animeStyles: [], lost: [] });
  });

  test("of a newer Quilto says so", async () => {
    expect(await open(await linkOf({ format: 99, choices: { layout: { kind: "grid", columns: 3 }, sparkle: true } }))).toMatchObject({ isFromNewer: true, lost: ["something newer"], look: { choices: { layout: { kind: "grid", columns: 3 } } } });
  });
});
