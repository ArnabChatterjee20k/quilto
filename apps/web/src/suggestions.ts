import { ideasFor, SUGGESTED_AT_ONCE, suggestPresets } from "@quilto/engine";
import type { Idea, PhotoColor, SuggestedPreset } from "@quilto/engine";
import { createPhotoDates } from "./photo-dates.ts";
import type { PhotoLibrary } from "./photo-library.ts";

/** Enough to tell whether there are many faces. Each takes a moment to look at. */
const PHOTOS_SEARCHED = 24;
/** Read without a pause. A few dozen take a few milliseconds each, beside everything else. */
const DATES_AT_ONCE = 48;
/** Somebody who waits gets presets that fit what is known by then. */
const LONGEST_WAIT_MS = 15_000;

/** The last ones fit less and less. */
const MOST_SUGGESTED = SUGGESTED_AT_ONCE * 5;

/** Ids count up. One made for each comparison would take many times as long. */
const byAge = new Intl.Collator("en", { numeric: true });

/** Which presets fit the photos. Nothing is looked at while photos arrive or the page is in use. */
export interface Suggestions {
  /** Goes on with what is still to be found out, for these photos. Call it when they change, and whenever the page isn't in use or something was found. */
  goOn(photoIds: readonly string[]): void;
  /** The best first. For the same photos it stays the same, in any order. Undefined until they are known. */
  readonly suggested: readonly SuggestedPreset[] | undefined;
  /** For somebody who doesn't want to wait for `suggested`: six that need only the number and shapes of the photos, once these are there. `suggested` then begins with them. */
  readonly first: readonly SuggestedPreset[] | undefined;
  /** What else can be made of them. Empty until that is known. */
  readonly ideas: readonly Idea[];
  /** Somebody waits for them. */
  noteWaiting(isWaiting: boolean): void;
}

/** `colorsOf` answers once the colors of all photos are known. `chosenNow` is the preset that the collage has. `onReady` runs once for each set of photos. */
export function createSuggestions(
  library: Pick<PhotoLibrary, "fileOf" | "photosOf" | "isImporting" | "findFacesSooner" | "foundFacesOf">, colorsOf: () => readonly PhotoColor[] | undefined, chosenNow: () => string | null, isInUse: () => boolean, onReady: () => void,
): Suggestions {
  let photoIds: readonly string[] = [];
  /** The same photos in the order in which they were added, so that it doesn't matter where they are in the collage. */
  let ids: readonly string[] = [];
  let known: ReadonlySet<string> = new Set();
  let suggested: readonly SuggestedPreset[] | undefined;
  let first: readonly SuggestedPreset[] | undefined;
  let ideas: readonly Idea[] = [];
  let undated: string[] = [];
  let isSearchAsked = false;
  let waitTimer: ReturnType<typeof setTimeout> | undefined;
  let hasWaitedLong = false;
  const dates = createPhotoDates(library.fileOf, () => find());

  /** In a turn of its own: the frame of the last photo has enough to do. */
  let findTimer: ReturnType<typeof setTimeout> | undefined;
  function begin(now: readonly string[]): void {
    photoIds = now;
    if (now.length === known.size && now.every((id) => known.has(id))) return; // Quick, because it is for every change of the order.
    known = new Set(now);
    ids = [];
    suggested = first = undefined;
    ideas = [];
    dates.stop();
    isSearchAsked = hasWaitedLong = false;
    if (waitTimer !== undefined) startWaiting();
  }

  function startWaiting(): void {
    clearTimeout(waitTimer);
    waitTimer = setTimeout(() => {
      if (library.isImporting) return startWaiting();
      hasWaitedLong = true;
      find();
    }, LONGEST_WAIT_MS);
  }

  function find(): void {
    if (suggested || known.size === 0 || library.isImporting || (isInUse() && !hasWaitedLong)) return;
    if (ids.length === 0) undated = [...(ids = [...known].sort(byAge.compare))];
    // Spread over all of them: the first ones can be from another day than the last.
    const searched = ids.length <= PHOTOS_SEARCHED ? ids : Array.from({ length: PHOTOS_SEARCHED }, (_, i) => ids[Math.floor(((i + 0.5) * ids.length) / PHOTOS_SEARCHED)]!);
    if (!isSearchAsked) {
      isSearchAsked = true;
      library.findFacesSooner(searched);
    }
    if (!dates.isReading && !dates.hasFailed && undated.length > 0) dates.find(undated.splice(0, DATES_AT_ONCE));
    const faces = new Map(searched.map((id) => [id, library.foundFacesOf(id)]));
    const colors = colorsOf();
    const isMissing = dates.isReading || (undated.length > 0 && !dates.hasFailed) || [...faces.values()].includes("to come") || !colors;
    if (isMissing && !hasWaitedLong) {
      // Photos whose originals are gone have no date to wait for.
      if (!dates.isReading && undated.length > 0) find();
      return;
    }
    const places = new Map(ids.map((id, i) => [id, i]));
    const facts = library.photosOf(photoIds).toSorted((one, other) => places.get(one.id)! - places.get(other.id)!).map(({ id, width, height }) => {
      const [found, date] = [faces.get(id), dates.of(id)];
      return { width, height, ...(typeof found === "object" && { faces: found }), ...(date && !date.isOfFile && { takenAt: date.at }) };
    });
    suggested = suggestPresets(facts, colors ?? [], { count: MOST_SUGGESTED, first, chosenId: chosenNow() });
    ideas = ideasFor(facts);
    dates.stop();
    // Showing them is another piece of work.
    const now = suggested;
    setTimeout(() => {
      if (suggested === now) onReady();
    });
  }

  return {
    goOn(now) {
      if (now !== photoIds) begin(now);
      findTimer ??= setTimeout(() => {
        findTimer = undefined;
        find();
      });
    },
    get suggested() {
      return suggested;
    },
    get first() {
      if (known.size > 0 && !library.isImporting) first ??= suggestPresets(library.photosOf(photoIds), [], { isLookedAt: false, chosenId: chosenNow() });
      return first;
    },
    get ideas() {
      return ideas;
    },
    noteWaiting(isWaiting) {
      if (isWaiting) startWaiting();
      else {
        clearTimeout(waitTimer);
        waitTimer = undefined;
        hasWaitedLong = false;
      }
    },
  };
}
