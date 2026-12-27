import "@ui-sdk/web/segmented-control";
import "@ui-sdk/web/slider";
import { isSame, largeSizeLimits } from "@quilto/engine";
import type { FeatureLayout, Layout, Outline, Placements } from "@quilto/engine";
import { createAdjustPanel } from "./adjust-panel.ts";
import type { BackgroundPanel } from "./background-panel.ts";
import { writeOnButton } from "./button-words.ts";
import { largeInFront, photomosaicIn, shapeIn, sizeName } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import type { Freeform } from "./freeform.ts";
import type { PhotomosaicPanel } from "./photomosaic-panel.ts";
import { createCollageFramePanel } from "./collage-frame-panel.ts";
import { createFramesSection } from "./frames-section.ts";
import type { FramesOf } from "./frames-section.ts";
import type { FrameWords } from "./frame-kinds.ts";
import { createLightAndShadowPanel } from "./light-and-shadow-panel.ts";
import type { CollageInLight } from "./light-and-shadow-panel.ts";
import { createPhotoStylePanel } from "./photo-style-panel.ts";
import type { OtherCanvas } from "./other-canvas.ts";
import { setText } from "./set-text.ts";
import { keepRowsCut } from "./section-heights.ts";
import { onOpenOrClose } from "./section-opening.ts";
import { createSizeSettings } from "./size-settings.ts";
import type { ArrowDates } from "./arrow-dates.ts";
import { createShapePanel, shapeToStart } from "./shape-panel.ts";
import { isShown } from "./shown.ts";
import { scrollOverSliders } from "./touch-scroll.ts";
import type { NumberField } from "./typed-number.ts";

const MOST_ROWS_OR_COLUMNS = 60;
/** The keys that move a slider. */
const SLIDER_KEYS = /^(Arrow|Page|Home|End)/;

type LayoutKind = Layout["kind"];

/** `name` is on the layout's button. `counts` is what its slider sets, if it has one. */
const layouts: Record<LayoutKind, { name: string; counts?: "Rows" | "Columns"; withCount(count: number | "auto"): Layout }> = {
  grid: { name: "Grid", counts: "Columns", withCount: (columns) => ({ kind: "grid", columns }) },
  justified: { name: "Rows", counts: "Rows", withCount: (rows) => ({ kind: "justified", rows }) },
  masonry: { name: "Columns", counts: "Columns", withCount: (columns) => ({ kind: "masonry", columns }) },
  mosaic: { name: "Patchwork", withCount: () => ({ kind: "mosaic", seed: 3 }) },
  feature: { name: "Large photos", withCount: () => ({ kind: "feature", at: "corner" }) },
  scatter: { name: "Scatter", withCount: () => ({ kind: "scatter" }) },
  honeycomb: { name: "Honeycomb", withCount: () => ({ kind: "honeycomb", isCentered: true }) },
  circles: { name: "Circles", withCount: () => ({ kind: "circles", isCentered: true }) },
  shape: { name: "Shape", withCount: shapeToStart },
  // Which photo they form is up to the panel, which has the photos.
  photomosaic: { name: "Photomosaic", withCount: () => ({ kind: "photomosaic", photoId: "", seed: 1, likeness: 0, gap: 0, corners: 0, lockedAt: {} }) },
};

export const layoutNames = Object.fromEntries(Object.entries(layouts).map(([kind, { name }]) => [kind, name])) as Record<LayoutKind, string>;

/** Joins a slider to `editing`: everything between pressing it and letting go is one undo step with this label. */
export type SliderChanges = (control: Slider, label: string, changed: (value: number) => Partial<CollageChoices>) => void;

export interface Settings {
  readonly changesInDrags: SliderChanges;
  readonly joinDrags: JoinDrags;
  /** Puts the choices in the controls. Every slider stops where a bigger number would no longer change it. */
  show(choices: CollageChoices, drawn: DrawnLayout): void;
  /** Opens the field of these words on the frame around the collage. */
  typeOnFrame(id: FrameWords["id"]): void;
  /** Opens the section Frames at those around each photo, or at the one around the collage. */
  openFrames(side: FramesOf): void;
  /** Opens the field for the number or letters that photos form. */
  writeLetters(): void;
  /** As its button in Layout does. */
  startPhotomosaic(): void;
}

/** What the layout made of the choices. */
export interface DrawnLayout {
  /** One for each tile, so a photomosaic has each photo several times. */
  readonly ids: readonly string[];
  readonly photoCount: number;
  readonly placements: Placements;
  readonly rowsOrColumns: number;
  /** The choices have changed since, and the next frame has the new layout. */
  readonly isOutdated?: boolean;
  /** The first photo is in the top left corner. */
  readonly startsInCorner: boolean;
  /** Every size of the large photos that there is room for, from small to large, found in parts, because all of it takes longer than a frame. */
  readonly largeSizes: () => Iterator<undefined, readonly number[]>;
  readonly outline: Outline;
}

/** After this long, finding the sizes lets a frame in between. */
const PART_MS = 10;


/** The settings panel. `onLayout` runs when another layout or size was chosen. Every step of a slider drag changes the collage, and the whole drag is one undo step. */
export function createSettings(
  editing: Editing, freeform: Freeform, otherCanvas: OtherCanvas, arrowDates: ArrowDates, createBackgroundPanel: (joinDrags: JoinDrags) => BackgroundPanel,
  createPhotomosaicPanel: (changesInDrags: SliderChanges) => PhotomosaicPanel, onLayout: () => void, collageInLight: CollageInLight,
): Settings {
  const layout = document.querySelector<SegmentedControl>("#layout")!;
  const count = slider("count");
  const largeAt = document.querySelector<SegmentedControl>("#large-at")!;
  const largeSize = slider("large-size");
  /** The slider goes from one of them to the next, and is at 0 for the usual one. Until they are found, it has the last ones. */
  let largeSizesFound: readonly number[] = Array.from({ length: largeSizeLimits.max - largeSizeLimits.min + 1 }, (_, i) => largeSizeLimits.min + i);
  const largeSizeAt = (step: number) => largeSizesFound[largeSizesFound.indexOf(0) + step] ?? 0;
  const showLargeSizes = () => {
    largeSize.format = (step) => {
      const size = largeSizeAt(step);
      return size === 0 ? "Usual" : size > 0 ? `+${size}` : `${size}`;
    };
  };
  showLargeSizes();
  const countLabel = document.querySelector<HTMLElement>("#count-label")!;
  let largeSizesTimer: ReturnType<typeof setTimeout> | undefined;
  /** Finds the sizes for the slider for the large photos. */
  let findLargeSizes: (() => void) | undefined;
  let isLargeSizeInSight = false;
  let shownCount = "";
  let shownPhotoCount = 0;
  let layoutInSight = "";
  /** The key that began the current drag. */
  let heldKey: string | undefined;
  /** The open drag is one of these controls'. Photo drags end by themselves. */
  let isDragging = false;

  layout.addEventListener("valuechange", (event) => {
    if (event.detail.value === "freeform") return freeform.start();
    const { name, withCount } = layouts[event.detail.value as LayoutKind];
    const layout = event.detail.value === "feature" ? layoutWithLarge() : event.detail.value === "photomosaic" ? photomosaicPanel.layoutToStart() : withCount("auto"); // It is still where it was the last time.
    editing.change(`${name} layout`, { layout, isFreeform: false, arrangement: freeform.kept, isMissingFine: false });
    onLayout();
  });
  const startPhotomosaic = () => {
    editing.change(`${layouts.photomosaic.name} layout`, { layout: photomosaicPanel.layoutToStart(), isFreeform: false, arrangement: freeform.kept, isMissingFine: false });
    onLayout();
  };
  // Strips are a grid too, so it is marked already and sends no change.
  const leaveStrips = () => {
    const { layout, isFreeform } = editing.choices;
    if (isFreeform || layout.kind !== "grid" || !layout.strips) return;
    editing.change("Grid layout", { layout: layouts.grid.withCount("auto"), isMissingFine: false });
    onLayout();
  };
  const grid = layout.querySelector<HTMLElement>("[value=grid]")!;
  grid.addEventListener("click", leaveStrips);
  grid.addEventListener("keydown", ({ key }) => (key === " " || key === "Enter") && leaveStrips());
  largeAt.addEventListener("valuechange", (event) => {
    editing.change("Place of the large photos", { layout: largeIn(event.detail.value, lastLarge.size) });
    onLayout();
  });
  const sizeSettings = createSizeSettings(editing, joinDrags, otherCanvas, onLayout);
  const showSizeButton = document.querySelector<HTMLButtonElement>("#show-size")!;

  changesInDrags(count, "Rows or columns", (value) => {
    const { layout } = editing.choices;
    return { layout: layout.kind === "grid" ? { ...layout, columns: value || "auto" } : layouts[layout.kind].withCount(value || "auto") };
  });
  changesInDrags(largeSize, "Size of the large photos", (value) => ({ layout: largeIn(lastLarge.at, largeSizeAt(value)) }));
  const photomosaicPanel = createPhotomosaicPanel(changesInDrags);
  const shapePanel = createShapePanel(editing, otherCanvas, arrowDates);
  const photoStylePanel = createPhotoStylePanel(editing, joinDrags);
  const adjustPanel = createAdjustPanel(editing, joinDrags, changesInDrags);
  const framesSection = createFramesSection();
  const collageFramePanel = createCollageFramePanel(editing, joinDrags, changesInDrags, framesSection);
  const lightAndShadowPanel = createLightAndShadowPanel(editing, joinDrags, changesInDrags, collageInLight);
  const backgroundPanel = createBackgroundPanel(joinDrags);
  // Safari before 17.2 and Firefox before 130 don't close the others by themselves.
  const sections = document.querySelectorAll<HTMLDetailsElement>("aside > details");
  if (!("name" in HTMLDetailsElement.prototype)) for (const section of sections) onOpenOrClose(section, () => {
    if (section.open) for (const other of sections) if (other !== section) other.open = false;
  });
  const cutRow = keepRowsCut(document.querySelector("aside")!);
  // Last, when the panels have filled their sections, so it moves only once.
  for (const section of document.querySelectorAll<HTMLDetailsElement>("aside > details, .adjust")) onOpenOrClose(section, () => queueMicrotask(() => {
    if (!section.open) return;
    cutRow();
    showFromTop(section);
    // Where the section scrolls in itself, its name stays in sight, so it can begin at what is chosen.
    const choices = getComputedStyle(section).overflowY === "auto" && choicesWithLine.find(([id]) => section.querySelector(`#${id} [data-checked]`)?.getClientRects().length);
    if (choices) uncoverChosen(choices);
  }));
  keepChosenInSight();
  // On a phone the layouts are in one row. This also runs when it comes into sight and when the window changes.
  new ResizeObserver(showLayoutInRow).observe(layout);
  scrollOverSliders(document.querySelectorAll<HTMLElement>("ui-slider-control, ui-color-picker-slider, ui-color-picker-area"));

  function showLayoutInRow(): void {
    scrollInRow(layout, layout.querySelector(`[value=${layout.value}]`)!);
  }

  function changesInDrags(control: Slider, label: string, changed: (value: number) => Partial<CollageChoices>): void {
    joinDrags(control, label);
    control.addEventListener("valuechange", (event) => editing.change(label, changed(Number(event.detail.value))));
  }

  function endDrag(): void {
    if (isDragging) editing.endDrag();
    isDragging = false;
    findLargeSizes?.();
  }

  /** Everything between pressing and letting go is one undo step, also for a key that is held down. */
  function joinDrags(control: HTMLElement, label: string | (() => string)): void {
    const startDrag = (key?: string) => {
      heldKey = key;
      isDragging = true;
      editing.startDrag(typeof label === "string" ? label : label());
    };
    control.addEventListener("pointerdown", () => startDrag(), { capture: true });
    control.addEventListener("keydown", (event) => {
      if (event.repeat || editing.history.gesture || !SLIDER_KEYS.test(event.key) || !(event.target as HTMLElement).matches("[type=range], [type=radio], [role=radio], [role=slider], ui-number-input input")) return;
      startDrag(event.key);
    }, { capture: true });
  }
  for (const end of ["pointerup", "pointercancel"] as const) addEventListener(end, endDrag);
  // The part of the panel around it, because the slider is hidden where only one size fits.
  new IntersectionObserver((entries) => {
    isLargeSizeInSight = entries.at(-1)!.isIntersecting;
    if (isLargeSizeInSight) findLargeSizes?.();
  }).observe(document.querySelector("#large-photo")!);
  addEventListener("keyup", (event) => {
    if (event.key === heldKey) endDrag();
  });
  addEventListener("blur", () => setTimeout(endDrag)); // The slider sends its last change on blur too.

  return {
    typeOnFrame: collageFramePanel.startTyping,
    openFrames: framesSection.open,
    changesInDrags,
    joinDrags,
    writeLetters: () => shapePanel.write(),
    startPhotomosaic,
    show(choices, { photoCount, placements, rowsOrColumns: drawnCount, isOutdated, startsInCorner, largeSizes, outline }) {
      const isSameCount = shownPhotoCount === photoCount;
      shownPhotoCount = photoCount;
      const { name, counts: usualCounts } = layouts[choices.layout.kind];
      const counts = choices.layout.kind === "grid" && choices.layout.strips ? "Strips" : usualCounts;
      const shownLayout = choices.isFreeform ? "freeform" : choices.layout.kind;
      if (layout.value !== shownLayout) layout.value = shownLayout;
      if (layoutInSight !== shownLayout) showLayoutInRow(); // Also the one just pressed, which can be cut by the end of the row.
      layoutInSight = shownLayout;
      sizeSettings.show(choices);

      count.hidden = choices.isFreeform || counts === undefined;
      const large = choices.isFreeform || choices.layout.kind !== "feature" ? undefined : choices.layout;
      document.querySelector<HTMLElement>("#large-photo")!.hidden = large === undefined;
      // The layout does that when a few photos would lose too much around the middle.
      const isOneSpread = large?.at === "spread" && largeInFront(choices.photoIds, choices.largePhotoIds).length < 2;
      document.querySelector<HTMLElement>("#stays-in-corner")!.hidden = !(large?.at === "center" || isOneSpread) || !startsInCorner;
      document.querySelector<HTMLElement>("#spreads-several")!.hidden = !isOneSpread || startsInCorner;
      clearTimeout(largeSizesTimer);
      findLargeSizes = undefined;
      if (large) {
        if (largeAt.value !== large.at) largeAt.value = large.at;
        const showSize = () => {
          const { size = 0 } = large;
          const nearest = largeSizesFound.reduce((nearest, each) => (Math.abs(each - size) < Math.abs(nearest - size) ? each : nearest));
          const step = largeSizesFound.indexOf(nearest) - largeSizesFound.indexOf(0);
          if (largeSize.value !== step) largeSize.value = step;
        };
        showSize();
        let search: ReturnType<typeof largeSizes> | undefined;
        findLargeSizes = () => {
          clearTimeout(largeSizesTimer);
          if (!isLargeSizeInSight || isDragging) return; // Never under the finger. Both call this again.
          search ??= largeSizes();
          const startedAt = performance.now();
          let part = search.next();
          while (!part.done && performance.now() - startedAt < PART_MS) part = search.next();
          if (!part.done) {
            largeSizesTimer = setTimeout(findLargeSizes!);
            return;
          }
          findLargeSizes = undefined;
          largeSize.hidden = part.value.length === 1;
          if (largeSize.hidden) return;
          if (!isSame(largeSizesFound, part.value)) {
            largeSizesFound = part.value;
            const smaller = largeSizesFound.indexOf(0);
            Object.assign(largeSize, { min: -smaller, max: largeSizesFound.length - 1 - smaller });
            showLargeSizes();
          }
          showSize();
        };
        // Not with every photo that arrives, but otherwise at once, so that the first drag doesn't have to do it.
        largeSizesTimer = setTimeout(findLargeSizes, isSameCount ? 0 : 200);
      }
      if (counts) {
        const chosen = "columns" in choices.layout ? choices.layout.columns : "rows" in choices.layout ? choices.layout.rows : "auto";
        const number = isOutdated && chosen !== "auto" ? chosen : drawnCount; // The next press goes on from here.
        const text = chosen === "auto" ? (photoCount > 1 ? `Auto (${number})` : "Auto") : `${number}`;
        setText(countLabel, counts);
        count.querySelector("ui-slider-thumb")!.ariaLabel = counts;
        if (text !== shownCount) count.format = () => text;
        shownCount = text;
        count.disabled = false; // A disabled slider ignores a new value.
        const value = chosen === "auto" ? 0 : number;
        showWithin(count, value, Math.max(2, Math.min(MOST_ROWS_OR_COLUMNS, Math.floor(photoCount / 2)), value));
        count.disabled = photoCount < 2;
      }
      // Also in Freeform, where photos keep the shape of the layout it started from.
      const mosaic = photomosaicIn(choices);
      const isCut = shapeIn(choices) !== undefined;
      const shape = outline === "hexagon" ? "Hexagons" : outline === "circle" ? "Circles" : undefined;
      shapePanel.show(choices, photoCount);
      document.querySelector<HTMLElement>("#no-shadows-or-frames")!.hidden = !mosaic;
      for (const group of document.querySelectorAll<HTMLElement>(".style-group")) group.hidden = mosaic !== undefined;

      summarize("layout", choices.isFreeform ? "Freeform" : name);
      summarize("size", sizeName(choices.size));
      writeOnButton(showSizeButton, sizeName(choices.size));
      showSizeButton.ariaLabel = `Size: ${sizeName(choices.size)}`;
      summarize("photo-style", mosaic ? "None" : frameName(choices.photoStyle.frame?.kind));
      photoStylePanel.show(choices, shape, isCut);
      adjustPanel.show(choices, photoCount, placements, shape);
      collageFramePanel.show(choices);
      framesSection.show(choices);
      lightAndShadowPanel.show(choices);
      backgroundPanel.show(choices);
    },
  };
}

const frameName = (kind: string = "none") => kind[0]!.toUpperCase() + kind.slice(1);
const largeIn = (place: unknown, size = 0): FeatureLayout => ({ kind: "feature", at: place as FeatureLayout["at"], ...(size !== 0 && { size }) });

/** The controls can't tell: they are only brought up to date when the collage is drawn. */
let lastLarge: FeatureLayout = { kind: "feature", at: "corner" };

/** Call it with every change. */
export function noteLarge({ layout }: CollageChoices): void {
  if (layout.kind === "feature") lastLarge = layout;
}

/** With the large photos where they were the last time, and as large. */
export const layoutWithLarge = (): FeatureLayout => largeIn(lastLarge.at, lastLarge.size);

/** What scrolls around a part of the settings, and from where to where it shows. With room for all names, it is the open section itself. */
export function sightOf(part: Element): { readonly panel: HTMLElement; readonly top: number; readonly bottom: number } {
  const section = part.closest<HTMLElement>("aside > details"), inside = section === part ? null : section;
  const panel = inside && getComputedStyle(inside).overflowY === "auto" ? inside : part.closest("aside")!;
  const name = inside?.querySelector<HTMLElement>("summary"), { top, bottom } = panel.getBoundingClientRect();
  return { panel, top: top + (name && getComputedStyle(name).position === "sticky" ? name.offsetHeight : 0), bottom };
}

/** In CSS pixels, after scrolling: round a choice, for its ring, and below what comes into sight. */
const [ROOM_ABOVE, ROOM_BELOW] = [6, 8];

/** Scrolls down to what is below a choice, but only as far as the choice stays in sight. */
export function showBelow(choice: Element, below: Element): void {
  const { panel, top, bottom } = sightOf(below);
  const missing = below.getBoundingClientRect().bottom + ROOM_BELOW - bottom, most = choice.getBoundingClientRect().top - ROOM_ABOVE - top;
  panel.scrollTop += Math.max(0, Math.min(missing, most));
}

/** Once the section has its new height. */
export const afterLayout = (act: () => void): void => void requestAnimationFrame(() => setTimeout(act));

/** The choices of a section, each with the setting that stays at its lower edge on a computer while its own place is further down. */
const choicesWithLine = [["photo-looks", "filter-strength"], ["photo-effects", "effect-strength"], ["light-kind", "light-strength"], ["frame", "to-border"], ["collage-frame-kind", "collage-frame-width"]] as const;

/** Scrolls as far as the chosen one lies behind the setting that stays at the edge, or behind the edge itself. */
function uncoverChosen([choicesId, id]: (typeof choicesWithLine)[number]): void {
  const chosen = document.querySelector(`#${choicesId} [data-checked]`), line = document.getElementById(id)!;
  if (!chosen || !isShown(chosen)) return;
  const { panel, bottom } = sightOf(chosen), { top } = line.getBoundingClientRect();
  const edge = isShown(line) && getComputedStyle(line).position === "sticky" ? Math.min(top, bottom) : bottom;
  const missing = chosen.getBoundingClientRect().bottom - edge;
  if (missing > 0) panel.scrollTop += missing + ROOM_ABOVE;
}

/** Choosing scrolls nothing, so that one can be tried after the other, unless that line would cover the chosen one. The line can come later than the choice, but then not once the person does something else. */
function keepChosenInSight(): void {
  let awaited: string | undefined;
  for (const type of ["pointerdown", "wheel", "keydown"]) addEventListener(type, () => (awaited = undefined), { capture: true, passive: true });
  for (const pair of choicesWithLine) {
    const [choicesId, id] = pair, line = document.getElementById(id)!;
    const uncover = () => afterLayout(() => {
      if (awaited !== id || !isShown(line) || getComputedStyle(line).position !== "sticky") return;
      awaited = undefined;
      uncoverChosen(pair);
    });
    document.getElementById(choicesId)!.addEventListener("valuechange", () => {
      awaited = id;
      uncover();
    });
    new ResizeObserver(() => awaited === id && uncover()).observe(line);
  }
}

/** Closing the section above can move the one that opens out of sight, and near the bottom there is little of it to see. */
export function showFromTop(section: HTMLElement): void {
  const inside = section.getBoundingClientRect(), { panel, top, bottom } = sightOf(section);
  const height = bottom - top, isCut = inside.bottom > bottom;
  const isLow = isCut && (inside.top > top + height / 3 || inside.height < height * 1.1); // One that just fits is best seen whole.
  if (inside.top < top || isLow) panel.scrollTop += inside.top - top;
}

/** Scrolls a row of choices until this one is in sight, with room for the faded end of the row. */
export function scrollInRow(row: HTMLElement, choice: HTMLElement): void {
  const [inside, around, style] = [choice.getBoundingClientRect(), row.getBoundingClientRect(), getComputedStyle(row)];
  const [before, after] = [inside.left - around.left - parseFloat(style.paddingLeft), inside.right - around.right + parseFloat(style.paddingRight)];
  if (before < 0) row.scrollLeft += before;
  else if (after > 0) row.scrollLeft += after;
}

/** Next to a closed Fine-tune, what these sliders are set to, so that nobody has to look for a setting that is on. */
export function sayAdjusted(adjust: HTMLElement, changed: readonly Slider[]): void {
  const text = changed.length > 2 ? `${changed.length} changed`
    : changed.map(({ children, format, value }) => `${children[0]!.firstElementChild!.textContent} ${typeof format === "function" ? format(value as number) : value}`).join(", ");
  const said = adjust.querySelector("summary > span")!;
  setText(said, text);
}

/** Makes everything between pressing and letting go of a control one undo step with this label. */
export type JoinDrags = (control: HTMLElement, label: string | (() => string)) => void;

export type Slider = HTMLElementTagNameMap["ui-slider"];
type SegmentedControl = HTMLElementTagNameMap["ui-segmented-control"];

export function slider(id: string): Slider {
  return document.querySelector<Slider>(`ui-slider#${id}`)!;
}

/** The current value, next to a section's title. */
export function summarize(section: string, text: string): void {
  setText(document.querySelector(`#${section}-summary`)!, text);
}

/** The number beside a slider. */
export function fieldOf(slider: Slider): NumberField {
  return slider.parentElement!.querySelector("ui-number-input")!;
}

export function showWithin(control: Slider, value: number, max: number): void {
  const shown = Math.min(value, max);
  if (control.max !== max) control.max = max;
  if (control.value !== shown) control.value = shown;
}
