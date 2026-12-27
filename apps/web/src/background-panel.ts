import "@ui-sdk/web/checkbox";
import "@ui-sdk/web/color-picker";
import "@ui-sdk/web/segmented-control";
import "@ui-sdk/web/slider";
import { isSame } from "@quilto/engine";
import type { Background, PatternShape, Thumbnail } from "@quilto/engine";
import { showsAcross } from "./background-across.ts";
import {
  colorOf, glowChoices, gradientChoices, hexOf, isSameChoice, nameOf, patternGroups, photoColorChoices, solid, startingBlur, suggestedChoices, surfaceGroups, tabOf, unadjusted, USUAL_CENTIMETER, withAdjustmentsOf,
} from "./background-choices.ts";
import type { BackgroundChoice, BackgroundTab } from "./background-choices.ts";
import type { BackgroundPictures } from "./background-pictures.ts";
import { patternFrom, patternName } from "./pattern-choices.ts";
import { createPatternPanel } from "./pattern-panel.ts";
import { setText } from "./set-text.ts";
import { onOpenOrClose } from "./section-opening.ts";
import type { SwatchPicture } from "./swatch-drawing.ts";
import { canvasOf, paperUnder, sizeName } from "./collage-choices.ts";
import type { ChosenSize } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { sayAdjusted, scrollInRow, showWithin, slider, summarize } from "./settings.ts";
import type { JoinDrags, Slider } from "./settings.ts";

/** As thick as their distance, these would be a plain color. */
const FILLING_SHAPES: ReadonlySet<PatternShape> = new Set(["lines", "waves", "zigzag", "grid", "gingham"]);
/** What a change of each color of a pattern or glow is called. */
const COLOR_LABELS: Readonly<Record<string, string>> = { shapeColor: "Pattern color", first: "First color", second: "Second color", color: "Color behind" };
/** Photos offered as a background at once, spread over the collage. There can be 1,000. */
const MOST_PHOTOS = 11;

/** The photos the panel can use. */
export interface PanelPhotos {
  /** In collage order. */
  readonly ids: readonly string[];
  /** Some photos have no picture yet. */
  readonly isImporting: boolean;
  readonly pickedId: string | undefined;
  pictureOf(photoId: string): SwatchPicture | undefined;
  nameOf(photoId: string): string;
}

export interface BackgroundPanel {
  /** Puts the background in the controls. */
  show(choices: CollageChoices): void;
  /** An image that is still opening only joins the list, because the person went on with something else. */
  stopOpening(): void;
  /** Whether an image is about to be the background. */
  readonly isOpening: boolean;
  /** Of the image that is being opened. */
  readonly openingName: string | undefined;
  /** Offers the photo that is picked in the collage. */
  showPicked(photoId: string | undefined): void;
  /** Whether the drawings of the pattern on top could be loaded. */
  sayPatternLoaded(isLoaded: boolean): void;
  /** The picture behind the collage was fine once but can't be read any more. */
  sayUnreadable(background: Background): void;
}

/** The background section. A tab only shows choices: the background changes when one of them is chosen. None has just one, so pressing the tab chooses it too. `onOpening` is called when `isOpening` may be another one. */
export function createBackgroundPanel(editing: Editing, joinDrags: JoinDrags, pictures: BackgroundPictures, photos: PanelPhotos, onOpening: () => void, onPhotosMove: () => void): BackgroundPanel {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const section = element("background-tab").closest("details")!;
  const tabs = element<HTMLElementTagNameMap["ui-segmented-control"]>("background-tab");
  const fit = element<HTMLElementTagNameMap["ui-segmented-control"]>("background-fit");
  const part = element<HTMLElementTagNameMap["ui-segmented-control"]>("pattern-part");
  const glowPart = element<HTMLElementTagNameMap["ui-segmented-control"]>("glow-part");
  const acrossRow = element("background-across-row");
  const across = element<HTMLElementTagNameMap["ui-checkbox"]>("background-across");
  const picker = element<HTMLElementTagNameMap["ui-color-picker"]>("background-color");
  const choicesArea = element("background-choices");
  const file = element<HTMLInputElement>("background-file");
  const problem = element("background-problem");
  const [angle, spread, spacing, shapeSize, surfaceSize, blur, grain] = ["angle", "spread", "spacing", "shape-size", "surface-size", "blur", "grain"].map((id) => slider(`background-${id}`)) as [Slider, Slider, Slider, Slider, Slider, Slider, Slider];
  const patternPanel = createPatternPanel(editing, joinDrags, pictures);
  const adjustments = element<HTMLDetailsElement>("background-adjustments");
  const colorItems = [...picker.querySelectorAll<HTMLElementTagNameMap["ui-color-picker-swatch-item"]>("ui-color-picker-swatch-item")];
  const nameOfColor = (hex: string) => colorItems.find((item) => item.value === hex)?.ariaLabel ?? undefined;

  let tab: BackgroundTab = "color";
  /** The tab that was last scrolled into sight. After that, the person can scroll the row as they like. */
  let tabInSight: BackgroundTab | undefined;
  let shown: Background | undefined;
  /** What the swatch next to the section's title shows. */
  let swatchShows: Pick<CollageChoices, "background" | "patternOnTop" | "size"> | undefined;
  let lastColor = "#ffffff";
  let pickedId: string | undefined;
  /** What the choices on screen were made for. */
  let builtFor: string | undefined;
  /** The canvas size for which the small pictures were drawn. */
  let drawnSize: ChosenSize | undefined = "";
  let photoColorsOf: { photos: string; choices: readonly BackgroundChoice[] } = { photos: "", choices: [] };
  /** Whether the photos were searched and have no colors to offer. */
  let hasNoPhotoColors = false;
  /** The tab a background is being chosen from. It stays open, also for a plain color made from the photos. */
  let choosingFrom: BackgroundTab | undefined;
  /** Which image is being read, so that a slow one doesn't replace what was chosen after it. */
  let imagesChosen = 0;
  let opening: File | undefined;
  let swatches: { readonly input: HTMLInputElement; readonly canvas: HTMLCanvasElement; readonly background: Background }[] = [];
  let suggested: typeof swatches = [];
  const addedImages: BackgroundChoice[] = [];
  /** The photos offered last, and all that were in the collage then. */
  let offeredPhotos: { readonly ids: readonly string[]; readonly from: ReadonlySet<string> } = { ids: [], from: new Set() };

  const current = () => editing.choices.background;
  const canvasSize = () => canvasOf(editing.choices.size);

  /** What is chosen now counts, and not an image that is still opening. Returns which one it is. */
  function beginTurn(file?: File): number {
    sayProblem(file ? `Opening “${file.name}”…` : "");
    opening = file;
    onOpening();
    return ++imagesChosen;
  }

  function change(background: Background, label = "Background"): void {
    beginTurn();
    const paper = paperUnder(editing.choices);
    editing.change(label, { background });
    if (!editing.choices.isFreeform && !isSame(paper, paperUnder(editing.choices))) onPhotosMove(); // They lie beside its rings.
  }

  function choose(background: Background, from: BackgroundTab): void {
    tab = choosingFrom = from;
    change(withAdjustmentsOf(current(), background));
    choosingFrom = undefined;
    showControls();
  }

  // Choices

  /** Takes over what `drawn` swatches show, so they aren't blank until they are drawn again. */
  function swatchGroup(name: string, choices: readonly BackgroundChoice[], from: (background: Background) => BackgroundTab, drawn: typeof swatches = []): { grid: HTMLElement; made: typeof swatches } {
    const grid = document.createElement("div");
    grid.className = "swatches";
    const made = choices.map((choice) => {
      const label = document.createElement("label");
      label.title = choice.name;
      const input = document.createElement("input");
      Object.assign(input, { type: "radio", name, ariaLabel: choice.name });
      const before = drawn.find(({ background }) => isSameChoice(background, choice.background));
      const canvas = before?.canvas ?? document.createElement("canvas");
      if (!before) canvas.width = canvas.height = 96;
      label.append(input, canvas);
      input.addEventListener("change", () => choose(choice.background, from(choice.background)));
      grid.append(label);
      if (drawnSize !== editing.choices.size || JSON.stringify(before?.background) !== JSON.stringify(choice.background)) pictures.drawSwatch(canvas, choice.background, canvasSize());
      return { input, canvas, background: choice.background };
    });
    return { grid, made };
  }

  function groupsNow(): readonly (readonly [title: string, choices: readonly BackgroundChoice[]])[] {
    switch (tab) {
      case "gradient": return gradientChoices;
      case "glow": return [["", glowChoices]];
      case "pattern": return patternGroups;
      case "surface": return surfaceGroups;
      case "photo-colors": return [["", withCurrent(photoColorsOf.choices, "Chosen earlier, from other photos")]];
      case "photo": return [["", photoChoices()]];
      case "image": return [["", addedImages]];
      case "none": return [["", [{ name: "Transparent", background: { kind: "transparent" } }]]];
      case "color": return [];
    }
  }

  /** Puts the background that is in use first when it isn't among the choices any more. */
  function withCurrent(choices: readonly BackgroundChoice[], name: string): readonly BackgroundChoice[] {
    const background = current();
    if (tabOf(background) !== tab || choices.some((choice) => isSameChoice(choice.background, background))) return choices;
    return [{ name, background }, ...choices];
  }

  function photoChoices(): readonly BackgroundChoice[] {
    const { ids } = photos;
    const places = new Map(ids.map((id, i) => [id, i]));
    const count = Math.min(MOST_PHOTOS, ids.length);
    const spreadOut = Array.from({ length: count }, (_, i) => ids[Math.floor((i * ids.length) / count)]!);
    // Taking photos away leaves the others where they are.
    const kept = ids.every((id) => offeredPhotos.from.has(id)) ? offeredPhotos.ids.filter((id) => places.has(id)) : [];
    const offeredIds = [...new Set([...kept, ...spreadOut])].slice(0, count).sort((one, other) => places.get(one)! - places.get(other)!);
    offeredPhotos = { ids: offeredIds, from: new Set(ids) };
    const offered = [...new Set([...(pickedId && places.has(pickedId) ? [pickedId] : []), ...offeredIds])].filter((id) => photos.pictureOf(id));
    const color = colorOf(lastColor);
    return withCurrent(offered.map((photoId): BackgroundChoice => ({
      name: `${photos.nameOf(photoId)}${photoId === pickedId ? ", the picked photo" : ""}`,
      background: { kind: "photo", photoId, blur: startingBlur, color, grain: 0 },
    })), "Chosen earlier, no longer in the collage");
  }

  /** Changes when photos come or go, or their pictures are ready. */
  function photosNow(): string {
    return `${photos.isImporting} ${photos.ids.join()}`;
  }

  function buildChoices(): void {
    const needed = `${tab} ${tab === "photo" ? `${pickedId} ${photosNow()}` : ""} ${tab === "photo" || tab === "image" ? sizeName(editing.choices.size) : ""}`;
    // Undo can bring back a background that isn't in the list any more.
    const isMissing = (tab === "photo" || tab === "photo-colors") && tabOf(current()) === tab && !swatches.some(({ background }) => isSameChoice(background, current()));
    if (builtFor === needed && !isMissing) return;
    const hadFocus = choicesArea.contains(document.activeElement);
    builtFor = needed;
    const drawn = swatches;
    swatches = [];
    const made = groupsNow().map(([title, choices]) => {
      const { grid, made } = swatchGroup("background", choices, () => tab, drawn);
      swatches.push(...made);
      if (!title) return grid;
      const group = document.createElement("div");
      group.className = "swatch-group";
      const heading = document.createElement("h2");
      heading.textContent = title;
      group.append(heading, grid);
      return group;
    });
    drawnSize = editing.choices.size;
    choicesArea.replaceChildren(...made);
    choicesArea.hidden = swatches.length === 0;
    if (hadFocus) (swatches.find(({ background }) => isSameChoice(background, current())) ?? swatches[0])?.input.focus();
  }

  async function findPhotoColors(): Promise<void> {
    const asked = photosNow();
    if (photos.isImporting || photoColorsOf.photos === asked) return;
    photoColorsOf = { photos: asked, choices: photoColorsOf.choices };
    const samples = photos.ids.map((id) => photos.pictureOf(id)?.sample).filter((sample): sample is Thumbnail => sample !== undefined);
    const choices = samples.length > 0 ? photoColorChoices(await pictures.findColors(samples)) : [];
    if (photoColorsOf.photos !== asked) return;
    photoColorsOf = { photos: asked, choices };
    hasNoPhotoColors = samples.length > 0 && choices.length === 0;
    if (tab === "photo-colors") builtFor = undefined;
    showControls();
  }

  // Controls

  function showControls(): void {
    if (!section.open) return;
    patternPanel.show(editing.choices);
    const background = current();
    void findPhotoColors();
    if (suggested.length === 0) {
      const { grid, made } = swatchGroup("suggested-background", suggestedChoices, tabOf);
      element("suggested-backgrounds").replaceChildren(...grid.children);
      suggested = made;
    }
    // Also while the colors are being found, so that nothing below moves when they are.
    showTab("photo-colors", (photos.ids.length > 0 && !hasNoPhotoColors) || tabOf(background) === "photo-colors");
    showTab("photo", photos.ids.length > 0 || background.kind === "photo");
    if (tabs.value !== tab) tabs.value = tab;
    const isOpening = tabInSight !== tab;
    if (isOpening) scrollToTab();
    buildChoices();
    for (const swatch of [...swatches, ...suggested]) swatch.input.checked = isSameChoice(swatch.background, background);
    const chosen = isOpening && swatches.find(({ input }) => input.checked)?.input.parentElement;
    if (chosen) scrollInRow(chosen.parentElement!, chosen); // On a small screen each group is one row.

    element("background-image").hidden = tab !== "image";
    setText(element("choose-background"), addedImages.length > 0 ? "Choose another image" : "Choose an image");
    fit.hidden = !(tab === "image" && background.kind === "image");
    if (background.kind === "image" && fit.value !== background.fit) fit.value = background.fit;
    part.hidden = !(tab === "pattern" && background.kind === "pattern");
    glowPart.hidden = !(tab === "glow" && background.kind === "glow");
    showColor(background);
    showNote();
    acrossRow.hidden = !editing.choices.pages || !showsAcross(editing.choices);
    if (across.checked !== editing.choices.isBackgroundAcross) across.checked = editing.choices.isBackgroundAcross;
    showSliders(background);
  }

  const itemOf = (value: BackgroundTab) => tabs.querySelector<HTMLElementTagNameMap["ui-segmented-control-item"]>(`[value=${value}]`)!;

  /** On a small screen the tabs are in one row, with room for its faded end. */
  function scrollToTab(): void {
    tabInSight = tab;
    scrollInRow(tabs, itemOf(tab));
  }

  function showTab(value: BackgroundTab, isUseful: boolean): void {
    const item = itemOf(value);
    if (item.hidden === isUseful) tabInSight = undefined; // The others move.
    item.hidden = !isUseful;
    item.disabled = !isUseful;
    if (!isUseful && tab === value) tab = tabOf(current());
  }

  function showColor(background: Background, chosenPart = String((tab === "glow" ? glowPart : part).value)): void {
    if (background.kind === "solid") lastColor = hexOf(background.color);
    const isUsed = tab === "color" ? background.kind === "solid" : background.kind === tab;
    picker.hidden = !(tab === "color" || (isUsed && (tab === "pattern" || tab === "glow" || tab === "surface" || showsColorBehind(background))));
    picker.toggleAttribute("data-unused", !isUsed);
    const color = background.kind === "pattern" && tab === "pattern" ? hexOf(background[chosenPart as "color" | "shapeColor"])
      : background.kind === "glow" && tab === "glow" ? hexOf(background[chosenPart as "color" | "first" | "second"])
      : (background.kind === "image" || background.kind === "surface") && tab === background.kind ? hexOf(background.color) : lastColor;
    if (picker.value.slice(0, 7).toLowerCase() !== color) picker.value = color;
  }

  /** Covering the canvas, an image without clear parts hides its color. */
  function showsColorBehind(background: Background): boolean {
    return background.kind === "image" && (background.fit === "contain" || pictures.hasClearParts(background.imageId));
  }

  function showNote(): void {
    const note = {
      "photo-colors": "Made from the main colors in your photos. The one you choose stays the same when photos come or go.",
      "photo": photos.ids.length > MOST_PHOTOS ? "To use another photo, pick it in the collage. It then comes first here." : "",
      "image": showsColorBehind(current()) ? "The color shows wherever the image doesn’t." : "It stays on this device, like your photos.",
      "none": "The squares only mark what is see-through.",
    }[tab as string] ?? "";
    setText(element("background-note"), note);
    element("background-note").hidden = note === "";
  }

  function valuesOf(background: Background): readonly (readonly [Slider, number | undefined, number?])[] {
    const values: [Slider, number | undefined, number?][] = [
      [angle, "angle" in background ? background.angle : undefined, background.kind === "pattern" ? 180 : 360],
      [surfaceSize, "centimeter" in background ? background.centimeter / USUAL_CENTIMETER * 100 : undefined],
      [spread, "radius" in background ? background.radius * 100 : undefined],
      [spacing, "spacing" in background ? background.spacing : undefined],
      [shapeSize, "size" in background ? background.size * 100 : undefined, background.kind === "pattern" && FILLING_SHAPES.has(background.shape) ? 90 : 100],
      [blur, "blur" in background ? background.blur * 100 : undefined],
      [grain, "grain" in background ? background.grain * 100 : undefined],
    ];
    return values.map(([control, value, max]) => [control, value === undefined ? undefined : Math.round(value), max]);
  }

  function showSliders(background: Background): void {
    const values = valuesOf(background);
    for (const [control, value, max] of values) {
      control.hidden = value === undefined;
      if (value !== undefined) showWithin(control, value, max ?? control.max ?? 100);
    }
    const sizeLabel = background.kind === "pattern" && (background.shape === "linen" || background.shape === "paper") ? "Strength" : "Size";
    setText(shapeSize.querySelector("span")!, sizeLabel);
    shapeSize.querySelector("ui-slider-thumb")!.ariaLabel = sizeLabel;
    adjustments.hidden = background.kind === "transparent";
    const usual = valuesOf(unadjusted(background));
    sayAdjusted(adjustments, values.flatMap(([control, value], i) => (value === undefined || value === usual[i]![1] ? [] : [control])));
  }

  function sayProblem(text: string): void {
    problem.textContent = text;
    problem.hidden = text === "";
    if (text) problem.scrollIntoView({ block: "nearest" });
  }

  // What the person does

  function adjustWith(control: Slider, label: string, adjusted: (value: number) => Partial<Background>): void {
    joinDrags(control, label);
    control.addEventListener("valuechange", (event) => {
      if (!control.hidden) change({ ...current(), ...adjusted(Number(event.detail.value)) } as Background, label);
    });
  }
  adjustWith(angle, "Background angle", (value) => ({ angle: value }));
  adjustWith(spread, "Background spread", (value) => ({ radius: value / 100 }));
  adjustWith(spacing, "Pattern spacing", (value) => ({ spacing: value }));
  adjustWith(shapeSize, "Pattern size", (value) => ({ size: value / 100 }));
  adjustWith(surfaceSize, "Surface size", (value) => ({ centimeter: value / 100 * USUAL_CENTIMETER }));
  adjustWith(blur, "Background blur", (value) => ({ blur: value / 100 }));
  adjustWith(grain, "Film grain", (value) => ({ grain: value / 100 }));
  angle.format = (value: number) => `${value}°`;
  for (const control of [spread, shapeSize, surfaceSize, blur, grain]) control.format = (value: number) => `${value}%`;

  // The library calls Sand "light grayish yellow".
  for (const item of colorItems) item.querySelector("button")!.setAttribute("aria-labelledby", item.id);
  joinDrags(picker, colorLabel);
  // Going through the choices with a held arrow key is one step too.
  for (const choices of [choicesArea, element("suggested-backgrounds")]) joinDrags(choices, "Background");
  picker.addEventListener("valuechange", (event) => changeColor(event.detail.value.slice(0, 7).toLowerCase()));
  // The picker says nothing when the color it already has is chosen, but it may not be the background yet.
  for (const item of colorItems) item.addEventListener("click", () => changeColor(item.value!));

  /** What the next change of the color is called. */
  function colorLabel(): string {
    const changed = tab === current().kind && (tab === "pattern" ? part : tab === "glow" ? glowPart : undefined);
    return changed ? COLOR_LABELS[changed.value as string]! : "Background";
  }

  function changeColor(hex: string): void {
    const background = current();
    if (tab === "pattern" && background.kind === "pattern") change({ ...background, [part.value as string]: colorOf(hex) }, colorLabel());
    else if (tab === "glow" && background.kind === "glow") change({ ...background, [glowPart.value as string]: colorOf(hex) }, colorLabel());
    else if ((tab === "image" || tab === "surface") && background.kind === tab) change({ ...background, color: colorOf(hex) });
    else choose(solid(hex), "color");
  }

  tabs.addEventListener("valuechange", (event) => {
    tab = event.detail.value as BackgroundTab;
    showControls();
  });
  // Not when the arrow keys only pass it.
  const noneTab = tabs.querySelector<HTMLElement>("[value=none]")!;
  noneTab.addEventListener("click", chooseNone);
  noneTab.addEventListener("keydown", ({ key }) => {
    if (key === "Enter" || key === " ") chooseNone();
  });

  function chooseNone(): void {
    choose({ kind: "transparent" }, "none");
  }

  for (const control of [part, glowPart]) control.addEventListener("valuechange", ({ detail }) => showColor(current(), String(detail.value))); // The control has it only after this.
  fit.addEventListener("valuechange", (event) => {
    const background = current();
    if (background.kind === "image") change({ ...background, fit: event.detail.value as "cover" | "contain" | "tile" });
  });
  across.addEventListener("checkedchange", (event) => editing.change("Background across pages", { isBackgroundAcross: event.detail.value === true }));
  onOpenOrClose(section, () => {
    tabInSight = undefined;
    showControls();
  });

  element("choose-background").addEventListener("click", () => file.click());
  file.addEventListener("change", async () => {
    const chosen = file.files?.[0];
    file.value = ""; // So choosing the same file again counts as a change.
    if (!chosen) return;
    const turn = beginTurn(chosen);
    const imageId = await pictures.addImage(chosen);
    if (imageId) {
      addedImages.push({ name: chosen.name, background: { kind: "image", imageId, fit: "cover", blur: 0, color: colorOf(lastColor), grain: 0 } });
      builtFor = undefined;
    }
    if (turn !== imagesChosen) return showControls();
    if (imageId) return choose(addedImages.at(-1)!.background, "image");
    beginTurn();
    sayProblem(`“${chosen.name}” couldn’t be opened. Choose a picture such as a JPEG, PNG or WebP file.`);
  });

  return {
    show({ background, patternOnTop, size }) {
      if (background.kind === "image" && !addedImages.some((added) => isSameChoice(added.background, background))) {
        addedImages.push({ name: pictures.imageName(background.imageId), background }); // From an earlier visit.
        builtFor = undefined;
      }
      if (shown && tabOf(shown) !== tabOf(background)) tab = choosingFrom ?? tabOf(background);
      const name = nameOf(background, nameOfColor);
      summarize("background", patternOnTop ? `${name}, ${patternName(patternOnTop.pattern).toLowerCase()}` : name);
      shown = background;
      // Nothing but the collage is drawn during a drag. Letting go comes back here.
      if (!editing.history.gesture && (swatchShows?.background !== background || swatchShows.patternOnTop !== patternOnTop || swatchShows.size !== size)) {
        swatchShows = { background, patternOnTop, size };
        pictures.drawSwatch(element("background-swatch") as HTMLCanvasElement, background, canvasOf(size), patternOnTop ? patternFrom(patternOnTop, background, canvasOf(size)) : undefined);
      }
      showControls();
    },
    stopOpening: () => void beginTurn(),
    get isOpening() {
      return opening !== undefined;
    },
    get openingName() {
      return opening?.name;
    },
    showPicked(photoId) {
      if (photoId === pickedId) return;
      pickedId = photoId;
      if (tab === "photo") showControls();
    },
    sayPatternLoaded: patternPanel.sayLoaded,
    sayUnreadable(background) {
      const name = background.kind === "image" ? pictures.imageName(background.imageId) : background.kind === "photo" ? photos.nameOf(background.photoId) : "";
      sayProblem(`“${name}” can’t be read any more, so a small copy is shown.`);
    },
  };
}
