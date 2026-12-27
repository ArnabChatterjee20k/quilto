import { arrangementOf, isSame, spacesOf } from "@quilto/engine";
import type { CollageText } from "@quilto/engine";
import { canvasOf, partsFromLook, startingChoices, withoutFormerLook } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { formatFor, isSavedLookId, isTooNew, readCollage, writtenDown } from "./kept-collage.ts";
import { withFont } from "./text-fitting.ts";

/** What belongs to a look, in the words that a person reads when a Quilto can't use one. A file has them beside each part, for one that doesn't know the part at all. */
const partNames = {
  layout: "layout", gap: "gap", margin: "padding", spacesFrom: "spaces", corners: "corners", cornersFrom: "corners", photoStyle: "photo frame", collageFrame: "frame", lightAndShadow: "light and shadow",
  adjustments: "filter", matching: "Match photos", captionLook: "look of captions", background: "background", patternOnTop: "pattern on top", texts: "look of texts",
} as const satisfies Partial<Record<keyof CollageChoices, string>>;
export type Part = keyof typeof partNames;
const parts = Object.keys(partNames) as Part[];

/** Everything in it is about how a collage looks, nothing about what is in it. What is missing stays as the collage has it. */
export type LookChoices = Partial<Pick<CollageChoices, Part>>;

export interface SavedLook {
  readonly id: string;
  readonly name: string;
  readonly choices: LookChoices;
  /** As it was written. A part that a newer Quilto wrote stays in there. */
  readonly stored: Readonly<Record<string, unknown>>;
  /** What this Quilto can't use of it, in the person's words. */
  readonly lost: readonly string[];
}

export const MOST_LOOKS = 50;
export const LONGEST_LOOK_NAME = 40;
/** No look comes close. */
export const MOST_LOOK_BYTES = 250_000;
/** How many of the parts that can't be used are named. */
const MOST_NAMED = 4;
const KEY = "saved-looks";
export const newLookId = () => `mine-${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`;

/** Stands for whichever photo comes first in the collage that gets the look. */
const FIRST_PHOTO = "photo-0";
/** Stands for the words of a text. */
const NO_WORDS = "Text";

/** What the look keeps of these choices. */
export function lookIn(choices: CollageChoices): Pick<CollageChoices, Part> {
  const { layout, spacesFrom, cornersFrom, background, texts } = choices;
  // As they are with a few photos, so that they follow the number of photos in the next collage.
  const few = (id: string | null) => (arrangementOf(id) ? spacesOf(arrangementOf(id)!, 1) : undefined);
  const spaces = few(spacesFrom);
  const samples = [texts.find(({ titleAt }) => titleAt), texts.find(({ titleAt }) => !titleAt)].filter((text) => text !== undefined);
  return {
    layout: withoutPersonalParts(layout),
    gap: spaces && choices.gap !== "auto" ? spaces.gap : choices.gap,
    margin: spaces?.margin ?? choices.margin,
    corners: few(cornersFrom)?.corners ?? choices.corners,
    spacesFrom, cornersFrom,
    photoStyle: choices.photoStyle, collageFrame: choices.collageFrame, lightAndShadow: choices.lightAndShadow, adjustments: choices.adjustments,
    matching: withoutPhoto(choices.matching),
    captionLook: choices.captionLook ?? {},
    // A picture of the person's own is no part of a look, and a photo of the collage stands for the first one.
    background: background.kind === "photo" ? { ...background, photoId: FIRST_PHOTO } : background,
    patternOnTop: choices.patternOnTop,
    texts: samples.map(({ font, color, backing, titleAt, followsBackground, withShadow, hasUsualColor, clearOfPattern }, i): CollageText => ({
      id: `text-${i + 1}`, words: NO_WORDS, x: 0.5, y: 0.5, width: 0.5, size: 0.06, angle: 0, align: "center", font, color, backing,
      ...(clearOfPattern && { clearOfPattern }), ...(titleAt && { titleAt }), ...(followsBackground !== undefined && (titleAt || !followsBackground || hasUsualColor) && { followsBackground: followsBackground && titleAt !== undefined, ...(withShadow && { withShadow }), ...(hasUsualColor && { hasUsualColor }) }),
    })),
  };
}

/** The photos match each other then, and not one of them. */
const withoutPhoto = (matching: CollageChoices["matching"]): CollageChoices["matching"] => ({ ...matching, photoId: null });

/** What the photos form says something, which photo is where or has two places belongs to the collage, and so does the smaller area that shows everybody on its photos. */
function withoutPersonalParts(from: CollageChoices["layout"]): CollageChoices["layout"] {
  const { fit: _, ...layout } = { fit: undefined, ...from };
  if (layout.kind === "grid") {
    const { wide: _, ...rest } = layout; // Found again for the photos that get the look.
    return rest;
  }
  if (layout.kind === "photomosaic") {
    const { known: _, ...rest } = layout;
    return { ...rest, photoId: FIRST_PHOTO, lockedAt: {} };
  }
  if (layout.kind !== "shape") return layout;
  const { words: __, drawn: ___, order: ____, rowsFor: _____, ...rest } = layout;
  return rest;
}

/** The look of a collage under a name. */
export function lookToSave(choices: CollageChoices, name: string): SavedLook {
  const { background, ...look } = lookIn(choices);
  const kept: LookChoices = background.kind === "image" ? look : { ...look, background };
  return readLook({
    id: newLookId(), name, format: formatFor(kept), parts: Object.fromEntries(Object.keys(kept).map((part) => [part, partNames[part as Part]])),
    choices: JSON.parse(JSON.stringify(writtenDown(kept as CollageChoices))) as unknown,
  })!;
}

const fieldsOf = (value: unknown) => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Readonly<Record<string, unknown>>) : undefined);

/** The drawing shows the word that somebody wrote, so it goes with the word. */
function withoutDrawnWord(stored: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const choices = fieldsOf(stored.choices), layout = fieldsOf(choices?.layout);
  if (!layout || !Object.hasOwn(layout, "drawn")) return stored;
  const { drawn: _, ...rest } = layout;
  return { ...stored, choices: { ...choices, layout: rest } };
}

/** Checks a look as strictly as a kept collage. A part that can't be used is left out and named. Undefined when it is no look at all. */
export function readLook(value: unknown): SavedLook | undefined {
  const written = fieldsOf(value);
  const stored = written && withoutDrawnWord(written);
  const from = fieldsOf(stored?.choices);
  if (!stored || !from || !isSavedLookId(stored.id)) return undefined;
  const names = fieldsOf(stored.parts) ?? {};
  const known = Object.fromEntries(parts.filter((part) => Object.hasOwn(from, part)).map((part) => [part, from[part]]));
  // Read as if this Quilto had written it: what it doesn't know is found below.
  const read = readCollage({ format: 1, choices: { ...startingChoices, ...known, photoIds: [FIRST_PHOTO] } }, new Set([FIRST_PHOTO]));
  if (read.kind !== "collage") return undefined;
  const asWritten = JSON.parse(JSON.stringify(writtenDown(read.choices))) as Record<string, unknown>;
  const lost = new Set<string>();
  let unknown = 0;
  const choices: Record<string, unknown> = {};
  for (const [part, value] of Object.entries(from)) {
    if (!isPart(part)) {
      if (value !== null && unknown++ <= MOST_NAMED) lost.add(usableName(names[part]) || "something newer"); // One more says that there are more.
    } else if (part === "spacesFrom" || part === "cornersFrom" || isSame(value, asWritten[part])) choices[part] = read.choices[part]; // Another Quilto can have other presets, and the lengths are there.
    else lost.add(partNames[part]);
  }
  // A file can come from anywhere, and what a look never has isn't used from it either.
  const { layout, matching } = choices as LookChoices;
  return { id: stored.id, name: usableName(stored.name) || "My look", stored, lost: [...lost], choices: { ...choices, ...(layout && { layout: withoutPersonalParts(layout) }), ...(matching && { matching: withoutPhoto(matching) }) } };
}
const isPart = (name: string): name is Part => Object.hasOwn(partNames, name);

const letters = new Intl.Segmenter("und", { granularity: "grapheme" });
/** One letter can carry any number of marks. */
const MOST_CODE_UNITS = LONGEST_LOOK_NAME * 8;

/** On one line, without what can't be seen. Only the joiners stay, which hold an emoji or a word together. */
export function usableName(name: unknown): string {
  if (typeof name !== "string") return "";
  const line = name.slice(0, MOST_CODE_UNITS * 4).normalize("NFC").replace(/(?:(?![\u200C\u200D])[\p{Cc}\p{Cf}\s])+/gu, " ").trim();
  if (!/[^\u200C\u200D\s]/u.test(line)) return "";
  let usable = "";
  for (const { segment, index } of letters.segment(line)) {
    if (index + segment.length > MOST_CODE_UNITS || lengthOf(usable) >= LONGEST_LOOK_NAME) break;
    usable += segment;
  }
  return usable.trim();
}
const lengthOf = (text: string) => [...letters.segment(text)].length;

/** For a sentence. A file can name any number of parts. */
export const namedOf = (lost: readonly string[]): readonly string[] => [...lost.slice(0, MOST_NAMED).map((name) => (lengthOf(name) > 24 ? `${name.slice(0, 23)}…` : name)), ...(lost.length > MOST_NAMED ? ["more"] : [])];

/** What changes when a collage gets this look. `photoCount` is how many photos it has. */
export function changesFrom({ choices: look }: SavedLook, current: CollageChoices, photoCount: number): Partial<CollageChoices> {
  const { layout, background, patternOnTop, texts, collageFrame, spacesFrom, cornersFrom } = look;
  const spacesOfLook = arrangementOf(spacesFrom ?? null), cornersOfLook = arrangementOf(cornersFrom ?? null);
  const firstPhoto = current.photoIds[0];
  const spaces = { gap: look.gap ?? current.gap, margin: look.margin ?? current.margin, spacesFrom: spacesFrom ?? null };
  const followed = spacesOfLook && spacesOf(spacesOfLook, photoCount);
  return {
    ...withoutFormerLook(current),
    fromLook: partsFromLook.filter((part) => (part === "collageFrame" && current.keepBackground ? current.fromLook.includes(part) : look[part] !== undefined && !isSame(look[part], startingChoices[part]))),
    ...(look.corners !== undefined && { corners: cornersOfLook ? spacesOf(cornersOfLook, photoCount).corners : look.corners, cornersFrom: cornersFrom ?? null }),
    ...(look.photoStyle && { photoStyle: look.photoStyle }), ...(look.adjustments && { adjustments: look.adjustments }), ...(look.matching && { matching: look.matching }), ...(look.captionLook && { captionLook: look.captionLook }),
    ...(look.lightAndShadow !== undefined && { lightAndShadow: look.lightAndShadow }),
    ...(texts && { texts: withLookOf(texts, current) }),
    ...(!current.keepLayout && {
      ...spaces, ...(followed && { margin: followed.margin, ...(spaces.gap !== "auto" && { gap: followed.gap }) }),
      ...(layout && { isFreeform: false, layout: layout.kind === "photomosaic" ? { ...layout, photoId: photoInMosaic(current) ?? firstPhoto ?? "" } : layout }),
    }),
    ...(!current.keepBackground && {
      ...(collageFrame !== undefined && { collageFrame }), ...(patternOnTop !== undefined && { patternOnTop }),
      ...(background && (background.kind !== "photo" || firstPhoto) && { background: background.kind === "photo" ? { ...background, photoId: firstPhoto! } : background }),
    }),
  };
}

const photoInMosaic = ({ layout, photoIds }: CollageChoices) => (layout.kind === "photomosaic" && photoIds.includes(layout.photoId) ? layout.photoId : undefined);

/** The words, places and sizes stay. A title looks like the look's title, and the others like its other text. */
function withLookOf(samples: readonly CollageText[], { texts, size }: CollageChoices): readonly CollageText[] {
  return texts.map((text) => {
    const sample = samples.find(({ titleAt }) => (titleAt === undefined) === (text.titleAt === undefined));
    if (!sample) return text;
    const { followsBackground: _, withShadow: __, hasUsualColor: ___, clearOfPattern: ____, ...rest } = text;
    const { font, color, backing, followsBackground, withShadow, hasUsualColor, clearOfPattern } = sample;
    return { ...(font === rest.font ? rest : withFont(rest, font, canvasOf(size))), color, backing, ...(followsBackground !== undefined && { followsBackground }), ...(withShadow && { withShadow }), ...(hasUsualColor && { hasUsualColor }), ...(clearOfPattern && { clearOfPattern }) };
  });
}

/** The looks on this device, the newest first. */
export function savedLooks(): readonly SavedLook[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(stored) ? stored.slice(0, MOST_LOOKS).flatMap((each) => readLook(each) ?? []) : [];
  } catch {
    return [];
  }
}

/** Whether the browser took them. */
export function keepLooks(looks: readonly SavedLook[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(looks.map(({ stored }) => stored)));
    return true;
  } catch {
    return false;
  }
}

export const isStoredLooks = ({ key }: StorageEvent) => key === KEY || key === null;

export const renamed = (look: SavedLook, name: string): SavedLook => ({ ...look, name, stored: { ...look.stored, name } });

// Files

/** Phones only hand a file with a well-known ending to other apps. */
const FILE_ENDING = ".quilto-look.txt";
export const isLookFile = ({ name }: File) => /\.quilto-look\b[^.]*(\.txt)?$/i.test(name);

export const lookFile = ({ name, stored }: SavedLook): File => new File([JSON.stringify({ kind: "quilto look", ...stored }, null, 1)], `${name.replace(/[\\/:*?"<>|.]/g, " ").trim() || "My look"}${FILE_ENDING}`, { type: "text/plain" });

/** With an id of its own, or it would take the place of the look that it came from. */
export async function lookFrom(file: File): Promise<SavedLook | undefined> {
  if (file.size > MOST_LOOK_BYTES) return undefined;
  try {
    const { kind, id: _, name, format, parts: names, choices } = fieldsOf(JSON.parse(await file.text())) ?? {};
    const look = kind === "quilto look" ? readLook({ id: newLookId(), name, format, parts: names, choices }) : undefined;
    JSON.stringify(look?.stored); // It has to be written with the others.
    return look;
  } catch {
    return undefined;
  }
}

/** It can look different here, although nothing is missing. */
export const isFromNewer = ({ stored }: SavedLook) => typeof stored.format === "number" && isTooNew(stored.format);
