import "@ui-sdk/web/segmented-control";
import { adjustmentAmounts, addEffect, adjustPixels, coverCrop, effectOf, isSame, noAdjustments, photoEffects, photoFilters, softCopyOf, speckSize } from "@quilto/engine";
import type { FilterGroup, PhotoAdjustments, PhotoCrop, Surroundings, Thumbnail } from "@quilto/engine";
import { entriesWithout } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { createEffectColorsRow, effectName } from "./effect-colors.ts";
import { readable } from "./kept-originals.ts";
import { smallCopyOf } from "./photo-sample.ts";
import { setText } from "./set-text.ts";
import { onOpenOrClose } from "./section-opening.ts";
import { sayAdjusted, scrollInRow, showFromTop, showWithin, sightOf, slider, summarize } from "./settings.ts";
import type { JoinDrags, SliderChanges } from "./settings.ts";
import { phone } from "./size-settings.ts";

export interface PhotoColorsPanel {
  /** Puts the colors in the controls: those of the picked photo, unless the person chose to change all of them. */
  show(pickedId: string | undefined): void;
  /** Also when nothing changed, because a refused change has to leave its control again. */
  putBack(): void;
  /** While somebody holds the button to compare, all photos or this one are shown as they were. */
  readonly shownAsTheyWere: "all" | string | undefined;
  /** The picked photo, unless the person chose to change all of them. */
  readonly onePhotoId: string | undefined;
}

/** What it starts with when somebody switches it on. */
const USUAL_MATCH = 60;

/** Longest side. A tile is under 90 wide, and screens have up to three pixels in one. */
const TILE_COPY_SIZE = 240;

const original = { id: "original", name: "Original", group: undefined, adjustments: noAdjustments };
/** The other values only come with a filter. */
const sliders = {
  brightness: "Brightness", contrast: "Contrast", highlights: "Highlights", shadows: "Shadows", saturation: "Saturation", warmth: "Warmth", tint: "Tint", fade: "Fade", vignette: "Vignette", grain: "Grain",
} as const satisfies Partial<Record<keyof PhotoAdjustments, string>>;

/**
 * The colors of all photos or of the picked one: ready filters in groups, how strong they are, and sliders to go on from there. `sampleOf` gives a small
 * copy of a photo, which the filters are shown on, and `cropOf` what the collage shows of it. `openSettings` shows the settings where they aren't always in sight.
 */
export function createPhotoColorsPanel(
  editing: Editing, joinDrags: JoinDrags, changesInDrags: SliderChanges, sampleOf: (photoId: string) => Thumbnail | undefined, fileOf: (photoId: string) => File,
  cropOf: (photoId: string) => PhotoCrop | undefined, openSettings: () => void,
  /** Runs when the section opens. */
  onOpen: () => void,
  /** Runs when `shownAsTheyWere` changes. */
  onCompare: () => void,
): PhotoColorsPanel {
  const section = document.querySelector<HTMLDetailsElement>("#photo-colors-section")!;
  const colorsFor = section.querySelector<HTMLElementTagNameMap["ui-segmented-control"]>("#colors-for")!;
  const groups = section.querySelector<HTMLElementTagNameMap["ui-segmented-control"]>("#filter-groups")!;
  const looks = section.querySelector<HTMLElementTagNameMap["ui-segmented-control"]>("#photo-looks")!;
  const effects = section.querySelector<HTMLElementTagNameMap["ui-segmented-control"]>("#photo-effects")!;
  const sameButton = section.querySelector<HTMLButtonElement>("#same-colors")!;
  const seeOriginal = section.querySelector<HTMLButtonElement>("#see-original")!;
  const effectsPart = section.querySelector<HTMLDetailsElement>("#photo-effects-part")!, fineTune = section.querySelector<HTMLDetailsElement>("#photo-adjustments")!;
  effectsPart.open = !phone.matches; // Where there is room, all of them are in sight.
  phone.addEventListener("change", () => !phone.matches && (effectsPart.open = true));
  const note = section.querySelector<HTMLElement>("#own-colors-note")!;
  const noWarmth = section.querySelector<HTMLElement>("#no-warmth")!;
  const animeFor = section.querySelector<HTMLElement>("#anime-part > summary > span")!, animeStyles = section.querySelector<HTMLElement>("#anime-styles")!;
  const tiles = [original, ...photoFilters].map((look) => {
    const item = document.createElement("ui-segmented-control-item");
    item.value = look.id;
    const picture = document.createElement("canvas");
    item.append(picture, look.name);
    return { look, item, picture };
  });
  looks.append(...tiles.map(({ item }) => item));
  const effectTiles = [{ id: "none", name: "None" } as const, ...photoEffects].map(({ id, name }) => {
    const item = document.createElement("ui-segmented-control-item");
    item.value = id;
    const picture = document.createElement("canvas");
    item.append(picture, name);
    return { id, item, picture };
  });
  effects.append(...effectTiles.map(({ item }) => item));
  let group: FilterGroup = "natural";
  let lastGroup: FilterGroup | undefined;
  let picked: string | undefined;
  let isForOne = false;
  let reading: Promise<unknown> = Promise.resolve();
  let sharper: { readonly id: string; copy: Thumbnail | undefined } | undefined;
  /** What each tile was last drawn from. */
  const drawnFrom = new Map<HTMLCanvasElement, readonly unknown[]>();
  let marked: string | undefined;
  /** Whether the marked filter has to come into sight in its row. */
  let isRowDue = true;
  let markedEffect: string | undefined;
  let shownAsTheyWere: "all" | string | undefined;
  /** What the controls were last set for. Most frames change nothing of it, and each write to the page would cost them time. */
  let last: readonly unknown[] = [];

  const ownNow = () => (isForOne && picked !== undefined ? editing.choices.ownAdjustments[picked] : undefined);
  const shownNow = () => ownNow() ?? editing.choices.adjustments;

  function changedTo(adjustments: PhotoAdjustments): Partial<CollageChoices> {
    last = []; // The control shows the change already. Undo can take it back before the next frame.
    if (!isForOne || picked === undefined) return { adjustments };
    return { ownAdjustments: { ...editing.choices.ownAdjustments, [picked]: adjustments } };
  }

  colorsFor.addEventListener("valuechange", (event) => showFor(event.detail.value === "one"));
  document.querySelector("#photo-toolbar [data-photo=colors]")!.addEventListener("click", () => {
    showFor(true);
    section.open = true;
    openSettings();
    showFromTop(section); // It can be open already, but scrolled away.
  });
  sameButton.addEventListener("click", () => {
    editing.change("Same colors as the collage", { ownAdjustments: entriesWithout(editing.choices.ownAdjustments, new Set([picked!])) });
    show();
    colorsFor.querySelector<HTMLElement>("[data-checked]")?.focus(); // The button can't be used now.
  });
  groups.addEventListener("valuechange", (event) => {
    group = event.detail.value as FilterGroup;
    show();
  });
  joinDrags(looks, "Photo colors");
  /** A filter or slider leaves the effect as it is. */
  const withEffectNow = (adjustments: PhotoAdjustments) => {
    const { effect, effectStrength, effectColors } = shownNow();
    return { ...adjustments, effect, effectStrength, ...(effectColors && { effectColors }) };
  };
  looks.addEventListener("valuechange", (event) => editing.change("Photo colors", changedTo(withEffectNow(tiles.find(({ item }) => item.value === event.detail.value)!.look.adjustments))));
  joinDrags(effects, "Photo effect");
  effects.addEventListener("valuechange", (event) => {
    const { effectColors: _, ...others } = shownNow(); // They were chosen for the other effect.
    editing.change("Photo effect", changedTo({ ...others, effect: effectTiles.find(({ id }) => id === event.detail.value)!.id }));
  });
  const effectColorsRow = createEffectColorsRow(editing, shownNow, (label, adjustments) => editing.change(label, changedTo(adjustments)));
  const effectStrength = slider("effect-strength");
  changesInDrags(effectStrength, "Effect strength", (value) => changedTo({ ...shownNow(), effectStrength: value }));
  const strength = slider("filter-strength");
  changesInDrags(strength, "Strength", (value) => changedTo({ ...shownNow(), strength: value }));
  // At strength 0 the photos are as they were, so a slider goes on from there.
  const goingOn = () => (shownNow().strength === 0 ? withEffectNow(noAdjustments) : shownNow());
  const match = slider("match-photos");
  const matchSwitch = section.querySelector<HTMLElement>("#match-switch")!, matchOn = matchSwitch.querySelector<HTMLElementTagNameMap["ui-checkbox"]>("#match-on")!;
  const matchNote = section.querySelector<HTMLElement>("#match-note")!, matchTo = section.querySelector<HTMLButtonElement>("#match-to")!;
  changesInDrags(match, "Match strength", (value) => ({ matching: { ...editing.choices.matching, strength: value } }));
  matchOn.addEventListener("checkedchange", ({ detail }) => {
    editing.change("Match photos", { matching: { ...editing.choices.matching, strength: detail.value === true ? USUAL_MATCH : 0 } });
    show();
  });
  match.addEventListener("focusout", () => requestAnimationFrame(show)); // At 0 it goes away, but not under somebody's finger.
  matchTo.addEventListener("click", () => {
    const { strength, photoId } = editing.choices.matching;
    const isAim = strength > 0 && photoId !== null && (!isForOne || photoId === picked);
    editing.change(isAim ? "Match to all photos" : "Match to this photo", { matching: { strength: strength || USUAL_MATCH, photoId: isAim ? null : picked! } });
    show();
    if (matchTo.hidden) matchOn.focus();
  });
  const controls = (Object.keys(sliders) as (keyof typeof sliders)[]).map((name) => {
    const control = slider(name === "grain" ? "photo-grain" : name);
    changesInDrags(control, sliders[name], (value) => changedTo({ ...goingOn(), [name]: value }));
    return { name, control };
  });
  onOpenOrClose(section, () => {
    if (section.open) onOpen();
    isRowDue = true;
    show();
  });

  onOpenOrClose(effectsPart, () => {
    markedEffect = undefined;
    show();
  });

  function compare(isHeld: boolean): void {
    const now = !isHeld || seeOriginal.hidden ? undefined : isForOne && picked !== undefined ? picked : "all";
    if (now === shownAsTheyWere) return;
    shownAsTheyWere = now;
    onCompare();
  }
  seeOriginal.addEventListener("pointerdown", (event) => compare(event.button === 0));
  seeOriginal.addEventListener("keydown", (event) => {
    if (event.key === " " || event.key === "Enter") compare(true);
  });
  // Letting go counts anywhere.
  for (const end of ["pointerup", "pointercancel", "keyup"] as const) addEventListener(end, () => compare(false), { capture: true });
  addEventListener("blur", () => compare(false)); // Of the window. Pressing the button also takes the focus from another control.
  seeOriginal.addEventListener("contextmenu", (event) => event.preventDefault()); // A long press opens one.

  function showFor(one: boolean): void {
    isForOne = one;
    show();
  }

  function show(): void {
    const { adjustments, ownAdjustments, matching, photoIds } = editing.choices;
    if (picked === undefined) isForOne = false;
    colorsFor.hidden = picked === undefined;
    if (colorsFor.value !== (isForOne ? "one" : "all")) colorsFor.value = isForOne ? "one" : "all";
    sameButton.hidden = !isForOne;
    setText(animeFor, picked === undefined ? "" : isForOne ? "This photo" : "All photos"); // The choice itself is scrolled away there.
    animeStyles.ariaLabel = isForOne ? "Draw this photo as" : "Draw all photos as";
    sameButton.disabled = ownNow() === undefined;
    const ownCount = Object.keys(ownAdjustments).length;
    note.hidden = isForOne || ownCount === 0;
    setText(note, ownCount === 1 ? "One photo has its own colors and keeps them." : `${ownCount} photos have their own colors and keep them.`);

    const shown = shownNow();
    const nameOf = ({ effectColors: _, ...colors }: PhotoAdjustments) => tiles.find(({ look }) => isSame(look.adjustments, { ...colors, strength: 100, effect: "none", effectStrength: noAdjustments.effectStrength }))?.look;
    const current = nameOf(shown);
    // The group follows the filter, but not while somebody looks through the others.
    if (current?.id !== marked && current?.group) group = current.group;
    if (current?.id !== marked) isRowDue = true; // Also the one just pressed, which can be cut by the end of the row.
    marked = current?.id;
    if (groups.value !== group) groups.value = group;
    if (section.open && group !== lastGroup) {
      scrollInRow(groups, groups.querySelector<HTMLElement>(`[value="${group}"]`)!);
      lastGroup = group;
    }
    for (const { look, item } of tiles) if (item.hidden !== (look !== original && look.group !== group)) item.hidden = !item.hidden;
    if (looks.value !== (current?.id ?? null)) looks.value = current?.id ?? null;
    if (section.open && isRowDue) {
      if (current) scrollInRow(looks, tiles.find(({ look }) => look === current)!.item);
      isRowDue = false;
    }
    showWithin(strength, shown.strength, 100);
    strength.hidden = current === original && shown.strength === 100; // So the effects are in sight on a phone.
    const isUnchanged = (colors: PhotoAdjustments) => (nameOf(colors) === original || colors.strength === 0) && (colors.effect === "none" || colors.effectStrength === 0);
    showCompare((matching.strength === 0 || photoIds.length < 2) && isUnchanged(shown) && (isForOne || Object.values(ownAdjustments).every(isUnchanged)));
    const isMatched = matching.strength > 0 && matching.photoId !== null;
    // One photo has none to come closer to.
    matchSwitch.hidden = photoIds.length < 2;
    match.hidden = matchNote.hidden = matchSwitch.hidden || (matching.strength === 0 && !match.contains(document.activeElement));
    matchOn.checked = matching.strength > 0;
    showWithin(match, matching.strength, 100);
    setText(matchNote, isMatched ? (isForOne && matching.photoId === picked ? "The other photos come closer to this one." : "All photos come closer to one of them.") : "Brings light and colors of all photos closer together.");
    matchTo.hidden = matchSwitch.hidden || (!isForOne && !isMatched);
    setText(matchTo, isMatched && (!isForOne || matching.photoId === picked) ? "Match to all photos" : "Match to this photo");
    const isGrey = shown.saturation === -100 && shown.strength === 100;
    noWarmth.hidden = !isGrey;
    for (const { name, control } of controls) {
      control.disabled = false;
      showWithin(control, shown[name], 100);
      control.style.setProperty("--place", `${50 + shown[name] / 2}%`);
      control.disabled = (name === "warmth" || name === "tint") && isGrey;
    }
    // A look that is marked says it all.
    sayAdjusted(fineTune, current ? [] : controls.filter(({ name }) => shown[name] !== 0).map(({ control }) => control));
    if (effects.value !== shown.effect) effects.value = shown.effect;
    if (section.open && effectsPart.open && markedEffect !== shown.effect) scrollInRow(effects, effectTiles.find(({ id }) => id === shown.effect)!.item);
    markedEffect = shown.effect;
    effectStrength.hidden = shown.effect === "none";
    showWithin(effectStrength, shown.effectStrength, 100);
    effectColorsRow.show(shown);
    setText(effectsPart.querySelector("summary > span")!, effectName(shown) ?? "");
    const [filterName, nameOfEffect] = [nameOf(adjustments)?.name ?? "Your own", effectName(adjustments)];
    summarize("photo-colors", !nameOfEffect ? filterName : filterName === original.name ? nameOfEffect : `${filterName}, ${nameOfEffect}`);
    const { sample, crop, photoId = "" } = sampleNow();
    if (sample) drawLooks(sample, showPart(sample, crop), photoId, shown);
    last = [picked, adjustments, ownAdjustments, sample, crop?.faces, crop?.x, crop?.y, matching, photoIds.length];
  }

  /** Only once there is something to compare. What is pressed below it stays where it is. */
  function showCompare(isSame: boolean): void {
    if (seeOriginal.hidden === isSame) return;
    const { panel } = sightOf(fineTune), top = () => fineTune.getBoundingClientRect().top;
    const before = fineTune.open && fineTune.contains(document.activeElement) ? top() : undefined;
    seeOriginal.hidden = isSame;
    if (before !== undefined) panel.scrollTop += top() - before;
  }

  function sampleNow(): { readonly sample?: Thumbnail; readonly crop?: PhotoCrop; readonly photoId?: string } {
    if (!section.open) return {};
    const id = isForOne && picked !== undefined ? picked : editing.choices.photoIds.find(sampleOf);
    if (id === undefined) return {};
    if (sharper?.id !== id) sharpen(id);
    return { sample: sharper?.copy ?? sampleOf(id), crop: cropOf(id), photoId: id };
  }

  /** The sample is too small for a sharp tile, so the photo is read once more, one at a time. Without it, the tiles keep the sample. */
  function sharpen(id: string): void {
    const asked = (sharper = { id, copy: undefined as Thumbnail | undefined });
    reading = reading.then(async () => {
      if (sharper !== asked) return; // Another photo is picked by now.
      const copy = await smallCopyOf(await readable(fileOf(id)), TILE_COPY_SIZE);
      if (sharper !== asked) return;
      asked.copy = copy;
      show();
    }).catch(() => undefined);
  }

  /** The same part as in a frame of this shape in the collage, so with the faces. Gives where its middle is and half its size, in the sample. */
  function showPart({ width, height }: Thumbnail, crop: PhotoCrop | undefined): readonly [number, number, number, number] {
    const [{ clientWidth, clientHeight }] = [tiles[0]!.picture];
    const [x, y, partWidth, partHeight] = coverCrop(width, height, clientWidth || 1, clientHeight || 1, crop && { ...crop, zoom: 1 }, "rectangle");
    const part = (start: number, lost: number) => `${lost > 0 ? (start / lost) * 100 : 50}%`;
    section.style.setProperty("--part", `${part(x, width - partWidth)} ${part(y, height - partHeight)}`);
    return [x + partWidth / 2, y + partHeight / 2, partWidth / 2, partHeight / 2];
  }

  function drawLooks(sample: Thumbnail, [middleX, middleY, halfWidth, halfHeight]: readonly [number, number, number, number], photoId: string, { effect: chosen, effectColors }: PhotoAdjustments): void {
    const place = { middleX, middleY, halfWidth, halfHeight, turn: [1, 0] as const, speckPx: speckSize(sample) };
    const { width, height, pixels } = sample;
    const put = (picture: HTMLCanvasElement, colors: Uint8ClampedArray<ArrayBuffer>) => {
      [picture.width, picture.height] = [width, height];
      // Not on the graphics card, which can lose it.
      picture.getContext("2d", { willReadFrequently: true })!.putImageData(new ImageData(colors, width, height), 0, 0);
    };
    for (const { look, item, picture } of tiles) {
      const from = [sample, look.adjustments.vignette > 0 && `${middleX} ${middleY} ${halfWidth}`];
      if (item.hidden || drawnFrom.get(picture)?.every((value, i) => value === from[i])) continue;
      drawnFrom.set(picture, from);
      const colors = new Uint8ClampedArray(pixels);
      const amounts = adjustmentAmounts(look.adjustments);
      if (amounts) adjustPixels(colors, width, 0, 0, amounts, place);
      put(picture, colors);
    }
    if (!effectsPart.open) return;
    const half = Math.min(halfWidth, halfHeight);
    let around: Surroundings | undefined;
    for (const { id, picture } of effectTiles) {
      const colorsOfTile = id === chosen ? effectColors : undefined, from = [sample, `${middleX} ${middleY} ${halfWidth} ${photoId} ${colorsOfTile?.join() ?? ""}`];
      if (drawnFrom.get(picture)?.every((value, i) => value === from[i])) continue;
      drawnFrom.set(picture, from);
      const colors = new Uint8ClampedArray(pixels), effect = effectOf({ ...noAdjustments, effect: id, ...(colorsOfTile && { effectColors: colorsOfTile }) }, undefined, photoId);
      if (id === "glow") around = { soft: softCopyOf(sample), part: [(middleX - halfWidth) / width, (middleY - halfHeight) / height, (2 * halfWidth) / width, (2 * halfHeight) / height] };
      // Dots as large as on a small photo, or nobody would see them in a tile.
      if (effect) addEffect(colors, width, 0, 0, effect, id === "dots" ? { ...place, speckPx: half / 100 } : place, around);
      put(picture, colors);
    }
  }

  return {
    get shownAsTheyWere() {
      return shownAsTheyWere;
    },
    get onePhotoId() {
      return isForOne ? picked : undefined;
    },
    show(pickedId) {
      const { adjustments, ownAdjustments, matching, photoIds } = editing.choices;
      const { sample, crop } = sampleNow();
      if ([pickedId, adjustments, ownAdjustments, sample, crop?.faces, crop?.x, crop?.y, matching, photoIds.length].every((one, i) => one === last[i])) return;
      // Who picks a photo means that one. Only another photo in its place, such as its anime copy, leaves the choice as it is.
      const isInItsPlace = picked !== undefined && !photoIds.includes(picked);
      if (pickedId !== picked && !(isInItsPlace && pickedId !== undefined)) isForOne = pickedId !== undefined;
      picked = pickedId;
      show();
    },
    putBack: show,
  };
}
