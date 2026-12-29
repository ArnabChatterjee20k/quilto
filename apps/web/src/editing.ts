import { withoutHalfBefore } from "./page-edges.ts";
import { beginGesture, endGesture, isSame, recordEdit, redo, startHistory, undo } from "@quilto/engine";
import type { Arrangement, CollageText, EditHistory, EditStep, Layout, Tile } from "@quilto/engine";
import { clearedIfEmpty, drawnLayout, hasSameLook, insideOf, marginFor, photoIdsOfAllPages, withKeepLayout, withoutPhotos, withReadableCaptions, withThingsOnTheirGround, paperUnder } from "./collage-choices.ts";
import type { CollageChoices, Page } from "./collage-choices.ts";
import { withHiddenTiles } from "./kept-collage.ts";
import type { KeptPlaces } from "./kept-collage.ts";
import { openPageIndex, pageCount, withPageOpen } from "./pages.ts";
import { withTitlesFollowing } from "./title-strip.ts";

/** The person's choices, and every change to them with undo and redo. */
export interface Editing {
  readonly choices: CollageChoices;
  readonly history: EditHistory<CollageChoices>;
  /** One undo step named `label`, or part of the open drag when that has the same label. Another look has no preset, unless `changed` names one. */
  change(label: string, changed: Partial<CollageChoices>): void;
  /** Changes with this label are one undo step until `endDrag`. */
  startDrag(label: string): void;
  endDrag(): void;
  /** Goes back to where the drag began. Changes are ignored until `endDrag`. Returns false when there is no drag. */
  cancelDrag(): boolean;
  undo(): void;
  redo(): void;
  /** No step of its own. Undo and redo open the page that they change. */
  openPage(index: number): void;
  /** Starts from these choices, with nothing to undo. */
  startFrom(choices: CollageChoices): void;
  /**
   * Corrects texts in every step and on every page, so it is no step of its own. The same text if there is nothing to correct. `alsoCorrect`
   * gets the choices of each step, also where no text changed.
   */
  correctTexts(correct: (text: CollageText) => CollageText, alsoCorrect: (before: CollageChoices, after: CollageChoices) => CollageChoices): void;
  /** Corrects the choices of now, as if they had been so from the start. No step of its own. The same choices if there is nothing to correct. */
  correct(corrected: (choices: CollageChoices) => CollageChoices): void;
  /** This layout with its photos laid, wherever the choices have it, which is also where an open drag began. No step of its own. */
  finishLayout(from: Layout, to: Layout): void;
  /** Writes down where photos were put that came later, so they stay there when others come. No step of its own, and nothing during a drag. */
  notePlaces(arrangement: Arrangement | null): void;
  /** What a step also does once the photos are in their new places. No step of its own, also during a drag. */
  finishStep(changed: Partial<Pick<CollageChoices, "texts" | "stickers" | "pages">>): void;
  /** Makes it as if these photos were never added: steps that did nothing else are gone, and an open drag goes on. */
  forgetPhotos(photoIds: readonly string[]): void;
}

/** `placed` can add to a change which photo goes where. `placesOf` tells where the photos of a page are that is left. `settle` runs before every step, for a change with what it changes: what is still being worked out for the choices of now has to be in them by then. `onChange` runs after every change to the choices or the undo steps, and when a change is ignored. */
export function createEditing(start: CollageChoices, onChange: (before: CollageChoices) => void, placed: (after: CollageChoices, before: CollageChoices) => CollageChoices = (after) => after, placesOf: (choices: CollageChoices) => KeptPlaces | undefined = () => undefined, settle: (changed?: Partial<CollageChoices>) => void = () => {}): Editing {
  let history = startHistory(start);
  let isCancelled = false;

  function moveTo(next: EditHistory<CollageChoices>): void {
    const before = history.current;
    if (next === history) return;
    history = next;
    onChange(before);
  }

  return {
    get choices() {
      return history.current;
    },
    get history() {
      return history;
    },
    change(label, changed) {
      if (isCancelled) onChange(history.current); // So the control goes back to the value in use.
      else {
        settle(changed);
        // A length without the look it came with is the person's own.
        const next = withoutHalfBefore(placed(withAllTitlesFollowing(withReadableCaptions(withKeepLayout(withThingsOnTheirGround({
          ...history.current,
          ...("gap" in changed || "margin" in changed ? { spacesFrom: null } : {}),
          ...("gap" in changed && history.current.collageFrame ? { margin: marginFor(history.current) } : {}), // Without the look, a frame doesn't make it smaller any more.
          ...("corners" in changed ? { cornersFrom: null } : {}),
          ...(history.current.fromLook.some((part) => part in changed) ? { fromLook: history.current.fromLook.filter((part) => !(part in changed)) } : {}), // It is the person's own now.
          ...("keepLayout" in changed ? { keepsLayoutForFreeform: false } : {}),
          ...changed,
        }, history.current, changed), history.current), history.current), history.current), history.current), history.current);
        const isFromPreset = changed.presetId !== undefined || hasSameLook(history.current, next);
        // A photo that isn't shown now, such as one that hasn't arrived, comes back to its place.
        const { arrangement } = "arrangement" in changed ? withHiddenTiles(next, history.current.arrangement) : next;
        moveTo(recordEdit(history, { ...next, arrangement, usuals: usualsOf(next), ...(isFromPreset ? {} : { presetId: null }) }, label));
      }
    },
    startDrag(label) {
      settle();
      isCancelled = false;
      moveTo(beginGesture(history, label));
    },
    endDrag() {
      settle();
      isCancelled = false;
      moveTo(endGesture(history));
    },
    cancelDrag() {
      settle();
      const { gesture } = history;
      if (!gesture) return false;
      isCancelled = true;
      moveTo(endGesture(recordEdit(history, gesture.state, gesture.label)));
      return true;
    },
    startFrom(choices) {
      settle();
      moveTo(startHistory(choices));
    },
    openPage(index) {
      settle();
      const settled = endGesture(history);
      moveTo({ ...settled, current: withPageOpen(settled.current, index, placesOf(settled.current)) });
    },
    undo() {
      settle();
      moveTo(undo(onPageOf(history, history.undoSteps, placesOf)));
    },
    redo() {
      settle();
      moveTo(redo(onPageOf(history, history.redoSteps, placesOf)));
    },
    correctTexts(correct, alsoCorrect) {
      const known = new Map<CollageChoices, CollageChoices>(); // Steps share their choices, and an open drag compares them by identity.
      const corrected = (choices: CollageChoices) => {
        if (!known.has(choices)) {
          const texts = choices.texts.map(correct);
          const isSameTexts = texts.every((text, i) => text === choices.texts[i]);
          known.set(choices, withOtherPages(withKeepLayout(alsoCorrect(choices, isSameTexts ? choices : { ...choices, texts }), choices), (page) => page.texts.map(correct)));
        }
        return known.get(choices)!;
      };
      const inStep = <Step extends EditStep<CollageChoices>>(step: Step) => ({ ...step, state: corrected(step.state) });
      const { current, undoSteps, redoSteps, gesture } = history;
      moveTo({ ...history, current: corrected(current), undoSteps: undoSteps.map(inStep), redoSteps: redoSteps.map(inStep), gesture: gesture && inStep(gesture) });
    },
    correct(corrected) {
      const current = corrected(history.current);
      if (current !== history.current) moveTo({ ...history, current });
    },
    finishLayout(from, to) {
      const known = new Map<CollageChoices, CollageChoices>(); // Steps share their choices, and an open drag compares them by identity.
      const finished = (choices: CollageChoices) => {
        if (choices.layout !== from) return choices;
        if (!known.has(choices)) known.set(choices, { ...choices, layout: to });
        return known.get(choices)!;
      };
      const inStep = <Step extends EditStep<CollageChoices>>(step: Step) => ({ ...step, state: finished(step.state) });
      const { current, undoSteps, redoSteps, gesture } = history;
      moveTo({ current: finished(current), undoSteps: undoSteps.map(inStep), redoSteps: redoSteps.map(inStep), gesture: gesture && inStep(gesture) });
    },
    notePlaces(arrangement) {
      if (!history.gesture && arrangement !== history.current.arrangement) moveTo({ ...history, current: withHiddenTiles({ ...history.current, arrangement }, history.current.arrangement) });
    },
    finishStep: (changed) => moveTo({ ...history, current: { ...history.current, ...changed } }),
    forgetPhotos(photoIds) {
      if (photoIds.length === 0) return;
      settle();
      moveTo(historyWithoutPhotos(history, new Set(photoIds)));
    },
  };
}

/** Opens the page that the last of the steps is about, so that what comes next can be seen, and the way back leads there too. Where pages came or went, the step itself says which is open. */
function onPageOf(history: EditHistory<CollageChoices>, steps: readonly EditStep<CollageChoices>[], placesOf: (choices: CollageChoices) => KeptPlaces | undefined): EditHistory<CollageChoices> {
  const next = steps.at(-1)?.state;
  if (!next || history.gesture || openPageIndex(next) === openPageIndex(history.current)) return history;
  return { ...history, current: onPage(history.current, next, placesOf(history.current)) };
}

const onPage = (choices: CollageChoices, other: CollageChoices, places?: KeptPlaces): CollageChoices => (pageCount(choices) === pageCount(other) ? withPageOpen(choices, openPageIndex(other), places) : choices);

/** The same object until a look brings others. */
function usualsOf({ usuals, spacesFrom, cornersFrom }: CollageChoices): CollageChoices["usuals"] {
  const next = { spaces: spacesFrom ?? usuals.spaces, style: cornersFrom ?? usuals.style };
  return isSame(next, usuals) ? usuals : next;
}

function historyWithoutPhotos({ current, undoSteps, redoSteps, gesture }: EditHistory<CollageChoices>, goneIds: ReadonlySet<string>): EditHistory<CollageChoices> {
  // Steps share their choices, and an open drag compares them by identity.
  const known = new Map<CollageChoices, CollageChoices>();
  const without = (choices: CollageChoices) => {
    if (!photoIdsOfAllPages(choices).some((id) => goneIds.has(id))) return choices;
    if (!known.has(choices)) {
      known.set(choices, clearedIfEmpty(withoutPhotos(choices, goneIds, "lost")));
    }
    return known.get(choices)!;
  };
  /** `nextTo` is what is current just before undoing or redoing the last step. */
  const thatStillDoSomething = (steps: readonly EditStep<CollageChoices>[], nextTo: CollageChoices) =>
    steps
      .filter(({ state }, i) => {
        const next = steps[i + 1]?.state ?? nextTo;
        // Adding also writes down where earlier photos were put automatically, which nobody sees.
        const before = without(state);
        const after = onPage(without(next), before); // Another page can have been opened since.
        const isSamePlaces = state.photoIds !== next.photoIds && isSameByHand(before, after);
        return !isSameChoices(before, isSamePlaces ? { ...after, arrangement: before.arrangement } : after);
      })
      .map((step) => ({ ...step, state: without(step.state) }));
  const lastBeforeDrag = gesture?.state ?? current;
  const beforeDrag = without(lastBeforeDrag);
  const now = without(current);
  return {
    current: gesture && isSameChoices(now, beforeDrag) ? beforeDrag : now, // Then the drag leaves no step.
    undoSteps: thatStillDoSomething(undoSteps, lastBeforeDrag),
    redoSteps: thatStillDoSomething(redoSteps, lastBeforeDrag),
    gesture: gesture && { ...gesture, state: beforeDrag },
  };
}

/** One arrangement is the other with photos on top that nobody moved. */
function isSameByHand(first: CollageChoices, second: CollageChoices): boolean {
  if (!first.arrangement || !second.arrangement) return false;
  const shown = new Set(second.photoIds);
  const [fewer, more] = [first, second].map(({ arrangement }) => arrangement!.tiles.filter(({ photoId }) => shown.has(photoId)))
    .sort((one, other) => one.length - other.length) as unknown as [readonly Tile[], readonly Tile[]];
  return fewer.every((tile, i) => tile === more[i]);
}

function isSamePlacesTaken(first: CollageChoices["placesTaken"], second: CollageChoices["placesTaken"]): boolean {
  const ids = Object.keys(first);
  return first === second || (ids.length === Object.keys(second).length && ids.every((id) => first[id] === second[id]));
}

function isSameChoices(first: CollageChoices, second: CollageChoices): boolean {
  const isSameList = (one: readonly string[], other: readonly string[]) => one === other || (one.length === other.length && one.every((id, i) => id === other[i]));
  return isSameList(first.photoIds, second.photoIds) && isSameList(first.lockedPhotoIds, second.lockedPhotoIds)
    && isSameEntries(first.crops, second.crops) && isSamePlacesTaken(first.placesTaken, second.placesTaken)
    && isSameEntries(first.replacedShapes, second.replacedShapes)
    && isSameList(first.largePhotoIds, second.largePhotoIds)
    && first.layout === second.layout && first.isFreeform === second.isFreeform && first.arrangement === second.arrangement
    && isSame(first.goesOver, second.goesOver) && first.isBackgroundAcross === second.isBackgroundAcross && first.areThingsAcross === second.areThingsAcross && first.keepLayout === second.keepLayout && first.keepsLayoutForFreeform === second.keepsLayoutForFreeform && first.keepBackground === second.keepBackground && first.size === second.size && first.gap === second.gap
    && first.margin === second.margin && first.corners === second.corners && isSame(first.photoStyle, second.photoStyle) && isSame(first.collageFrame, second.collageFrame) && isSame(first.frameWords, second.frameWords) && isSame(first.lightAndShadow, second.lightAndShadow) && isSame(first.adjustments, second.adjustments) && isSame(first.ownAdjustments, second.ownAdjustments) && isSame(first.matching, second.matching) && first.background === second.background && isSame(first.patternOnTop, second.patternOnTop)
    && first.texts === second.texts && first.stickers === second.stickers && isSameEntries(first.captions, second.captions) && isSame(first.captionLook, second.captionLook) && isSamePages(first.pages, second.pages);
}

/** The background is behind all pages, so the titles on the others follow it too. */
function withAllTitlesFollowing(choices: CollageChoices, before: CollageChoices): CollageChoices {
  const { background } = choices;
  return withOtherPages(withTitlesFollowing(choices, before), ({ texts }) => withTitlesFollowing({ texts, background }, { texts, background: before.background }).texts);
}

/** With other texts on the pages that aren't open. The same choices if all texts stay. */
function withOtherPages(choices: CollageChoices, textsOn: (page: Page) => readonly CollageText[]): CollageChoices {
  if (!choices.pages && !choices.aside) return choices;
  let isSameTexts = true;
  const changed = (some: readonly Page[]) => some.map((page) => {
    const texts = textsOn(page);
    if (texts.every((text, i) => text === page.texts[i])) return page;
    isSameTexts = false;
    return { ...page, texts };
  });
  const pages = choices.pages && { before: changed(choices.pages.before), after: changed(choices.pages.after) };
  const aside = choices.aside && changed(choices.aside);
  return isSameTexts ? choices : { ...choices, pages, aside };
}

/** Where photos were when their page was open last is nothing that a step did. */
function isSamePages(one: CollageChoices["pages"], other: CollageChoices["pages"]): boolean {
  const withoutPlaces = (pages: CollageChoices["pages"]) => pages && [pages.before, pages.after].map((some) => some.map((page) => ({ ...page, places: undefined })));
  return one === other || isSame(withoutPlaces(one), withoutPlaces(other));
}

/** Taking a photo out makes a new list of crops, also when it is the same for both. */
function isSameEntries(one: Readonly<Record<string, unknown>>, other: Readonly<Record<string, unknown>>): boolean {
  if (one === other) return true;
  const ids = Object.keys(one);
  return ids.length === Object.keys(other).length && ids.every((id) => isSame(one[id], other[id]));
}

/** Every photo that undo or redo can still bring back, and the current ones, also behind the collage. */
export function reachablePhotoIds({ current, undoSteps, redoSteps, gesture }: EditHistory<CollageChoices>): Set<string> {
  // Most steps leave the photos alone and share one list.
  const reachable = [current, ...[...undoSteps, ...redoSteps, ...(gesture ? [gesture] : [])].map((step) => step.state)];
  const lists = new Set(reachable.flatMap(({ photoIds, pages }) => [photoIds, ...[...(pages?.before ?? []), ...(pages?.after ?? [])].map((page) => page.photoIds)]));
  const behind = reachable.flatMap(({ background }) => (background.kind === "photo" ? [background.photoId] : []));
  return new Set([...[...lists].flat(), ...behind]);
}

/** Everything in the choices counts unless it's known not to show, so a new choice is never forgotten. */
export function looksTheSame(one: CollageChoices, other: CollageChoices): boolean {
  const unseen: CollageChoices = {
    ...other,
    lockedPhotoIds: one.lockedPhotoIds, largePhotoIds: isSame(drawnLayout(one), drawnLayout({ ...other, layout: one.layout })) ? one.largePhotoIds : other.largePhotoIds, keepLayout: one.keepLayout, keepsLayoutForFreeform: one.keepsLayoutForFreeform, keepBackground: one.keepBackground, isMissingFine: one.isMissingFine, presetId: one.presetId, fromLook: one.fromLook,
    spacesFrom: one.spacesFrom, cornersFrom: one.cornersFrom, usuals: one.usuals, aside: one.aside,
  };
  return (Object.keys(unseen) as (keyof CollageChoices)[]).every((key) => one[key] === unseen[key]);
}

/** Or in the pattern on it. Such a change needs no new layout, so it can follow a slider with any number of photos. Photos that are stuck in a notebook go with its paper. */
export function differsOnlyInBackground(one: CollageChoices, other: CollageChoices): boolean {
  return (one.background !== other.background || one.patternOnTop !== other.patternOnTop) && isSameChoices({ ...one, background: other.background, patternOnTop: other.patternOnTop }, other)
    && (other.isFreeform || isSame(paperUnder(one), paperUnder(other)));
}

/** Texts, stickers, captions, and light and shadow are drawn on their own, so they can follow typing and drags with any number of photos. */
export function differsOnlyOverPhotos(one: CollageChoices, other: CollageChoices): boolean {
  const { texts, stickers, captions, captionLook, frameWords, lightAndShadow } = other;
  return (!isSame(one.frameWords, frameWords) || one.lightAndShadow !== lightAndShadow || one.texts !== texts || one.stickers !== stickers || one.captions !== captions || one.captionLook !== captionLook) && isSameChoices({ ...one, texts, stickers, captions, captionLook, frameWords, lightAndShadow }, other)
    && isSame(insideOf(one), insideOf(other)); // Some words need room.
}

/** Which part of a photo shows doesn't change where photos are, so this can follow a drag as well. */
export function differsOnlyInCrops(one: CollageChoices, other: CollageChoices): boolean {
  return one.crops !== other.crops && isSameChoices({ ...one, crops: other.crops }, other);
}

/** The colors of photos don't change where they are either. */
export function differsOnlyInAdjustments(one: CollageChoices, other: CollageChoices): boolean {
  const { adjustments, ownAdjustments, matching } = other;
  return (one.adjustments !== adjustments || one.ownAdjustments !== ownAdjustments || one.matching !== matching) && isSameChoices({ ...one, adjustments, ownAdjustments, matching }, other);
}

/** Whether redo would do something now. Its steps wait while a drag has changed something. */
export function canRedo({ redoSteps, gesture, current }: EditHistory<CollageChoices>): boolean {
  return redoSteps.length > 0 && (!gesture || gesture.state === current);
}

/** The undo step of two photos that the person let trade places. */
export const SWAP_PHOTOS = "Swap photos";
/** The undo step after which more photos show everybody. */
export const SHOW_EVERYBODY = "Show everybody";

/** The photos that the person swapped, as far as it can be undone. Shuffle and presets swap some too, which nobody chose. */
export function photosSwappedByHand({ current, undoSteps }: Pick<EditHistory<CollageChoices>, "current" | "undoSteps">): Set<string> {
  return new Set(undoSteps.flatMap(({ label, state }, i) => {
    if (label !== SWAP_PHOTOS) return [];
    const after = photoIdsOfAllPages(undoSteps[i + 1]?.state ?? current); // Another page can be open by then.
    return photoIdsOfAllPages(state).filter((id, place) => after[place] !== id);
  }));
}

export function canUndo({ undoSteps, gesture, current }: EditHistory<CollageChoices>): boolean {
  return undoSteps.length > 0 || (gesture !== null && gesture.state !== current);
}
