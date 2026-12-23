import type { Point } from "@quilto/engine";
import { photosSwapped, withoutPhotos } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { drawLockMarks } from "./lock-marks.ts";
import type { PhotoCommands } from "./view-input.ts";

/** How long the note on a locked photo stays. */
const NOTE_MS = 2500;
/** Longest side of the copy that travels with the pointer, in CSS pixels. */
const CARRIED_SIZE = 112;

/** A photo's place on screen, in CSS pixels from the canvas area's top left. */
export interface ScreenBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The collage as it is on screen. */
export interface ShownPhotos {
  readonly ids: readonly string[];
  idAt(point: Point): string | undefined;
  boxOf(photoId: string): ScreenBox | undefined;
  /** Closer than the whole canvas, so photos can be outside the window. */
  readonly isZoomedIn: boolean;
  /** Moves the view if the photo is outside it. */
  reveal(photoId: string): void;
  describe(photoId: string): string;
}

export interface PhotoPicking extends PhotoCommands {
  readonly hasPicked: boolean;
  readonly pickedId: string | undefined;
  readonly isCarrying: boolean;
  unpick(): void;
  /** Goes one step back: out of swapping, then out of the picked photo. Returns false when nothing was picked. */
  stepBack(): boolean;
  /** Puts the rings and lock marks where the photos are now. Only right after drawing, because it can copy a photo from the canvas. */
  showMarks(cornerRadius: number): void;
}

const DIRECTIONS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

/** Picking a photo with its toolbar, and swapping two photos by dragging, with the toolbar or with the keyboard. */
export function createPhotoPicking(
  canvas: HTMLCanvasElement, editing: Editing, shown: ShownPhotos, announce: (text: string) => void, requestFrame: () => void,
): PhotoPicking {
  const toolbar = document.querySelector<HTMLElement>("#photo-toolbar")!;
  const button = (action: string) => toolbar.querySelector<HTMLButtonElement>(`[data-photo=${action}]`)!;
  const swapButton = button("swap");
  const lockButton = button("lock");
  const pickedRing = document.querySelector<HTMLElement>("#picked-ring")!;
  const targetRing = document.querySelector<HTMLElement>("#swap-target-ring")!;
  const carriedPhoto = document.querySelector<HTMLCanvasElement>("#carried-photo")!;
  const lockMarks = document.querySelector<HTMLCanvasElement>("#lock-marks")!;
  const lockedNote = document.querySelector<HTMLElement>("#locked-note")!;

  let picked: string | undefined;
  /** The person chose Swap, and the next photo they pick trades places with the picked one. */
  let isSwapping = false;
  let isCarrying = false;
  let carriedAt: Point | undefined;
  let swapTarget: string | undefined;
  /** The photo under the carried one, which can't be swapped. */
  let lockedTarget: string | undefined;
  let notedPhoto: string | undefined;
  let noteTimer: ReturnType<typeof setTimeout> | undefined;

  const isLocked = (id: string) => editing.choices.lockedPhotoIds.includes(id);

  function show(nextPicked: string | undefined): void {
    if (nextPicked && nextPicked !== picked) announce(shown.describe(nextPicked));
    picked = nextPicked;
    if (!picked) isSwapping = false;
    if (!isSwapping && !isCarrying) swapTarget = undefined;
    toolbar.hidden = picked === undefined || isCarrying;
    if (picked) {
      swapButton.disabled = isLocked(picked);
      swapButton.ariaPressed = `${isSwapping}`;
      swapButton.textContent = isSwapping ? "Now pick another" : "Swap";
      lockButton.textContent = isLocked(picked) ? "Unlock" : "Lock place";
    }
    requestFrame();
  }

  function swap(first: string, second: string): void {
    isSwapping = false;
    if (isLocked(second)) sayLocked(second);
    else {
      editing.change("Swap photos", { photoIds: photosSwapped(editing.choices, first, second) });
      announce("Swapped");
    }
    show(first);
  }

  function showCarried(): void {
    const box = isCarrying && picked && carriedAt ? shown.boxOf(picked) : undefined;
    if (carriedPhoto.hidden && box) copyFromCanvas(box);
    carriedPhoto.hidden = box === undefined;
    if (box) carriedPhoto.style.transform = `translate(${carriedAt!.x}px, ${carriedAt!.y}px) translate(-50%, -50%)`;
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
    carriedPhoto.getContext("2d")!.drawImage(
      canvas, left * pixelRatio, top * pixelRatio, width * pixelRatio, height * pixelRatio, 0, 0, carriedPhoto.width, carriedPhoto.height,
    );
  }

  function sayLocked(id: string): void {
    announce("That photo is locked");
    notedPhoto = id;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => {
      notedPhoto = undefined;
      requestFrame();
    }, NOTE_MS);
    requestFrame();
  }

  function pickOrSwap(id: string | undefined): void {
    if (isSwapping && picked && id && id !== picked) swap(picked, id);
    else show(id);
  }

  function remove(): void {
    const id = picked!;
    show(undefined);
    editing.change("Remove photo", withoutPhotos(editing.choices, new Set([id])));
    announce("Photo removed");
    canvas.focus({ preventScroll: true });
  }

  swapButton.addEventListener("click", () => {
    isSwapping = !isSwapping;
    show(picked);
    canvas.focus({ preventScroll: true });
  });
  lockButton.addEventListener("click", () => {
    const { lockedPhotoIds } = editing.choices;
    const id = picked!;
    isSwapping = false;
    if (isLocked(id)) editing.change("Unlock photo", { lockedPhotoIds: lockedPhotoIds.filter((other) => other !== id) });
    else editing.change("Lock photo", { lockedPhotoIds: [...lockedPhotoIds, id] });
    show(id);
  });
  button("remove").addEventListener("click", remove);
  button("done").addEventListener("click", () => {
    show(undefined);
    canvas.focus({ preventScroll: true });
  });

  canvas.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || isCarrying) return;
    const direction = DIRECTIONS[event.key];
    if (event.key === "Enter") pickOrSwap(picked ? (swapTarget ?? picked) : firstInView(shown, canvas));
    else if (!picked) return;
    else if (direction) {
      const next = neighbor(shown, swapTarget ?? picked, direction);
      if (next && isSwapping) {
        swapTarget = next;
        announce(shown.describe(next));
        requestFrame();
      } else if (next) show(next);
      if (next) shown.reveal(next);
    } else if (event.key === "Delete" || event.key === "Backspace") remove();
    else return;
    event.preventDefault();
  });

  return {
    get hasPicked() {
      return picked !== undefined;
    },
    get pickedId() {
      return picked;
    },
    get isCarrying() {
      return isCarrying;
    },
    unpick: () => show(undefined),
    stepBack() {
      if (!picked) return false;
      const wasSwapping = isSwapping;
      isSwapping = false;
      show(wasSwapping ? picked : undefined);
      return true;
    },
    press: (at) => pickOrSwap(shown.idAt(at)),
    pickUp(at, rested) {
      const id = shown.idAt(at);
      if (!id) return "moves view";
      // Zoomed in, photos fill the window, so only a picked one is meant to be carried.
      if (shown.isZoomedIn && !rested && (id !== picked || isLocked(id))) return "moves view";
      if (isLocked(id)) {
        sayLocked(id);
        return "nothing";
      }
      isSwapping = false;
      isCarrying = true;
      carriedAt = at;
      show(id);
      return "carries photo";
    },
    carry(at) {
      carriedAt = at;
      const over = shown.idAt(at);
      const isLockedPhoto = over !== undefined && isLocked(over);
      lockedTarget = isLockedPhoto ? over : undefined;
      swapTarget = over !== picked && !isLockedPhoto ? over : undefined;
      requestFrame();
    },
    drop() {
      const target = swapTarget ?? lockedTarget;
      isCarrying = false;
      lockedTarget = undefined;
      if (picked && target) swap(picked, target);
      else show(picked);
    },
    putBack() {
      isCarrying = false;
      lockedTarget = undefined;
      show(undefined);
    },
    showMarks(cornerRadius) {
      if (picked && !shown.boxOf(picked)) show(undefined); // It turned out to be unreadable.
      for (const [ring, id] of [[pickedRing, picked], [targetRing, swapTarget]] as const) {
        const box = id === undefined ? undefined : shown.boxOf(id);
        ring.hidden = box === undefined;
        if (!box) continue;
        ring.style.transform = `translate(${box.x}px, ${box.y}px)`;
        ring.style.width = `${box.width}px`;
        ring.style.height = `${box.height}px`;
        ring.style.borderRadius = `${Math.min(cornerRadius, box.width / 2, box.height / 2)}px`;
      }
      showCarried();
      const lockedBoxes = editing.choices.lockedPhotoIds.map(shown.boxOf).filter((box) => box !== undefined);
      drawLockMarks(lockMarks, canvas, lockedBoxes, cornerRadius);
      const noted = notedPhoto === undefined ? undefined : shown.boxOf(notedPhoto);
      lockedNote.hidden = noted === undefined;
      if (!noted) return;
      const within = (middle: number, size: number, area: number) => Math.max(8, Math.min(area - size - 8, middle - size / 2));
      const { x, y } = middleOf(noted);
      lockedNote.style.transform = `translate(${within(x, lockedNote.offsetWidth, canvas.clientWidth)}px, ${within(y, lockedNote.offsetHeight, canvas.clientHeight)}px)`;
    },
  };
}

const middleOf = ({ x, y, width, height }: ScreenBox): Point => ({ x: x + width / 2, y: y + height / 2 });

/** The first photo whose middle is on screen, so picking starts where the person is looking. */
function firstInView(shown: ShownPhotos, area: Element): string | undefined {
  return shown.ids.find((id) => {
    const { x, y } = middleOf(shown.boxOf(id)!);
    return x >= 0 && y >= 0 && x <= area.clientWidth && y <= area.clientHeight;
  });
}

/** The closest photo in a direction. Being off to the side counts double, so arrows keep to a row or column. */
function neighbor(shown: ShownPhotos, from: string, direction: Point): string | undefined {
  const start = middleOf(shown.boxOf(from)!);
  let best: string | undefined;
  let bestDistance = Infinity;
  for (const id of shown.ids) {
    const middle = middleOf(shown.boxOf(id)!);
    const dx = middle.x - start.x;
    const dy = middle.y - start.y;
    const ahead = dx * direction.x + dy * direction.y;
    if (ahead < 1) continue;
    const distance = ahead + 2 * Math.abs(dx * direction.y + dy * direction.x);
    if (distance < bestDistance) {
      best = id;
      bestDistance = distance;
    }
  }
  return best;
}
