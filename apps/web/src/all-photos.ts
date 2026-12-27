import "@ui-sdk/web/segmented-control";
import type { Collage, Color, Photo, Placements } from "@quilto/engine";
import type { Renderer } from "@quilto/renderer";
import { writeOnButton } from "./button-words.ts";
import { drawPadlock, PADLOCK } from "./lock-marks.ts";
import { createPhotoDates } from "./photo-dates.ts";
import { createPhotoLook } from "./photo-look.ts";
import { USUAL_LINE, cellAt, heightInWindow, indexAt, indexBeside, isOnLook, isOnTick, listAsCollage, LOOK_BUTTON_SIZE, lookButtonAt, nearestTo, photoCountText, placeList, scrollToShow, shortNameOf, shownBetween, TICK_SIZE, tickAt, ungrouped } from "./photo-list.ts";
import type { PhotoList } from "./photo-list.ts";
import { ignoreSecondTap } from "./second-tap.ts";
import { smallPictureOf } from "./small-picture.ts";
import { doubtAmong, doubtText, groupsWith, kindsText, suggestedIn } from "./sorting-out.ts";
import type { SortGroup } from "./sorting-out.ts";

/** What it needs to know about the page. */
export interface ListedPhotos {
  /** In the order of the collage. */
  readonly photos: readonly Photo[];
  /** One page after the other. The groups are of all of them. */
  readonly ofAllPages: readonly Photo[];
  /** On all pages. */
  readonly lockedIds: readonly string[];
  /** Whether the person did something with it: it is never ticked by itself then. */
  isChosen(photoId: string): boolean;
  fileOf(photoId: string): File;
  hasThumbnail(photoId: string): boolean;
  readonly pageColor: Color;
  /** For messages at the bottom. */
  readonly roomBelow: number;
  /** As one step. Returns what the message says. */
  remove(photoIds: readonly string[]): string;
  hideRemoved(): void;
  /** Those of all photos, or of these, that are alike, blurry or very dark. */
  sortOut(photoIds?: readonly string[]): readonly SortGroup[];
  /** Whether faces are still to be looked for in one of them. */
  areFacesToCome(photoIds: readonly string[]): boolean;
  /** Alike photos are still being looked for. */
  readonly isComparing: boolean;
  /** The person looks through them now, so nothing has to lead there any more. */
  noteSorting(): void;
}

/**
 * All photos in even places with their names, instead of the collage. It scrolls and changes nothing in the collage. The renderer
 * draws the photos and a canvas over it the names, so no photo has an element. Photos can be ticked, to remove them together. An empty element lies on top and scrolls.
 */
export interface AllPhotos {
  readonly isOpen: boolean;
  /** One photo is shown large. */
  readonly isLooking: boolean;
  /** Where it was scrolled to the last time. `photoId` is marked and in sight. */
  open(photoId: string | undefined): void;
  /** Only these, in their groups. In a group of alike ones all but the best are ticked, except where there is a doubt. */
  openGroups(groups: readonly SortGroup[]): void;
  close(): void;
  tickAll(): void;
  /** Leaves the large photo, shows all, ticks none, or closes: the first of these that there is to do. */
  stepBack(): void;
  /** Call it once photos are compared, because the list can be open by then. */
  noteCompared(): void;
  /** Call it when faces were looked for in a photo. Groups that waited for them can get their ticks. */
  noteFaces(): void;
  /** Another photo has the place of one. */
  noteReplaced(goneId: string, newId: string): void;
  /** Photos came, went or changed, or the window did. */
  place(): void;
  /** Call it in each frame instead of drawing the collage. Returns whether something moved. */
  prepare(): boolean;
  drawNames(): void;
}

/** A finger that rests this long on a photo ticks it, and the ones that it goes on to. */
const HOLD_MS = 450;
/** Until it has moved this far. Then it scrolls. */
const HOLD_REACH = 10;
/** It has to go this far towards an edge before the list scrolls, because it can rest close to one. */
const TOWARDS_EDGE = 12;
/** So close to the top or bottom, in CSS pixels, a finger that ticks scrolls the list too. */
const SCROLL_REACH = 70;
/** At the very edge, in CSS pixels per millisecond. */
const SCROLL_SPEED = 1.2;
/** Two of them, that point away from each other. */
const ARROWS = "M12 3.5h4.5V8M8 16.5H3.5V12M16.5 3.5l-5 5M3.5 16.5l5-5";
/** In `localStorage`, while the person wants to see more photos at once. */
const SMALL_PHOTOS = "small-photos-in-list";
/** Four squares, and nine. */
const SIZE_ICONS = { large: "M3.5 3.5h5.5v5.5H3.5zM11 3.5h5.5v5.5H11zM3.5 11h5.5v5.5H3.5zM11 11h5.5v5.5H11z", small: "M3 3h3.4v3.4H3zM8.3 3h3.4v3.4H8.3zM13.6 3h3.4v3.4h-3.4zM3 8.3h3.4v3.4H3zM8.3 8.3h3.4v3.4H8.3zM13.6 8.3h3.4v3.4h-3.4zM3 13.6h3.4v3.4H3zM8.3 13.6h3.4v3.4H8.3zM13.6 13.6h3.4v3.4h-3.4z" };
/** How much farther from each other or closer two fingers have to be for the other size. */
const PINCHED = 1.3;
/** Free above the photos. */
const TOP = 8;
/** Above a group. */
const headings = { alike: "Alike", blurry: "Blurry", dark: "Very dark" } as const;
const nameOf = ({ kind, page }: SortGroup) => (page ? `Page ${page}: ${headings[kind].toLowerCase()}` : headings[kind]);
const [SORTING_HINT, COMPARING_HINT] = ["Nothing goes until you remove it. What is ticked is only a suggestion.", "Still comparing. Photos that look alike come here once that is done."];
const DATES_FAILED = "No dates could be read. Switch the order to try again.";
const hasTouch = navigator.maxTouchPoints > 0;
export function createAllPhotos(
  renderer: Renderer, listed: ListedPhotos, onOpened: () => void, onClosed: (picked: string | undefined) => void, announce: (text: string) => void, requestFrame: () => void,
): AllPhotos {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const [section, scroller, names] = [element("all-photos"), element("photo-list"), element<HTMLCanvasElement>("photo-names")];
  const stage = element("stage");
  const order = element<HTMLElementTagNameMap["ui-segmented-control"]>("photo-order");
  const inScroller = scroller.firstElementChild as HTMLElement;
  const dateText = new Intl.DateTimeFormat("en", { dateStyle: "medium" });
  const numbers = new Intl.NumberFormat("en");
  const dates = createPhotoDates(listed.fileOf, () => {
    if (!isOpen) return;
    // At once, so that the number that is said is the new one.
    if (isByDate() && !placePhotos()) return;
    if (dates.hasFailed) {
      if (isByDate()) announce(DATES_FAILED);
    } else if (saidWithoutDate !== undefined && saidWithoutDate === currentId) {
      if (!look.isOpen) bringIntoSight(indexOf(currentId));
      say(currentId, saidBefore); // It may still be read out.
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
  /** What was just removed here, in words. */
  let saidRemoved: string | undefined;
  /** Only then is it marked. */
  let usesKeys = false;
  let saidWithoutDate: string | undefined;
  let saidBefore = "";
  /** Also the ones that aren't listed because only the ticked ones are. */
  let allInOrder: readonly Photo[] = [];
  /** Those in the list. */
  let photos: readonly Photo[] = [];
  /** Only these are listed, also after one of them is no longer ticked. */
  let onlyIds: ReadonlySet<string> | undefined;
  /** While the person looks through groups: what is to come back afterwards. */
  let sorting: { groups: readonly SortGroup[]; readonly isFromList: boolean; readonly ticked: Set<string>; readonly tickedBefore: Set<string>; readonly onlyIds: ReadonlySet<string> | undefined; readonly scrollTop: number } | undefined;
  /** Those of them that are listed. */
  let groups: readonly SortGroup[] | undefined;
  /** One above each group, at the right. */
  const groupButtons: HTMLButtonElement[] = [];
  let bestIds: ReadonlySet<string> = new Set();
  /** Those, and the first one of what is left where the best is gone. */
  let bestIdsNow: ReadonlySet<string> = new Set();
  /** The suggestions that the person didn't want, whichever photos are alike later. */
  const unticked = new Set<string>();
  /** Where the list was before it showed only these. */
  let scrollOfAll = 0;
  /** The next time that photos are placed. */
  let scrollTo: number | undefined;
  /** A finger rests on a photo and can still turn out to scroll. */
  let hold: { readonly timer: ReturnType<typeof setTimeout>; readonly x: number; readonly y: number } | undefined;
  /** A finger that ticks photos, from this one on. */
  let ticking: { readonly from: string; readonly hasTicked: boolean; readonly pointerId: number; readonly startY: number; clientX: number; clientY: number; scrolledAt: number } | undefined;
  /** Two fingers, how far they were from each other, and the photo between them. */
  let pinch: { readonly distance: number; readonly id: string } | undefined;
  /** Letting go after that is no tap. */
  let wasHeld = false;
  /** Were removed while they were shown large, so Undo shows them again. */
  const removedFromLook = new Set<string>();
  /** The photo under the mouse. */
  let hoveredId: string | undefined;
  let placements: Placements = new Float32Array();
  let locked = new Set<string>();
  /** They stay ticked while the list is closed, so that people can look at one in the collage. */
  let ticked = new Set<string>();
  /** Were ticked when they were removed or replaced. They are ticked again if they come back. */
  let tickedBefore = new Set<string>();
  /** What was removed by keeping only the ticked ones, for Undo and Redo. */
  let keptOnly: { readonly goneIds: readonly string[]; readonly ticked: ReadonlySet<string>; isUndone: boolean }[] = [];
  /** With Shift, everything from here is ticked, on top of what was ticked before. */
  let range: { readonly from: string; readonly before: ReadonlySet<string> } | undefined;
  /** Where Shift and a click begin. */
  let lastTicked: string | undefined;
  let isSmall = wantsSmall();
  /** Stays at its height when the size changes or the phone is turned, also back and forth until the list is scrolled. */
  let steady: { readonly id: string; readonly partOfWindow: number; readonly scrollTop: number } | undefined;
  /** The height of the list and of the window, when photos were placed. */
  let placedIn = 0;
  let windowPlacedIn = innerHeight;
  let list: PhotoList = placeList(0, 0, 0, 0, 1);
  /** Names that don't change until the places do. */
  let shortNames = new Map<string, string>();

  const indexOf = (photoId: string | undefined) => photos.findIndex(({ id }) => id === photoId);
  const isByDate = () => order.value === "date";

  /** It grows with the letters in the browser's settings. */
  const lineHeight = () => Math.round((USUAL_LINE * parseFloat(getComputedStyle(names).fontSize)) / 13);
  /** Above the photos is a line about the groups, or a button that leads to them. */
  const roomAbove = () => Math.max(...["sorting-hint", "sort-out"].map((id) => element(id).offsetHeight));
  const placed = (count: number, groupSizes?: readonly number[]) => placeList(count, scroller.clientWidth, TOP + roomAbove(), listed.roomBelow, isByDate() ? 2 : 1, isSmall, lineHeight(), groupSizes);

  function placeAnew(): void {
    isDue = true;
    requestFrame();
  }

  /** Returns false if the current photo is gone. The nearest one is the current one then, and was read out. If the places are others now, `keptId` stays in sight. */
  function placePhotos(keptId = usesKeys ? currentId : undefined): boolean {
    isDue = false;
    const kept = photos.length > 0 ? steadyPhoto(keptId) : undefined;
    const keptIndex = indexOf(kept?.id);
    const photosBefore = sorting ? photos : allInOrder;
    const goneFrom = photosBefore.findIndex(({ id }) => id === currentId);
    orderAll();
    const orderNote = element("photo-order-note");
    orderNote.hidden = sorting !== undefined || !isByDate() || !(dates.isReading || dates.hasFailed);
    orderNote.toggleAttribute("data-failed", dates.hasFailed);
    const [start, middle] = dates.hasFailed ? ["", DATES_FAILED] : ["Reading ", "dates…"];
    if (orderNote.children[1]!.textContent !== middle) [start, middle].forEach((text, i) => (orderNote.children[i]!.textContent = text!));
    noteWhatIsThere();
    groups = sorting && groupsWith(new Set(allInOrder.map(({ id }) => id)), sorting.groups);
    const wereBest = bestIdsNow;
    bestIdsNow = new Set(groups?.flatMap(({ kind, photoIds }) => (kind === "alike" ? [photoIds.find((id) => bestIds.has(id)) ?? photoIds[0]!] : [])));
    if (groups) {
      // Its tick was meant for one that has a better one beside it.
      for (const id of bestIdsNow) if (!bestIds.has(id) && !wereBest.has(id)) ticked.delete(id);
      // What isn't in a group any more can't be seen, so it must not go with the others. Its tick comes back with its group.
      const inGroups = new Set(groups.flatMap(({ photoIds }) => photoIds));
      for (const id of ticked) if (!inGroups.has(id) && ticked.delete(id)) tickedBefore.add(id);
    }
    const isListed = ({ id }: Photo) => onlyIds!.has(id);
    const isNoneListed = groups ? groups.length === 0 : onlyIds !== undefined && !allInOrder.some(isListed);
    // The person looked through the ticked ones, so it doesn't go on with others.
    const hasLookedAtAll = isNoneListed && look.isOpen;
    if (hasLookedAtAll) closeLook();
    if (groups && isNoneListed) {
      stopSorting();
      orderAll();
      noteWhatIsThere();
    }
    else if (isNoneListed || (ticked.size === 0 && onlyIds && !look.isOpen)) listAll();
    if (groups) {
      const byId = new Map(allInOrder.map((photo) => [photo.id, photo]));
      photos = groups.flatMap(({ photoIds }) => photoIds.map((id) => byId.get(id)!));
    } else photos = onlyIds ? allInOrder.filter(isListed) : allInOrder;
    if (look.isOpen && removedFromLook.size > 0) {
      const wereThere = new Set(photosBefore.map(({ id }) => id));
      const back = photos.findLast(({ id }) => removedFromLook.has(id) && !wereThere.has(id));
      if (back) currentId = back.id;
    }
    const isGone = currentId !== undefined && indexOf(currentId) < 0;
    if (isGone) {
      const left = new Set(photos.map(({ id }) => id));
      const isLeft = ({ id }: Photo) => left.has(id);
      currentId = (photosBefore.slice(goneFrom + 1).find(isLeft) ?? photosBefore.slice(0, Math.max(0, goneFrom)).findLast(isLeft))?.id;
    }
    currentId ??= photos[0]?.id;
    const width = scroller.clientWidth;
    const before = list;
    list = placed(photos.length, groups?.map(({ photoIds }) => photoIds.length));
    const areOtherPlaces = before.columns !== list.columns || before.rowHeight !== list.rowHeight;
    if (scrollTo !== undefined || !kept) steady = undefined;
    else if (areOtherPlaces || placedIn !== scroller.clientHeight) scrollTo = scrollToKeep(kept, keptId, before);
    else if (kept !== steady || indexOf(kept.id) !== keptIndex) steady = undefined; // The list was scrolled, or is in another order.
    if (areOtherPlaces && onlyIds) {
      const allBefore = ungrouped(before, allInOrder.length - 1);
      const [first] = shownBetween(allBefore, scrollOfAll + placedIn / 2, 0);
      scrollOfAll = scrollToShow(placed(allInOrder.length), first, heightInWindow(allBefore, first, scrollOfAll), scroller.clientHeight);
    }
    placedIn = scroller.clientHeight;
    windowPlacedIn = innerHeight;
    shortNames = new Map();
    inScroller.style.height = `${list.height}px`;
    const asCollage = listAsCollage(list, photos, width, listed.pageColor);
    placements = asCollage.placements;
    renderer.setCollage(asCollage.collage, photos.map(({ id }) => id), placements);
    locked = new Set(listed.lockedIds);
    if (range && indexOf(range.from) < 0) range = undefined;
    if (ticking && indexOf(ticking.from) < 0) ticking = undefined;
    showTicked();
    if (scrollTo !== undefined) scroller.scrollTop = scrollTo;
    scrollTo = undefined;
    if (steady) steady = { ...steady, scrollTop: scroller.scrollTop };
    showLarge();
    scroller.ariaLabel = groups ? `${photoCountText(photos.length)} that look ${kindsText(groups)}, in groups. Nothing goes until you remove it. Arrow keys go through them, Space ticks one or not, Tab leads to a button that shows it large, and Delete removes what is ticked.` : `${onlyIds ? `Only ${photoCountText(photos.length)}` : `All ${numbers.format(photos.length)} photos`}. Arrow keys go through them, Enter picks one in the collage, Tab leads to a button that shows it large, Space ticks it, Shift and arrow keys tick several, and Delete removes what is ticked, or else the one you are at.`;
    const removed = saidRemoved ?? "That photo is gone";
    saidRemoved = undefined;
    if (hasLookedAtAll && photos.length > 0) {
      marked = saidWithoutDate = undefined;
      usesKeys = false; // The next key first says which photo it is at.
      scroller.focus({ preventScroll: true });
      announce(`${removed}. All ${photoCountText(photos.length)}`);
      return false;
    }
    if (!isGone || !(usesKeys || look.isOpen) || currentId === undefined) return true;
    bringIntoSight(indexOf(currentId));
    say(currentId, `${removed}. `);
    return false;
  }

  function orderAll(): void {
    const all = sorting ? listed.ofAllPages : listed.photos;
    if (isByDate()) dates.find(all.map(({ id }) => id));
    allInOrder = isByDate() ? dates.sorted(all) : all;
  }

  /** Photos that went take their ticks with them, and bring them back. */
  function noteWhatIsThere(): void {
    const present = new Set(allInOrder.map(({ id }) => id));
    for (const step of keptOnly) {
      const isBack = step.goneIds.every((id) => present.has(id));
      if (isBack === step.isUndone || (!isBack && step.goneIds.some((id) => present.has(id)))) continue;
      step.isUndone = isBack;
      for (const id of step.ticked) {
        if (isBack) ticked.add(id);
        else ticked.delete(id);
      }
    }
    const here = allInOrder.map(({ id }) => id).filter((id) => ticked.has(id) || tickedBefore.has(id));
    tickedBefore = new Set([...ticked, ...tickedBefore].filter((id) => !present.has(id)));
    ticked = new Set(here);
  }

  const notTheBestIn = (group: SortGroup) => suggestedIn(group, listed.isChosen);
  const toTickIn = (group: SortGroup) => notTheBestIn(group).filter((id) => !unticked.has(id));

  function noteUnticked(): void {
    for (const id of ticked) unticked.delete(id);
    for (const id of (groups ?? []).flatMap(notTheBestIn)) if (!ticked.has(id)) unticked.add(id);
  }

  /** Photos stay where they are. In a group where something is ticked already, the person has chosen. */
  function settleDoubts(): void {
    if (!sorting || !groups) return;
    const listedGroups = groups;
    let hasChanged = false;
    sorting.groups = sorting.groups.flatMap((group) => {
      const photoIds = listedGroups.find(({ photoIds }) => group.photoIds.includes(photoIds[0]!))?.photoIds;
      if (group.doubt !== "faces to come" || !photoIds || listed.areFacesToCome(photoIds)) return group;
      hasChanged = true;
      const parts = listed.sortOut(photoIds).filter(({ kind }) => kind === "alike"), { doubt: _, doubtfulIds: __, ...settled } = group;
      const best = photoIds.find((id) => bestIds.has(id)) ?? photoIds[0]!;
      if (photoIds.some((id) => ticked.has(id)) || parts.length === 0) return { ...settled, ...doubtAmong(photoIds, best, parts) };
      bestIds = new Set([...[...bestIds].filter((id) => !group.photoIds.includes(id)), ...parts.map((part) => part.photoIds[0]!)]);
      for (const id of parts.flatMap(toTickIn)) ticked.add(id);
      const [now] = parts;
      if (now!.photoIds.length < photoIds.length) return parts; // With and without somebody. A single one with others in it isn't alike any more.
      return { ...settled, ...(now!.doubt && { doubt: now!.doubt, doubtfulIds: now!.doubtfulIds! }) };
    });
    if (hasChanged) placeAnew();
  }

  /** Photos can still be compared when the groups are opened. What is found then comes last, so that hardly anything moves under the finger. */
  function addGroups(): void {
    if (!sorting) return;
    showWay();
    placeAnew(); // What is said above them can have another height.
    const before = new Set(sorting.groups.flatMap(({ kind, photoIds }) => (kind === "alike" ? photoIds : [])));
    const added = listed.sortOut().filter(({ kind, photoIds }) => kind === "alike" && !photoIds.some((id) => before.has(id)));
    if (added.length === 0) return;
    const ids = new Set(added.flatMap(({ photoIds }) => photoIds));
    sorting.groups = [...sorting.groups.map((group) => ({ ...group, photoIds: group.photoIds.filter((id) => !ids.has(id)) })).filter(({ photoIds }) => photoIds.length > 0), ...added];
    for (const group of added) {
      bestIds = new Set([...bestIds, group.photoIds[0]!]);
      if (!group.photoIds.some((id) => ticked.has(id))) for (const id of toTickIn(group)) ticked.add(id);
    }
    showKinds(sorting.groups);
    announce(`${photoCountText(ids.size)} more look alike, below the others`);
  }

  function showKinds(all: readonly SortGroup[]): void {
    const kinds = kindsText(all);
    element("all-photos-title").textContent = kinds[0]!.toUpperCase() + kinds.slice(1);
  }

  function startSorting(all: readonly SortGroup[], isFromList: boolean): void {
    sorting = { groups: all, isFromList, ticked, tickedBefore, onlyIds, scrollTop: isFromList ? scroller.scrollTop : keptScroll };
    bestIds = new Set(all.flatMap(({ kind, photoIds }) => (kind === "alike" ? [photoIds[0]!] : [])));
    ticked = new Set(all.flatMap(toTickIn));
    tickedBefore = new Set();
    onlyIds = currentId = marked = range = lastTicked = undefined;
    usesKeys = false;
    scrollTo = 0;
    showKinds(all);
    section.toggleAttribute("data-sorting", true);
    showWay();
    listed.noteSorting();
  }

  /** The list is as it was before. What was ticked in the groups isn't any more. */
  function stopSorting(): void {
    if (!sorting) return;
    noteUnticked();
    ({ ticked, tickedBefore, onlyIds, scrollTop: scrollTo } = sorting);
    sorting = groups = range = lastTicked = undefined;
    noteWhatIsThere();
    element("all-photos-title").textContent = "All photos";
    section.toggleAttribute("data-sorting", false);
    showWay();
  }

  /** The button that leads to the groups, or what is said above them. */
  function showWay(): void {
    element("sorting-hint").hidden = !sorting;
    element("sorting-hint").textContent = listed.isComparing ? COMPARING_HINT : SORTING_HINT;
    const kinds = sorting ? "" : kindsText(listed.sortOut());
    element("sort-out").hidden = kinds === "";
    if (kinds) writeOnButton(element("sort-out"), `Look through ${kinds} ones`);
  }

  /** Its date, and whether that is only the date of its file. */
  function dateOf(photoId: string): string | undefined {
    const date = dates.of(photoId);
    if (!date) return date === null ? "No date" : undefined;
    return `${date.isOfFile ? "File: " : ""}${dateText.format(date.at)}`;
  }

  function close(picked?: string): void {
    if (!isOpen) return;
    stopTicking();
    closeLook();
    keptScroll = sorting?.scrollTop ?? scroller.scrollTop;
    stopSorting();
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
    saidBefore = before;
    announce([`${before}Photo ${numbers.format(indexOf(id) + 1)} of ${numbers.format(photos.length)}: ${listed.fileOf(id).name}`, groupText(id), date, pageOf(id), locked.has(id) && "locked", ticked.has(id) && "ticked"].filter(Boolean).join(", "));
  }

  const pageOf = (id: string) => {
    const page = groups?.find(({ photoIds }) => photoIds.includes(id))?.page;
    return page && `page ${page}`;
  };

  const isTicked = (id: string) => ticked.has(id);
  function groupText(id: string): string | undefined {
    const group = groups?.find(({ photoIds }) => photoIds.includes(id));
    if (group?.kind !== "alike") return group && headings[group.kind].toLowerCase();
    const place = bestIdsNow.has(id) ? `the best of ${group.photoIds.length} alike` : `${group.photoIds.indexOf(id) + 1} of ${group.photoIds.length} alike`;
    return group.doubt && id === group.photoIds[0] ? `${place}. ${doubtText(group, isTicked)}` : place;
  }

  function bringIntoSight(index: number): void {
    const { y } = cellAt(list, index);
    const lowest = index < list.columns ? 0 : y - TOP - list.headingHeight;
    const actions = element("ticked-actions").getBoundingClientRect();
    const end = scroller.getBoundingClientRect().bottom;
    const covered = actions.height > 0 && actions.bottom > end - scroller.clientHeight ? end - actions.top : 0; // On narrow pages.
    scroller.scrollTop = Math.min(lowest, Math.max(scroller.scrollTop, y + list.rowHeight - scroller.clientHeight + covered));
  }

  function goTo(index: number): void {
    const photo = photos[index];
    if (!photo) return;
    currentId = photo.id;
    usesKeys = true;
    bringIntoSight(index);
    placeLookButton(currentId); // The next key can lead to it.
    placeGroupButtons();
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

  function remove(photoIds: readonly string[]): void {
    if (sorting) noteUnticked(); // One that is left alone is in no group any more.
    if (ticked.size > 0) marked = undefined; // The next Delete reads a photo out first, not the one that was looked at before.
    for (const id of photoIds) if (ticked.delete(id)) tickedBefore.add(id);
    keptOnly = keptOnly.filter(({ isUndone }) => !isUndone); // They can't be redone any more.
    range = undefined;
    saidRemoved = listed.remove(photoIds);
    showTicked();
    placeAnew();
  }

  function showTicked(): void {
    placeGroupButtons();
    element("ticked-photos").hidden = ticked.size === 0;
    if (ticked.size === 0 && onlyIds && !look.isOpen) {
      listAll();
      placeAnew();
    }
    if (ticked.size === 0) return;
    const goneIds = idsNotTicked();
    const lockedCount = goneIds.filter((id) => locked.has(id)).length;
    element("keep-ticked").hidden = goneIds.length === 0;
    element("keep-ticked").querySelector("small")!.textContent = `${numbers.format(goneIds.length)} ${goneIds.length === 1 ? "goes" : "go"}${lockedCount > 0 ? `, ${numbers.format(lockedCount)} locked` : ""}`;
    element("show-ticked").ariaPressed = `${onlyIds !== undefined}`;
    element("remove-ticked").ariaLabel = `Remove ${photoCountText(ticked.size)}`;
    writeOnButton(element("remove-ticked").querySelector("span")!, element("remove-ticked").ariaLabel!);
    element("ticked-locks").textContent = locksText();
  }

  const idsNotTicked = () => allInOrder.map(({ id }) => id).filter((id) => !ticked.has(id));

  /** All others go. None is ticked then, or the next Delete would remove the ones that stay. */
  function keepTicked(): void {
    if (isDue) placePhotos();
    const goneIds = idsNotTicked();
    if (ticked.size === 0 || goneIds.length === 0) return;
    const wereTicked = new Set(ticked);
    ticked.clear();
    marked = undefined;
    remove(goneIds);
    keptOnly.push({ goneIds, ticked: wereTicked, isUndone: false });
  }

  function tickAll(): void {
    if (isDue) placePhotos();
    ticked = new Set([...ticked, ...photos.map(({ id }) => id)]);
    range = undefined;
    noteTicked(`All ${photoCountText(ticked.size)} ticked`);
  }

  /** Where it was before. Photos have to be placed after it. */
  function listAll(): void {
    onlyIds = undefined;
    scrollTo = scrollOfAll;
  }

  function listTicked(): void {
    scrollOfAll = scroller.scrollTop;
    scrollTo = 0;
    onlyIds = new Set(ticked);
    if (currentId === undefined || !ticked.has(currentId)) currentId = marked = undefined;
    range = undefined;
  }

  function showAllOrTicked(): void {
    if (isDue) placePhotos();
    if (onlyIds) listAll();
    else listTicked();
    usesKeys = false;
    placePhotos();
    hasScrolled = true;
    showTicked();
    saidWithoutDate = undefined;
    announce(onlyIds ? `Only ${photoCountText(photos.length)}, the ticked ones` : `All ${photoCountText(photos.length)}`);
    requestFrame();
  }

  function showSize(): void {
    const button = element("photo-size");
    const text = isSmall ? "Larger photos" : "Smaller photos";
    button.ariaLabel = button.title = text;
    writeOnButton(button.querySelector("span")!, text);
    button.querySelector("path")!.setAttribute("d", SIZE_ICONS[isSmall ? "large" : "small"]);
  }
  showSize();

  /** The one that is asked for if it is in sight, or else one in the middle. */
  function steadyPhoto(keptId: string | undefined): NonNullable<typeof steady> {
    const { scrollTop } = scroller;
    if (steady && indexOf(steady.id) >= 0 && Math.abs(scrollTop - Math.min(steady.scrollTop, scroller.scrollHeight - scroller.clientHeight)) < 1) return steady; // A higher window can have moved the end.
    const kept = indexOf(keptId);
    const index = isInWindow(list, kept, scrollTop, placedIn) ? kept : Math.min(photos.length - 1, shownBetween(list, scrollTop + placedIn / 2, 0)[0] + (list.columns >> 1));
    return { id: photos[index]!.id, partOfWindow: placedIn > 0 ? heightInWindow(list, index, scrollTop) / placedIn : 0.5, scrollTop };
  }

  /**
   * At the start and at the end the list stays there, unless `keptId` would be out of sight. If only a bar beside the list
   * came or went, no photo moves under the finger, as long as the remembered one is in sight.
   */
  function scrollToKeep(kept: NonNullable<typeof steady>, keptId: string | undefined, before: PhotoList): number | undefined {
    const [index, windowHeight] = [indexOf(kept.id), scroller.clientHeight];
    if (index < 0) return undefined;
    const isAtEnd = kept.scrollTop >= before.height - Math.max(placedIn, windowHeight) - 1;
    const edge = kept.scrollTop < 1 ? 0 : isAtEnd ? Math.max(0, list.height - windowHeight) : undefined;
    if (edge !== undefined && kept !== steady && (kept.id !== keptId || isInWindow(list, index, edge, windowHeight))) {
      steady = undefined;
      return edge;
    }
    steady = kept;
    const isWhereItWas = before.columns === list.columns && before.rowHeight === list.rowHeight;
    if (isWhereItWas && innerHeight === windowPlacedIn && isInWindow(list, index, kept.scrollTop, windowHeight)) return undefined;
    return scrollToShow(list, index, kept.partOfWindow * windowHeight, windowHeight);
  }

  function changeSize(keptId?: string): void {
    if (isDue) placePhotos();
    if (photos.length === 0) return;
    isSmall = !isSmall;
    rememberSmall(isSmall);
    showSize();
    if (keptId !== undefined) steady = undefined; // The one from the last change doesn't count.
    placePhotos(keptId);
    hoveredId = undefined;
    hasScrolled = true;
    saidWithoutDate = undefined;
    announce(`The photos are ${isSmall ? "smaller" : "larger"}`);
    requestFrame();
  }

  /** What the button of a group ticks: all that may go. What the person did something with stays out of it, as the best one does. */
  const tickableIn = ({ kind, photoIds }: SortGroup) => photoIds.filter((id) => !(kind === "alike" && bestIdsNow.has(id)) && !listed.isChosen(id));

  /** Tab leads from a photo to the button of its group only, or there would be hundreds before the ones below. */
  function placeGroupButtons(): void {
    while (groupButtons.length > (groups?.length ?? 0)) groupButtons.pop()!.remove();
    groups?.forEach((group, i) => {
      let button = groupButtons[i];
      if (!button) {
        groupButtons.push(button = document.createElement("button"));
        button.type = "button";
        button.className = "quiet accent tick-group";
        button.addEventListener("click", (event) => {
          event.stopPropagation(); // The list ticks what lies under it.
          tickGroup(i);
          if (event.detail > 0) scroller.focus({ preventScroll: true }); // Then the arrow keys go on in the list.
        });
        inScroller.append(button);
      }
      const tickable = tickableIn(group), text = tickable.every((id) => ticked.has(id)) ? "Untick all" : group.kind === "alike" ? "Tick all but the best" : "Tick all";
      button.hidden = tickable.length === 0;
      if (button.textContent !== text) button.textContent = text;
      button.ariaLabel = `${text}, ${nameOf(group).toLowerCase()}, group ${i + 1} of ${groups!.length}`;
      button.tabIndex = usesKeys && currentId !== undefined && group.photoIds.includes(currentId) ? 0 : -1;
      button.style.transform = `translateY(${list.groups[i]!.top - list.headingHeight}px)`;
    });
  }

  function tickGroup(index: number): void {
    if (isDue) placePhotos();
    const group = groups?.[index];
    if (!group) return;
    const tickable = tickableIn(group), isTicking = !tickable.every((id) => ticked.has(id));
    for (const id of tickable) {
      if (isTicking) ticked.add(id);
      else ticked.delete(id);
    }
    if (isTicking && group.kind === "alike") for (const id of group.photoIds) if (bestIdsNow.has(id)) ticked.delete(id);
    range = lastTicked = undefined;
    noteTicked(`${isTicking ? "Ticked" : "Not ticked"}: ${photoCountText(tickable.length)} of this group. ${photoCountText(ticked.size)} ticked`);
  }

  function drawHeadings(context: CanvasRenderingContext2D, from: number, to: number): void {
    const { font } = context, { color, fontSize } = getComputedStyle(section);
    context.textAlign = "left";
    list.groups.forEach(({ top }, i) => {
      if (top < from || top - list.headingHeight > to) return;
      const { kind, photoIds } = groups![i]!, count = photoCountText(photoIds.length), why = doubtText(groups![i]!, isTicked);
      const strong = `600 ${font.replace(/^\S+/, fontSize)}`, usual = font.replace(/^\S+/, fontSize);
      const widthOf = (text: string, inFont: string) => {
        context.font = inFont;
        return context.measureText(text).width;
      };
      const heading = nameOf(groups![i]!), width = widthOf(`${heading} `, strong), y = top - list.headingHeight + 28;
      const isBeside = why && width + widthOf(`${count} · ${why}`, usual) <= scroller.clientWidth - list.left * 2 - (groupButtons[i]?.offsetWidth ?? 0);
      context.fillStyle = color;
      context.font = strong;
      context.fillText(heading, list.left, y);
      context.font = usual;
      context.globalAlpha = 0.7;
      context.fillText(isBeside ? `${count} · ${why}` : count, list.left + width, y);
      if (why && !isBeside) context.fillText(why, list.left, top - 10);
      context.globalAlpha = 1;
    });
    context.font = font;
    context.textAlign = "center";
  }

  const look = createPhotoLook({
    fileOf: listed.fileOf,
    sizeOf: (photoId) => photos[indexOf(photoId)] ?? { width: 1, height: 1 },
    async smallPictureOf(photoId) {
      const photo = photos[indexOf(photoId)];
      return photo && smallPictureOf(renderer, photo, listed.pageColor);
    },
    hasSmallPicture: listed.hasThumbnail,
    go(step) {
      if (isDue && !placePhotos()) return; // Another photo was just read out.
      const next = photos[indexOf(currentId) + step];
      if (!next) return;
      currentId = next.id;
      listed.hideRemoved();
      showLarge();
      say(currentId);
    },
    tick() {
      if (isDue && !placePhotos()) return;
      tick(indexOf(currentId));
      showLarge();
    },
    remove() {
      if ((isDue && !placePhotos()) || currentId === undefined) return;
      removedFromLook.add(currentId);
      remove([currentId]);
    },
    leave: stopLooking,
  });

  /** The current photo and the ones beside it, if one is shown large. */
  function showLarge(): void {
    if (!look.isOpen || currentId === undefined) return;
    const index = indexOf(currentId);
    look.show(currentId, photos[index - 1]?.id, photos[index + 1]?.id, titleOf(index), ticked.has(currentId));
  }

  function titleOf(index: number): string {
    const { id } = photos[index]!;
    return [`${numbers.format(index + 1)} of ${numbers.format(photos.length)}`, listed.fileOf(id).name, locked.has(id) && "locked"].filter(Boolean).join(" · ");
  }

  /** A large photo gets all of the page below the header. The list under it keeps its size, so that it stays at its place. */
  function spreadStage(): void {
    gatherStage();
    const { width, height, right, bottom } = stage.getBoundingClientRect();
    [section.style.width, section.style.height] = [`${width}px`, `${height}px`];
    stage.style.margin = `0 ${right - innerWidth}px ${bottom - innerHeight}px 0`;
  }

  function gatherStage(): void {
    section.style.width = section.style.height = stage.style.margin = "";
  }

  function lookAt(photoId: string): void {
    if (isDue) placePhotos();
    const index = indexOf(photoId);
    if (index < 0) return;
    ignoreSecondTap();
    currentId = photoId;
    range = undefined;
    removedFromLook.clear();
    section.inert = true;
    spreadStage();
    look.show(photoId, photos[index - 1]?.id, photos[index + 1]?.id, titleOf(index), ticked.has(photoId));
    say(photoId);
  }

  function closeLook(): void {
    look.close();
    section.inert = false;
    gatherStage();
  }

  /** Back to the same place, or to where the last photo is. */
  function stopLooking(): void {
    if (isDue) placePhotos();
    if (!look.isOpen) return;
    ignoreSecondTap();
    closeLook();
    const wasOnlyTicked = onlyIds !== undefined;
    placePhotos(); // The window can have another size now, and none can be ticked.
    marked = currentId;
    const showsAllAgain = wasOnlyTicked && !onlyIds; // At the place where that list was left.
    if (currentId !== undefined && !showsAllAgain) bringIntoSight(indexOf(currentId));
    scroller.focus({ preventScroll: true });
    if (usesKeys) placeLookButton(currentId); // The next key can lead to it.
    hasScrolled = true;
    requestFrame();
  }

  /** Only one, so no photo has an element. */
  function placeLookButton(photoId: string | undefined): void {
    const button = element("look-closer");
    const index = photoId === undefined ? -1 : indexOf(photoId);
    button.hidden = index < 0 || look.isOpen;
    if (button.hidden) return;
    const [x, y, width, height] = placements.subarray(index * 4, index * 4 + 4) as unknown as [number, number, number, number];
    button.style.transform = `translate(${x + width - 38}px, ${y + height - 38}px)`;
    button.dataset.photo = photoId;
    button.title = "Look at it large";
    button.ariaLabel = `Look at ${listed.fileOf(photoId!).name} large`;
  }

  function locksText(): string {
    const count = [...ticked].filter((id) => locked.has(id)).length;
    return count === 0 ? "" : ticked.size === 1 ? "It is locked" : `${numbers.format(count)} of them locked`;
  }

  function noteTicked(text: string): void {
    saidWithoutDate = undefined; // Its date would be read out over this.
    showTicked();
    listed.hideRemoved();
    announce(text);
    requestFrame();
  }

  function tick(index: number): void {
    const { id } = photos[index]!;
    currentId = id;
    if (!ticked.delete(id)) ticked.add(id);
    lastTicked = id;
    range = undefined;
    noteTicked(`${ticked.has(id) ? "Ticked" : "Not ticked"}: ${listed.fileOf(id).name}${locked.has(id) ? ", locked" : ""}. ${photoCountText(ticked.size)} ticked`);
  }

  /** Everything between where Shift began and this photo. Going back unticks again. */
  function tickUpTo(index: number, start: string): void {
    range ??= { from: start, before: new Set(ticked) };
    const from = Math.max(0, indexOf(range.from));
    ticked = new Set([...range.before, ...photos.slice(Math.min(from, index), Math.max(from, index) + 1).map(({ id }) => id)]);
    currentId = photos[index]!.id;
    noteTicked([`${photoCountText(ticked.size)} ticked, up to ${listed.fileOf(currentId).name}`, locksText()].filter(Boolean).join(", "));
  }

  function tickNone(): void {
    ticked.clear();
    tickedBefore.clear();
    range = undefined;
    noteTicked("No photo is ticked");
  }

  const photoAt = ({ clientX, clientY }: Pick<MouseEvent, "clientX" | "clientY">) => {
    const { left, top } = scroller.getBoundingClientRect();
    const [x, y] = [clientX - left, clientY - top + scroller.scrollTop];
    const index = indexAt(list, x, y);
    if (index === undefined) return undefined;
    const placement = placements.subarray(index * 4, index * 4 + 4);
    return { index, id: photos[index]!.id, isOnTick: isOnTick(placement, x, y, isSmall), isOnLook: isOnLook(placement, x, y) };
  };

  scroller.addEventListener("scroll", () => {
    hasScrolled = true;
    requestFrame();
  });
  function stopHolding(): void {
    clearTimeout(hold?.timer);
    hold = undefined;
  }

  function startTicking(from: string, { pointerId, clientX, clientY }: PointerEvent): void {
    stopHolding();
    const index = indexOf(from);
    if (index < 0) return;
    wasHeld = true;
    const hasTicked = !ticked.has(from);
    if (hasTicked) tick(index);
    currentId = from;
    range = undefined;
    ticking = { from, hasTicked, pointerId, startY: clientY, clientX, clientY, scrolledAt: performance.now() };
  }

  /** As with Shift: all from the first one on, and going back unticks again. */
  function tickToFinger(): void {
    const photo = photoAt(ticking!);
    if (photo && photo.id !== currentId) tickUpTo(photo.index, ticking!.from);
  }

  function stopTicking(): void {
    stopHolding();
    if (!ticking) return;
    lastTicked = currentId;
    ticking = range = undefined;
  }

  /** At the top and bottom edges, faster the closer to them. */
  function scrollWithFinger(): void {
    const { top, bottom } = scroller.getBoundingClientRect();
    const now = performance.now();
    const passed = Math.min(50, now - ticking!.scrolledAt);
    ticking!.scrolledAt = now;
    const below = Math.min(1, (ticking!.clientY - (bottom - SCROLL_REACH)) / SCROLL_REACH);
    const above = Math.min(1, (top + SCROLL_REACH - ticking!.clientY) / SCROLL_REACH);
    const moved = ticking!.clientY - ticking!.startY;
    const speed = below > 0 && moved > TOWARDS_EDGE ? below : above > 0 && moved < -TOWARDS_EDGE ? -above : 0;
    if (speed === 0) return;
    const before = scroller.scrollTop;
    scroller.scrollTop += speed * SCROLL_SPEED * passed;
    if (scroller.scrollTop !== before) hasScrolled = true;
    tickToFinger();
    requestFrame();
  }

  /** Apart for larger photos, together for smaller ones. */
  function changeSizeWithFingers(touches: TouchList): void {
    const distance = distanceOf(touches);
    if (isSmall ? distance < pinch!.distance * PINCHED : distance * PINCHED > pinch!.distance) return;
    pinch = { distance, id: pinch!.id };
    changeSize(pinch.id);
  }

  /** Whoever enlarged the page moves it with one finger and makes it smaller with two, as everywhere else. */
  const isPageEnlarged = () => (visualViewport?.scale ?? 1) > 1.01;
  function leavePageAlone(): void {
    scroller.toggleAttribute("data-page-enlarged", isPageEnlarged());
  }
  visualViewport?.addEventListener("resize", leavePageAlone);
  leavePageAlone();

  function startPinch(touches: TouchList): typeof pinch {
    if (touches.length !== 2 || isPageEnlarged() || photos.length === 0) return undefined;
    const { left, top } = scroller.getBoundingClientRect();
    const [one, other] = touches as unknown as [Touch, Touch];
    const index = nearestTo(list, (one.clientX + other.clientX) / 2 - left, (one.clientY + other.clientY) / 2 - top + scroller.scrollTop);
    return { distance: distanceOf(touches), id: photos[index]!.id };
  }

  scroller.addEventListener("pointerdown", (event) => {
    stopHolding();
    usesKeys = false;
    requestFrame();
    if (event.pointerType === "mouse") return;
    if (!event.isPrimary) {
      // Two fingers change the size, also when the second one comes late, and tick nothing.
      if (ticking?.hasTicked && !range && ticked.has(ticking.from)) tick(indexOf(ticking.from));
      return stopTicking();
    }
    ticking = undefined;
    const id = photoAt(event)?.id;
    if (id === undefined) return;
    hold = { timer: setTimeout(() => startTicking(id, event), HOLD_MS), x: event.clientX, y: event.clientY };
  });
  for (const type of ["pointerup", "pointercancel"] as const) scroller.addEventListener(type, () => {
    stopTicking();
    // After a finger that moved there is no click, and the next one means something.
    if (wasHeld) setTimeout(() => {
      wasHeld = false;
    }, 300);
  });
  // Else the list would scroll under a finger that ticks.
  scroller.addEventListener("touchmove", (event) => {
    if ((ticking || pinch) && event.cancelable) event.preventDefault();
    if (pinch && event.touches.length === 2) changeSizeWithFingers(event.touches);
  }, { passive: false });
  scroller.addEventListener("touchstart", ({ touches }) => {
    if (isDue) placePhotos();
    pinch = startPinch(touches);
  }, { passive: true });
  for (const type of ["touchend", "touchcancel"] as const) scroller.addEventListener(type, () => {
    pinch = undefined;
  });
  scroller.addEventListener("contextmenu", (event) => {
    if (hold || wasHeld) event.preventDefault(); // A resting finger opens it on some phones.
  });
  addEventListener("pointerdown", () => {
    wasHeld = false;
  }, { capture: true });
  addEventListener("click", (event) => {
    if (!wasHeld) return;
    wasHeld = false;
    event.preventDefault();
    event.stopPropagation(); // Letting go would untick it again, or press the button that came under the finger.
  }, { capture: true });
  scroller.addEventListener("pointerleave", () => {
    hoveredId = undefined;
    requestFrame();
  });
  element("look-closer").addEventListener("click", (event) => {
    event.stopPropagation(); // The list picks or ticks it.
    lookAt(element("look-closer").dataset.photo!);
  });
  scroller.addEventListener("click", (event) => {
    const photo = photoAt(event);
    if (!photo) return;
    if (hasTouch && !isSmall && photo.isOnLook) return lookAt(photo.id);
    if (event.shiftKey && ticked.size > 0) tickUpTo(photo.index, lastTicked !== undefined && ticked.has(lastTicked) ? lastTicked : currentId!);
    else if (photo.isOnTick || groups || event.shiftKey || event.ctrlKey || event.metaKey || ticked.size > 0) tick(photo.index); // Once one is ticked, all of a photo is the target.
    else {
      ignoreSecondTap();
      close(marked = currentId = photo.id);
    }
  });
  scroller.addEventListener("pointermove", (event) => {
    if (hold && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > HOLD_REACH) stopHolding();
    if (ticking?.pointerId === event.pointerId) {
      [ticking.clientX, ticking.clientY] = [event.clientX, event.clientY];
      tickToFinger();
      requestFrame();
    }
    if (event.pointerType !== "mouse") return;
    const photo = photoAt(event);
    if (hoveredId !== photo?.id) requestFrame();
    hoveredId = photo?.id;
    scroller.style.cursor = photo ? "pointer" : "";
    scroller.title = photo ? listed.fileOf(photo.id).name : "";
  });
  scroller.addEventListener("focus", requestFrame);
  scroller.addEventListener("blur", requestFrame);
  scroller.addEventListener("keydown", (event) => {
    const { key } = event;
    if (event.target !== scroller && (key === "Enter" || key === " ")) return; // The button is pressed by them.
    if ((event.ctrlKey || event.metaKey) && !event.altKey && key.toLowerCase() === "a") {
      event.preventDefault();
      return tickAll();
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (key === " " && event.repeat) return event.preventDefault(); // Holding it would tick and untick in turn, or scroll.
    const isRemoving = key === "Delete" || key === "Backspace";
    const isForCurrent = isRemoving || key === "Enter" || key === " ";
    if (isDue && !placePhotos() && isForCurrent) return event.preventDefault(); // Another photo was just read out.
    const current = indexOf(currentId);
    const [across, down] = [({ ArrowLeft: -1, ArrowRight: 1 } as const)[key], ({ ArrowUp: -1, ArrowDown: 1 } as const)[key]];
    const to = key === "Home" ? 0 : key === "End" ? photos.length - 1 : across ? current + across : down && indexBeside(list, current, down);
    if (to !== undefined) {
      steady = undefined;
      if ((event.target as HTMLElement).classList.contains("tick-group")) scroller.focus({ preventScroll: true }); // Else Space would still tick its group.
      const isAtHome = usesKeys || key === "Home" || key === "End" || (currentId !== undefined && ticked.has(currentId));
      if (!isAtHome || (!usesKeys && !photos[to])) startKeys();
      else if (event.shiftKey && photos[to]) {
        usesKeys = true;
        bringIntoSight(to);
        tickUpTo(to, currentId!);
      } else {
        range = undefined;
        goTo(to);
      }
    } else if (isRemoving && ticked.size > 0) remove([...ticked]);
    else if (!isForCurrent) return;
    else if (!usesKeys && (marked === undefined || currentId !== marked || current < 0)) startKeys();
    else if (key === " " || (groups && key === "Enter")) {
      usesKeys = true;
      tick(current);
    } else if (key === "Enter") close(marked = currentId);
    else if (current >= 0) remove([currentId!]);
    event.preventDefault();
  });
  order.addEventListener("valuechange", () => {
    if (!isOpen) return;
    scroller.scrollTop = scrollTo = 0;
    currentId = saidWithoutDate = undefined;
    usesKeys = false;
    dates.stop();
    placeAnew();
  });
  addEventListener("resize", () => {
    stopTicking(); // Another photo is under the finger now.
    if (look.isOpen) spreadStage();
  });
  element("all-photos-done").addEventListener("click", () => {
    ignoreSecondTap();
    close();
  });
  // These stay under the finger, so a second press means something.
  for (const [id, act] of [["show-ticked", showAllOrTicked], ["photo-size", () => changeSize()]] as const) {
    element(id).addEventListener("click", () => {
      act();
      scroller.focus({ preventScroll: true });
    });
  }
  /** Something else is in their place when they have done their work. */
  for (const [id, act] of Object.entries({ "remove-ticked": () => remove([...ticked]), "keep-ticked": keepTicked, "tick-all": tickAll, "untick-photos": tickNone })) {
    element(id).addEventListener("click", () => {
      ignoreSecondTap();
      act();
      if (isOpen) scroller.focus({ preventScroll: true });
    });
  }

  element("sort-out").addEventListener("click", (event) => {
    event.stopPropagation(); // It lies in the list.
    ignoreSecondTap();
    const all = listed.sortOut();
    if (all.length > 0) startSorting(all, true);
    else showWay(); // They have gone since.
    showAnew(all.length > 0 ? `${photoCountText(new Set(all.flatMap(({ photoIds }) => photoIds)).size)}, in ${all.length === 1 ? "1 group" : `${all.length} groups`}` : "None of the photos are alike, blurry or dark");
  });

  function showAnew(text: string): void {
    placePhotos();
    scroller.focus({ preventScroll: true });
    hasScrolled = true;
    announce(text);
    requestFrame();
  }

  function open(photoId: string | undefined, all?: readonly SortGroup[]): void {
    if (isOpen) return;
    ignoreSecondTap();
    isOpen = true;
    if (photoId !== undefined && onlyIds && !onlyIds.has(photoId)) onlyIds = undefined;
    marked = photoId ?? marked;
    currentId = marked ?? currentId;
    saidWithoutDate = undefined;
    usesKeys = false;
    section.hidden = names.hidden = false;
    document.body.dataset.allPhotos = "";
    onOpened();
    if (all) startSorting(all, false);
    else showWay();
    scroller.scrollTop = keptScroll; // The window can have another size now.
    placePhotos();
    if (photoId !== undefined && photoId === currentId) bringIntoSight(indexOf(photoId));
    scroller.focus({ preventScroll: true });
    hasScrolled = true;
    requestFrame();
  }
  return {
    noteFaces: settleDoubts,
    noteCompared() {
      if (isOpen && sorting) addGroups();
      else if (isOpen) showWay();
    },
    get isOpen() {
      return isOpen;
    },
    get isLooking() {
      return look.isOpen;
    },
    open: (photoId) => open(photoId),
    openGroups: (all) => open(undefined, all),
    close,
    tickAll,
    stepBack() {
      if (look.isOpen) stopLooking();
      else if (sorting?.isFromList) {
        stopSorting();
        showAnew(`All ${photoCountText(listed.photos.length)}`);
      } else if (sorting) close();
      else if (onlyIds) showAllOrTicked();
      else if (ticked.size > 0) tickNone();
      else close();
    },
    noteReplaced(goneId, newId) {
      if (marked === goneId) marked = newId;
      if (currentId === goneId) currentId = newId;
      if (ticked.delete(goneId) || tickedBefore.has(goneId)) {
        tickedBefore.add(goneId);
        ticked.add(newId);
      }
      if (onlyIds?.has(goneId)) onlyIds = new Set([...onlyIds, newId]);
    },
    place: placeAnew,
    prepare() {
      const hasMoved = isDue || hasScrolled;
      if (isDue) placePhotos();
      look.noteArrivals();
      if (ticking) scrollWithFinger();
      hasScrolled = false;
      renderer.setView({ scale: 1, offsetX: 0, offsetY: scroller.offsetTop - scroller.scrollTop });
      return hasMoved;
    },
    drawNames() {
      const [width, height] = [scroller.clientWidth, scroller.offsetHeight].map((side) => Math.round(side * devicePixelRatio)) as [number, number];
      if (names.width !== width) names.width = width;
      if (names.height !== height) names.height = height;
      for (const side of ["width", "height"] as const) names.style[side] = `${(names[side] + 0.005) / devicePixelRatio}px`; // As for the collage.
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
      const arrows = new Path2D(ARROWS);
      const showsCurrent = usesKeys && scroller.contains(document.activeElement);
      placeLookButton(showsCurrent ? currentId : hoveredId);
      if (groups) drawHeadings(context, from, from + scroller.clientHeight);
      for (let i = first; i < end; i++) {
        const { id } = photos[i]!;
        const { x, y } = cellAt(list, i);
        const middle = x + list.cellWidth / 2;
        let name = isSmall ? "" : shortNames.get(id);
        if (name === undefined) shortNames.set(id, name = shortNameOf(listed.fileOf(id).name, list.cellWidth, (text) => context.measureText(text).width));
        context.fillStyle = color;
        if (name) context.fillText(name, middle, y + list.photoHeight + list.lineHeight + 1);
        const date = isByDate() && !isSmall ? dateOf(id) : undefined;
        if (date) {
          context.globalAlpha = 0.75;
          context.fillText(date, middle, y + list.photoHeight + list.lineHeight * 2 + 1);
          context.globalAlpha = 1;
        }
        const placement = [0, 1, 2, 3].map((side) => placements[i * 4 + side]!) as [number, number, number, number];
        const isTicked = ticked.has(id);
        if (isTicked) drawFrame(context, placement, accent);
        drawTick(context, placement, isTicked, accent);
        if (hasTouch && !isSmall) drawLookButton(context, arrows, placement);
        if (groups && bestIdsNow.has(id)) drawBest(context, placement, hasTouch && !isSmall);
        // Below the tick if there is no room beside it.
        const lockTop = placement[2] < TICK_SIZE * 2 + 16 ? placement[3] - TICK_SIZE - 6 : 6;
        if (locked.has(id)) drawPadlock(context, padlock, placement[0] + placement[2] - TICK_SIZE - 6, placement[1] + lockTop, TICK_SIZE);
        const isCurrent = showsCurrent && id === currentId;
        if (id !== marked && !isCurrent) continue;
        context.strokeStyle = isCurrent ? color : accent;
        context.lineWidth = 2;
        context.beginPath();
        const around = Math.min(4, list.gap / 2);
        context.roundRect(x - around, y - around, list.cellWidth + around * 2, list.rowHeight - list.gap + around * 2, 8);
        context.stroke();
      }
    },
  };
}

function isInWindow(list: PhotoList, index: number, scroll: number, windowHeight: number): boolean {
  const height = index < 0 ? -1 : heightInWindow(list, index, scroll);
  return height > 0 && height < windowHeight;
}

const distanceOf = ([one, other]: ArrayLike<Touch> & Iterable<Touch>) => Math.hypot(one!.clientX - other!.clientX, one!.clientY - other!.clientY);

function wantsSmall(): boolean {
  try {
    return localStorage.getItem(SMALL_PHOTOS) !== null;
  } catch {
    return false; // Turned off.
  }
}

function rememberSmall(isSmall: boolean): void {
  try {
    if (isSmall) localStorage.setItem(SMALL_PHOTOS, "yes");
    else localStorage.removeItem(SMALL_PHOTOS);
  } catch {} // Turned off. Then it lasts until the page is closed.
}

/** For fingers. A mouse has a real button on the photo under it. */
function drawLookButton(context: CanvasRenderingContext2D, arrows: Path2D, placement: ArrayLike<number>): void {
  const { x, y } = lookButtonAt(placement);
  context.save();
  context.translate(x, y);
  context.beginPath();
  context.roundRect(0, 0, LOOK_BUTTON_SIZE, LOOK_BUTTON_SIZE, 8);
  context.fillStyle = "rgb(22 22 23 / 70%)";
  context.fill();
  context.scale(LOOK_BUTTON_SIZE / 26, LOOK_BUTTON_SIZE / 26);
  context.translate(3, 3);
  context.lineWidth = 1.8;
  context.lineCap = context.lineJoin = "round";
  context.strokeStyle = "#f4f3f1";
  context.stroke(arrows);
  context.restore();
}

/** Which one of the alike ones to keep, in its bottom left corner. */
function drawBest(context: CanvasRenderingContext2D, [x, y, wide, height]: readonly [number, number, number, number], hasLookButton: boolean): void {
  context.save();
  context.font = `600 ${context.font.replace(/^\S+/, "11px")}`;
  const width = context.measureText("Best").width + 16;
  if (hasLookButton && wide < width + LOOK_BUTTON_SIZE + 18) y -= LOOK_BUTTON_SIZE + 4; // Above the button.
  context.beginPath();
  context.roundRect(x + 6, y + height - 25, width, 19, 9.5);
  context.fillStyle = "rgb(22 22 23 / 78%)";
  context.fill();
  context.fillStyle = "#f4f3f1";
  context.fillText("Best", x + 6 + width / 2, y + height - 11.5);
  context.restore();
}

/** Nothing on the photo gets darker, because people look at it to decide. */
function drawFrame(context: CanvasRenderingContext2D, [x, y, width, height]: readonly [number, number, number, number], accent: string): void {
  context.strokeStyle = accent;
  context.lineWidth = 4;
  context.strokeRect(x, y, width, height);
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
