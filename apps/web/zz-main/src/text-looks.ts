import type { Background, CollageText } from "@quilto/engine";
import { isSame } from "@quilto/engine";
import { clearestOnColors, colorOf, colorsPastSmallShapes, contrast, READABLE_CONTRAST, WHITE as WHITE_COLOR } from "./background-choices.ts";
import { SHADOW_OPACITY } from "./text-drawing.ts";

/** What is under a text: the collage's background, when it is in its own strip, or photos, which can have any color. */
export type TextGround = "light" | "dark" | "photo";

/** What a look sets. The words, the size, the place and the lines stay. */
export type LookOfText = Pick<CollageText, "font" | "color" | "backing">;

/** A look is no field of a text: a text has one as long as it looks like it. */
export interface TextLook {
  readonly name: string;
  on(ground: TextGround): LookOfText;
}

const [WHITE, INK] = ["#ffffff", "#1b1b1c"];
const none = { kind: "none" } as const;
const shadow = (hex: string, opacity = 0.8) => ({ kind: "shadow", color: seeThrough(hex, opacity) }) as const;
const hardShadow = (hex: string) => ({ kind: "shadow", color: colorOf(hex), isHard: true }) as const;
const outline = (hex: string) => ({ kind: "outline", color: colorOf(hex) }) as const;
const box = (hex: string, opacity = 1) => ({ kind: "box", color: seeThrough(hex, opacity) }) as const;
const squareBox = (hex: string) => ({ ...box(hex), isSquare: true }) as const;
const seeThrough = (hex: string, opacity: number) => [...colorOf(hex).slice(0, 3), opacity] as unknown as CollageText["color"];
const look = (name: string, on: (ground: TextGround) => readonly [font: CollageText["font"], hex: string, backing: CollageText["backing"]]): TextLook => ({
  name,
  on(ground) {
    const [font, hex, backing] = on(ground);
    return { font, color: colorOf(hex), backing };
  },
});

/** In the order they are offered. Each can be read on every ground. */
export const textLooks = {
  soft: look("Soft shadow", (ground) => (ground === "light" ? ["montserrat", INK, shadow("#9aa3b5", 0.45)] : ["montserrat", WHITE, shadow("#000000", 0.85)])),
  label: look("Label", () => ["montserrat", WHITE, box("#d2402f")]),
  handwritten: look("Handwritten", (ground) => (ground === "light" ? ["kalam", "#1f3a6e", none] : ["kalam", WHITE, ground === "dark" ? none : shadow("#000000", 1)])),
  bold: look("Bold outline", () => ["anton", WHITE, outline(INK)]),
  elegant: look("Elegant", (ground) => (ground === "light" ? ["dancing-script", "#7a2f45", none] : ["dancing-script", "#fff3e6", ground === "dark" ? none : shadow("#1c060e", 1)])),
  typewriter: look("Typewriter", (ground) => ["courier-prime", INK, squareBox(ground === "light" ? "#e6d3a8" : "#f4ecd8")]),
  neon: look("Neon", (ground) => (ground === "light" ? ["righteous", "#d1127f", shadow("#ff8ad0", 0.7)] : ["righteous", "#ffe9f7", ground === "dark" ? shadow("#ff2fa8", 1) : outline("#b3006e")])),
  gold: look("Gold", () => ["abril-fatface", "#f0c765", box("#17130c")]),
  poster: look("Poster", () => ["anton", "#ffd23f", hardShadow("#b3261e")]),
  sticker: look("Sticker", () => ["pacifico", "#e0447c", outline(WHITE)]),
  marker: look("Marker", () => ["shantell-sans", INK, squareBox("#ffe14d")]),
  dateStamp: look("Date stamp", (ground) => (ground === "light" ? ["bebas-neue", "#c2410c", shadow("#ffb36b", 0.6)] : ground === "dark" ? ["bebas-neue", "#ff9a3d", shadow("#ff5a00", 0.9)] : ["bebas-neue", "#ffa64d", outline("#3b1200")])),
  retro: look("Retro", () => ["righteous", "#fff1d0", hardShadow("#1f6f78")]),
  magazine: look("Magazine", (ground) => ["abril-fatface", ground === "dark" ? WHITE : INK, ground === "photo" ? squareBox(WHITE) : none]),
  glass: look("Glass", (ground) => (ground === "dark" ? ["oswald", WHITE, box("#ffffff", 0.22)] : ["oswald", WHITE, box(INK, 0.55)])),
  pastel: look("Pastel", () => ["fraunces", "#6b2440", box("#ffd6e0")]),
} satisfies Record<string, TextLook>;

/** White or nearly black, whichever is easier to tell from the color. */
export function clearFrom(color: CollageText["color"], kind: CollageText["backing"]["kind"]): CollageText["color"] {
  const [white, ink] = [colorOf(WHITE), colorOf(INK)];
  const [red, green, blue] = contrast(color, white) >= contrast(color, ink) ? white : ink;
  return [red, green, blue, kind === "shadow" ? SHADOW_OPACITY : 1];
}

export type TextLookName = keyof typeof textLooks;

const names = Object.keys(textLooks) as TextLookName[];
const grounds = ["light", "dark", "photo"] as const;
const known = new WeakMap<LookOfText, TextLookName | undefined>();

/** The look that a text has now, on whichever ground it was chosen. None once its font, color or what is behind it is another one. */
export function lookNameOf(text: LookOfText): TextLookName | undefined {
  if (!known.has(text)) {
    const { font, color, backing } = text;
    known.set(text, names.find((name) => grounds.some((ground) => isSame(textLooks[name].on(ground), { font, color, backing }))));
  }
  return known.get(text);
}

type Chosen = Pick<CollageText, "backing" | "followsBackground" | "hasUsualColor">;
/** Somebody chose its color, so that stays even where it is hard to read. */
export const hasChosenColor = ({ followsBackground, hasUsualColor }: Chosen) => followsBackground === false && !hasUsualColor;
/** Somebody chose nothing or a shadow behind it, so its letters stand on the background itself. That stays, but the color was not chosen: beside the photos they get another color where nobody could read their own. */
export const isOnBackground = ({ backing, hasUsualColor }: Chosen) => hasUsualColor === true && (backing.kind === "none" || backing.kind === "shadow");
/** The look that a text gets anew for each place and background. None once somebody chose its color or what is behind it: that stays, even when a look has it too. */
export const changingLookOf = (text: LookOfText & Chosen) => (text.hasUsualColor || hasChosenColor(text) ? undefined : lookNameOf(text));

const bareFonts = new Set(names.flatMap((name) => grounds.map((ground) => textLooks[name].on(ground))).filter(({ backing }) => backing.kind === "none").map(({ font }) => font));
/** Whether it can be a look with nothing behind it. A title that follows the background has another color by then, so only the font tells. */
export const canBeBareLook = ({ font, backing }: LookOfText) => backing.kind === "none" && bareFonts.has(font);

export const isLookForPhotos = ({ color, backing }: LookOfText, name: TextLookName) => {
  const onPhotos = textLooks[name].on("photo");
  return isSame(onPhotos.color, color) && isSame(onPhotos.backing, backing);
};

/** Letters with lines this thin sink into a color that thicker ones stand out from. */
const THIN: readonly CollageText["font"][] = ["dancing-script"];
/** Below this, letters can be read, but another color can be better. */
const COMFORTABLE_CONTRAST = 4;

/** The look as it can be read on this background, or without one on photos. A background that can show anything counts as one. */
export function lookOn(name: TextLookName, background: Background | undefined): LookOfText {
  const onPhotos = textLooks[name].on("photo");
  if (!background || ["photo", "image", "transparent"].includes(background.kind)) return onPhotos;
  const behindIt = colorsPastSmallShapes(background);
  const isDark = isSame(clearestOnColors(behindIt), WHITE_COLOR);
  const usual = textLooks[name].on(isDark ? "dark" : "light");
  const { kind } = usual.backing;
  if (kind === "box" || kind === "outline") return usual;
  const least = (color: LookOfText["color"]) => Math.min(...behindIt.map((behind) => contrast(color, behind)));
  // Black can be the clearest on a strong color while the look's own dark color is not.
  const other = textLooks[name].on(isDark ? "light" : "dark");
  const look = other.backing.kind === "none" && least(usual.color) < COMFORTABLE_CONTRAST && least(other.color) > least(usual.color) ? other : usual;
  const own = least(look.color);
  // Between light and dark, letters can need the line or the box that they have on photos.
  if (own < READABLE_CONTRAST) return onPhotos;
  // Thin ones that can be read take it only if the color that comes with it is no harder to read.
  return THIN.includes(look.font) && own < COMFORTABLE_CONTRAST && least(onPhotos.color) >= own ? onPhotos : look;
}

/** Somebody took away what the text's look has behind it here. */
export function isBareByChoice(text: LookOfText, background: Background | undefined): boolean {
  const look = text.backing.kind === "none" ? lookNameOf(text) : undefined;
  return look !== undefined && lookOn(look, background).backing.kind !== "none";
}

/** Letters of the person's words on a tile. More would be too small to tell the looks apart. */
const MOST_LETTERS = 10;
/** While there are no words yet. */
const SAMPLE = "Summer";

const letters = new Intl.Segmenter("und", { granularity: "grapheme" });

/** The first word, and the second when both are short. */
export function firstWords(words: string): string {
  const [first, second] = words.split(/\s+/).filter(Boolean);
  if (!first) return SAMPLE;
  const lengthOf = (text: string) => [...letters.segment(text)].length;
  if (second && lengthOf(`${first} ${second}`) <= MOST_LETTERS) return `${first} ${second}`;
  return lengthOf(first) <= MOST_LETTERS ? first : [...letters.segment(first)].slice(0, MOST_LETTERS - 1).map(({ segment }) => segment).join("") + "…";
}
