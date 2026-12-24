import "@ui-sdk/web/segmented-control";
import type { Color, Photo } from "@quilto/engine";
import type { Renderer } from "@quilto/renderer";
import { createPhotoDates } from "./photo-dates.ts";
import { cellAt, indexAt, listAsCollage, placeList, shortNameOf, shownBetween } from "./photo-list.ts";
import type { PhotoList } from "./photo-list.ts";

/** What it needs to know about the page. */
export interface ListedPhotos {
  /** In the order of the collage. */
  readonly photos: readonly Photo[];
  readonly lockedIds: readonly string[];
  fileOf(photoId: string): File;
  readonly pageColor: Color;
  /** For messages at the bottom. */
  readonly roomBelow: number;
  remove(photoId: string): void;
}

/**
 * All photos in even places with their names, instead of the collage. It scrolls and changes nothing in the collage. The renderer
 * draws the photos and a canvas over it the names, so no photo has an element. An empty element lies on top and scrolls.
 */
export interface AllPhotos {
  readonly isOpen: boolean;
  /** Where it was scrolled to the last time. `photoId` is marked and in sight. */
  open(photoId: string | undefined): void;
  close(): void;
  /** Another photo has the place of one. */
  noteReplaced(goneId: string, newId: string): void;
  /** Photos came, went or changed, or the window did. */
  place(): void;
  /** Call it in each frame instead of drawing the collage. Returns whether something moved. */
  prepare(): boolean;
  drawNames(): void;
}

export function createAllPhotos(
  renderer: Renderer, listed: ListedPhotos, onOpened: () => void, onClosed: (picked: string | undefined) => void, announce: (text: string) => void, requestFrame: () => void,
): AllPhotos {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const [section, scroller, names] = [element("all-photos"), element("photo-list"), element<HTMLCanvasElement>("photo-names")];
  const order = element<HTMLElementTagNameMap["ui-segmented-control"]>("photo-order");
  const inScroller = scroller.firstElementChild as HTMLElement;
  const dateText = new Intl.DateTimeFormat("en", { dateStyle: "medium" });
  const numbers = new Intl.NumberFormat("en");
  const dates = createPhotoDates(listed.fileOf, () => {
    if (!isOpen) return;
    // At once, so that the number that is said is the new one.
    if (isByDate() && !placePhotos()) return;
    if (saidWithoutDate !== undefined && saidWithoutDate === currentId) {
      bringIntoSight(indexOf(currentId));
      say(currentId);
    } else if (isByDate()) announce("Photos are in the order of their dates");
    hasScrolled = true;
    requestFrame();
  });

  let isOpen = false;
  /** The next frame places the photos. */
  let isDue = false;
  let hasScrolled = false;
  let keptScroll = 0;
  let marked: string | undefined;
  /** The one that the arrow keys are at. */
  let currentId: string | undefined;
  /** It was just removed here. */
  let removedId: string | undefined;
  /** Only then is it marked. */
  let usesKeys = false;
  let saidWithoutDate: string | undefined;
  let photos: readonly Photo[] = [];
  let list: PhotoList = placeList(0, 0, 0, 0, 1);
  /** Names that don't change until the places do. */
  let shortNames = new Map<string, string>();

  const indexOf = (photoId: string | undefined) => photos.findIndex(({ id }) => id === photoId);
  const isByDate = () => order.value === "date";

  function placeAnew(): void {
    isDue = true;
    requestFrame();
  }

  /** Returns false if the current photo is gone. The nearest one is the current one then, and was read out. */
  function placePhotos(): boolean {
    isDue = false;
    const before = photos;
    const goneFrom = indexOf(currentId);
    if (isByDate()) dates.find(listed.photos.map(({ id }) => id));
    element("photo-order-note").hidden = !isByDate() || !dates.isReading;
    photos = isByDate() ? dates.sorted(listed.photos) : listed.photos;
    const isGone = currentId !== undefined && indexOf(currentId) < 0;
    if (isGone) {
      const left = new Set(photos.map(({ id }) => id));
      const isLeft = ({ id }: Photo) => left.has(id);
      currentId = (before.slice(goneFrom + 1).find(isLeft) ?? before.slice(0, Math.max(0, goneFrom)).findLast(isLeft))?.id;
    }
    currentId ??= photos[0]?.id;
    const width = scroller.clientWidth;
    list = placeList(photos.length, width, 8, listed.roomBelow, isByDate() ? 2 : 1);
    shortNames = new Map();
    inScroller.style.height = `${list.height}px`;
    const { collage, placements } = listAsCollage(list, photos, width, listed.pageColor);
    renderer.setCollage(collage, photos.map(({ id }) => id), placements);
    scroller.ariaLabel = `All ${numbers.format(photos.length)} photos. Arrow keys go through them, Enter picks one in the collage, and Delete removes it.`;
    if (!isGone || !usesKeys || currentId === undefined) return true;
    bringIntoSight(indexOf(currentId));
    say(currentId, before[goneFrom]?.id === removedId ? "Photo removed. " : "That photo is gone. ");
    return false;
  }

  /** Its date, and whether that is only the date of its file. */
  function dateOf(photoId: string): string | undefined {
    const date = dates.of(photoId);
    if (!date) return date === null ? "No date" : undefined;
    return `${date.isOfFile ? "File: " : ""}${dateText.format(date.at)}`;
  }

  function close(picked?: string): void {
    if (!isOpen) return;
    keptScroll = scroller.scrollTop;
    isOpen = false;
    dates.stop();
    section.hidden = names.hidden = true;
    delete document.body.dataset.allPhotos;
    onClosed(picked);
  }

  function say(id: string, before = ""): void {
    dates.find([id]);
    const date = dateOf(id);
    saidWithoutDate = date === undefined ? id : undefined;
    const locked = listed.lockedIds.includes(id) && "locked";
    announce([`${before}Photo ${numbers.format(indexOf(id) + 1)} of ${numbers.format(photos.length)}: ${listed.fileOf(id).name}`, date, locked].filter(Boolean).join(", "));
  }

  function bringIntoSight(index: number): void {
    const { y } = cellAt(list, index);
    const lowest = y - list.top;
    scroller.scrollTop = Math.min(lowest, Math.max(scroller.scrollTop, y + list.rowHeight - scroller.clientHeight));
  }

  function goTo(index: number): void {
    const photo = photos[index];
    if (!photo) return;
    currentId = photo.id;
    usesKeys = true;
    bringIntoSight(index);
    say(currentId);
    requestFrame();
  }

  /** The first arrow key only shows where it starts: at the marked photo or the first one in sight. */
  function startKeys(): void {
    const current = Math.max(0, indexOf(currentId));
    const middle = cellAt(list, current).y + list.photoHeight / 2 - scroller.scrollTop;
    const isInSight = middle > 0 && middle < scroller.clientHeight;
    goTo(isInSight ? current : Math.min(photos.length - 1, shownBetween(list, scroller.scrollTop + list.photoHeight / 2, 0)[0]));
  }

  function removeCurrent(): void {
    if (indexOf(currentId) < 0) return;
    removedId = currentId;
    listed.remove(currentId!);
    placeAnew();
  }

  const photoAt = ({ clientX, clientY }: MouseEvent) => {
    const { left, top } = scroller.getBoundingClientRect();
    const index = indexAt(list, clientX - left, clientY - top + scroller.scrollTop);
    return index === undefined ? undefined : photos[index]!.id;
  };

  scroller.addEventListener("scroll", () => {
    hasScrolled = true;
    requestFrame();
  });
  scroller.addEventListener("pointerdown", () => {
    usesKeys = false;
    requestFrame();
  });
  scroller.addEventListener("click", (event) => {
    const photoId = photoAt(event);
    if (photoId === undefined) return;
    marked = currentId = photoId;
    close(photoId);
  });
  scroller.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    const photoId = photoAt(event);
    scroller.style.cursor = photoId ? "pointer" : "";
    scroller.title = photoId ? listed.fileOf(photoId).name : "";
  });
  scroller.addEventListener("focus", requestFrame);
  scroller.addEventListener("blur", requestFrame);
  scroller.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { key } = event;
    const isForCurrent = ["Enter", "Delete", "Backspace"].includes(key);
    if (isDue && !placePhotos() && isForCurrent) return event.preventDefault(); // Another photo was just read out.
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -list.columns, ArrowDown: list.columns }[key];
    if (key === "Home") goTo(0);
    else if (key === "End") goTo(photos.length - 1);
    else if (step !== undefined) {
      if (usesKeys) goTo(indexOf(currentId) + step);
      else startKeys();
    } else if (!isForCurrent) return;
    else if (!usesKeys) {
      if (marked === undefined || currentId !== marked || indexOf(marked) < 0) return startKeys();
      if (key === "Enter") close(marked);
      else removeCurrent();
    } else if (key === "Enter") close(marked = currentId);
    else removeCurrent();
    event.preventDefault();
  });
  order.addEventListener("valuechange", () => {
    if (!isOpen) return;
    scroller.scrollTop = 0;
    currentId = saidWithoutDate = undefined;
    usesKeys = false;
    dates.stop();
    placeAnew();
  });
  element("all-photos-done").addEventListener("click", () => close());

  function open(photoId: string | undefined): void {
    if (isOpen) return;
    isOpen = true;
    marked = photoId ?? marked;
    currentId = marked ?? currentId;
    saidWithoutDate = undefined;
    usesKeys = false;
    section.hidden = names.hidden = false;
    document.body.dataset.allPhotos = "";
    onOpened();
    placePhotos();
    scroller.scrollTop = keptScroll;
    if (photoId !== undefined && photoId === currentId) bringIntoSight(indexOf(photoId));
    scroller.focus({ preventScroll: true });
    hasScrolled = true;
    requestFrame();
  }
  return {
    get isOpen() {
      return isOpen;
    },
    open,
    close,
    noteReplaced(goneId, newId) {
      if (marked === goneId) marked = newId;
      if (currentId === goneId) currentId = newId;
    },
    place: placeAnew,
    prepare() {
      const hasMoved = isDue || hasScrolled;
      if (isDue) placePhotos();
      hasScrolled = false;
      renderer.setView({ scale: 1, offsetX: 0, offsetY: scroller.offsetTop - scroller.scrollTop });
      return hasMoved;
    },
    drawNames() {
      const [width, height] = [scroller.clientWidth, scroller.offsetHeight].map((side) => Math.round(side * devicePixelRatio)) as [number, number];
      if (names.width !== width) names.width = width;
      if (names.height !== height) names.height = height;
      const context = names.getContext("2d")!;
      const { color, fontFamily, fontSize } = getComputedStyle(names);
      const from = scroller.scrollTop;
      context.resetTransform();
      context.clearRect(0, 0, width, height);
      context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, -from * devicePixelRatio);
      context.font = `${fontSize} ${fontFamily}`;
      context.textAlign = "center";
      const accent = getComputedStyle(names).getPropertyValue("--accent");
      const [first, end] = shownBetween(list, from, from + scroller.clientHeight);
      const showsCurrent = usesKeys && scroller === document.activeElement;
      for (let i = first; i < end; i++) {
        const { id } = photos[i]!;
        const { x, y } = cellAt(list, i);
        const middle = x + list.cellWidth / 2;
        let name = shortNames.get(id);
        if (name === undefined) shortNames.set(id, name = shortNameOf(listed.fileOf(id).name, list.cellWidth, (text) => context.measureText(text).width));
        context.fillStyle = color;
        context.fillText(name, middle, y + list.photoHeight + 19);
        const date = isByDate() ? dateOf(id) : undefined;
        if (date) {
          context.globalAlpha = 0.75;
          context.fillText(date, middle, y + list.photoHeight + 37);
          context.globalAlpha = 1;
        }
        const isCurrent = showsCurrent && id === currentId;
        if (id !== marked && !isCurrent) continue;
        context.strokeStyle = isCurrent ? color : accent;
        context.lineWidth = 2;
        context.beginPath();
        context.roundRect(x - 4, y - 4, list.cellWidth + 8, list.rowHeight - list.gap + 8, 8);
        context.stroke();
      }
    },
  };
}
