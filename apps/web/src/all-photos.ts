import "@ui-sdk/web/segmented-control";
import type { Color, Photo } from "@quilto/engine";
import type { Renderer } from "@quilto/renderer";
import { createPhotoDates } from "./photo-dates.ts";
import { cellAt, indexAt, listAsCollage, placeList, shortened, shownBetween } from "./photo-list.ts";
import type { PhotoList } from "./photo-list.ts";

/** What it needs to know about the page. */
export interface ListedPhotos {
  /** In the order of the collage. */
  readonly photos: readonly Photo[];
  fileOf(photoId: string): File;
  readonly pageColor: Color;
  /** For messages at the bottom. */
  readonly roomBelow: number;
}

/**
 * All photos in even places with their names, instead of the collage. It scrolls and changes nothing in the collage. The renderer
 * draws the photos and a canvas over it the names, so no photo has an element. An empty element lies on top and scrolls.
 */
export interface AllPhotos {
  readonly isOpen: boolean;
  /** `photoId` is marked. */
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
  const [section, scroller, names, opener] = [element("all-photos"), element("photo-list"), element<HTMLCanvasElement>("photo-names"), element<HTMLButtonElement>("show-all-photos")];
  const order = element<HTMLElementTagNameMap["ui-segmented-control"]>("photo-order");
  const inScroller = scroller.firstElementChild as HTMLElement;
  const dateText = new Intl.DateTimeFormat("en", { dateStyle: "medium" });
  const dates = createPhotoDates(listed.fileOf, () => {
    if (!isOpen || !isByDate()) return;
    announce("Photos are in the order of their dates");
    placeAnew();
  });

  let isOpen = false;
  /** The next frame places the photos. */
  let isDue = false;
  let hasScrolled = false;
  let keptScroll = 0;
  let marked: string | undefined;
  /** The one that the arrow keys are at. */
  let current = 0;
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
    const sorted = isByDate() ? dates.sorted(listed.photos) : listed.photos;
    element("photo-order-note").hidden = sorted !== undefined;
    photos = sorted ?? listed.photos;
    current = Math.min(current, photos.length - 1);
    const width = scroller.clientWidth;
    list = placeList(photos.length, width, 8, listed.roomBelow, sorted && isByDate() ? 2 : 1);
    shortNames = new Map();
    inScroller.style.height = `${list.height}px`;
    const { collage, placements } = listAsCollage(list, photos, width, listed.pageColor);
    renderer.setCollage(collage, photos.map(({ id }) => id), placements);
    scroller.ariaLabel = `${photos.length} photos. Arrow keys go through them, and Enter picks one in the collage.`;
  }

  function close(picked?: string): void {
    if (!isOpen) return;
    keptScroll = scroller.scrollTop;
    isOpen = false;
    section.hidden = names.hidden = true;
    delete document.body.dataset.allPhotos;
    onClosed(picked);
  }

  function goTo(index: number): void {
    if (index < 0 || index >= photos.length) return;
    current = index;
    const { y } = cellAt(list, index);
    if (y - 8 < scroller.scrollTop) scroller.scrollTop = y - 8;
    else scroller.scrollTop = Math.max(scroller.scrollTop, y + list.rowHeight + listed.roomBelow - scroller.clientHeight);
    announce(`Photo ${index + 1} of ${photos.length}: ${listed.fileOf(photos[index]!.id).name}`);
    requestFrame();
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
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -list.columns, ArrowDown: list.columns }[event.key];
    if (step !== undefined) goTo(current + step);
    else if (event.key === "Home") goTo(0);
    else if (event.key === "End") goTo(photos.length - 1);
    else if (event.key === "Enter" && photos[current]) {
      marked = photos[current]!.id;
      close(marked);
    } else return;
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
    current = Math.max(0, photos.findIndex(({ id }) => id === marked));
    scroller.scrollTop = keptScroll;
    scroller.focus({ preventScroll: true });
    isDue = true; // The window's part for it can still change.
    requestFrame();
  }
  opener.addEventListener("click", () => open(undefined));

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
      const showsFocus = scroller.matches(":focus-visible");
      for (let i = first; i < end; i++) {
        const { id } = photos[i]!;
        const { x, y } = cellAt(list, i);
        const middle = x + list.cellWidth / 2;
        let name = shortNames.get(id);
        if (name === undefined) shortNames.set(id, name = shortened(listed.fileOf(id).name, list.cellWidth, (text) => context.measureText(text).width));
        context.fillStyle = color;
        context.fillText(name, middle, y + list.photoHeight + 19);
        const date = isByDate() ? dates.of(id) : undefined;
        if (date !== undefined) {
          context.globalAlpha = 0.75;
          context.fillText(date === null ? "No date" : dateText.format(date), middle, y + list.photoHeight + 37);
          context.globalAlpha = 1;
        }
        const isCurrent = showsFocus && i === current;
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
