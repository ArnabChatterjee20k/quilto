import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { collagePresets, isSame, lookOf, textLimits } from "@quilto/engine";
import type { Background, CanvasSize, CollageText, PatternBackground } from "@quilto/engine";
import { colorOf, colorsOf, contrast, INK, patternChoices, READABLE_CONTRAST, solid, WHITE } from "../src/background-choices.ts";
import { canvasSizes, startingChoices } from "../src/collage-choices.ts";
import { arePlacedAlike } from "../src/everybody.ts";
import { SHADOW_OPACITY, textFrame, wordFrames } from "../src/text-drawing.ts";
import { lookNameOf, textLooks } from "../src/text-looks.ts";
import { asTitle, clearLook, coloredText, coveredByApps, forgetEarlyRooms, isTooSmallToRead, noteOpenedTitles, placeTitles, withEarlyRooms, withoutStrip, withTitlesFollowing } from "../src/title-strip.ts";

// Every letter is half as wide as high.
let ascent = 70;
/** What is drawn fills all of a canvas. */
const drawing = Object.fromEntries(["save", "restore", "setTransform", "clearRect", "translate", "rotate", "scale", "fillText"].map((name) => [name, () => {}]));
const letters = {
  ...drawing, canvas: { width: 512, height: 512 }, getImageData: () => ({ data: new Uint8ClampedArray(512 * 512 * 4).fill(255) }),
  measureText: (words: string) => ({ width: words.length * 50, actualBoundingBoxLeft: 0, actualBoundingBoxRight: words.length * 50, actualBoundingBoxAscent: ascent, actualBoundingBoxDescent: 20 }),
};
beforeAll(() => void vi.stubGlobal("OffscreenCanvas", class { getContext() { return letters; } }));
afterAll(() => void vi.unstubAllGlobals());

const story = canvasSizes["Story 9:16"]!;
const older: CollageText = {
  id: "title", words: "Mira & Jonas", x: 0.5, y: 0.5, width: 0.5, size: 0.07, angle: 0, font: "montserrat", color: [0, 0, 0, 1], align: "center",
  backing: { kind: "none" }, titleAt: "top",
};
const title: CollageText = { ...older, clearOfApps: true };
const details: CollageText = { ...title, id: "details", words: "Saturday 14 March, 7 pm\nGarden house\nBring an umbrella", size: 0.045, titleAt: "bottom" };

/** One text alone in its strip. */
function placeTitle(one: CollageText, canvas: CanvasSize, margin: number) {
  const { texts, room } = placeTitles([one], canvas, margin);
  return { text: texts[0]!, room };
}

const edgesOf = (text: CollageText, canvas: CanvasSize) => {
  const { y, height } = textFrame(text, canvas);
  return { top: y - height / 2, bottom: y + height / 2 };
};

it("puts a new title in a story below what apps cover, and above it at the bottom", () => {
  for (const canvas of [story, { width: 2160, height: 3840 }, { width: 1081, height: 1920 }])
    for (const margin of [0, 60, 151].map((margin) => (margin * canvas.width) / 1080))
      for (const words of ["Mia", "Mira & Jonas", "All of us by the sea\n".repeat(9)]) {
        const covered = (canvas.height * 250) / 1920;
        expect(coveredByApps(canvas)).toBeCloseTo(covered);
        for (const titleAt of ["top", "bottom"] as const) {
          const { text, room } = placeTitle({ ...title, words, titleAt }, canvas, margin);
          const { y, height } = textFrame(text, canvas);
          const [near, far] = titleAt === "top" ? [y - height / 2, y + height / 2] : [canvas.height - y - height / 2, canvas.height - y + height / 2];
          expect(near).toBeGreaterThanOrEqual(covered - 0.01);
          expect(room.side).toBe(titleAt);
          expect(room.height + margin).toBeGreaterThan(far); // No photo is under it.
          expect(room.height).toBeLessThanOrEqual((canvas.height - margin * 2) * 0.4 + 0.01);
        }
      }
});

it("leaves the titles of kept collages and of other shapes where they are", () => {
  const { text } = placeTitle(older, story, 60);
  expect(textFrame(text, story).y - textFrame(text, story).height / 2).toBeCloseTo(39);
  for (const [name, canvas] of Object.entries(canvasSizes)) {
    if (name === "Story 9:16") continue;
    expect(coveredByApps(canvas), name).toBe(0);
    const [before, now] = [older, title].map((one) => placeTitle(one, canvas, 60)) as [ReturnType<typeof placeTitle>, ReturnType<typeof placeTitle>];
    expect(now.text.y).toBe(before.text.y);
    expect(now.room).toEqual({ ...before.room, keepsCornersOut: true });
  }
});

it("keeps letters that are higher than their line below what apps cover, and off the photos", () => {
  ascent = 200;
  try {
    for (const titleAt of ["top", "bottom"] as const) {
      const { text, room } = placeTitle({ ...title, words: "\u1ea4", titleAt }, story, 0);
      const [word] = wordFrames(text, story);
      const [top, bottom] = [word!.y - word!.height / 2, word!.y + word!.height / 2];
      if (titleAt === "top") expect(top).toBeGreaterThanOrEqual(249.99);
      else expect(bottom).toBeLessThanOrEqual(1670.01);
      expect(titleAt === "top" ? room.height - bottom : top - (story.height - room.height)).toBeGreaterThan(0);
    }
  } finally {
    ascent = 70;
  }
});

it("counts as new when a text becomes the title, until it is a text again", () => {
  expect(asTitle(older, "bottom", solid("#ffffff"))).toEqual({ titleAt: "bottom", clearOfApps: true });
  expect(withoutStrip(title)).not.toHaveProperty("clearOfApps");
});

/** What a title looks like on a background, by its name or as it is. */
function lookOn(on: string | Background, text: CollageText): string {
  const background = typeof on === "string" ? patternChoices.find(({ name }) => name === on)!.background : on;
  const { color, backing } = coloredText(text, background);
  return `${isSame(color, WHITE) ? "white" : isSame(color, INK) ? "ink" : "other"}, ${backing.kind}`;
}

it("is white with a shadow on dark patterns and those with large dots, and ink with nothing behind it on light ones", () => {
  const fresh: CollageText = { ...title, followsBackground: true, withShadow: true };
  for (const name of ["Party dots", "Snow", "Midnight dots", "Red hearts", "Night stars", "Gold confetti", "Airmail", "Wood", "Harlequin", "Blue linen"]) expect(lookOn(name, fresh), name).toBe("white, shadow");
  for (const name of ["Natural linen", "Little hearts", "Confetti", "Gingham", "Blue gingham", "Picnic", "Cloud dots", "Ruled paper", "Kraft paper", "Berry dots"]) expect(lookOn(name, fresh), name).toBe("ink, none");
  expect(lookOn(solid("#ffffff"), fresh)).toBe("ink, none");
  expect(lookOn(solid("#202020"), fresh)).toBe("white, none"); // Nothing to calm.
  expect(lookOn({ kind: "linear-gradient", angle: 0, grain: 0, stops: [{ position: 0, color: [0.1, 0.1, 0.1, 1] }, { position: 1, color: [0.4, 0.4, 0.4, 1] }] }, fresh)).toBe("white, none");
  expect(lookOn({ kind: "photo", photoId: "a", blur: 0, grain: 0, color: [0.2, 0.2, 0.2, 1] }, fresh)).toBe("white, shadow");
});

it("doesn't look at small dark shapes on a light pattern, but at large ones", () => {
  const dots = patternChoices.find(({ name }) => name === "Oat dots")!.background as PatternBackground;
  const fresh: CollageText = { ...title, followsBackground: true, withShadow: true };
  expect(lookOn({ ...dots, shapeColor: INK, size: 0.2 }, fresh)).toBe("ink, none");
  expect(lookOn({ ...dots, shapeColor: INK, size: 0.8 }, fresh)).toBe("white, shadow");
});

it("keeps the look that it had when it is older or in colors of the person's own", () => {
  expect(lookOn("Snow", { ...older, followsBackground: true })).toBe("ink, none");
  expect(lookOn("Party dots", { ...older, followsBackground: true })).toBe("ink, none");
  expect(lookOn("Snow", { ...title, color: [0.5, 0, 0, 1] })).toBe("other, none");
  expect(withoutStrip({ ...title, followsBackground: true, withShadow: true })).not.toHaveProperty("followsBackground");
});

describe("an older title, once there is another background", () => {
  const [white, green] = [solid("#ffffff"), solid("#123524")];
  const after = (text: CollageText, to: Background = green) => withTitlesFollowing({ texts: [text], background: to }, { texts: [text], background: white }).texts[0]!;
  const inkTitle: CollageText = { ...older, color: INK, backing: { kind: "none" } };

  it("follows it when its look is still Quilto's own", () => {
    expect(lookOn(green, after(inkTitle))).toBe("white, none");
    expect(lookOn("Snow", after({ ...inkTitle, followsBackground: true }))).toBe("white, shadow");
    const shadow: CollageText = { ...inkTitle, color: WHITE, backing: { kind: "shadow", color: [INK[0], INK[1], INK[2], SHADOW_OPACITY] } };
    expect(lookOn(solid("#fff5e0"), after(shadow, solid("#fff5e0")))).toBe("ink, none");
  });

  it("stays as it is when the person chose its colors, or when it is no title", () => {
    const { titleAt: _, ...onPhotos } = inkTitle;
    const box = { kind: "box", color: [1, 1, 0, 1] } as const;
    for (const text of [{ ...inkTitle, color: [0.5, 0, 0, 1] }, { ...inkTitle, followsBackground: false }, { ...inkTitle, font: "abril-fatface", followsBackground: true }, { ...inkTitle, backing: box }, onPhotos] as CollageText[]) expect(after(text)).toBe(text);
  });

  it("stays as it is without another background", () => {
    const choices = { texts: [inkTitle], background: white };
    expect(withTitlesFollowing(choices, { ...choices, background: solid("#ffffff") })).toBe(choices);
  });

  it("keeps its look when it has one, from dark to light as well", () => {
    for (const name of ["handwritten", "magazine"] as const) {
      const inLook: CollageText = { ...older, ...textLooks[name].on("dark") };
      const choices = { texts: [inLook], background: solid("#fff5e0") };
      expect(withTitlesFollowing(choices, { ...choices, background: green }), name).toBe(choices);
      expect(lookNameOf(coloredText(inLook, choices.background)), name).toBe(name);
    }
  });

  it("keeps a color that somebody chose, also when a look has it on another background", () => {
    for (const look of Object.values(textLooks))
      for (const ground of ["light", "dark", "photo"] as const)
        for (const at of ["top", undefined] as const) {
          const { titleAt: _, ...text } = { ...title, ...look.on(ground), followsBackground: false };
          const chosen: CollageText = at ? { ...text, titleAt: at } : text;
          for (const background of [solid("#ffffff"), solid("#101010")]) {
            expect(coloredText(chosen, background), look.name).toBe(chosen);
            expect({ ...chosen, ...asTitle(chosen, "top", background) }, look.name).toMatchObject({ color: chosen.color, backing: chosen.backing, followsBackground: false });
          }
          expect(withoutStrip(chosen), look.name).toMatchObject({ color: chosen.color, backing: chosen.backing, followsBackground: false });
        }
  });

  it("remembers on the photos as well that its color was chosen", () => {
    expect(withoutStrip({ ...title, followsBackground: false })).toHaveProperty("followsBackground", false);
  });
});

it("keeps the room that a kept title had, in whatever font it is drawn now", () => {
  for (const [canvas, titleAt] of [[story, "top"], [story, "bottom"], [{ width: 1600, height: 1600 }, "top"]] as const) {
    const opened = { ...title, titleAt };
    const natural = placeTitle({ ...opened }, canvas, 60);
    for (const height of [natural.room.height * 0.7, natural.room.height, natural.room.height + 90]) {
      const room = { ...natural.room, height };
      noteOpenedTitles([opened], canvas, 60, room);
      for (const same of [{ ...opened }, { ...opened, color: [1, 0, 0, 1] as const, align: "left" as const }]) {
        const { text, room: now } = placeTitle(same, canvas, 60);
        expect(now).toEqual(room);
        const frame = textFrame(text, canvas);
        const [near, far] = titleAt === "top" ? [frame.y - frame.height / 2, frame.y + frame.height / 2] : [canvas.height - frame.y - frame.height / 2, canvas.height - frame.y + frame.height / 2];
        expect(near).toBeGreaterThanOrEqual(coveredByApps(canvas) - 0.01);
        expect(far).toBeLessThan(height + 60);
        if (height >= natural.room.height) expect(text.size).toBe(opened.size);
        if (height === natural.room.height) expect(text.y).toBeCloseTo(natural.text.y);
      }
      for (const changed of [{ ...opened, id: "other" }, { ...opened, words: "Mia and all of us" }, { ...opened, size: 0.06 }])
        expect(placeTitle(changed, canvas, 60).room).toEqual(placeTitle({ ...changed, id: "never kept" }, canvas, 60).room);
      expect(placeTitle({ ...opened }, canvas, 80).room.height).toBeCloseTo(placeTitle({ ...opened, id: "never kept" }, canvas, 80).room.height);
    }
  }
  noteOpenedTitles([title], story, 60, { side: "bottom", height: 5, keepsCornersOut: true });
  expect(placeTitle({ ...title }, story, 60).room.side).toBe("top");
});

it("gives texts at both edges a strip each, without moving the one at the top", () => {
  for (const canvas of [story, { width: 1600, height: 1600 }, { width: 4000, height: 1000 }, { width: 1000, height: 4000 }])
    for (const texts of [[title, details], [details, title]]) {
      const { texts: placed, room } = placeTitles(texts, canvas, 40);
      expect(placed.map(({ id }) => id)).toEqual(texts.map(({ id }) => id));
      const alone = placeTitle({ ...title }, canvas, 40);
      expect(placed.find(({ id }) => id === "title")).toEqual(alone.text);
      expect(room).toMatchObject({ ...alone.room, side: "top" });
      const { top } = edgesOf(placed.find(({ id }) => id === "details")!, canvas);
      expect(canvas.height - top).toBeLessThan(room.other!.height + 40);
      expect(room.height + room.other!.height).toBeLessThanOrEqual((canvas.height - 80) * 0.6 + 0.01);
    }
});

it("leaves less free around several texts before their letters get too small to read", () => {
  const wide = [[2500, 56], [3000, 56], [4000, 56], [1584, 56, 396]] as const;
  const shapes = [...wide.map(([width, margin, height = 1000]) => [{ width, height }, margin] as const), ...Object.values(canvasSizes).flatMap((canvas) => [0, 56, 140].map((margin) => [canvas, margin] as const))];
  for (const [canvas, marginOf1000] of shapes) {
    const margin = (marginOf1000 * canvas.width) / 1000;
    const shorter = Math.min(canvas.width, canvas.height);
    const { texts, room } = placeTitles([title, details], canvas, margin);
    const name = `${canvas.width} x ${canvas.height}, margin ${marginOf1000}`;
    for (const [i, text] of texts.entries()) {
      expect(text.size * canvas.width, name).toBeGreaterThan(0.0427 * shorter);
      const { top, bottom } = edgesOf(text, canvas);
      const [toEdge, toPhotos] = i === 0 ? [top, room.height + margin - bottom] : [canvas.height - bottom, top - (canvas.height - room.other!.height - margin)];
      expect(Math.min(toEdge, toPhotos), name).toBeGreaterThanOrEqual(0.018 * shorter - 0.01);
    }
    expect(room.height + room.other!.height, name).toBeLessThanOrEqual((canvas.height - margin * 2) * 0.6 + 0.01);
  }
});

it("knows which letters are too small to read, unless the person chose them", () => {
  const wide = { width: 4000, height: 1000 };
  expect(isTooSmallToRead(0.006, 0.045, wide)).toBe(true);
  expect(isTooSmallToRead(0.011, 0.045, wide)).toBe(false);
  expect(isTooSmallToRead(0.01, 0.01, { width: 1000, height: 1000 })).toBe(false);
});

it("puts texts at the same edge below each other, in their order, with nothing in common", () => {
  for (const canvas of [story, { width: 1600, height: 1600 }, { width: 4000, height: 1000 }])
    for (const titleAt of ["top", "bottom"] as const)
      for (const words of ["When", "When\nand where\n".repeat(4)]) {
        const texts = [{ ...title, titleAt }, { ...details, words, titleAt }, { ...details, id: "more", titleAt }];
        const { texts: placed, room } = placeTitles(texts, canvas, 40);
        const edges = placed.map((text) => edgesOf(text, canvas));
        for (const [i, { bottom }] of edges.slice(0, -1).entries()) expect(edges[i + 1]!.top).toBeGreaterThan(bottom);
        const [near, far] = titleAt === "top" ? [edges[0]!.top, edges[2]!.bottom] : [canvas.height - edges[2]!.bottom, canvas.height - edges[0]!.top];
        expect(near).toBeGreaterThanOrEqual(coveredByApps(canvas) - 0.01);
        expect(room.other).toBeUndefined();
        expect(far).toBeLessThan(room.height + 40);
        expect(room.height).toBeLessThanOrEqual((canvas.height - 80) * 0.4 + 0.01);
      }
});

it("keeps the room at both edges that a kept collage had, and gives new room only at the edge that changes", () => {
  const natural = placeTitles([{ ...title }, { ...details }], story, 60).room;
  const room = { ...natural, height: natural.height + 30, other: { ...natural.other!, height: natural.other!.height * 0.9 } };
  noteOpenedTitles([title, details], story, 60, room);
  expect(placeTitles([{ ...title }, { ...details }], story, 60).room).toEqual(room);
  expect(placeTitles([{ ...title }, { ...details, words: "Saturday" }], story, 60).room.height).toBe(room.height);
  expect(placeTitles([{ ...title, words: "Mira" + "\nand all" }, { ...details }], story, 60).room.other!.height).toBe(room.other.height);
  noteOpenedTitles([], story, 60, undefined);
});

it("gives up the kept room at the bottom when the text at the top grew so much that both would leave too little for photos", () => {
  const inner = story.height - 120;
  const room = { side: "top", height: 200, keepsCornersOut: true, other: { height: inner * 0.38, keepsCornersOut: true } } as const;
  noteOpenedTitles([title, details], story, 60, room);
  expect(placeTitles([{ ...title }, { ...details }], story, 60).room).toEqual(room);
  const { height, other } = placeTitles([{ ...title, words: "All of us by the sea\n".repeat(9) }, { ...details }], story, 60).room;
  expect(height).toBeGreaterThan(inner * 0.3);
  expect(height + other!.height).toBeLessThanOrEqual(inner * 0.6 + 0.01);
  noteOpenedTitles([], story, 60, undefined);
});

it("draws one text alone never smaller than a person can choose, as before there could be several", () => {
  const banner = { width: 4000, height: 1000 };
  const long = { ...title, words: "All of us by the sea\n".repeat(20) };
  expect(placeTitle(long, banner, 40).text.size).toBe(textLimits.minSize);
  expect(placeTitles([long, details], banner, 40).texts[0]!.size).toBeLessThan(textLimits.minSize);
});

it("lays photos out with the first places until they are forgotten, also with two texts", () => {
  const texts = [{ ...title }, { ...details, font: "pacifico" as const }];
  const early = placeTitles(texts, story, 50);
  expect(withEarlyRooms(() => placeTitles(texts, story, 50))).toBe(early);
  forgetEarlyRooms([texts[1]!]);
  const later = placeTitles([...texts], story, 50);
  expect(withEarlyRooms(() => placeTitles(texts, story, 50))).toEqual(later);
});

it("a change to colors, stickers or a title of the same height leaves the photos where they are, and anything else can move them", () => {
  const before = { ...startingChoices, photoIds: ["a", "b"], texts: [title] };
  const longer = { ...title, words: "A title with so many words that it takes a second line, and then a third one" };
  for (const same of [{ background: solid("#1b1b1c") }, { presetId: null }, { keepLayout: true }, { texts: [{ ...title, words: "Jonas & Mira" }] }, { texts: [title, { ...older, id: "on", titleAt: undefined }] }])
    expect(arePlacedAlike(before, { ...before, ...same } as typeof before), JSON.stringify(same)).toBe(true);
  for (const other of [{ photoIds: ["b", "a"] }, { size: "Square" }, { gap: 40 }, { lockedPhotoIds: ["a"] }, { texts: [] }, { texts: [longer] }, { captions: { a: { words: "Mira" } } }])
    expect(arePlacedAlike(before, { ...before, ...other } as unknown as typeof before), JSON.stringify(other)).toBe(false);
});

describe("a title over the page of a notebook", () => {
  const page: Background = { kind: "surface", surface: "notebook", centimeter: 60, angle: 0, color: [0.88, 0.87, 0.84, 1], grain: 0 };
  it("has an edge in the color of the page, because a dark desk shows beside that", () => {
    expect(clearLook(page)).toMatchObject({ backing: { kind: "outline", color: page.color } });
    expect(clearLook({ ...page, surface: "marble" }).backing).toEqual({ kind: "none" });
    expect(clearLook({ ...page, color: [0.1, 0.1, 0.2, 1] })).toMatchObject({ color: [1, 1, 1, 1], backing: { kind: "shadow" } });
  });
});

describe("what somebody chose behind a text", () => {
  it.each<CollageText["backing"]>([{ kind: "box", color: WHITE }, { kind: "box", color: INK }, { kind: "outline", color: WHITE }, textLooks.magazine.on("photo").backing])("stays at each place, %j", (backing) => {
    for (const color of [INK, WHITE]) for (const ground of [solid("#ffffff"), solid("#101418")]) for (const { font } of [title, textLooks.magazine.on("photo")]) {
      let text: CollageText = { ...title, font, color, backing, followsBackground: false, hasUsualColor: true };
      for (const side of ["bottom", undefined, "top"] as const) {
        text = side ? { ...text, ...asTitle(text, side, ground) } : withoutStrip(text);
        expect(coloredText(text, ground)).toMatchObject({ color, backing, followsBackground: false, hasUsualColor: true });
      }
    }
  });

  it("goes at the top and bottom when Quilto put it there for the photos", () => {
    const text: CollageText = { ...title, color: WHITE, backing: { kind: "box", color: INK } };
    expect(coloredText({ ...text, ...asTitle(text, "bottom", solid("#ffffff")) }, solid("#ffffff"))).toMatchObject({ color: INK, backing: { kind: "none" } });
  });
});

describe("a chosen shadow", () => {
  const seen = (color: CollageText["color"], shadow: CollageText["color"], hex: string) => {
    const text: CollageText = { ...title, color, backing: { kind: "shadow", color: shadow }, followsBackground: false, hasUsualColor: true };
    const placed = { ...text, ...asTitle(text, "top", solid(hex)) };
    expect(withoutStrip(placed)).toMatchObject({ color, backing: text.backing, hasUsualColor: true });
    const { color: letters, backing } = coloredText(placed, solid(hex));
    return [letters, backing];
  };
  const faint = ([red, green, blue]: CollageText["color"]): CollageText["color"] => [red, green, blue, SHADOW_OPACITY];
  const shadow = (color: CollageText["color"]) => ({ kind: "shadow", color });

  it("stays, and turns light or dark with letters that could not be read", () => {
    expect(seen(INK, faint(WHITE), "#101418")).toEqual([WHITE, shadow(faint(INK))]);
    expect(seen(WHITE, faint(INK), "#ffffff")).toEqual([INK, shadow(faint(WHITE))]);
    expect(seen(INK, faint(WHITE), "#ffffff")).toEqual([INK, shadow(faint(WHITE))]);
  });

  it("keeps a color of its own", () => {
    const pink = faint(colorOf("#ff2fa8"));
    expect(seen(INK, pink, "#101418")).toEqual([WHITE, shadow(pink)]);
  });
});

describe("a text with nothing behind it by choice", () => {
  const grounds = ["#ffffff", "#101418"];
  for (const name of ["handwritten", "elegant", "magazine"] as const) {
    const onPhotos: CollageText = { ...title, ...textLooks[name].on("photo") };
    const { titleAt: _, clearOfApps: __, ...free } = onPhotos;
    const bare: CollageText = { ...free, backing: { kind: "none" }, followsBackground: false, hasUsualColor: true };

    it(`can be read at both edges in ${name}, and has nothing behind it there and back on the photos`, () => {
      for (const side of ["top", "bottom"] as const) for (const hex of grounds) {
        const ground = solid(hex);
        const placed = coloredText({ ...bare, ...asTitle(bare, side, ground) }, ground);
        expect(contrast(placed.color, colorOf(hex))).toBeGreaterThan(4.5);
        expect(placed.backing).toEqual({ kind: "none" });
        expect(withoutStrip(placed)).toMatchObject({ backing: { kind: "none" }, followsBackground: false, hasUsualColor: true });
      }
    });

    it(`has the color on patterns that Quilto chooses there itself in ${name}, and its own where that can be read`, () => {
      const [dots, green] = [patternChoices.find((one) => one.name === "Party dots")!.background, solid("#123524")];
      const shown = (color: CollageText["color"], on: Background) => coloredText({ ...bare, color, ...asTitle({ ...bare, color }, "top", on) }, on).color;
      expect(colorsOf(dots).every((behind) => contrast(INK, behind) >= READABLE_CONTRAST)).toBe(true);
      expect([shown(WHITE, dots), shown(INK, dots), shown(WHITE, green), shown(colorOf("#fff3e6"), green)]).toEqual([WHITE, INK, WHITE, colorOf("#fff3e6")]);
    });

    it(`keeps a color that was tapped in ${name}`, () => {
      const { hasUsualColor: _, ...tapped } = bare;
      for (const ground of grounds.map(solid)) expect(coloredText({ ...tapped, ...asTitle(tapped, "top", ground) }, ground).color).toEqual(bare.color);
    });
  }
});

it("has on every preset the color that Quilto would choose, with nothing or a shadow behind it by choice", () => {
  const white = solid("#ffffff");
  let changed = 0;
  for (const preset of collagePresets) for (const kind of ["none", "shadow"] as const) for (const color of [INK, WHITE]) {
    const { id } = preset, { background } = lookOf(preset, { ids: ["a"], colors: [] });
    if (isSame(background, white)) continue;
    const faint = isSame(color, INK) ? WHITE : INK;
    const text: CollageText = { ...title, color, backing: kind === "none" ? { kind } : { kind, color: [faint[0], faint[1], faint[2], SHADOW_OPACITY] }, followsBackground: true, hasUsualColor: true };
    const [next] = withTitlesFollowing({ texts: [text], background }, { texts: [text], background: white }).texts;
    const [shown, untouched] = [coloredText(next!, background), coloredText({ ...title, color, followsBackground: true, withShadow: true }, background)];
    if (id === "love-notes" && kind === "none" && isSame(color, INK)) {
      expect(shown.color).toEqual(INK); // White would be lost in the hearts.
      continue;
    }
    expect([id, kind, shown.color]).toEqual([id, kind, untouched.color]);
    const behind = isSame(untouched.color, WHITE) ? INK : WHITE;
    expect(shown.backing, id).toEqual(kind === "none" ? { kind } : { kind, color: [behind[0], behind[1], behind[2], SHADOW_OPACITY] });
    if (!isSame(coloredText(text, background).color, shown.color)) changed++; // As it was in a kept collage, and stays there.
  }
  expect(changed).toBeGreaterThan(0);
});

it("gives bare letters a soft edge only on a pattern that no color can be read on, and takes it away again", () => {
  const white = solid("#ffffff");
  const bare: CollageText = { ...title, color: INK, followsBackground: true, hasUsualColor: true };
  const onto = (text: CollageText, background: Background, before: Background) => withTitlesFollowing({ texts: [text], background }, { texts: [text], background: before }).texts[0]!;
  const backgrounds = collagePresets.map((preset) => [preset.id, lookOf(preset, { ids: ["a"], colors: [] }).background] as const);
  const edged = backgrounds.filter(([, background]) => onto(bare, background, white).clearOfPattern);
  expect(edged.map(([id]) => id).sort()).toEqual(["checkerboard", "disco", "love-notes"]);
  for (const [, checks] of edged) {
    const there = onto(bare, checks, white);
    expect(coloredText(there, checks).backing).toEqual({ kind: "none" }); // It stays what the person chose.
    expect(onto(there, white, checks)).toEqual(bare);
    expect(coloredText(bare, checks).clearOfPattern).toBeUndefined(); // A kept collage looks as it did.
    for (const other of [{ ...bare, followsBackground: false }, { ...bare, backing: { kind: "box", color: WHITE } }] as CollageText[]) expect(onto(other, checks, white).clearOfPattern).toBeUndefined();
  }
});

it("gives a title that nobody touched a label where black and white squares are behind it, and only there", () => {
  const white = solid("#ffffff");
  const untouched: CollageText = { ...title, color: INK, followsBackground: true, withShadow: true };
  for (const preset of collagePresets) {
    const { background } = lookOf(preset, { ids: ["a"], colors: [] });
    const { texts } = withTitlesFollowing({ texts: [untouched], background }, { texts: [untouched], background: white });
    const shown = coloredText(texts[0]!, background);
    expect([preset.id, shown.backing.kind === "box"]).toEqual([preset.id, preset.id === "checkerboard"]);
    if (shown.backing.kind !== "box") continue;
    expect(contrast(shown.color, shown.backing.color)).toBeGreaterThan(10);
    expect(coloredText(untouched, background).backing.kind).toBe("shadow"); // A kept collage looks as it did.
    expect(withTitlesFollowing({ texts, background: white }, { texts, background }).texts[0]).toEqual(untouched);
  }
});

it("keeps a color of the person's own, and one of a look that can be read", () => {
  const white = solid("#ffffff"), red = solid("#b3202a");
  for (const text of [{ ...title, color: INK, followsBackground: false }, { ...title, color: colorOf("#fff3e6"), followsBackground: true, hasUsualColor: true }] as CollageText[])
    expect(withTitlesFollowing({ texts: [text], background: red }, { texts: [text], background: white }).texts[0]).toBe(text);
});
