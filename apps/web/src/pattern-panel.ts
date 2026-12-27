import { colorCountOf } from "@quilto/engine";
import type { Background, CanvasSize, ChosenPattern, TopPattern } from "@quilto/engine";
import type { BackgroundPictures } from "./background-pictures.ts";
import { canvasOf } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { loadPattern } from "./later-patterns.ts";
import { patternColors, patternFrom, patternName, startingPattern } from "./pattern-choices.ts";
import { onOpenOrClose } from "./section-opening.ts";
import { scrollInRow, slider } from "./settings.ts";
import type { JoinDrags } from "./settings.ts";
import { isShown } from "./shown.ts";

const groups: Readonly<Record<string, readonly TopPattern[]>> = {
  Drawn: ["graffiti", "doodles", "splashes", "strokes", "squiggles", "map"],
  Shapes: ["stars", "hearts", "sparkles", "halftone", "dots", "lines", "grid", "waves", "zigzag", "checks", "scallops"],
  Nature: ["leaves", "tropical", "daisies", "clouds", "snowflakes"],
  Fabric: ["paisley", "block", "rangoli", "alpona", "terrazzo"],
  Animals: ["leopard", "zebra", "cow", "paws"],
  Playful: ["confetti", "smileys", "fruit"],
};

export interface PatternPanel {
  /** Puts the pattern in the controls. */
  show(choices: CollageChoices): void;
  /** Whether the drawings of the chosen pattern could be loaded. */
  sayLoaded(isLoaded: boolean): void;
}

/** The part "Pattern on top" of the background section. Its small pictures show each pattern on the background that is chosen. */
export function createPatternPanel(editing: Editing, joinDrags: JoinDrags, pictures: BackgroundPictures): PatternPanel {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const part = element<HTMLDetailsElement>("pattern-on-top");
  const said = part.querySelector("summary > span")!;
  const row = element("patterns-on-top");
  const group = element<HTMLElementTagNameMap["ui-segmented-control"]>("pattern-group");
  let shownGroup = "Drawn";
  group.append(...Object.keys(groups).map((name) => {
    const item = document.createElement("ui-segmented-control-item");
    item.value = item.textContent = name;
    return item;
  }));
  const controls = element("pattern-on-top-controls");
  const colorFrom = element<HTMLElementTagNameMap["ui-segmented-control"]>("pattern-on-top-color-from");
  const colorPart = element<HTMLElementTagNameMap["ui-segmented-control"]>("pattern-on-top-color-part");
  const picker = element<HTMLElementTagNameMap["ui-color-picker"]>("pattern-on-top-color");
  const problem = element("pattern-on-top-problem");
  const [strength, size, angle] = [slider("pattern-on-top-strength"), slider("pattern-on-top-size"), slider("pattern-on-top-angle")];
  const choices = [null, ...Object.values(groups).flat()].map((pattern) => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    Object.assign(input, { type: "radio", name: "pattern-on-top" });
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 96;
    const name = document.createElement("span");
    name.textContent = pattern ? patternName(pattern) : "None";
    label.append(input, canvas, name);
    input.addEventListener("change", () => choose(pattern));
    row.append(label);
    return { pattern, label, input, canvas };
  });
  /** What the small pictures were drawn for. */
  let drawnFor = "";
  /** What was chosen when it was last in sight. */
  let inSight: Pick<CollageChoices, "background" | "size"> & { readonly pattern: TopPattern | undefined } | undefined;

  const current = () => editing.choices.patternOnTop;

  function choose(pattern: TopPattern | null): void {
    editing.change("Pattern on top", { patternOnTop: pattern && startingPattern(pattern, current()) });
  }

  function change(changed: Partial<ChosenPattern>, label: string): void {
    const chosen = current();
    if (chosen) editing.change(label, { patternOnTop: { ...chosen, ...changed } });
  }

  function drawChoices(background: Background, canvas: CanvasSize, chosen: ChosenPattern | null): void {
    const look = chosen && { ...chosen, size: 1, strength: 1 };
    // A picture gets its small copy later, and Auto follows that.
    const needed = JSON.stringify([background, canvas, look?.colors, look?.angle, pictures.sampleOf(background) !== undefined, shownGroup]);
    if (needed === drawnFor) return;
    drawnFor = needed;
    for (const { pattern, label, canvas: swatch } of choices) if (!label.hidden) pictures.drawSwatch(swatch, background, canvas, pattern ? patternFrom(startingPattern(pattern, look), background, canvas) : undefined);
  }

  joinDrags(row, "Pattern on top");
  joinDrags(picker, "Pattern color");
  for (const [control, label, changed] of [
    [strength, "Pattern strength", (value: number) => ({ strength: value / 100 })],
    [size, "Pattern size", (value: number) => ({ size: value / 100 })],
    [angle, "Pattern turn", (value: number) => ({ angle: value })],
  ] as const) {
    joinDrags(control, label);
    control.addEventListener("valuechange", (event) => change(changed(Number(event.detail.value)), label));
  }
  for (const control of [strength, size]) control.format = (value: number) => `${value}%`;
  angle.format = (value: number) => `${value}°`;

  colorFrom.addEventListener("valuechange", (event) => {
    const { background } = editing.choices;
    const chosen = current();
    // The own colors start as those that are seen now.
    if (chosen) change({ colors: event.detail.value === "auto" ? "auto" : patternColors(chosen, background) }, "Pattern color");
  });
  group.addEventListener("valuechange", (event) => {
    shownGroup = String(event.detail.value);
    row.scrollLeft = 0;
    show(editing.choices);
  });
  colorPart.addEventListener("valuechange", () => show(editing.choices));
  for (const item of picker.querySelectorAll("ui-color-picker-swatch-item")) item.querySelector("button")!.setAttribute("aria-labelledby", item.id);
  picker.addEventListener("valuechange", (event) => {
    const chosen = current();
    if (!chosen || chosen.colors === "auto") return;
    const hex = event.detail.value.slice(0, 7).toLowerCase();
    change({ colors: chosen.colors.with(partNow(chosen), hex) }, "Pattern color");
  });
  onOpenOrClose(part, () => {
    if (part.open) void loadPattern({ pattern: "graffiti" }).then(() => sayLoaded(true), () => sayLoaded(false));
    show(editing.choices);
  });

  const partNow = ({ pattern }: ChosenPattern) => (colorCountOf(pattern) > 1 ? Number(colorPart.value) : 0);

  function sayLoaded(isLoaded: boolean): void {
    problem.hidden = isLoaded;
  }

  function show({ background, size: canvasSize, patternOnTop: chosen }: CollageChoices): void {
    const pattern = chosen?.pattern;
    const name = chosen ? patternName(chosen.pattern) : "None";
    if (said.textContent !== name) said.textContent = name;
    // Asking whether it is in sight makes the browser work out every style, which takes longer than all the rest of a slider's step.
    const isAsBefore = inSight?.pattern === pattern && inSight?.background === background && inSight.size === canvasSize;
    if (!part.open || (!isAsBefore && !isShown(part))) {
      inSight = undefined;
      return;
    }
    // It opens at the kind of the chosen one, and goes there when another is chosen by a preset or Undo.
    if (pattern && inSight?.pattern !== pattern) group.value = shownGroup = Object.keys(groups).find((name) => groups[name]!.includes(pattern))!;
    for (const { pattern: offered, label, input } of choices) {
      input.checked = offered === (pattern ?? null);
      label.hidden = offered !== null && !groups[shownGroup]!.includes(offered);
    }
    if (!inSight) scrollInRow(row, choices.find(({ input }) => input.checked)!.input.parentElement!); // On a small screen it is one row.
    inSight = { background, size: canvasSize, pattern };
    // Only the collage is drawn during a drag. Letting go comes back here.
    if (!editing.history.gesture) drawChoices(background, canvasOf(canvasSize), chosen);
    controls.hidden = chosen === null;
    if (!chosen) return;
    const isAuto = chosen.colors === "auto";
    if (colorFrom.value !== (isAuto ? "auto" : "own")) colorFrom.value = isAuto ? "auto" : "own";
    colorPart.hidden = isAuto || colorCountOf(chosen.pattern) === 1;
    picker.hidden = isAuto;
    const color = patternColors(chosen, background)[partNow(chosen)]!;
    if (!isAuto && picker.value.slice(0, 7).toLowerCase() !== color) picker.value = color;
    for (const [control, value] of [[strength, chosen.strength * 100], [size, chosen.size * 100], [angle, chosen.angle]] as const) {
      if (control.value !== Math.round(value)) control.value = Math.round(value);
    }
  }

  return { show, sayLoaded };
}
