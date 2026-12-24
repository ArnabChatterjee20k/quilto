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
    if (saidWithoutDate !== undefined) say(saidWithoutDate);
    else if (isByDate()) announce("Photos are in the order of their dates");
    if (isByDate()) placeAnew();
  });

  let isOpen = false;
  /** The next frame places the photos. */
  let isDue = false;
  let hasScrolled = false;
  let keptScroll = 0;
  let marked: string | undefined;
  /** The one that the arrow keys are at. */
  let current = 0;
  /** Only then is it marked. */
  let usesKeys = false;
  let saidWithoutDate: number | undefined;
  let photos: readonly Photo[] = [];
  let list: PhotoList = placeList(0, 0, 0, 0, 1);
  /** Names that don't change until the places do. */
  let shortNames = new Map<string, string>();

  const isByDate = () => order.value === "date";

  function placeAnew(): void {
    isDue = true;
    requestFrame();
  }

  function placePhotos(): void {
    isDue = false;
    if (isByDate()) dates.find(listed.photos.map(({ id }) => id));
    element("photo-order-note").hidden = !isByDate() || !dates.isReading;
    photos = isByDate() ? dates.sorted(listed.photos) : listed.photos;
    current = Math.max(0, Math.min(current, photos.length - 1));
    const width = scroller.clientWidth;
    list = placeList(photos.length, width, 8, listed.roomBelow, isByDate() ? 2 : 1);
    shortNames = new Map();
    inScroller.style.height = `${list.height}px`;
    const { collage, placements } = listAsCollage(list, photos, width, listed.pageColor);
    renderer.setCollage(collage, photos.map(({ id }) => id), placements);
    scroller.ariaLabel = `All ${numbers.format(photos.length)} photos. Arrow keys go through them, Enter picks one in the collage, and Delete removes it.`;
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
    section.hidden = names.hidden = true;
    delete document.body.dataset.allPhotos;
    onClosed(picked);
  }

  function say(index: number): void {
    const { id } = photos[index]!;
    dates.find([id]);
    const date = dateOf(id);
    saidWithoutDate = date === undefined ? index : undefined;
    announce([`Photo ${numbers.format(index + 1)} of ${numbers.format(photos.length)}: ${listed.fileOf(id).name}`, date].filter(Boolean).join(", "));
  }

  function bringIntoSight(index: number): void {
    const { y } = cellAt(list, index);
    const lowest = y - list.top;
    scroller.scrollTop = Math.min(lowest, Math.max(scroller.scrollTop, y + list.rowHeight - scroller.clientHeight));
  }

  function goTo(index: number): void {
    if (index < 0 || index >= photos.length) return;
    current = index;
    usesKeys = true;
    bringIntoSight(index);
    say(index);
    requestFrame();
  }

  /** The first arrow key only shows where it starts: at the marked photo or the first one in sight. */
  function startKeys(): void {
    const middle = cellAt(list, current).y + list.photoHeight / 2 - scroller.scrollTop;
    const isInSight = middle > 0 && middle < scroller.clientHeight;
    goTo(isInSight ? current : Math.min(photos.length - 1, shownBetween(list, scroller.scrollTop + list.photoHeight / 2, 0)[0]));
  }

  function removeCurrent(): void {
    const photo = photos[current];
    if (!photo) return;
    listed.remove(photo.id);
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
    marked = photoId;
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
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -list.columns, ArrowDown: list.columns }[key];
    if (key === "Home") goTo(0);
    else if (key === "End") goTo(photos.length - 1);
    else if (step !== undefined) {
      if (usesKeys) goTo(current + step);
      else startKeys();
    } else if (!["Enter", "Delete", "Backspace"].includes(key)) return;
    else if (!usesKeys) {
      if (marked === undefined || photos[current]?.id !== marked) return startKeys();
      if (key === "Enter") close(marked);
      else removeCurrent();
    } else if (key === "Enter") close(marked = photos[current]?.id);
    else removeCurrent();
    event.preventDefault();
  });
  order.addEventListener("valuechange", () => {
    if (!isOpen) return;
    scroller.scrollTop = 0;
    current = 0;
    placeAnew();
  });
  element("all-photos-done").addEventListener("click", () => close());

  function open(photoId: string | undefined): void {
    if (isOpen) return;
    isOpen = true;
    marked = photoId ?? marked;
    section.hidden = names.hidden = false;
    document.body.dataset.allPhotos = "";
    onOpened();
    placePhotos();
    const index = photos.findIndex(({ id }) => id === marked);
    if (index >= 0) current = index; // Else the marked one was removed, and the next one is in its place.
    scroller.scrollTop = keptScroll;
    if (photoId !== undefined && index >= 0) bringIntoSight(index);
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
        const isCurrent = showsCurrent && i === current;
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
