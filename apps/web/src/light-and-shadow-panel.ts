import "@ui-sdk/web/segmented-control";
import "@ui-sdk/web/slider";
import { isSame } from "@quilto/engine";
import type { CanvasSize } from "@quilto/engine";
import { colorOf } from "./background-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { differsOnlyOverPhotos } from "./editing.ts";
import type { Editing } from "./editing.ts";
import { loadSmallShade, shadeSheet } from "./later-shades.ts";
import { createLightColorsRow } from "./light-colors.ts";
import { brightnessOf, drawnLight, groupOf, isStanding, lightLimits, shadeCanvas, shadeGroups, shadeNames, startingLight, timesOfDay } from "./light-and-shadow.ts";
import type { Corner, LightAndShadow, ShadeGroup, ShadeKind, TimeOfDay } from "./light-and-shadow.ts";
import { onOpenOrClose } from "./section-opening.ts";
import { scrollInRow, slider, summarize } from "./settings.ts";
import type { JoinDrags, SliderChanges } from "./settings.ts";
import { lightFor } from "./shade-place.ts";
import type { FaceInLight } from "./shade-place.ts";

export interface LightAndShadowPanel {
  show(choices: CollageChoices): void;
}

/** What the panel needs to know of the collage as it is drawn. */
export interface CollageInLight {
  readonly canvas: CanvasSize;
  readonly faces: readonly FaceInLight[];
  /** All of it but texts and the like, this small. Undefined when it can't be drawn now. */
  drawSmall(width: number, height: number): Promise<ImageData | undefined>;
}

const shadeKinds = Object.values(shadeGroups).flatMap(({ kinds }) => [...kinds] as ShadeKind[]);
/** In CSS pixels. */
const PREVIEW = { width: 102, height: 68 };
/** Of the collage, from the corner that leaves hang from. All of it would be too small to tell the leaves apart. */
const PREVIEW_PART = 0.72;
/** The shadows have to be told from each other this small. */
const PREVIEW_STRENGTH = 65;
/** A choice comes soon, also where drawing is slow. Until it is known better, the collage is as dark as it last was. */
const MOST_WAIT_MS = 1500;
/** How bright a collage is in the middle, from 0 to 255, below which a shadow hardly shows on it. */
const DARK = 72;
const TILE_SIZES: Readonly<Partial<Record<ShadeKind, number>>> = { fairy: 170, disco: 150, water: 130, spotlight: 75, lace: 140, arch: 90, porthole: 100 };
/** For what a time of day falls through, when there is nothing yet. */
const FIRST_KIND: ShadeKind = "window";
/** After the last change, so that a drag isn't held up. */
const PREVIEWS_WAIT_MS = 700;

/** Without colors that it had before, as noon has none. */
function atTime({ lightColor: _, shadowColor: _shadow, ...light }: LightAndShadow, time: Partial<LightAndShadow>): LightAndShadow {
  return { ...light, ...time };
}

/** Stronger than on the collage, and what is spread over it is larger. */
function inTile(kind: ShadeKind, isDark: boolean): LightAndShadow {
  const start = startingLight(kind, isDark), group = groupOf(kind);
  if (group === "leaves" || start.kind === "birds" || start.kind === "fence") return isDark ? start : { ...start, strength: PREVIEW_STRENGTH };
  const { brightness = 0 } = start;
  return { ...start, softness: 15, size: TILE_SIZES[kind] ?? 100, strength: isDark ? 40 : PREVIEW_STRENGTH, ...((isDark || group === "light") && { brightness: Math.min(100, brightness + 35) }) };
}

/** Soft shadows over the whole collage, in the Light and shadow section. */
export function createLightAndShadowPanel(editing: Editing, joinDrags: JoinDrags, changesInDrags: SliderChanges, collage: CollageInLight): LightAndShadowPanel {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#light-${id}`)!;
  const kinds = element<HTMLElementTagNameMap["ui-segmented-control"]>("kind");
  const from = element<HTMLElementTagNameMap["ui-segmented-control"]>("from");
  const [controls, reset, problem] = [element("controls"), element("reset"), element("problem")];
  const sliders = { strength: slider("light-strength"), brightness: slider("light-brightness"), softness: slider("light-softness"), size: slider("light-size"), turn: slider("light-turn") };
  /** The last one of each kind, so that going back to it brings back how it was. */
  const earlier = new Map<ShadeKind, LightAndShadow>();
  /** The person's own choice also counts for the next shadow. */
  let ownFrom: Corner | undefined;
  /** Wood and fabric are lit from there, and one collage has one sun. */
  const besideSurface = (): Corner | undefined => (editing.choices.background.kind === "surface" ? "top-left" : undefined);
  /** Chosen, but its drawing isn't there yet. */
  let awaited: ShadeKind | undefined;
  const current = () => editing.choices.lightAndShadow;
  const withChanged = (changed: Partial<LightAndShadow>) => {
    const light = current();
    return light ? { lightAndShadow: { ...light, ...changed } } : {};
  };

  kinds.addEventListener("valuechange", ({ detail }) => {
    const kind = detail.value as ShadeKind | "none";
    if (kind === (awaited ?? current()?.kind ?? "none")) return;
    problem.hidden = true;
    awaited = undefined;
    if (kind === "none") return editing.change("Light and shadow", { lightAndShadow: null });
    begin(kind, "Light and shadow");
  });
  const darknessOrSoon = () => Promise.race([noteDarkness(), new Promise((resolve) => setTimeout(resolve, MOST_WAIT_MS))]);
  /** With the side and the softness that it would start with. */
  function withoutTime(light: LightAndShadow): LightAndShadow {
    const { from, softness } = startOf(light.kind) ?? startingLight(light.kind, isDark);
    return atTime(light, { from: ownFrom ?? from, softness });
  }
  /** Else the next kind that was looked at would bring the time of day back. */
  function forgetTimes(): void {
    for (const [kind, light] of earlier) if (times.some(({ set }) => isOfTime(light, set))) earlier.set(kind, withoutTime(light));
  }
  /** Chooses a kind as it starts on this collage, or as it was before. */
  function begin(kind: ShadeKind, label: string, time?: Partial<LightAndShadow>): void {
    const light = current(), changed = time ?? (light && times.find(({ set }) => isOfTime(light, set))?.set); // The time of day stays.
    awaited = kind;
    Promise.all([loadSmallShade(kind), darknessOrSoon()]).then(([sheet]) => {
      if (awaited !== kind) return;
      awaited = undefined;
      const started = earlier.get(kind) ?? lightFor(kind, sheet, collage.canvas, collage.faces, isDark, changed?.from ?? ownFrom ?? besideSurface());
      editing.change(label, { lightAndShadow: changed ? atTime(started, changed) : started });
    }, () => {
      if (awaited !== kind) return;
      awaited = undefined;
      problem.hidden = false;
      kinds.value = current()?.kind ?? "none";
    });
  }
  const times = (Object.keys(timesOfDay) as TimeOfDay[]).map((time) => {
    const { name, lightColor, shadowColor, ...others } = timesOfDay[time], button = document.createElement("button");
    const set: Partial<LightAndShadow> = { ...others, ...(lightColor && { lightColor: colorOf(lightColor) }), ...(shadowColor && { shadowColor: colorOf(shadowColor) }) };
    button.type = "button";
    button.dataset.time = time;
    button.append(document.createElement("i"), name);
    button.addEventListener("click", () => {
      const light = current();
      if (!light) return begin(FIRST_KIND, name, set);
      if (isOfTime(light, set)) {
        forgetTimes();
        return editing.change("No time of day", { lightAndShadow: withoutTime(light) });
      }
      editing.change(name, { lightAndShadow: atTime(light, set) });
    });
    return { button, set };
  });
  element("times").replaceChildren(...times.map(({ button }) => button));
  const colorRows = {
    lightColor: createLightColorsRow(editing, "light", "Color of the light", (label, lightColor) => setColor(label, { lightColor })),
    shadowColor: createLightColorsRow(editing, "shadow", "Color of the shadow", (label, shadowColor) => setColor(label, { shadowColor })),
  };
  function setColor(label: string, changed: { readonly [Name in "lightColor" | "shadowColor"]?: LightAndShadow[Name] | undefined }): void {
    const light = current();
    if (light) editing.change(label, { lightAndShadow: Object.fromEntries(Object.entries({ ...light, ...changed }).filter(([, value]) => value !== undefined)) as unknown as LightAndShadow });
  }
  for (const [name, label] of [["strength", "Strength of the shadow"], ["brightness", "Brightness of the light"], ["softness", "Softness of the shadow"], ["size", "Size of the shadow"], ["turn", "Turn the shadow"]] as const) {
    Object.assign(sliders[name], lightLimits[name]);
    changesInDrags(sliders[name], label, (value) => withChanged({ [name]: value }));
  }
  joinDrags(from, "Side of the shadow");
  from.addEventListener("valuechange", ({ detail }) => {
    if (detail.value === current()?.from) return;
    ownFrom = detail.value as Corner;
    editing.change("Side of the shadow", withChanged({ from: ownFrom }));
  });
  reset.addEventListener("click", async () => {
    section.querySelector("summary")!.focus(); // The button goes away.
    await darknessOrSoon();
    const light = usual();
    if (!light) return;
    ownFrom = undefined;
    forgetTimes();
    editing.change("Reset", { lightAndShadow: light });
  });

  /** As this one would start now. */
  function usual(): LightAndShadow | undefined {
    const light = current();
    return light ? startOf(light.kind) : undefined;
  }
  function startOf(kind: ShadeKind): LightAndShadow | undefined {
    const sheet = shadeSheet(kind);
    return sheet ? lightFor(kind, sheet, collage.canvas, collage.faces, isDark, besideSurface()) : undefined;
  }

  function showReset(): void {
    const start = usual();
    reset.hidden = !isLooked || !start || isSame(start, current());
  }

  const previews = (["none", ...shadeKinds] as const).map((kind) => {
    const item = document.createElement("ui-segmented-control-item"), picture = document.createElement("canvas");
    picture.ariaHidden = "true";
    item.setAttribute("value", kind);
    item.append(picture, kind === "none" ? "None" : shadeNames[kind]);
    return { kind, item, picture };
  });
  kinds.replaceChildren(...previews.map(({ item }) => item));
  const groups = element<HTMLElementTagNameMap["ui-segmented-control"]>("group");
  let group: ShadeGroup = "leaves";
  groups.replaceChildren(...(Object.keys(shadeGroups) as ShadeGroup[]).map((id) => {
    const item = document.createElement("ui-segmented-control-item");
    item.setAttribute("value", id);
    item.append(shadeGroups[id].name);
    return item;
  }));
  groups.addEventListener("valuechange", ({ detail }) => {
    if (detail.value === group) return;
    showGroup(detail.value as ShadeGroup);
    void drawPreviews();
  });
  const isInGroup = (kind: ShadeKind | "none") => kind === "none" || groupOf(kind) === group;
  function showGroup(chosen: ShadeGroup): void {
    group = chosen;
    if (groups.value !== group) groups.value = group;
    for (const { kind, item } of previews) item.hidden = !isInGroup(kind);
    kinds.scrollLeft = 0;
  }

  const section = element<HTMLDetailsElement>("section");
  let previewsShow: CollageChoices | undefined;
  /** The collage without light and shadow, for them. */
  let small: ImageData | undefined;
  const drawnGroups = new Set<ShadeGroup>();
  /** On something dark, light has to do the work. */
  let isDark = false;
  /** Until then nobody can say how a light would start here. */
  let isLooked = false;
  /** What lies over the photos isn't in the previews. */
  const areOutdated = () => !previewsShow || (previewsShow !== editing.choices && !differsOnlyOverPhotos(editing.choices, previewsShow));
  let timer: ReturnType<typeof setTimeout> | undefined;
  onOpenOrClose(section, () => section.open && void drawPreviews());

  /** Each shadow over a small picture of this collage. */
  async function drawPreviews(): Promise<void> {
    const image = await noteDarkness(), { choices } = editing;
    if (!image || drawnGroups.has(group)) return;
    drawnGroups.add(group);
    const drawing = group, sharpness = Math.max(2, devicePixelRatio);
    await Promise.all(previews.filter(({ kind }) => isInGroup(kind)).map(async ({ kind, picture }) => {
      const sheet = kind === "none" ? undefined : await loadSmallShade(kind).catch(() => undefined);
      if (kind !== "none" && !sheet) drawnGroups.delete(drawing); // The next time it is opened, it tries again.
      if (small !== image) return;
      const { width, height } = image, whole = new OffscreenCanvas(width, height), context = whole.getContext("2d", { willReadFrequently: true })!;
      context.putImageData(image, 0, 0);
      if (kind !== "none" && sheet) {
        shadeCanvas(context, drawnLight(inTile(kind, isDark), sheet));
      }
      [picture.width, picture.height] = [PREVIEW.width * sharpness, PREVIEW.height * sharpness].map(Math.round) as [number, number];
      // Leaves hang from the corner, and flowers stand below.
      picture.getContext("2d")!.drawImage(whole, picture.width - width, kind !== "none" && isStanding(kind) ? picture.height - height : 0);
    }));
  }

  /** Also gives the small picture that it is seen from. Undefined while it can't be drawn. */
  let noting: Promise<ImageData | undefined> | undefined;
  const noteDarkness = () => (noting && !areOutdated() ? noting : (noting = lookAtCollage()));
  async function lookAtCollage(): Promise<ImageData | undefined> {
    const { choices } = editing;
    previewsShow = choices;
    small = undefined;
    drawnGroups.clear();
    const { canvas } = collage, sharpness = Math.max(2, devicePixelRatio);
    const scale = (Math.max(PREVIEW.width / canvas.width, PREVIEW.height / canvas.height) * sharpness) / PREVIEW_PART;
    const image = await collage.drawSmall(Math.max(1, Math.round(canvas.width * scale)), Math.max(1, Math.round(canvas.height * scale)));
    if (previewsShow !== choices) return noteDarkness();
    isLooked = true;
    if (!image) {
      previewsShow = undefined;
      return void showReset();
    }
    small = image;
    const brightness = Array.from({ length: image.data.length / 4 }, (_, i) => 0.2126 * image.data[i * 4]! + 0.7152 * image.data[i * 4 + 1]! + 0.0722 * image.data[i * 4 + 2]!).sort((one, other) => one - other);
    isDark = brightness[brightness.length >> 1]! < DARK;
    showReset();
    return image;
  }

  let shown: LightAndShadow | null | undefined;
  let isShown = false;
  const isOfTime = ({ from, softness, lightColor, shadowColor }: LightAndShadow, set: Partial<LightAndShadow>) => isSame({ from, softness, lightColor, shadowColor }, { lightColor: undefined, shadowColor: undefined, ...set });
  showGroup(group);
  return {
    show(choices) {
      const light = choices.lightAndShadow;
      if (section.open && areOutdated()) {
        clearTimeout(timer);
        timer = setTimeout(() => section.open && void drawPreviews(), PREVIEWS_WAIT_MS);
      }
      const kind = awaited ?? light?.kind ?? "none";
      if (kinds.value !== kind) kinds.value = kind;
      if (light === shown) return;
      shown = light;
      if (light) earlier.set(light.kind, light);
      if (light && (groupOf(light.kind) !== group || !isShown)) {
        showGroup(groupOf(light.kind));
        if (section.open) void drawPreviews();
      }
      isShown = true;
      summarize("light", light ? shadeNames[light.kind] : "None");
      controls.hidden = !light;
      for (const { button, set } of times) button.ariaPressed = String(light !== null && isOfTime(light, set));
      if (!light) return;
      for (const item of from.querySelectorAll<HTMLElement>('[value^="bottom"]')) item.hidden = isStanding(light.kind); // It would stand on its head.
      for (const [name, control] of Object.entries(sliders) as [keyof typeof sliders, typeof sliders.size][]) {
        const value = name === "brightness" ? brightnessOf(light) : light[name];
        if (control.value !== value) control.value = value;
      }
      colorRows.lightColor.show(light.lightColor);
      colorRows.shadowColor.show(light.shadowColor);
      if (from.value !== light.from) from.value = light.from;
      showReset();
      if (!shadeSheet(light.kind)) loadSmallShade(light.kind).then(showReset, () => {});
    },
  };
}
