import { collagePresets, isSame, photoFilters, SUGGESTED_AT_ONCE } from "@quilto/engine";
import type { PresetGroup, SuggestedPreset } from "@quilto/engine";
import { startingChoices } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { startingFrame } from "./collage-frame.ts";
import type { CollageFrame } from "./collage-frame.ts";
import { startingLight } from "./light-and-shadow.ts";
import type { ShadeKind } from "./light-and-shadow.ts";

/** What a suggested preset brings besides its own look, and how its line says it. */
export type Finish = { readonly words: string } & (
  | { readonly kind: "filter"; readonly filterId: string }
  | { readonly kind: "light"; readonly shade: ShadeKind }
  | { readonly kind: "frame"; readonly frame: CollageFrame["kind"] }
);

const filter = (filterId: string, words: string): Finish => ({ kind: "filter", filterId, words });
const light = (shade: ShadeKind, words: string): Finish => ({ kind: "light", shade, words });
const frame = (frame: CollageFrame["kind"], words: string): Finish => ({ kind: "frame", frame, words });

/** What goes with the presets of a group. */
const finishes: Readonly<Record<PresetGroup, Readonly<Record<Finish["kind"], readonly Finish[]>>>> = {
  "On a surface": { filter: [filter("album", "Like an old album"), filter("warm", "Warm filter")], light: [light("palm", "Palm shadow, warm light"), light("window", "Light from a window"), light("branch", "Shadow of a branch")], frame: [frame("line", "With a thin line around"), frame("border", "With a white border")] },
  Calm: { filter: [filter("black-and-white", "All in black and white"), filter("soft", "Soft filter")], light: [light("palm", "Palm shadow, warm light"), light("window", "Light from a window"), light("branch", "Shadow of a branch")], frame: [frame("wood", "In a wooden frame"), frame("line", "With a thin line around"), frame("print", "Like one large print")] },
  Colorful: { filter: [filter("vivid", "Vivid filter"), filter("postcard", "Postcard filter")], light: [light("monstera", "Leaf shadow, warm light"), light("palm", "Palm shadow, warm light")], frame: [frame("mac", "In a Mac window"), frame("border", "With a white border"), frame("print", "Like one large print")] },
  Dark: { filter: [filter("matinee", "Matinee film filter"), filter("ink", "Black and white, like ink")], light: [light("blinds", "Light through blinds"), light("window", "Light from a window")], frame: [frame("double", "With a double line around"), frame("border", "With a white border")] },
  Handmade: { filter: [filter("album", "Like an old album"), filter("postcard", "Postcard filter")], light: [light("branch", "Shadow of a branch"), light("window", "Light from a window")], frame: [frame("wood", "In a wooden frame"), frame("print", "Like one large print")] },
  Occasions: { filter: [filter("warm", "Warm filter"), filter("honey", "Honey filter")], light: [light("curtain", "Light through a curtain"), light("palm", "Palm shadow, warm light")], frame: [frame("border", "With a white border"), frame("wood", "In a wooden frame")] },
};
const presets = new Map(collagePresets.map((preset) => [preset.id, preset]));
/** So that not all photos get the same few looks. */
const placeOf = new Map(collagePresets.map(({ id }, place) => [id, place]));
/** Which groups each looks best with, the best first. */
const groupsFor: Readonly<Record<Finish["kind"], readonly PresetGroup[]>> = {
  light: ["On a surface", "Calm", "Handmade", "Occasions", "Colorful", "Dark"], frame: ["Colorful", "Dark", "Calm", "Handmade", "Occasions", "On a surface"], filter: ["Handmade", "Dark", "On a surface", "Calm", "Occasions", "Colorful"],
};

/** After the first six, three of each six bring more: a light, a frame around the collage and a filter. By preset. */
export function finishesFor(suggested: readonly SuggestedPreset[]): ReadonlyMap<string, Finish> {
  const found = new Map<string, Finish>();
  const own = suggested[0] ? placeOf.get(suggested[0].presetId)! : 0;
  for (let from = SUGGESTED_AT_ONCE; from < suggested.length; from += SUGGESTED_AT_ONCE) {
    const round = from / SUGGESTED_AT_ONCE - 1;
    const free = suggested.slice(from, from + SUGGESTED_AT_ONCE).map(({ presetId }) => presets.get(presetId)!);
    for (const kind of ["light", "frame", "filter"] as const) {
      // Photos in heavy frames of their own don't get another one around all of them.
      const fit = ({ group, photoStyle }: (typeof free)[number]) => groupsFor[kind].indexOf(group) + (kind === "frame" && photoStyle.frame && !["border", "double"].includes(photoStyle.frame.kind) ? 5 : 0);
      const [best] = free.toSorted((one, other) => fit(one) - fit(other));
      if (!best) break;
      free.splice(free.indexOf(best), 1);
      const all = finishes[best.group][kind];
      found.set(best.id, all[(own + round + placeOf.get(best.id)!) % all.length]!);
    }
  }
  return found;
}

/** What it changes on top of the preset's own `changes`. Undefined while it couldn't show, or when it would replace what the person chose. */
export function finishedWith(finish: Finish, choices: CollageChoices, changes: Partial<CollageChoices>): Partial<CollageChoices> | undefined {
  if (choices.keepBackground) return undefined;
  const part = partOf[finish.kind];
  if (!isSame(choices[part], startingChoices[part]) && !choices.fromLook.includes(part)) return undefined;
  return { [part]: broughtBy(finish, changes.background ?? choices.background), fromLook: [...(changes.fromLook ?? []), part] };
}

const partOf = { filter: "adjustments", light: "lightAndShadow", frame: "collageFrame" } as const;

const broughtBy = (finish: Finish, background: CollageChoices["background"]) =>
  finish.kind === "frame" ? startingFrame(finish.frame, background) : finish.kind === "filter" ? photoFilters.find(({ id }) => id === finish.filterId)!.adjustments : startingLight(finish.shade);

/** Whether the collage has all that it brings. */
export const hasFinish = (finish: Finish, choices: CollageChoices): boolean => isSame(choices[partOf[finish.kind]], broughtBy(finish, choices.background));
