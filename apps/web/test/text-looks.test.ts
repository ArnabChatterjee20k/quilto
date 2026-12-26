import { changeText, collagePresets, fontForOlder, parseTexts } from "@quilto/engine";
import type { Background, CollageText } from "@quilto/engine";
import { expect, test } from "vitest";
import { colorOf, colorsOf, colorsPastSmallShapes, contrast, READABLE_CONTRAST } from "../src/background-choices.ts";
import { startingChoices, textsOf } from "../src/collage-choices.ts";
import { firstWords, lookNameOf, lookOn, textLooks } from "../src/text-looks.ts";
import type { TextLookName } from "../src/text-looks.ts";
import { asTitle, coloredText, withoutStrip } from "../src/title-strip.ts";
import { lookWhereItLands } from "../src/unreadable-texts.ts";

const names = Object.keys(textLooks) as TextLookName[];
const solid = (hex: string): Background => ({ kind: "solid", color: colorOf(hex), grain: 0 });
const text: CollageText = { id: "a", words: "Our summer", x: 0.5, y: 0.3, width: 0.8, size: 0.1, angle: 0, font: "montserrat", color: [1, 1, 1, 1], align: "center", backing: { kind: "none" } };
const backgrounds = [undefined, solid("#ffffff"), solid("#f4ecd8"), solid("#1b1b1c"), solid("#4aa3d9"), solid("#8c8c8c"), solid("#d2402f"), solid("#808080"), { kind: "transparent" }] as const;

test("a text in a look has it on every background, also after it was kept", () => {
  for (const name of names)
    for (const background of backgrounds) {
      const [changed] = changeText([text], "a", lookOn(name, background));
      expect([name, lookNameOf(changed!)]).toEqual([name, name]);
      const { texts, problems } = parseTexts(JSON.parse(JSON.stringify([{ ...changed, ...fontForOlder(changed!.font) }])));
      expect(problems).toEqual([]);
      expect(texts).toEqual([changed]);
    }
  expect(lookNameOf(text)).toBeUndefined();
});

test("the letters of a look can be told from what is right behind them", () => {
  for (const name of names)
    for (const background of backgrounds) {
      const { color, backing } = lookOn(name, background);
      const isOwn = backing.kind === "box" && backing.color[3] === 1;
      // Without a full box or a line around them, on the background itself. A photo can have any color, so there they need something.
      const behind = isOwn || backing.kind === "outline" ? [backing.color] : background && background.kind !== "transparent" ? colorsOf(background) : [];
      if (!background) expect([name, backing.kind]).not.toEqual([name, "none"]);
      if (backing.kind === "none" || isOwn || backing.kind === "outline") for (const one of behind) expect([name, background, contrast(color, one) >= READABLE_CONTRAST]).toEqual([name, background, true]);
    }
});

test("thin letters that are hard to read on a strong color get the shadow that they have on photos", () => {
  const birthday = collagePresets.find(({ id }) => id === "birthday")!.background as Background;
  expect(lookOn("elegant", birthday)).toEqual(textLooks.elegant.on("photo"));
  expect(lookOn("handwritten", birthday)).toEqual(textLooks.handwritten.on("light"));
  for (const [hex, ground] of [["#ffffff", "light"], ["#f4ecd8", "light"], ["#101018", "dark"]] as const) expect(lookOn("elegant", solid(hex))).toEqual(textLooks.elegant.on(ground));
});

test("letters that can be read never get the shadow for photos in a color that is harder to read", () => {
  const ready = collagePresets.flatMap(({ name, background }) => (typeof background === "object" ? [{ name, background }] : []));
  expect(ready.length).toBeGreaterThan(20);
  for (const { name, background } of ready) {
    const behind = colorsPastSmallShapes(background);
    const least = ({ color }: Pick<CollageText, "color">) => Math.min(...behind.map((one) => contrast(color, one)));
    for (const look of ["elegant", "handwritten"] as const) {
      const own = Math.max(least(textLooks[look].on("light")), least(textLooks[look].on("dark")));
      if (own >= READABLE_CONTRAST) expect([name, look, least(lookOn(look, background)) >= own - 1e-9]).toEqual([name, look, true]);
    }
  }
});

test("a title in a look follows the background, and gets what it needs on the photos", () => {
  const title = { ...text, ...lookOn("magazine", solid("#ffffff")), titleAt: "top" } as const;
  expect(coloredText(title, solid("#ffffff"))).toMatchObject(lookOn("magazine", solid("#ffffff")));
  const dark = coloredText(title, solid("#101018"));
  expect(dark).toMatchObject({ color: [1, 1, 1, 1], backing: { kind: "none" } });
  expect(coloredText(title, solid("#101018"))).toBe(dark);
  expect(withoutStrip(dark)).toMatchObject(textLooks.magazine.on("photo"));
  expect(asTitle({ ...text, ...textLooks.magazine.on("photo") }, "bottom", solid("#101018"))).toEqual({ titleAt: "bottom", clearOfApps: true, ...textLooks.magazine.on("dark") });
  const own = { ...title, color: colorOf("#d2402f") };
  expect(coloredText(own, solid("#101018"))).toBe(own);
});

test("a text in a look beside the photos follows the background without a strip, and on photos it stays as it is", () => {
  for (const name of names)
    for (const [i, from] of backgrounds.entries()) for (const to of backgrounds.slice(1) as Background[]) {
      const beside = { ...text, ...lookOn(name, from) };
      const isForPhotos = lookNameOf(beside) === name && JSON.stringify(lookOn(name, undefined)) === JSON.stringify(lookOn(name, from));
      expect([name, i, coloredText(beside, to)]).toEqual([name, i, isForPhotos ? beside : { ...beside, ...lookOn(name, to) }]);
    }
  const magazine = { ...text, ...lookOn("magazine", solid("#ffffff")) };
  const drawnOn = (background: Background) => textsOf({ ...startingChoices, texts: [magazine], background })[0];
  expect(drawnOn(solid("#101018"))).toMatchObject({ color: [1, 1, 1, 1], backing: { kind: "none" } });
  expect(drawnOn({ kind: "transparent" })).toMatchObject(textLooks.magazine.on("photo"));
  expect(drawnOn(solid("#ffffff"))).toMatchObject(textLooks.magazine.on("light"));
});

test("the next text has the same look, for where it lands", () => {
  const last = textLooks.dateStamp.on("light");
  expect(lookWhereItLands(last, false, solid("#ffffff"))).toEqual({ color: textLooks.dateStamp.on("photo").color, backing: textLooks.dateStamp.on("photo").backing });
  expect(lookWhereItLands(last, true, solid("#101018")).color).toEqual(textLooks.dateStamp.on("dark").color);
});

test("a tile shows the first words, and only as much as stays large", () => {
  expect(firstWords("")).toBe("Summer");
  expect(firstWords(" \n ")).toBe("Summer");
  expect(firstWords("Our summer by the sea")).toBe("Our summer");
  expect(firstWords("Congratulations Mia")).toBe("Congratul…");
  expect(firstWords("Birthday party")).toBe("Birthday");
  expect(firstWords("2026")).toBe("2026");
  expect(firstWords("👨‍👩‍👧‍👦👨‍👩‍👧‍👦 שלום")).toBe("👨‍👩‍👧‍👦👨‍👩‍👧‍👦 שלום");
});
