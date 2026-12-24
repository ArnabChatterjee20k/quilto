import { addText, changeText, textLimits } from "@quilto/engine";
import type { CanvasSize, CollageText, Point, SnapGuide, View } from "@quilto/engine";
import type { Editing } from "./editing.ts";
import { DIRECTIONS, HANDLE_REACH, reachOf } from "./photo-picking.ts";
import type { PhotoPicking, ScreenBox } from "./photo-picking.ts";
import { movedText, resizedText, SMALLEST_TEXT, turnedText } from "./text-dragging.ts";
import { drawTexts, textFit, textFrame } from "./text-drawing.ts";
import { onCanvas, snug } from "./text-fitting.ts";
import { hasTextFonts, loadedFileCount, loadTextFonts } from "./text-fonts.ts";
import { cursorFor, directionFrom, fromMiddle, handleAt, middleOf, showGuides, showHandles } from "./tile-frame.ts";
import type { FrameHandle } from "./tile-frame.ts";
import type { PhotoCommands } from "./view-input.ts";

/** CSS pixels within which a text jumps to the middle of the collage. */
const SNAP_DISTANCE = 7;
/** Half the height and width that a small text can at least be picked by, in CSS pixels. */
const SMALLEST_REACH = 16;
/** Part of the canvas, or of the window when zoomed in, that an arrow key moves a text by. */
const KEY_STEP = 0.01;
const KEY_SCALE = 1.05;
/** Shown where a new text goes until something is typed. It is never in the picture. */
const PLACEHOLDER = "Your text";

const startingText: Omit<CollageText, "id"> = {
  words: "", x: 0.5, y: 0.5, width: 0.5, size: 0.09, angle: 0, font: "montserrat", color: [0.106, 0.106, 0.11, 1], align: "center",
  backing: { kind: "box", color: [1, 1, 1, 1] }, // The only one that is readable on every photo.
};

/** The first text is mostly a title, and later ones say more. */
const NEXT_SIZE = 0.06;

/** Where a new text isn't on top of another one, from the middle down. In the middle when there is no room. */
function freeHeight(texts: readonly CollageText[], canvas: CanvasSize): number {
  const taken = texts.map((text) => textFrame(text, canvas)).map(({ y, height }) => ({ top: (y - height / 2) / canvas.height, bottom: (y + height / 2) / canvas.height }));
  const half = (NEXT_SIZE * canvas.width) / canvas.height;
  for (let y = startingText.y; y < 1 - half; y += 0.02) if (taken.every(({ top, bottom }) => y + half < top || y - half > bottom)) return y;
  return startingText.y;
}

/** The collage as it is on screen. */
export interface ShownCollage {
  readonly canvas: CanvasSize;
  readonly view: View;
  readonly windowWidth: number;
}

/** Picking, moving, resizing and turning texts on the collage. What isn't for a text goes on to the photos. */
export interface TextPicking extends PhotoCommands {
  /** Also a new one without words, which is not in the collage yet. */
  readonly picked: CollageText | undefined;
  readonly isCarrying: boolean;
  /** Picks a new text without words. Without any, it is gone when something else is picked. */
  add(): void;
  pick(textId: string | undefined): void;
  /** Changes the picked text. One undo step with this label, or part of the open drag with the same one. */
  change(label: string, changes: Partial<Omit<CollageText, "id">>): void;
  remove(): void;
  /** Tries again to load the fonts that the texts need. */
  loadFonts(): void;
  /** Ends a drag before undo or redo. */
  settle(): void;
  /** Lets go of the picked text. Returns false if there is none. */
  stepBack(): boolean;
  /** Draws the texts, and the frame around the picked one. */
  show(view: View): void;
}

/** `startTyping` opens the field for the picked text's words. */
export function createTextPicking(
  canvas: HTMLCanvasElement, editing: Editing, photos: PhotoPicking, shown: ShownCollage, startTyping: () => void, announce: (text: string) => void, requestFrame: () => void,
  /** Texts look different now, although nothing about them changed. */
  onFontsArrived: () => void,
): TextPicking {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const drawing = element<HTMLCanvasElement>("texts");
  const ring = element("text-ring");
  const toolbar = element("text-toolbar");
  const guideLines = [...document.querySelectorAll<HTMLElement>(".guide")];
  let pickedId: string | undefined;
  /** A new text until it has words. */
  let draft: CollageText | undefined;
  /** The font files that were there when its frame was made. */
  let draftFitsFiles = 0;
  let drag: { readonly label: string; readonly text: CollageText; readonly handle: FrameHandle | undefined; readonly draft: CollageText | undefined; to(at: Point): void } | undefined;
  let guides: readonly SnapGuide[] = [];
  /** Picks again what was picked before the last `pickUp`. */
  let pickAgain = () => {};
  let heldKey: string | undefined;
  /** The picked text when the key went down. */
  let heldFrom: CollageText | undefined;
  /** A press beside a text that was being typed only ends the typing. */
  let wasTyping = false;
  /** A press on the picked text starts typing on the click that follows, because a tap first moves the focus to the canvas. */
  let typesOnClick = false;
  let drawnFor: readonly unknown[] = [];
  let fontsFor: readonly [texts: readonly CollageText[], draft: CollageText | undefined] = [[], undefined];

  const picked = () => draft ?? editing.choices.texts.find(({ id }) => id === pickedId);
  const seen = (text: CollageText): CollageText => (text.id === draft?.id ? { ...text, words: PLACEHOLDER } : text);

  function boxOf(text: CollageText): ScreenBox {
    const { x, y, width, height, angle } = textFrame(seen(text), shown.canvas);
    const { scale, offsetX, offsetY } = shown.view;
    return { x: (x - width / 2) * scale + offsetX, y: (y - height / 2) * scale + offsetY, width: width * scale, height: height * scale, angle };
  }

  function idAt(at: Point): string | undefined {
    const texts = draft ? [...editing.choices.texts, draft] : editing.choices.texts;
    return texts.findLast((text) => {
      const box = boxOf(text);
      const { x, y } = fromMiddle(box, at);
      return Math.abs(x) <= Math.max(SMALLEST_REACH, box.width / 2) && Math.abs(y) <= Math.max(SMALLEST_REACH, box.height / 2);
    })?.id;
  }

  function handleOfPicked(at: Point, reach: number): FrameHandle | undefined {
    const text = picked();
    return text && handleAt(boxOf(text), at, reach, canvas, "text");
  }

  function pick(textId: string | undefined): void {
    if (textId === pickedId) return;
    endKeyDrag();
    draft = undefined;
    pickedId = textId;
    const text = picked();
    if (text) {
      photos.unpick();
      announce(`Text: ${text.words}`);
    } else canvas.style.cursor = "";
    requestFrame();
  }

  function change(label: string, changes: Partial<Omit<CollageText, "id">>): void {
    const { texts } = editing.choices;
    if (!draft) {
      if (pickedId !== undefined) editing.change(label, { texts: changeText(texts, pickedId, changes) });
    } else if (changes.words?.trim()) {
      const text = { ...draft, ...changes };
      draft = undefined;
      editing.change(label, { texts: addText(texts, text) });
    } else draft = changeText([draft], draft.id, changes)[0];
    requestFrame();
  }

  function remove(): void {
    const id = pickedId;
    const wasDraft = draft !== undefined;
    pick(undefined);
    if (!wasDraft) editing.change("Remove text", { texts: editing.choices.texts.filter((text) => text.id !== id) });
    announce("Text removed");
    canvas.focus({ preventScroll: true });
  }

  function startDrag(at: Point, handle: FrameHandle | undefined): void {
    endKeyDrag();
    const text = picked()!;
    const frame = textFrame(seen(text), shown.canvas);
    const { widthForWords } = textFit(seen(text));
    const fromWindow = ({ x, y }: Point) => ({ x: (x - shown.view.offsetX) / shown.view.scale, y: (y - shown.view.offsetY) / shown.view.scale });
    const from = fromWindow(at);
    const startDirection = directionFrom(frame, from);
    const label = handle === undefined ? "Move text" : handle === "turn" ? "Turn text" : "Resize text";
    drag = {
      label, text, handle, draft,
      to(at) {
        const { x, y } = fromWindow(at);
        if (handle === "turn") return change(label, turnedText(text, directionFrom(frame, { x, y }) - startDirection));
        if (handle && handle !== "n" && handle !== "s") return change(label, resizedText(text, frame, shown.canvas, handle, x - from.x, y - from.y, widthForWords));
        const step = movedText(text, shown.canvas, x - from.x, y - from.y, SNAP_DISTANCE / shown.view.scale);
        guides = step.guides;
        change(label, step.place);
      },
    };
    if (!draft) editing.startDrag(label);
  }

  function endDrag(): void {
    if (!drag) return;
    const text = picked();
    if (text && drag.label === "Resize text") {
      const { x, y, width } = snug(seen(text), shown.canvas);
      // More lines need more room. A corner is where the person put it.
      const breaksLines = drag.handle === "e" || drag.handle === "w";
      change(drag.label, { width, ...(breaksLines ? placeOf(onCanvas(seen(drag.text), { ...seen(text), x, y, width }, shown.canvas)) : { x, y }) });
    }
    drag = undefined;
    guides = [];
    editing.endDrag();
    requestFrame();
  }

  const snugPlace = (text: CollageText) => {
    const { x, y, width } = snug(seen(text), shown.canvas);
    return { x, y, width };
  };

  const placeOf = ({ x, y }: CollageText) => ({ x, y });

  function fitDraft(): void {
    draft = { ...draft!, ...snugPlace({ ...draft!, width: startingText.width }) };
    draftFitsFiles = loadedFileCount();
  }

  /** Everything while a key is down is one undo step. */
  function nudge(key: string, { x, y }: Point, resizes: boolean): void {
    const text = picked()!;
    const label = resizes ? "Resize text" : "Move text";
    if (heldKey !== undefined && editing.history.gesture?.label !== label) endKeyDrag();
    if (heldKey === undefined) {
      heldKey = key;
      heldFrom = text;
      if (!draft) editing.startDrag(label);
    }
    const { canvas } = shown;
    const step = KEY_STEP * Math.min(canvas.width, shown.windowWidth / shown.view.scale);
    if (!resizes) return change(label, movedText(text, canvas, x * step, y * step, 0).place);
    if (y !== 0) {
      const size = Math.max(SMALLEST_TEXT, Math.min(textLimits.maxSize, text.size * KEY_SCALE ** -y));
      const width = (text.width * size) / text.size;
      return change(label, { size, width, ...placeOf(onCanvas(seen(text), { ...seen(text), size, width }, canvas)) });
    }
    const { widthForWords, widthForLines } = textFit(seen(text));
    const width = Math.max(widthForWords, Math.min(widthForLines, text.width + (x * step * 2) / canvas.width));
    change(label, { width, ...placeOf(onCanvas(seen(text), { ...seen(text), width }, canvas)) });
  }

  function endKeyDrag(): void {
    if (heldKey === undefined) return;
    heldKey = undefined;
    editing.endDrag();
    const text = picked();
    if (!text || text === heldFrom) return;
    const { x, y, width, height } = textFrame(seen(text), shown.canvas);
    const share = (length: number, side: "width" | "height") => `${Math.round((length / shown.canvas[side]) * 100)}%`;
    announce(text.size === heldFrom!.size && text.width === heldFrom!.width
      ? `Moved to ${share(x, "width")} across, ${share(y, "height")} down`
      : `Now ${share(width, "width")} wide, ${share(height, "height")} high`);
  }
  addEventListener("keyup", ({ key }) => {
    if (key === heldKey) endKeyDrag();
  });
  addEventListener("blur", endKeyDrag);

  // Before the photos' own keys and the view's.
  canvas.addEventListener("keydown", (event) => {
    if (pickedId === undefined || event.ctrlKey || event.metaKey || event.altKey) return;
    const direction = DIRECTIONS[event.key];
    if (event.key === "Escape" || event.key === "Tab" || event.key === "Shift") return;
    event.stopImmediatePropagation();
    if (drag) return event.preventDefault();
    if (direction) nudge(event.key, direction, event.shiftKey);
    else if (event.key === "Delete" || event.key === "Backspace") remove();
    else if (event.key === "Enter") startTyping();
    else {
      if (event.key.length === 1) startTyping(); // The letter goes on to the field.
      return;
    }
    event.preventDefault();
  }, { capture: true });
  canvas.addEventListener("pointerdown", () => {
    wasTyping = document.activeElement?.id === "text-words";
    typesOnClick = false;
  }, { capture: true });
  canvas.addEventListener("click", () => {
    if (typesOnClick && pickedId !== undefined) startTyping();
    typesOnClick = false;
  });
  canvas.addEventListener("pointermove", (event) => {
    if (event.buttons !== 0 || photos.needsPress) return;
    const { left, top } = canvas.getBoundingClientRect();
    const at = { x: event.clientX - left, y: event.clientY - top };
    const handle = handleOfPicked(at, HANDLE_REACH);
    if (handle) canvas.style.cursor = cursorFor(handle, boxOf(picked()!).angle);
    else if (idAt(at)) canvas.style.cursor = "move";
    else if (photos.pickedId === undefined) canvas.style.cursor = "";
  });
  toolbar.querySelector("[data-text=edit]")!.addEventListener("click", startTyping);
  toolbar.querySelector("[data-text=remove]")!.addEventListener("click", remove);
  toolbar.querySelector("[data-text=done]")!.addEventListener("click", () => {
    pick(undefined);
    canvas.focus({ preventScroll: true });
  });

  function loadFonts(retries = false): void {
    const { texts } = editing.choices;
    fontsFor = [texts, draft];
    const all = draft ? [...texts, seen(draft)] : texts;
    if (all.length === 0) return;
    const wasMissing = texts.length > 0 && !hasTextFonts(texts);
    void loadTextFonts(all, retries).then(() => wasMissing && onFontsArrived(), () => undefined).then(requestFrame); // Others can have arrived.
  }

  addEventListener("online", () => loadFonts(true));

  function putBack(): void {
    if (!drag) return photos.putBack();
    draft &&= drag.draft;
    drag = undefined;
    guides = [];
    editing.cancelDrag();
    editing.endDrag();
    requestFrame();
  }

  function draw(view: View): void {
    // A photo that is being cropped is over everything.
    const texts = photos.isCropping ? [] : editing.choices.texts;
    drawing.hidden = texts.length === 0 && !draft;
    if (drawing.hidden) {
      drawnFor = [];
      return;
    }
    // Only after a change, and not for every step of a drag.
    if ((fontsFor[0] !== texts || fontsFor[1] !== draft) && !drag && heldKey === undefined) loadFonts();
    const [width, height] = [Math.round(canvas.clientWidth * devicePixelRatio), Math.round(canvas.clientHeight * devicePixelRatio)];
    const needed = [texts, draft, view.scale, view.offsetX, view.offsetY, shown.canvas, width, height, loadedFileCount()];
    if (needed.every((value, i) => value === drawnFor[i])) return;
    drawnFor = needed;
    if (drawing.width !== width) drawing.width = width;
    if (drawing.height !== height) drawing.height = height;
    const context = drawing.getContext("2d")!;
    context.clearRect(0, 0, width, height);
    const inPixels = { scale: view.scale * devicePixelRatio, offsetX: view.offsetX * devicePixelRatio, offsetY: view.offsetY * devicePixelRatio };
    drawTexts(context, texts, shown.canvas, inPixels);
    if (!draft) return;
    context.globalAlpha = 0.6;
    drawTexts(context, [seen(draft)], shown.canvas, inPixels);
    context.globalAlpha = 1;
  }

  return {
    get picked() {
      return picked();
    },
    get isCarrying() {
      return drag !== undefined;
    },
    get isCropping() {
      return photos.isCropping;
    },
    add() {
      const { texts } = editing.choices;
      pick(undefined);
      photos.unpick();
      const { font, color, backing } = texts.at(-1) ?? startingText;
      const y = freeHeight(texts, shown.canvas);
      draft = { ...startingText, id: crypto.randomUUID(), y, font, color, backing, size: texts.length > 0 ? NEXT_SIZE : startingText.size };
      fitDraft();
      pickedId = draft.id;
      requestFrame();
    },
    pick,
    change,
    remove,
    loadFonts: () => loadFonts(true),
    settle() {
      endKeyDrag();
      endDrag();
    },
    stepBack() {
      if (pickedId === undefined) return false;
      pick(undefined);
      return true;
    },
    press(at) {
      const id = photos.needsPress ? undefined : idAt(at);
      if (id === undefined && handleOfPicked(at, HANDLE_REACH)) return;
      if (id !== undefined && id === pickedId) typesOnClick = true;
      else if (id !== undefined) pick(id);
      else {
        const endsTyping = wasTyping && pickedId !== undefined;
        pick(undefined);
        if (!endsTyping) photos.press(at);
      }
    },
    pickUp(at, source) {
      const [idBefore, draftBefore, pickPhotoAgain] = [pickedId, draft, photos.rememberPick()];
      pickAgain = () => {
        pickPhotoAgain();
        [pickedId, draft] = [idBefore, draftBefore];
        requestFrame();
      };
      const reach = reachOf(source);
      const handle = handleOfPicked(at, reach);
      const id = handle ? pickedId : photos.needsPress || photos.hasHandleAt(at, source) ? undefined : idAt(at);
      if (id === undefined) {
        const use = photos.pickUp(at, source);
        if (use !== "moves view") pick(undefined);
        return use;
      }
      if (source === "finger" && id !== pickedId) return "moves view";
      pick(id);
      startDrag(at, handle);
      requestFrame();
      return "carries photo";
    },
    carry(at) {
      if (drag) drag.to(at);
      else photos.carry(at);
    },
    drop() {
      if (drag) endDrag();
      else photos.drop();
    },
    putBack,
    takeBackPickUp() {
      putBack();
      pickAgain();
    },
    startPinch: photos.startPinch,
    pinch: photos.pinch,
    wheel: photos.wheel,
    show(view) {
      if (pickedId !== undefined && !picked()) pickedId = undefined; // Undo took it away.
      if (draft && draftFitsFiles !== loadedFileCount()) fitDraft();
      draw(view);
      const text = picked();
      ring.hidden = text === undefined;
      toolbar.hidden = text === undefined || drag !== undefined || draft !== undefined;
      if (!text) return;
      const box = boxOf(text);
      ring.style.transform = `translate(${box.x}px, ${box.y}px) rotate(${box.angle}deg)`;
      ring.style.width = `${box.width}px`;
      ring.style.height = `${box.height}px`;
      showHandles(ring, box, canvas);
      if (drag) showGuides(guideLines, guides, view);
    },
  };
}
