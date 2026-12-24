import "@ui-sdk/web/segmented-control";
import type { Color, Photo, Placements } from "@quilto/engine";
import type { Renderer } from "@quilto/renderer";
import { drawPadlock, PADLOCK } from "./lock-marks.ts";
import { createPhotoDates } from "./photo-dates.ts";
import { cellAt, indexAt, isOnTick, listAsCollage, photoCountText, placeList, shortNameOf, shownBetween, TICK_SIZE, tickAt } from "./photo-list.ts";
import type { PhotoList } from "./photo-list.ts";

/** What it needs to know about the page. */
export interface ListedPhotos {
  /** In the order of the collage. */
  readonly photos: readonly Photo[];
  fileOf(photoId: string): File;
  readonly pageColor: Color;
  /** For messages at the bottom. */
  readonly roomBelow: number;
  readonly lockedIds: readonly string[];
  /** As one step. `lockedCount` ticked ones stay, and the message says so. */
  remove(photoIds: readonly string[], lockedCount: number): void;
  hideRemoved(): void;
}

/**
 * All photos in even places with their names, instead of the collage. It scrolls and changes nothing in the collage. The renderer
 * draws the photos and a canvas over it the names, so no photo has an element. Photos can be ticked, to remove them together. An empty element lies on top and scrolls.
 */
export interface AllPhotos {
  readonly isOpen: boolean;
  /** Where it was scrolled to the last time. `photoId` is marked and in sight. */
  open(photoId: string | undefined): void;
  close(): void;
  /** Ticks none, or closes when none was ticked. */
  stepBack(): void;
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
  let placements: Placements = new Float32Array();
  let locked = new Set<string>();
  /** They stay ticked while the list is closed, so that people can look at one in the collage. */
  let ticked = new Set<string>();
  /** With Shift, everything from here is ticked, on top of what was ticked before. */
  let range: { readonly from: string; readonly before: ReadonlySet<string> } | undefined;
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
    const asCollage = listAsCollage(list, photos, width, listed.pageColor);
    placements = asCollage.placements;
    renderer.setCollage(asCollage.collage, photos.map(({ id }) => id), asCollage.placements);
    locked = new Set(listed.lockedIds);
    ticked = new Set(photos.map(({ id }) => id).filter((id) => ticked.has(id)));
    showTicked();
    scroller.ariaLabel = `All ${numbers.format(photos.length)} photos. Arrow keys go through them, Enter picks one in the collage, Space ticks it, Shift and arrow keys tick several, and Delete removes what is ticked.`;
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
    announce([`Photo ${numbers.format(index + 1)} of ${numbers.format(photos.length)}: ${listed.fileOf(id).name}`, date, locked.has(id) && "locked", ticked.has(id) && "ticked"].filter(Boolean).join(", "));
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

  /** The ones to remove. Locked photos stay. */
  const leaving = (ids: ReadonlySet<string>) => [...ids].filter((id) => !locked.has(id));

  function remove(ids: ReadonlySet<string>): void {
    const gone = leaving(ids);
    if (gone.length === 0) return announce(ids.size === 1 ? "This photo is locked" : "These photos are locked");
    const isGone = new Set(gone);
    current = photos.slice(0, current).filter(({ id }) => !isGone.has(id)).length;
    ticked = new Set([...ticked].filter((id) => !ids.has(id)));
    range = undefined;
    listed.remove(gone, ids.size - gone.length);
    showTicked();
    placeAnew();
  }

  function showTicked(): void {
    element("ticked-photos").hidden = ticked.size === 0;
    if (ticked.size === 0) return;
    const count = leaving(ticked).length;
    const button = element<HTMLButtonElement>("remove-ticked");
    button.textContent = `Remove ${photoCountText(count)}`;
    button.disabled = count === 0;
    const staying = ticked.size - count;
    element("locked-stay").textContent = staying === 0 ? "" : staying === 1 ? "1 locked stays" : `${numbers.format(staying)} locked stay`;
  }

  function noteTicked(): void {
    showTicked();
    listed.hideRemoved();
    requestFrame();
  }

  function tick(index: number): void {
    const { id } = photos[index]!;
    current = index;
    if (!ticked.delete(id)) ticked.add(id);
    range = undefined;
    noteTicked();
    announce(`${ticked.has(id) ? "Ticked" : "Not ticked"}: ${listed.fileOf(id).name}${locked.has(id) ? ", locked" : ""}. ${photoCountText(ticked.size)} ticked`);
  }

  /** Everything between where Shift began and this photo. Going back unticks again. */
  function tickUpTo(index: number): void {
    range ??= { from: photos[current]!.id, before: new Set(ticked) };
    const from = Math.max(0, photos.findIndex(({ id }) => id === range!.from));
    ticked = new Set([...range.before, ...photos.slice(Math.min(from, index), Math.max(from, index) + 1).map(({ id }) => id)]);
    noteTicked();
  }

  function tickNone(): void {
    ticked.clear();
    range = undefined;
    noteTicked();
    announce("No photo is ticked");
  }

  const photoAt = ({ clientX, clientY }: MouseEvent) => {
    const { left, top } = scroller.getBoundingClientRect();
    const [x, y] = [clientX - left, clientY - top + scroller.scrollTop];
    const index = indexAt(list, x, y);
    return index === undefined ? undefined : { index, id: photos[index]!.id, isOnTick: isOnTick(placements.subarray(index * 4, index * 4 + 4), x, y) };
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
    const photo = photoAt(event);
    if (!photo) return;
    if (event.shiftKey && ticked.size > 0) {
      tickUpTo(photo.index);
      current = photo.index;
      announce(`${photoCountText(ticked.size)} ticked`);
    } else if (photo.isOnTick || event.shiftKey || event.ctrlKey || event.metaKey || ticked.size > 0) tick(photo.index); // Once one is ticked, all of a photo is the target.
    else close(marked = photo.id);
  });
  scroller.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    const photo = photoAt(event);
    scroller.style.cursor = photo ? "pointer" : "";
    scroller.title = photo ? listed.fileOf(photo.id).name : "";
  });
  scroller.addEventListener("focus", requestFrame);
  scroller.addEventListener("blur", requestFrame);
  scroller.addEventListener("keydown", (event) => {
    const { key } = event;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && key.toLowerCase() === "a") {
      event.preventDefault();
      ticked = new Set(photos.map(({ id }) => id));
      range = undefined;
      noteTicked();
      return announce(`All ${photoCountText(ticked.size)} ticked`);
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -list.columns, ArrowDown: list.columns }[key];
    const isRemoving = key === "Delete" || key === "Backspace";
    const to = key === "Home" ? 0 : key === "End" ? photos.length - 1 : step !== undefined ? current + step : undefined;
    if (to !== undefined) {
      const isAtHome = usesKeys || key === "Home" || key === "End" || ticked.has(photos[current]?.id ?? "");
      if (!isAtHome) startKeys();
      else if (to >= 0 && to < photos.length) {
        if (event.shiftKey) tickUpTo(to);
        else range = undefined;
        goTo(to);
        if (event.shiftKey) announce(`${photoCountText(ticked.size)} ticked, up to ${listed.fileOf(photos[to]!.id).name}`);
      }
    } else if (isRemoving && ticked.size > 0) remove(ticked);
    else if (!isRemoving && key !== "Enter" && key !== " ") return;
    else if (!usesKeys && (marked === undefined || photos[current]?.id !== marked)) startKeys();
    else if (key === " ") {
      usesKeys = true;
      tick(current);
    } else if (key === "Enter") close(marked = photos[current]?.id);
    else remove(new Set(photos.slice(current, current + 1).map(({ id }) => id)));
    event.preventDefault();
  });
  order.addEventListener("valuechange", () => {
    if (!isOpen) return;
    scroller.scrollTop = 0;
    current = 0;
    placeAnew();
  });
  element("all-photos-done").addEventListener("click", () => close());
  element("remove-ticked").addEventListener("click", () => {
    remove(ticked);
    if (isOpen) scroller.focus({ preventScroll: true });
  });
  element("untick-photos").addEventListener("click", () => {
    tickNone();
    scroller.focus({ preventScroll: true });
  });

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
    stepBack() {
      if (ticked.size > 0) tickNone();
      else close();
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
      const padlock = new Path2D(PADLOCK);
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
        const placement = [0, 1, 2, 3].map((side) => placements[i * 4 + side]!) as [number, number, number, number];
        const isTicked = ticked.has(id);
        if (isTicked && !locked.has(id)) {
          context.fillStyle = "rgb(22 22 23 / 55%)";
          context.fillRect(...placement);
        }
        drawTick(context, placement, isTicked, accent);
        if (locked.has(id)) drawPadlock(context, padlock, placement[0] + placement[2] - TICK_SIZE - 6, placement[1] + 6, TICK_SIZE);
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

function drawTick(context: CanvasRenderingContext2D, placement: ArrayLike<number>, isTicked: boolean, accent: string): void {
  const { x, y } = tickAt(placement);
  const radius = TICK_SIZE / 2;
  context.beginPath();
  context.arc(x + radius, y + radius, radius - 1, 0, 7);
  context.fillStyle = isTicked ? accent : "rgb(22 22 23 / 55%)";
  context.fill();
  context.lineWidth = 2;
  context.strokeStyle = isTicked ? accent : "#f4f3f1";
  context.stroke();
  if (!isTicked) return;
  context.beginPath();
  context.moveTo(x + radius - 5, y + radius + 0.5);
  context.lineTo(x + radius - 1.5, y + radius + 4);
  context.lineTo(x + radius + 5, y + radius - 4);
  context.strokeStyle = "#24100a";
  context.stroke();
}
