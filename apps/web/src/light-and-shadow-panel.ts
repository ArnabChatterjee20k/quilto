import "@ui-sdk/web/segmented-control";
import "@ui-sdk/web/slider";
import { isSame } from "@quilto/engine";
import type { CanvasSize } from "@quilto/engine";
import type { CollageChoices } from "./collage-choices.ts";
import { differsOnlyOverPhotos } from "./editing.ts";
import type { Editing } from "./editing.ts";
import { loadSmallShade, shadeSheet } from "./later-shades.ts";
import { drawnLight, lightLimits, shadeCanvas, shadeNames, startingLight } from "./light-and-shadow.ts";
import type { Corner, LightAndShadow, ShadeKind } from "./light-and-shadow.ts";
import { onOpenOrClose } from "./section-opening.ts";
import { slider, summarize } from "./settings.ts";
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

const shadeKinds = Object.keys(shadeNames) as ShadeKind[];
/** In CSS pixels. */
const PREVIEW = { width: 102, height: 68 };
/** Of the collage, from the corner that leaves hang from. All of it would be too small to tell the leaves apart. */
const PREVIEW_PART = 0.72;
/** The shadows have to be told from each other this small. */
const PREVIEW_STRENGTH = 65;
/** After the last change, so that a drag isn't held up. */
const PREVIEWS_WAIT_MS = 700;

/** Soft shadows over the whole collage, in the Light and shadow section. */
export function createLightAndShadowPanel(editing: Editing, joinDrags: JoinDrags, changesInDrags: SliderChanges, collage: CollageInLight): LightAndShadowPanel {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#light-${id}`)!;
  const kinds = element<HTMLElementTagNameMap["ui-segmented-control"]>("kind");
  const from = element<HTMLElementTagNameMap["ui-segmented-control"]>("from");
  const [controls, reset, problem] = [element("controls"), element("reset"), element("problem")];
  const sliders = { strength: slider("light-strength"), softness: slider("light-softness"), size: slider("light-size"), turn: slider("light-turn") };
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
    problem.hidden = true;
    awaited = undefined;
    const kind = detail.value as ShadeKind | "none";
    if (kind === (current()?.kind ?? "none")) return;
    if (kind === "none") return editing.change("Light and shadow", { lightAndShadow: null });
    awaited = kind;
    loadSmallShade(kind).then((sheet) => {
      if (awaited !== kind) return;
      awaited = undefined;
      editing.change("Light and shadow", { lightAndShadow: earlier.get(kind) ?? lightFor(kind, sheet, collage.canvas, collage.faces, ownFrom ?? besideSurface()) });
    }, () => {
      if (awaited !== kind) return;
      awaited = undefined;
      problem.hidden = false;
      kinds.value = current()?.kind ?? "none";
    });
  });
  for (const [name, label] of [["strength", "Strength of the shadow"], ["softness", "Softness of the shadow"], ["size", "Size of the shadow"], ["turn", "Turn the shadow"]] as const) {
    Object.assign(sliders[name], lightLimits[name]);
    changesInDrags(sliders[name], label, (value) => withChanged({ [name]: value }));
  }
  joinDrags(from, "Side of the shadow");
  from.addEventListener("valuechange", ({ detail }) => {
    if (detail.value === current()?.from) return;
    ownFrom = detail.value as Corner;
    editing.change("Side of the shadow", withChanged({ from: ownFrom }));
  });
  reset.addEventListener("click", () => {
    const light = usual();
    if (!light) return;
    ownFrom = undefined;
    section.querySelector("summary")!.focus(); // The button goes away.
    editing.change("Reset", { lightAndShadow: light });
  });

  /** As this one would start now. */
  function usual(): LightAndShadow | undefined {
    const light = current(), sheet = light && shadeSheet(light.kind);
    return light && sheet ? lightFor(light.kind, sheet, collage.canvas, collage.faces, besideSurface()) : undefined;
  }

  function showReset(): void {
    const start = usual();
    reset.hidden = !start || isSame(start, current());
  }

  const previews = (["none", ...shadeKinds] as const).map((kind) => {
    const item = document.createElement("ui-segmented-control-item"), picture = document.createElement("canvas");
    picture.ariaHidden = "true";
    item.setAttribute("value", kind);
    item.append(picture, kind === "none" ? "None" : shadeNames[kind]);
    return { kind, item, picture };
  });
  kinds.replaceChildren(...previews.map(({ item }) => item));

  const section = element<HTMLDetailsElement>("section");
  let previewsShow: CollageChoices | undefined;
  /** What lies over the photos isn't in the previews. */
  const areOutdated = () => !previewsShow || (previewsShow !== editing.choices && !differsOnlyOverPhotos(editing.choices, previewsShow));
  let timer: ReturnType<typeof setTimeout> | undefined;
  onOpenOrClose(section, () => section.open && void drawPreviews());

  /** Each shadow over a small picture of this collage. */
  async function drawPreviews(): Promise<void> {
    const { choices } = editing;
    if (!areOutdated()) return;
    previewsShow = choices;
    const { canvas } = collage, sharpness = Math.max(2, devicePixelRatio);
    const scale = (Math.max(PREVIEW.width / canvas.width, PREVIEW.height / canvas.height) * sharpness) / PREVIEW_PART;
    const image = await collage.drawSmall(Math.max(1, Math.round(canvas.width * scale)), Math.max(1, Math.round(canvas.height * scale)));
    if (previewsShow !== choices) return;
    if (!image) return void (previewsShow = undefined);
    await Promise.all(previews.map(async ({ kind, picture }) => {
      const sheet = kind === "none" ? undefined : await loadSmallShade(kind).catch(() => undefined);
      if (kind !== "none" && !sheet) previewsShow = undefined; // The next time it is opened, it tries again.
      if (previewsShow !== choices && previewsShow !== undefined) return;
      const { width, height } = image, whole = new OffscreenCanvas(width, height), context = whole.getContext("2d", { willReadFrequently: true })!;
      context.putImageData(image, 0, 0);
      if (kind !== "none" && sheet) shadeCanvas(context, drawnLight({ ...startingLight(kind), strength: PREVIEW_STRENGTH }, sheet));
      [picture.width, picture.height] = [PREVIEW.width * sharpness, PREVIEW.height * sharpness].map(Math.round) as [number, number];
      picture.getContext("2d")!.drawImage(whole, picture.width - width, 0);
    }));
  }

  let shown: LightAndShadow | null | undefined;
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
      summarize("light", light ? shadeNames[light.kind] : "None");
      controls.hidden = !light;
      if (!light) return;
      for (const [name, control] of Object.entries(sliders) as [keyof typeof sliders, typeof sliders.size][]) if (control.value !== light[name]) control.value = light[name];
      if (from.value !== light.from) from.value = light.from;
      showReset();
      if (!shadeSheet(light.kind)) loadSmallShade(light.kind).then(showReset, () => {});
    },
  };
}
