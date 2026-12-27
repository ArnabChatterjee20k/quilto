import "@ui-sdk/web/color-picker";
import "@ui-sdk/web/slider";
import { arrangementOf, isSame, magnetColors, spacesOf } from "@quilto/engine";
import type { PhotoFrame, PhotoStyle, Placements } from "@quilto/engine";
import { colorOf, hexOf } from "./background-choices.ts";
import { collageFrom, cornersChoice, cornersFor, gapFor, marginFor, mostSpacing, photomosaicIn, shapeIn } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { frameScaleFor, hidesShadows, lightness, shadowStrength, withFrame, withoutFrame, withStrength, hasColor, widestUsefulFrame } from "./photo-style-choices.ts";
import { setText } from "./set-text.ts";
import { fieldOf, showWithin, slider, summarize } from "./settings.ts";
import type { JoinDrags, SliderChanges } from "./settings.ts";
import { createTypedNumber, showNumberIn } from "./typed-number.ts";

export interface AdjustPanel {
  /** Puts the spaces, the border, the corners and the shadow in the controls. Hexagons and circles, `shape`, have no corners. */
  show(choices: CollageChoices, photoCount: number, placements: Placements, shape: "Circles" | "Hexagons" | undefined): void;
}

interface Adjustment {
  readonly name: string;
  readonly row: HTMLElement;
  /** Whether it is as the look had it. */
  readonly isUsual: boolean;
  show(value: number, max: number, usual: number, isUsual: boolean): void;
}

/** What is around and between the photos, in numbers: the Adjust section. A tap on a name brings back what the look had that the collage got last. */
export function createAdjustPanel(editing: Editing, joinDrags: JoinDrags, changesInDrags: SliderChanges): AdjustPanel {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const picker = element<HTMLElementTagNameMap["ui-color-picker"]>("frame-color");
  const reset = element<HTMLButtonElement>("reset-adjust");
  const showColor = element<HTMLButtonElement>("show-frame-color");
  const mixed = element("magnet-mixed");
  const [noCorners, shadowNote] = [element("no-corners"), element("shadow-note")];
  const choices = () => editing.choices;
  let photoCount = 0;
  let shownChoices: CollageChoices | undefined;
  let scaleFor = (kind: PhotoFrame["kind"]) => frameScaleFor(kind, new Float32Array(), 1000, "rectangle");
  /** The last border, whose color a new one has. */
  let lastBorder: PhotoFrame | undefined;

  const inPhotomosaic = (changed: { readonly gap: number } | { readonly corners: number }): Partial<CollageChoices> | undefined => {
    const mosaic = photomosaicIn(choices());
    return mosaic && { layout: { ...mosaic, ...changed } };
  };

  const usual = () => usualOf(choices(), photoCount);
  // A photomosaic has its own, so the other layouts keep theirs.
  const padding = adjustment("margin", "Padding", (margin) => ({ margin }), () => spacesAgain({ margin: usual().margin }));
  const gap = adjustment("gap", "Gap", (gap) => inPhotomosaic({ gap }) ?? { gap }, () => inPhotomosaic({ gap: 0 }) ?? spacesAgain({ gap: usual().gap }));
  const border = adjustment("frame-width", "Border", (number) => ({ photoStyle: withBorder(number) }), () => {
    const { frame } = usual().photoStyle;
    return { photoStyle: { ...withoutFrame(choices().photoStyle), ...(frame && { frame }) } };
  });
  const corners = adjustment("corners", "Corners", (value) => inPhotomosaic({ corners: value }) ?? { corners: cornersChoice(value, photoCount) },
    () => inPhotomosaic({ corners: 0 }) ?? { corners: usual().corners, cornersFrom: choices().usuals.style });
  const shadow = adjustment("shadow", "Shadow", (percent) => {
    const { photoStyle } = choices(), before = editing.history.gesture?.state.photoStyle.shadow; // One of a preset can go to nothing and back within a drag.
    return { photoStyle: withStrength(photoStyle.shadow || !before ? photoStyle : { ...photoStyle, shadow: before }, percent / 100) };
  }, () => {
    const [{ shadow }, { frame }] = [usual().photoStyle, choices().photoStyle];
    return { photoStyle: { ...(shadow && { shadow }), ...(frame && { frame }) } };
  });

  const all = [padding, gap, border, corners, shadow];
  reset.addEventListener("click", () => {
    const changed = all.filter(({ row, isUsual }) => !row.hidden && !isUsual);
    if (changed.length === 0) return;
    const mosaic = photomosaicIn(choices());
    const { margin, gap: usualGap, corners: usualCorners, photoStyle } = usual();
    const isBack = (one: Adjustment) => changed.includes(one);
    document.querySelector<HTMLElement>("#adjust-section > summary")!.focus(); // The button goes away.
    editing.change("Reset", {
      ...(mosaic ? { layout: { ...mosaic, gap: 0, corners: 0 } } : {
        ...((isBack(padding) || isBack(gap)) && spacesAgain({ ...(isBack(padding) && { margin }), ...(isBack(gap) && { gap: usualGap }) })),
        ...(isBack(corners) && { corners: usualCorners, cornersFrom: choices().usuals.style }),
        ...((isBack(border) || isBack(shadow)) && { photoStyle: shadow.row.hidden ? { ...withoutFrame(choices().photoStyle), ...(photoStyle.frame && { frame: photoStyle.frame }) } : photoStyle }),
      }),
      ...(mosaic && isBack(padding) && spacesAgain({ margin })),
    });
  });

  joinDrags(picker, "Border color");
  picker.addEventListener("valuechange", (event) => {
    const { photoStyle } = choices();
    const { frame } = photoStyle;
    const hex = event.detail.value.slice(0, 7).toLowerCase();
    if (frame && hasColor(frame) && (!frame.color || hexOf(frame.color) !== hex)) editing.change("Border color", { photoStyle: { ...photoStyle, frame: { ...frame, color: colorOf(hex) } } });
  });
  // The library has names of its own for these colors.
  for (const item of picker.querySelectorAll("ui-color-picker-swatch-item")) item.querySelector("button")!.setAttribute("aria-labelledby", item.id);
  showColor.addEventListener("click", () => {
    picker.hidden = !picker.hidden;
    showColor.ariaExpanded = `${!picker.hidden}`;
    const { frame } = choices().photoStyle;
    mixed.hidden = picker.hidden || frame?.kind !== "magnet" || !frame.color;
  });

  mixed.addEventListener("click", () => {
    const { photoStyle } = choices();
    showColor.focus(); // The button goes away.
    if (photoStyle.frame?.kind === "magnet") editing.change("Border color", { photoStyle: { ...photoStyle, frame: { kind: "magnet", width: photoStyle.frame.width } } });
  });

  /** The slider, the field beside it and the name before it change the same number. */
  function adjustment(id: string, name: string, changed: (value: number) => Partial<CollageChoices>, back: () => Partial<CollageChoices>): Adjustment {
    const control = slider(id), field = fieldOf(control), row = element(`${id}-row`);
    const button = row.querySelector<HTMLButtonElement>(".back")!;
    let isUsual = true;
    changesInDrags(control, name, changed);
    joinDrags(field, name);
    field.step = control.step;
    createTypedNumber(field, { maximumFractionDigits: 1, useGrouping: false }, () => ({}), (value) => {
      const { step = 1, max = value } = control;
      const chosen = Math.max(0, Math.min(max, Math.round(value / step) * step));
      // The slider gets the last change with the next frame, so until then it says nothing about this number.
      if (chosen !== control.value || editing.choices !== shownChoices) editing.change(name, changed(chosen));
      field.value = chosen; // Between two steps, or more than there is room for.
    });
    button.addEventListener("click", () => !isUsual && editing.change(name, back()));
    return {
      name, row,
      get isUsual() {
        return isUsual;
      },
      show(value, max, usual, isUsualNow) {
        showWithin(control, value, max);
        if (field.max !== max) field.max = max;
        showNumberIn(field, control.value as number);
        isUsual = isUsualNow;
        button.ariaDisabled = `${isUsual}`;
        button.title = isUsual ? "" : `Back to ${usual}`;
        button.ariaLabel = isUsual ? name : `${name}: back to ${usual}`;
      },
    };
  }

  /** With both spaces as the look had them, they follow the number of photos again. */
  function spacesAgain(changed: Partial<Record<"gap" | "margin", number>>): Partial<CollageChoices> {
    const { margin, gap } = { margin: choices().margin, gap: choices().gap === "auto" ? gapFor(choices(), photoCount) : choices().gap, ...changed };
    const isBack = margin === usual().margin && gap === usual().gap;
    return { ...changed, ...(isBack ? { spacesFrom: choices().usuals.spaces } : "margin" in changed && { margin: usualPadding(choices(), photoCount) }) };
  }

  /** At 0 there is none. Within one drag the same frame comes back, also a wide one of paper. */
  function withBorder(number: number): PhotoStyle {
    const { photoStyle, background } = choices();
    if (number === 0) return withoutFrame(photoStyle);
    const before = editing.history.gesture?.state.photoStyle;
    const from = photoStyle.frame ? photoStyle : before;
    const style = from?.frame ? from : withFrame(photoStyle, "border", background, lastBorder);
    // From where the drag began, or many small steps would add up to another border.
    const frame = before?.frame?.kind === style.frame!.kind ? before.frame : style.frame!, scale = scaleFor(frame.kind);
    // At a number that it had before, the border is again as it was.
    const same = [frame, usual().photoStyle.frame].find((one) => one?.kind === frame.kind && scale.numberOf(one) === number);
    return { ...style, frame: { ...(same ?? scale.withNumber(frame, number)), ...("color" in style.frame! && { color: style.frame.color }) } as PhotoFrame };
  }

  return {
    show(shown, count, placements, shape) {
      photoCount = count;
      shownChoices = shown;
      const { photoStyle, background, isFreeform } = shown;
      const { frame, shadow: falling } = photoStyle;
      if (frame?.kind === "border") lastBorder = frame;
      const [mosaic, isCut] = [photomosaicIn(shown), shapeIn(shown) !== undefined];
      const [most, usual] = [mostSpacing(shown, count), usualOf(shown, count)];
      const [drawnGap, drawnCorners] = [gapFor(shown, count), cornersFor(shown, count)];
      const strength = shadowStrength(photoStyle);
      const usualGap = mosaic ? 0 : Math.min(usual.gap, most.gap), usualMargin = usualPadding(shown, count);
      const usualCorners = mosaic ? 0 : cornersFor({ ...shown, corners: usual.corners }, count);
      padding.row.hidden = isFreeform;
      // Photos in Scatter overlap, so there is no space between them.
      gap.row.hidden = isFreeform || shown.layout.kind === "scatter";
      border.row.hidden = mosaic !== undefined;
      corners.row.hidden = shape !== undefined;
      shadow.row.hidden = mosaic !== undefined || isCut;
      const drawnMargin = marginFor(shown);
      padding.show(drawnMargin, most.margin, usualMargin, drawnMargin === usualMargin);
      gap.show(drawnGap, most.gap, usualGap, drawnGap === usualGap);
      const { canvas } = collageFrom(shown, count);
      const outline = shape === "Hexagons" ? "hexagon" : shape === "Circles" ? "circle" : "rectangle";
      scaleFor = (kind) => frameScaleFor(kind, placements, canvas.width, outline);
      const scale = scaleFor(frame?.kind ?? "border"), usualFrame = usual.photoStyle.frame;
      const drawnBorder = scale.numberOf(frame);
      border.show(drawnBorder, scale.most, usualFrame ? (usualFrame.kind === frame?.kind ? scale : scaleFor(usualFrame.kind)).numberOf(usualFrame) : 0, isSame(frame, usualFrame));
      corners.show(drawnCorners, most.corners, usualCorners, drawnCorners === usualCorners);
      shadow.show(strength, 100, shadowStrength(usual.photoStyle), isSame(falling, usual.photoStyle.shadow));

      const isMixed = frame?.kind === "magnet" && !frame.color;
      const shownColor = !mosaic && frame && hasColor(frame) ? frame.color ?? magnetColors[0]! : undefined;
      const color = shownColor && hexOf(shownColor);
      showColor.hidden = color === undefined;
      if (color === undefined) picker.hidden = true;
      showColor.ariaExpanded = `${!picker.hidden}`;
      showColor.ariaLabel = showColor.title = frame?.kind === "tape" ? "Color of the tape" : frame?.kind === "magnet" ? "Color of the magnets" : "Border color";
      mixed.hidden = picker.hidden || frame?.kind !== "magnet" || isMixed;
      if (shownColor && color !== undefined) {
        const dot = showColor.querySelector("i")!;
        dot.style.background = isMixed ? `conic-gradient(${magnetColors.map((one, i) => `${hexOf(one)} ${i * 25}% ${i * 25 + 25}%`).join(", ")})` : color;
        dot.style.color = !isMixed && lightness(shownColor) > 0.5 ? "#1b1b1c" : "#ffffff"; // The arrow in it.
        if (picker.value.slice(0, 7).toLowerCase() !== color) picker.value = color;
      }
      noCorners.hidden = shape === undefined;
      if (shape) setText(noCorners, `${shape} have no corners to round. The other layouts do.`);
      shadowNote.hidden = !mosaic && !isCut && (!falling || frame !== undefined || !hidesShadows(background));
      setText(shadowNote, mosaic ? "Shadows and borders would hide the picture that these photos form, so they are left out here."
        : isCut ? "Photos that form a shape have no shadows, because its edge cuts them. The other layouts do." : "A shadow hardly shows on this dark background. A border lifts the photos more.");

      const values = [[padding, drawnMargin], [gap, drawnGap], [border, drawnBorder], [corners, drawnCorners], [shadow, strength]] as const;
      reset.hidden = all.every(({ row, isUsual }) => row.hidden || isUsual);
      // The line can be cut off, so what the preset didn't set comes first.
      const inSight = values.filter(([{ row }, value]) => !row.hidden && value !== 0);
      const inOrder = [...inSight.filter(([{ isUsual }]) => !isUsual), ...inSight.filter(([{ isUsual }]) => isUsual)];
      summarize("adjust", inOrder.map(([{ name }, value]) => `${name} ${value}`).join(" · ") || "Nothing");
    },
  };
}

/** As it is drawn when it comes from the look. */
function usualPadding(choices: CollageChoices, photoCount: number): number {
  return marginFor({ ...choices, margin: usualOf(choices, photoCount).margin, spacesFrom: choices.spacesFrom ?? choices.usuals.spaces });
}

/** What the look had that the collage got last, for this many photos. */
function usualOf({ usuals, spacesFrom, cornersFrom }: CollageChoices, photoCount: number): { readonly margin: number; readonly gap: number; readonly corners: number; readonly photoStyle: PhotoStyle } {
  const spaces = arrangementOf(spacesFrom ?? usuals.spaces)!, style = arrangementOf(cornersFrom ?? usuals.style)!;
  const { margin, gap } = spacesOf(spaces, photoCount);
  return { margin, gap, corners: spacesOf(style, photoCount).corners, photoStyle: style.photoStyle };
}
