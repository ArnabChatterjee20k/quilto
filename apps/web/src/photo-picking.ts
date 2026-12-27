import { largeCount, mostLarge } from "@quilto/engine";
import { edgesOf } from "./page-edges.ts";
import type { Layout, Outline, Point, ShapeLayout, View } from "@quilto/engine";
import { writeOnButton } from "./button-words.ts";
import { clearedIfEmpty, DATE_ORDER_OFF, isByDate, largeInFront, photomosaicIn, photoMadeLarge, photoMadeSmall, photosSwapped, shapeIn, withoutPhotos } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { SWAP_PHOTOS } from "./editing.ts";
import type { Editing } from "./editing.ts";
import type { Freeform } from "./freeform.ts";
import { photoCountText } from "./photo-list.ts";
import { drawLockMarks } from "./lock-marks.ts";
import { outlinePath } from "./outline-path.ts";
import type { PhotoCropping } from "./photo-cropping.ts";
import { cursorFor, handleAt, middleOf, showGuides, showHandles } from "./tile-frame.ts";
import type { FrameHandle } from "./tile-frame.ts";
import type { DragSource, PhotoCommands } from "./view-input.ts";
import { afterLayout, showBelow } from "./settings.ts";

/** How long the note on a photo stays. */
const NOTE_MS = 2500;
/** For a note that explains something. */
const LONG_NOTE_MS = 5000;
/** How far a held photo must be moved to count as carried once others arrived under it, in CSS pixels. A hand is never quite still. */
const CARRY_DISTANCE = 12;
/** Longest side of the copy that travels with the pointer, in CSS pixels. */
const CARRIED_SIZE = 112;
/** CSS pixels from a handle's middle that still count as on it. A finger is less exact. */
export const HANDLE_REACH = 14;
const FINGER_REACH = 22;
export const reachOf = (source: DragSource) => (source === "mouse" ? HANDLE_REACH : FINGER_REACH);

/** A photo's place on screen before it is turned, in CSS pixels from the canvas area's top left. */
export interface ScreenBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Clockwise degrees around its middle. */
  readonly angle: number;
}

/** The collage as it is on screen. */
export interface ShownPhotos {
  /** Bottom first where they overlap. In a photomosaic one for each tile, so photos come more than once. */
  readonly ids: readonly string[];
  /** Of photos, not of tiles. */
  readonly count: number;
  idAt(point: Point): string | undefined;
  /** Where a photo comes over from the page before, that page opens and has it picked. False if there is none. */
  openPageOfPhoto(at: Point): boolean;
  /** Whether a shape leaves the photos there. Without one it leaves them everywhere. */
  readonly isInShape: (at: Point) => boolean;
  /** In a photomosaic, of the copy that was picked. */
  readonly windowSize: { readonly width: number; readonly height: number };
  boxOf(photoId: string): ScreenBox | undefined;
  /** Of the tile of `ids[index]`. */
  boxAt(index: number): ScreenBox;
  /** From now on `boxOf` gives this copy of the photo, by its place in `ids` or by a point on it. */
  pickCopy(at: number | Point): void;
  /** Where the photo is locked. */
  lockedBoxOf(photoId: string): ScreenBox | undefined;
  /** Where `boxOf` is, as parts of the area that the photomosaic fills. */
  placeInMosaic(photoId: string): Point;
  /** The whole canvas on screen. */
  readonly collage: ScreenBox;
  readonly outline: Outline;
  /** Closer than the whole canvas, so photos can be outside the window. */
  readonly isZoomedIn: boolean;
  /** Moves the view if the photo is outside it. */
  reveal(photoId: string): void;
  /** Moves the view, and zooms out if it has to, until all of the photo is in sight. Also right after a change to the choices. */
  revealWhole(photoId: string): void;
  describe(photoId: string): string;
  /** The photo that the others form in a photomosaic. */
  readonly formedPhoto: { readonly id: string; readonly name: string } | undefined;
  /** `formsAnother` says that they form another photo now, because these were removed. */
  onRemoved(photoIds: readonly string[], formsAnother: string | undefined): void;
  /** The person chose a file to put in the place of this photo. */
  onReplace(photoId: string, file: File): void;
}

export interface PhotoPicking extends PhotoCommands {
  readonly pickedId: string | undefined;
  readonly isCarrying: boolean;
  /** The next press is for a photo: one is being cropped or swapped. */
  readonly needsPress: boolean;
  /** Whether a drag that starts here is for a handle of the picked photo. */
  hasHandleAt(point: Point, source: DragSource): boolean;
  /** Picks the photo there for its menu, or takes the picked one. Gives where the menu opens. */
  pickForMenu(at: Point | undefined): Point | undefined;
  /** As if it was pressed, and moves the view until all of it is in sight. */
  pick(photoId: string): void;
  unpick(): void;
  /** Also ones that aren't picked. One undo step for all of them. Tells what happened, in words. */
  remove(photoIds: readonly string[]): string;
  /** Gives what picks again what is picked now. */
  rememberPick(): () => void;
  /** The photo stays picked. */
  stopCropping(): void;
  /** Lights up the photo that a dragged file would replace. */
  showDropTarget(photoId: string | undefined): void;
  /** The new photo is picked if the replaced one was. */
  noteReplaced(goneId: string, newId: string): void;
  /** Ends a drag or swap before undo or redo. The photo stays picked if it is still there afterwards. */
  settle(): void;
  /** Goes one step back: out of cropping or swapping, then out of the picked photo. Returns false when nothing was picked. */
  stepBack(): boolean;
  /** The menu with what a phone has no room for. Then `stepBack` closes it. */
  readonly isMoreOpen: boolean;
  /** How far up the view has to go for the picked photo to be in sight above that menu. */
  readonly coveredByMore: number;
  /** Puts the rings and lock marks where the photos are now. Only right after drawing, because it can copy a photo from the canvas. */
  showMarks(cornerRadius: number, outline: Outline, view: View): void;
}

export const DIRECTIONS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

function nameOfShape({ form, words, example }: ShapeLayout): string {
  if (form !== "letters") return form;
  return /^\p{Nd}*$/u.test(words ?? example ?? "") ? "number" : "letters";
}

/**
 * Picking a photo with its toolbar, and swapping two photos by dragging, with the toolbar or with the keyboard.
 * In Freeform, drags and arrow keys move, resize and turn the photo instead. While a photo is cropped, they move it in its frame.
 */
export function createPhotoPicking(
  canvas: HTMLCanvasElement, editing: Editing, freeform: Freeform, cropping: PhotoCropping, shown: ShownPhotos,
  layoutWithLarge: () => Layout, announce: (text: string) => void, requestFrame: () => void,
): PhotoPicking {
  const toolbar = document.querySelector<HTMLElement>("#photo-toolbar")!;
  const button = (action: string) => toolbar.querySelector<HTMLButtonElement>(`[data-photo=${action}]`)!;
  const swapButton = button("swap");
  const lockButton = button("lock");
  const enlargeButton = button("enlarge");
  const arrangeButton = button("arrange");
  const frontButton = button("front");
  const backButton = button("back");
  const moreButton = button("more"), cropButton = button("crop"), wayBack = document.querySelector<HTMLElement>("#back-to-all-photos")!;
  const more = document.querySelector<HTMLElement>("#more-for-photo")!;
  /** For a photo on one of several pages, see `page-strip.ts`. */
  const forPages = ["move-to-page", "continue-photo", "continue-hint"].map((id) => document.querySelector<HTMLElement>(`#${id}`)!);
  const guideLines = [...document.querySelectorAll<HTMLElement>(".guide")];
  const pickedRing = document.querySelector<HTMLElement>("#picked-ring")!;
  const targetRing = document.querySelector<HTMLElement>("#swap-target-ring")!;
  const carriedPhoto = document.querySelector<HTMLCanvasElement>("#carried-photo")!;
  const lockMarks = document.querySelector<HTMLCanvasElement>("#lock-marks")!;
  const photoNote = document.querySelector<HTMLElement>("#photo-note")!;

  let picked: string | undefined;
  /** The person chose Swap, and the next photo they pick trades places with the picked one. */
  let isSwapping = false;
  let isCarrying = false;
  /** Where the copy of a carried photo is. There is none while the photo itself moves, in Freeform or in its frame. */
  let carriedAt: Point | undefined;
  /** The last move took it off its own place. A photo that is only held is not meant for another one. */
  let isOffItsPlace = false;
  /** Where the pointer last was on the carried photo's own place. */
  let heldAt: Point = { x: 0, y: 0 };
  let swapTarget: string | undefined;
  let dropTarget: string | undefined;
  /** The photo under the carried one, which can't be swapped. */
  let lockedTarget: string | undefined;
  let notedPhoto: string | undefined;
  /** Lets the photo be seen, while a note on a locked one is right where the pointer is. */
  let isNoteAtBottom = false;
  let noteTimer: ReturnType<typeof setTimeout> | undefined;
  /** What the toolbar's buttons were last set for. */
  let toolbarChoices: CollageChoices | undefined;
  /** The arrow key that began the current run of steps, which undo takes back at once. */
  let heldKey: string | undefined;
  /** Picks again what was picked before the last `pickUp`. */
  let pickAgain = () => {};

  /** There the colors say where photos go, so none can be put elsewhere. */
  const isMosaic = () => photomosaicIn(editing.choices) !== undefined;
  const isLocked = (id: string) => editing.choices.lockedPhotoIds.includes(id);

  const showMore = (isOpen: boolean) => {
    if (!isOpen && more.contains(document.activeElement)) moreButton.focus({ preventScroll: true });
    more.hidden = !isOpen;
    moreButton.ariaExpanded = `${isOpen}`;
    requestFrame(); // The view makes room for it.
  };
  /** On a phone, what is needed less often is behind More. The styles decide where that is. */
  const putButtons = () => {
    const isShort = getComputedStyle(toolbar).getPropertyValue("--has-more") !== "";
    const isTight = isShort && !wayBack.hidden && toolbar.parentElement!.clientWidth < 360; // With seven, the letters would be too small.
    if (isShort === more.hasChildNodes() && isTight === more.contains(cropButton)) return;
    showMore(false);
    moreButton.before(...(isTight ? [button("replace")] : [cropButton, button("replace")]));
    const [besideSwap, besideReplace] = [[enlargeButton, lockButton], [button("caption"), button("colors"), arrangeButton, frontButton, backButton]];
    if (isShort) return more.append(...(isTight ? [cropButton] : []), ...besideSwap, ...besideReplace, ...forPages);
    document.querySelector("#page-strip")!.append(...forPages);
    swapButton.after(...besideSwap);
    button("replace").after(...besideReplace);
  };
  const buttonsPlace = new ResizeObserver(putButtons);
  for (const part of [toolbar.parentElement!, wayBack]) buttonsPlace.observe(part);
  moreButton.addEventListener("click", () => showMore(more.hidden));
  more.addEventListener("click", () => showMore(false)); // After what the button does.
  // A press beside it only closes it.
  let hasClosedMore = false;
  addEventListener("pointerdown", (event) => {
    hasClosedMore = !more.hidden && !(event.target as Element).closest("#more-for-photo, [data-photo=more]");
    if (!hasClosedMore) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    showMore(false);
  }, { capture: true });
  addEventListener("click", (event) => {
    if (!hasClosedMore || event.detail === 0) return; // By a key.
    hasClosedMore = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true });

  function show(nextPicked: string | undefined): void {
    if (cropping.photoId && nextPicked !== cropping.photoId) endCrop();
    if (nextPicked && nextPicked !== picked) announce(shown.describe(nextPicked));
    const isAnother = nextPicked !== picked;
    picked = nextPicked;
    if (!picked) isSwapping = false;
    if (!isSwapping && !isCarrying) swapTarget = undefined;
    const hadFocus = toolbar.contains(document.activeElement);
    toolbar.hidden = picked === undefined || isCarrying || cropping.photoId !== undefined;
    if (hadFocus && toolbar.hidden) canvas.focus({ preventScroll: true }); // By the next frame, the browser can have taken it from the hidden button.
    if (isAnother || toolbar.hidden || isSwapping) showMore(false);
    if (!picked) canvas.style.cursor = "";
    toolbarChoices = undefined;
    requestFrame();
  }

  function showToolbar(id: string): void {
    toolbarChoices = editing.choices;
    swapButton.hidden = isMosaic();
    swapButton.disabled = isLocked(id);
    swapButton.ariaPressed = `${isSwapping}`;
    writeOnButton(swapButton, isSwapping ? "Now pick another" : "Swap");
    lockButton.ariaLabel = isLocked(id) ? "Unlock place" : "Lock place";
    writeOnButton(lockButton.firstElementChild!, isLocked(id) ? "Unlock" : "Lock");
    lockButton.toggleAttribute("data-is-locked", isLocked(id));
    const { size, whyNot } = sizeChange(id);
    enlargeButton.hidden = freeform.isOn || shown.count < 2;
    enlargeButton.disabled = isLocked(id);
    enlargeButton.ariaLabel = `Make ${size}`;
    writeOnButton(enlargeButton.lastElementChild!, size);
    enlargeButton.ariaDisabled = whyNot === undefined ? null : "true";
    enlargeButton.title = whyNot ?? "";
    arrangeButton.hidden = freeform.isOn || isMosaic();
    frontButton.hidden = backButton.hidden = !freeform.isOn;
    if (!freeform.isOn) return;
    frontButton.disabled = isLocked(id) || !freeform.canRestack(id, "front");
    backButton.disabled = isLocked(id) || !freeform.canRestack(id, "back");
  }

  const hasLargePhotos = () => editing.choices.layout.kind === "feature";

  /** Those that are large now, or would be in the layout that has large photos. */
  function largePhotos(): readonly string[] {
    const { photoIds, largePhotoIds, layout } = editing.choices;
    const chosen = largeInFront(photoIds, largePhotoIds);
    const count = layout.kind === "feature" ? largeCount({ ...layout, large: chosen.length }, shown.count) : Math.min(chosen.length, mostLarge(shown.count));
    return (layout.kind === "feature" ? shown.ids : chosen).slice(0, count);
  }

  /** What the button would make of the photo, and why it can't. */
  function sizeChange(id: string): { size: "large" | "small"; whyNot?: string } {
    const shape = shapeIn(editing.choices);
    if (shape) return { size: "large", whyNot: `A large photo would take your ${nameOfShape(shape)} away. With Swap, it can go to a larger place.` };
    if (isMosaic()) return { size: "large", whyNot: "A large photo would take your photomosaic away. For one, choose the layout Large photos." };
    const large = largePhotos();
    const most = mostLarge(shown.count);
    if (hasLargePhotos() && large.includes(id)) return { size: "small", ...(large.length === 1 && { whyNot: "One photo is always large here. Make another one large first." }) };
    // Where only one can be large, it takes turns.
    if (large.includes(id) || large.length < most || most === 1) return { size: "large" };
    if (!hasLargePhotos()) return { size: "large", whyNot: `Large photos already has ${most} large ones. Choose that layout to make one small.` };
    return { size: "large", whyNot: `${most} photos are large already, the most ${most < 6 ? `with ${shown.count} photos` : "there can be"}. Make one small first.` };
  }

  /** The handle of the picked photo at a point. */
  function handleOfPicked(at: Point, reach: number): FrameHandle | undefined {
    const box = freeform.isOn && picked && !isSwapping && !cropping.photoId && !isLocked(picked) ? shown.boxOf(picked) : undefined;
    return box && handleAt(box, at, reach, shown.windowSize);
  }

  /** Dragging in Freeform. While the whole collage is in sight, moving that would show nothing new, so every pull is for the photo. */
  function pickUpTile(at: Point, source: DragSource): ReturnType<PhotoCommands["pickUp"]> {
    const handle = handleOfPicked(at, reachOf(source));
    const id = handle ? picked : shown.idAt(at);
    if (!id || (source === "finger" && isLocked(id))) return "moves view";
    if (!handle && isForView(id, source)) return "moves view";
    if (isLocked(id)) {
      sayLocked(id);
      return "nothing";
    }
    endKeyDrag();
    isSwapping = false;
    isCarrying = true;
    show(id);
    freeform.startDrag(id, at, handle);
    return "carries photo";
  }

  /** Zoomed in, photos fill the window, so only a picked one is meant to be carried. */
  const isForView = (id: string, source: DragSource) => shown.isZoomedIn && source !== "rested finger" && (id !== picked || isLocked(id));

  function swap(first: string, second: string): void {
    isSwapping = false;
    if (isLocked(second)) sayLocked(second);
    else {
      const wasByDate = isByDate(editing.choices);
      editing.change(SWAP_PHOTOS, freeform.isOn ? { arrangement: freeform.swapped(first, second) } : photosSwapped(editing.choices, first, second));
      const isDateOrderOff = wasByDate && !isByDate(editing.choices);
      announce(isDateOrderOff ? `Swapped. ${DATE_ORDER_OFF}` : "Swapped");
      if (isDateOrderOff) note(first, DATE_ORDER_OFF, NOTE_MS);
    }
    show(first);
  }

  function findTarget(at: Point): void {
    const over = shown.idAt(at);
    const isLockedPhoto = over !== undefined && isLocked(over);
    lockedTarget = isLockedPhoto ? over : undefined;
    swapTarget = over !== picked && !isLockedPhoto ? over : undefined;
  }

  function endCarry(): void {
    isCarrying = false;
    carriedAt = lockedTarget = undefined;
  }

  function showCarried(): void {
    const box = isCarrying && picked && carriedAt ? shown.boxOf(picked) : undefined;
    if (carriedPhoto.hidden && box) copyFromCanvas(box);
    carriedPhoto.hidden = box === undefined;
    if (box) carriedPhoto.style.transform = `translate(${carriedAt!.x}px, ${carriedAt!.y}px) translate(-50%, -50%) rotate(${box.angle}deg)`;
  }

  /** The part of the photo that is in the window. */
  function copyFromCanvas(box: ScreenBox): void {
    const pixelRatio = canvas.width / canvas.clientWidth;
    const [left, top] = [Math.max(0, box.x), Math.max(0, box.y)];
    const width = Math.min(canvas.clientWidth, box.x + box.width) - left;
    const height = Math.min(canvas.clientHeight, box.y + box.height) - top;
    const scale = Math.min(1, CARRIED_SIZE / Math.max(width, height));
    carriedPhoto.style.width = `${width * scale}px`;
    carriedPhoto.width = Math.max(1, Math.round(width * scale * pixelRatio));
    carriedPhoto.height = Math.max(1, Math.round(height * scale * pixelRatio));
    // Turned back, so a photo that is turned fills the copy. The copy is then turned as a whole.
    const context = carriedPhoto.getContext("2d")!;
    const middle = middleOf(box);
    context.scale(carriedPhoto.width / width, carriedPhoto.height / height);
    context.translate(middle.x - left, middle.y - top);
    context.rotate((-box.angle * Math.PI) / 180);
    // Around a hexagon or a circle the canvas shows the photos next to it.
    carriedPhoto.toggleAttribute("data-is-cut-out", shown.outline !== "rectangle");
    if (shown.outline !== "rectangle") context.clip(outlinePath(shown.outline, box.width, box.height, Infinity));
    context.drawImage(canvas, -middle.x, -middle.y, canvas.clientWidth, canvas.clientHeight);
  }

  function sayLocked(id: string): void {
    announce("That photo is locked");
    note(id, "This photo is locked", NOTE_MS);
    isNoteAtBottom = false;
  }

  /** From the top of the canvas area, in CSS pixels. */
  const roomAboveToolbar = () => (toolbar.hidden ? Infinity : toolbar.getBoundingClientRect().top - canvas.getBoundingClientRect().top);

  function note(id: string, text: string, duration: number): void {
    notedPhoto = id;
    photoNote.textContent = text;
    isNoteAtBottom = true;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => {
      notedPhoto = undefined;
      requestFrame();
    }, duration);
    requestFrame();
  }

  function pickOrSwap(id: string | undefined): void {
    if (isSwapping && picked && id && id !== picked) swap(picked, id);
    else show(id);
  }

  function remove(photoIds: readonly string[]): string {
    show(undefined);
    const formed = shown.formedPhoto?.id;
    const what = photoIds.length === 1 ? "photo" : photoCountText(photoIds.length);
    const left = withoutPhotos({ ...editing.choices, arrangement: freeform.kept }, new Set(photoIds));
    editing.change(`Remove ${what}`, clearedIfEmpty(left));
    const { id, name } = shown.formedPhoto ?? {};
    const formedNow = id === formed ? undefined : name;
    const text = `${photoIds.length === 1 ? "Photo" : what} removed${formedNow === undefined ? "" : `. The others now form ${formedNow}`}`;
    announce(text);
    canvas.focus({ preventScroll: true });
    shown.onRemoved(photoIds, formedNow === undefined ? undefined : text);
    return text;
  }

  /** Undo can take the photo away, and only the next frame lets go of it. */
  function letGoIfGone(): boolean {
    if (picked === undefined || editing.choices.photoIds.includes(picked)) return false;
    show(undefined);
    return true;
  }
  toolbar.addEventListener("click", (event) => {
    if (picked !== undefined && !letGoIfGone()) return;
    event.stopPropagation();
    canvas.focus({ preventScroll: true });
  }, { capture: true });
  swapButton.addEventListener("click", () => {
    isSwapping = !isSwapping;
    show(picked);
    canvas.focus({ preventScroll: true });
  });
  lockButton.addEventListener("click", () => {
    const { lockedPhotoIds } = editing.choices;
    const id = picked!;
    isSwapping = false;
    const mosaic = photomosaicIn(editing.choices);
    if (isLocked(id)) editing.change("Unlock photo", { lockedPhotoIds: lockedPhotoIds.filter((other) => other !== id) });
    else editing.change("Lock photo", {
      lockedPhotoIds: [...lockedPhotoIds, id],
      ...(mosaic && { layout: { ...mosaic, lockedAt: { ...mosaic.lockedAt, [id]: shown.placeInMosaic(id) } } }),
    });
    show(id);
  });
  enlargeButton.addEventListener("click", () => {
    const id = picked!;
    const { size, whyNot } = sizeChange(id);
    if (whyNot !== undefined) {
      announce(whyNot);
      return note(id, whyNot, LONG_NOTE_MS);
    }
    isSwapping = false;
    canvas.focus({ preventScroll: true });
    const { choices } = editing;
    const wasOtherLayout = !hasLargePhotos();
    const large = largePhotos();
    const most = mostLarge(shown.count);
    if (size === "small") editing.change("Make small", photoMadeSmall(choices, id, large));
    else {
      const staying = large.includes(id) || large.length < most ? large : [];
      const replaced = wasOtherLayout ? undefined : large.find((other) => !staying.includes(other));
      if (replaced && isLocked(replaced)) return sayLocked(replaced);
      editing.change("Make large", {
        ...(large.includes(id) ? {} : photoMadeLarge(choices, id, staying)),
        ...(wasOtherLayout && { layout: layoutWithLarge(), arrangement: freeform.kept }),
      });
    }
    const count = most > 1 ? `${largePhotos().length} of ${most}` : "";
    const news = wasOtherLayout ? `Layout changed to Large photos${count && `, ${count}`}` : size === "small" ? "Small again" : count ? `Large, ${count}` : "Large";
    announce(news);
    note(id, news, wasOtherLayout ? LONG_NOTE_MS : NOTE_MS);
    show(id);
    shown.revealWhole(id);
  });
  function crop(): void {
    isSwapping = false;
    cropping.start(picked!);
    show(picked);
    canvas.focus({ preventScroll: true });
  }
  function endCrop(): void {
    endKeyDrag();
    cropping.stop();
    endCarry(); // A drag that goes on must not carry the photo to another place.
  }
  function stopCropping(): void {
    endCrop();
    show(picked);
  }
  /** The person is done, so the keyboard goes back to the collage. */
  function finishCropping(): void {
    stopCropping();
    canvas.focus({ preventScroll: true });
  }
  button("crop").addEventListener("click", crop);
  document.querySelector("#crop-done")!.addEventListener("click", finishCropping);
  canvas.addEventListener("dblclick", () => {
    if (picked && !cropping.photoId) crop();
  });
  arrangeButton.addEventListener("click", () => {
    isSwapping = false;
    freeform.start();
    document.querySelector<HTMLDetailsElement>("details:has(#layout)")!.open = true; // The photo's size and angle are there.
    show(picked);
    const sizeAndAngle = document.querySelector("#tile-shape")!;
    afterLayout(() => showBelow(sizeAndAngle, sizeAndAngle));
    canvas.focus({ preventScroll: true });
  });
  frontButton.addEventListener("click", () => {
    editing.change("Bring to front", { arrangement: freeform.restacked(picked!, "front") });
    announce("Brought to front");
  });
  backButton.addEventListener("click", () => {
    editing.change("Send to back", { arrangement: freeform.restacked(picked!, "back") });
    announce("Sent to back");
  });
  const replacement = document.querySelector<HTMLInputElement>("#choose-replacement")!;
  let toReplace = "";
  button("replace").addEventListener("click", () => {
    toReplace = picked!;
    replacement.click();
  });
  replacement.addEventListener("change", () => {
    const file = replacement.files?.[0];
    replacement.value = ""; // So choosing the same file again counts as a change.
    if (file) shown.onReplace(toReplace, file);
  });
  button("remove").addEventListener("click", () => remove([picked!]));
  button("done").addEventListener("click", () => {
    show(undefined);
    canvas.focus({ preventScroll: true });
  });

  canvas.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || isCarrying || letGoIfGone()) return;
    const direction = DIRECTIONS[event.key];
    if (cropping.photoId) {
      if (event.key === "Enter") finishCropping();
      else if (!pressToCrop(event.key)) return;
    } else if (event.key === "Enter" && freeform.isOn && picked && !isSwapping) pickNext(event.shiftKey ? -1 : 1);
    else if (event.key === "Enter") {
      const first = picked ? undefined : firstInView(shown, canvas, new Set(editing.choices.photoIds));
      if (first !== undefined) shown.pickCopy(first);
      pickOrSwap(picked ? (swapTarget ?? picked) : first === undefined ? undefined : shown.ids[first]);
    }
    else if (!picked) return;
    else if (direction && freeform.isOn && !isSwapping) nudge(event.key, direction, event.shiftKey);
    else if (direction) {
      const index = neighbor(shown, swapTarget ?? picked, direction);
      const next = index === undefined ? undefined : shown.ids[index];
      if (index !== undefined) shown.pickCopy(index);
      if (next && isSwapping) {
        swapTarget = next;
        announce(shown.describe(next));
        requestFrame();
      } else if (next) show(next);
      if (next) shown.reveal(next);
    } else if (event.key === "Delete" || event.key === "Backspace") remove([picked]);
    else return;
    event.preventDefault();
  });

  // Also with the focus on the slider or a button. Before the view's own keys, which leave alone what was used here.
  addEventListener("keydown", (event) => {
    if (!cropping.photoId || isCarrying || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!/^[+=-]$/.test(event.key) || (event.target as HTMLElement).closest("textarea, input:not([type=range], [type=radio])")) return;
    if (!letGoIfGone() && pressToCrop(event.key)) event.preventDefault();
  });

  /** Arrow keys move the photo in Freeform, so Enter goes on to another one. */
  function pickNext(by: 1 | -1): void {
    const ids = editing.choices.photoIds.filter((id) => shown.boxOf(id));
    const next = ids.at((ids.indexOf(picked!) + by) % ids.length)!;
    show(next);
    shown.reveal(next);
  }

  /** Everything while the key is down is one undo step, or two if Shift changes in between. */
  function nudge(key: string, direction: Point, resizes: boolean): void {
    if (isLocked(picked!)) return sayLocked(picked!);
    const label = resizes ? "Resize photo" : "Move photo";
    const { gesture } = editing.history;
    if (heldKey === undefined && !gesture) {
      heldKey = key;
      editing.startDrag(label);
    } else if (heldKey !== undefined && gesture && gesture.label !== label) editing.startDrag(label); // After Escape there is none.
    freeform.nudge(picked!, direction, resizes);
  }
  /** Everything while the key is down is one undo step. */
  function pressToCrop(key: string): boolean {
    const isFirst = heldKey === undefined && !editing.history.gesture;
    if (isFirst) editing.startDrag("Crop photo");
    const isUsed = cropping.press(key);
    if (isFirst && isUsed) heldKey = key;
    else if (isFirst) editing.endDrag();
    return isUsed;
  }
  function endKeyDrag(): void {
    if (heldKey === undefined) return;
    heldKey = undefined;
    const { gesture } = editing.history;
    editing.endDrag();
    const place = picked && freeform.isOn && !cropping.photoId && gesture && gesture.state !== editing.choices ? freeform.placeOf(picked) : undefined;
    if (!place) return;
    const percent = (part: number) => `${Math.round(part * 100)}%`;
    announce(gesture!.label === "Move photo"
      ? `Moved to ${percent(place.x)} across, ${percent(place.y)} down`
      : `Now ${percent(place.width)} wide, ${percent(place.height)} high`);
  }
  addEventListener("keyup", ({ key }) => {
    if (key === heldKey) endKeyDrag();
  });
  addEventListener("blur", endKeyDrag);

  canvas.addEventListener("pointermove", (event) => {
    if (event.buttons !== 0 || !picked || cropping.photoId) return;
    const { left, top } = canvas.getBoundingClientRect();
    const handle = handleOfPicked({ x: event.clientX - left, y: event.clientY - top }, HANDLE_REACH);
    canvas.style.cursor = handle ? cursorFor(handle, shown.boxOf(picked)!.angle) : "";
  });

  function putBack(): void {
    if (!isCarrying) return;
    if (cropping.photoId) {
      endCarry();
      cropping.putBack();
      return;
    }
    freeform.putBack();
    endCarry();
    show(freeform.isOn ? picked : undefined);
  }

  function rememberPick(): () => void {
    const [id, wasSwapping, noted, noteText, wasNoteAtBottom] = [picked, isSwapping, notedPhoto, photoNote.textContent, isNoteAtBottom];
    return () => {
      isSwapping = wasSwapping;
      notedPhoto = noted;
      photoNote.textContent = noteText;
      isNoteAtBottom = wasNoteAtBottom;
      show(id);
    };
  }

  return {
    get pickedId() {
      return picked;
    },
    get isCarrying() {
      return isCarrying;
    },
    get needsPress() {
      return isSwapping || cropping.photoId !== undefined;
    },
    hasHandleAt: (at, source) => handleOfPicked(at, reachOf(source)) !== undefined,
    pick(photoId) {
      isSwapping = false;
      show(photoId);
      shown.revealWhole(photoId);
    },
    remove,
    unpick() {
      freeform.drop();
      show(undefined);
    },
    rememberPick,
    stopCropping() {
      if (cropping.photoId) stopCropping();
    },
    showDropTarget(photoId) {
      if (photoId === dropTarget) return;
      dropTarget = photoId;
      targetRing.toggleAttribute("data-takes-drop", photoId !== undefined);
      requestFrame();
    },
    noteReplaced(goneId, newId) {
      if (picked === goneId) show(newId);
    },
    settle() {
      endKeyDrag();
      freeform.drop();
      cropping.endDrag();
      endCarry();
      isSwapping = false;
      show(picked);
    },
    get isMoreOpen() {
      return !more.hidden;
    },
    get coveredByMore() {
      const box = !more.hidden && picked ? shown.boxOf(picked) : undefined;
      if (!box) return 0;
      const [list, { left, top }] = [more.getBoundingClientRect(), toolbar.parentElement!.getBoundingClientRect()];
      const across = Math.min(box.x + box.width, list.right - left) - Math.max(box.x, list.left - left);
      const down = Math.min(box.y + box.height, list.bottom - top) - Math.max(box.y, list.top - top);
      if (across <= 0 || down <= 0 || across * down < (box.width * box.height) / 2) return 0;
      return Math.max(0, Math.min(box.y + box.height - (list.top - top), box.y - 8));
    },
    stepBack() {
      if (!picked) return false;
      if (!more.hidden) {
        showMore(false);
        return true;
      }
      if (cropping.photoId) {
        finishCropping();
        return true;
      }
      const wasSwapping = isSwapping;
      isSwapping = false;
      show(wasSwapping ? picked : undefined);
      return true;
    },
    get isCropping() {
      return cropping.photoId !== undefined;
    },
    startPinch(at) {
      isCarrying = true;
      cropping.startPinch(at);
    },
    pinch: cropping.pinch,
    wheel: cropping.wheel,
    pickForMenu(at) {
      if (isCarrying) return undefined;
      if (!at) return picked ? middleOf(shown.boxOf(picked)!) : undefined;
      const id = shown.idAt(at);
      if (id === undefined) return undefined;
      shown.pickCopy(at);
      show(id);
      return at;
    },
    press(at) {
      if (cropping.photoId) {
        if (!cropping.isOnPhoto(at)) finishCropping();
        return;
      }
      const id = shown.idAt(at);
      if (id === undefined && shown.openPageOfPhoto(at)) return;
      // Handles only take drags, so a click on one picks the other photo that is seen there.
      if ((id === undefined || id === picked) && handleOfPicked(at, HANDLE_REACH)) return;
      if (id !== undefined) shown.pickCopy(at);
      pickOrSwap(id);
    },
    pickUp(at, source) {
      pickAgain = rememberPick();
      if (cropping.photoId) {
        endKeyDrag();
        isCarrying = true;
        cropping.startDrag(at);
        return "carries photo";
      }
      if (freeform.isOn) return pickUpTile(at, source);
      if (source === "finger" || isMosaic()) return "moves view";
      const id = shown.idAt(at);
      if (!id) return "moves view";
      if (isForView(id, source)) return "moves view";
      if (isLocked(id)) {
        sayLocked(id);
        return "nothing";
      }
      isSwapping = false;
      isCarrying = true;
      isOffItsPlace = false;
      carriedAt = heldAt = at;
      show(id);
      return "carries photo";
    },
    carry(at) {
      if (!isCarrying) return; // Undo ended it.
      if (cropping.photoId) return cropping.dragTo(at);
      if (freeform.isOn) return freeform.dragTo(at);
      carriedAt = at;
      if (shown.idAt(at) === picked) {
        isOffItsPlace = false;
        heldAt = at;
      } else if (shown.idAt(heldAt) === picked || Math.hypot(at.x - heldAt.x, at.y - heldAt.y) >= CARRY_DISTANCE) isOffItsPlace = true;
      if (isOffItsPlace) findTarget(at);
      else swapTarget = lockedTarget = undefined;
      requestFrame();
    },
    drop() {
      if (cropping.photoId) {
        endCarry();
        cropping.endDrag();
        return;
      }
      freeform.drop();
      const target = swapTarget ?? lockedTarget;
      endCarry();
      if (picked && target) swap(picked, target);
      else show(picked);
    },
    putBack,
    takeBackPickUp() {
      putBack();
      pickAgain();
    },
    showMarks(cornerRadius, outline, view) {
      if (picked && !shown.boxOf(picked)) show(undefined); // Undo took it away, or it turned out to be unreadable.
      if (isCarrying && carriedAt && isOffItsPlace) findTarget(carriedAt); // Photos that finish importing can move another one under it.
      const hasHandles = picked !== undefined && freeform.isOn && !isSwapping && !cropping.photoId && !isLocked(picked);
      for (const [ring, id] of [[pickedRing, picked], [targetRing, dropTarget ?? swapTarget]] as const) {
        const box = id === undefined ? undefined : shown.boxOf(id);
        ring.hidden = box === undefined || (cropping.photoId !== undefined && (ring === pickedRing || dropTarget === undefined));
        if (!box) continue;
        ring.style.transform = `translate(${box.x}px, ${box.y}px) rotate(${box.angle}deg)`;
        const [end, edge] = [box.x + box.width, shown.collage.x + shown.collage.width];
        const goesOn = id === edgesOf(editing.choices).right?.photoId && end > edge;
        ring.style.width = `${goesOn ? edge - box.x : box.width}px`;
        ring.toggleAttribute("data-goes-on", goesOn);
        ring.style.height = `${box.height}px`;
        // Handles are on the sides and corners of the whole box, so with them the ring shows the box.
        const isBox = outline !== "rectangle" && id === picked && hasHandles;
        ring.style.borderRadius = `${isBox ? 0 : Math.min(cornerRadius, box.width / 2, box.height / 2)}px`;
        ring.toggleAttribute("data-is-hexagon", outline === "hexagon" && !isBox);
      }
      if (picked && !isCarrying && toolbarChoices !== editing.choices) showToolbar(picked);
      pickedRing.toggleAttribute("data-has-handles", hasHandles);
      if (hasHandles) showHandles(pickedRing, shown.boxOf(picked!)!, shown.windowSize);
      showGuides(guideLines, freeform.guides, view);
      cropping.showMarks();
      showCarried();
      const { lockedPhotoIds } = editing.choices;
      const locked = new Set(lockedPhotoIds);
      const canOverlap = freeform.isOn || editing.choices.layout.kind === "scatter";
      const markable = (canOverlap && locked.size > 0 ? shown.ids : lockedPhotoIds).map((id) => ({ box: locked.has(id) ? shown.lockedBoxOf(id) : shown.boxOf(id), isLocked: locked.has(id) }));
      drawLockMarks(lockMarks, canvas, cropping.photoId ? [] : markable.filter((photo): photo is { box: ScreenBox; isLocked: boolean } => photo.box !== undefined), cornerRadius, outline, shown.collage, shown.isInShape);
      const noted = notedPhoto === undefined ? undefined : shown.boxOf(notedPhoto);
      photoNote.hidden = noted === undefined;
      if (!noted) return;
      const within = (middle: number, size: number, area: number) => Math.max(8, Math.min(area - size - 8, middle - size / 2));
      const { x, y } = middleOf(noted);
      photoNote.style.transform = `translate(${within(x, photoNote.offsetWidth, canvas.clientWidth)}px, ${within(isNoteAtBottom ? Math.min(noted.y + noted.height, roomAboveToolbar()) - photoNote.offsetHeight / 2 - 8 : y, photoNote.offsetHeight, canvas.clientHeight)}px)`;
    },
  };
}

/** The place in `ids` of the first photo whose middle is on screen, so picking starts where the person is looking. One that was just removed is shown until the next frame. */
function firstInView(shown: ShownPhotos, area: Element, inCollage: ReadonlySet<string>): number | undefined {
  const index = shown.ids.findIndex((id, i) => {
    if (!inCollage.has(id)) return false;
    const { x, y } = middleOf(shown.boxAt(i));
    return x >= 0 && y >= 0 && x <= area.clientWidth && y <= area.clientHeight;
  });
  return index < 0 ? undefined : index;
}

/** The place in `ids` of the closest photo in a direction. Being off to the side counts double, so arrows keep to a row or column. */
function neighbor(shown: ShownPhotos, from: string, direction: Point): number | undefined {
  const start = middleOf(shown.boxOf(from)!);
  let best: number | undefined;
  let bestDistance = Infinity;
  for (let i = 0; i < shown.ids.length; i++) {
    const middle = middleOf(shown.boxAt(i));
    const dx = middle.x - start.x;
    const dy = middle.y - start.y;
    const ahead = dx * direction.x + dy * direction.y;
    if (ahead < 1) continue;
    const distance = ahead + 2 * Math.abs(dx * direction.y + dy * direction.x);
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  }
  return best;
}
