import { maxUndoSteps } from "@quilto/engine";
import { SHOW_EVERYBODY, SWAP_PHOTOS } from "./editing.ts";
import { writeOnButton } from "./button-words.ts";
const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
const numbers = new Intl.NumberFormat("en");
/** After the last change, so that nothing is looked at while something moves. */
const PAUSE_MS = 300;

/** Undo steps after which presets leave the photos where the person put them. */
const BY_HAND: readonly string[] = [SWAP_PHOTOS, "Move photo"];

/** What the note is about: photos in whose place someone's face is cut off. */
export interface CutPhotos {
  /** In the collage's order. */
  find(): readonly string[];
  /** Another object after each change of the collage. */
  readonly choices: { readonly photoIds: readonly string[]; readonly isMissingFine: boolean; readonly isFreeform: boolean };
  /** Whether the photos are where they were with these choices, so what was found then still holds. */
  arePlacedAsWith(choices: object): boolean;
  /** What can be undone, oldest first. */
  readonly steps: readonly { readonly label: string }[];
  /** While the person moves something, or photos are on their way. */
  readonly isChanging: boolean;
  /** While another note counts more. This one comes back after it. */
  readonly isWaiting: boolean;
  /** What shows more people, if anything does. Looks for it only as long as the photos stay where they are. */
  findBetter(): Promise<Better | undefined>;
  /** Notes in the choices that they are fine as they are. */
  dismiss(): void;
  isLocked(photoId: string): boolean;
  /** Leads through them. */
  lookAtThem(): void;
}

export interface Better {
  /** Undefined when photos swap their places in the layout that there is. */
  readonly layoutName: string | undefined;
  /** So many photos still don't show everybody then. */
  readonly leftCount: number;
  /** One undo step, called `SHOW_EVERYBODY` without another layout. */
  use(): void;
}

/** What was found for the photos where they are now. */
interface Found {
  readonly better: Better | undefined;
  readonly lockedCount: number;
  readonly isFreeform: boolean;
}

/** Says when somebody is missing from photos. */
export interface EverybodyNote {
  /** The photos that were cut the last time something changed. */
  readonly photoIds: readonly string[];
  /** What a button for `useBetter` says. Undefined when nothing shows more people, or that isn't known yet. */
  readonly better: string | undefined;
  /** Call it when photos have another place, size or part to show. */
  follow(): void;
  /** Call it when `isWaiting` has changed. */
  letOtherGoFirst(): void;
  /** The person asked for it, and that is their last word: no Dismiss came after it, and no photo was moved by hand. So a preset does it too, without a question. */
  readonly isWanted: boolean;
  /** Call it after a preset or Shuffle. When everybody is wanted, those did what they could, so nothing is said about what is left. */
  noteNewLook(): void;
  /** Looks at the photos now, and not only once nothing moves, and for something better also after Dismiss. */
  look(): void;
  useBetter(): void;
}

/** What is said about so many photos. Nothing about none. */
export function missingText(count: number, found?: Found): string {
  if (count === 0) return "";
  const text = count === 1 ? "1 photo doesn’t show everybody." : `${numbers.format(count)} photos don’t show everybody.`;
  if (!found) return text;
  const { better, lockedCount, isFreeform } = found;
  if (better && better.leftCount > 0) return `${text} In ${better.layoutName ?? "other places"} it is only ${numbers.format(better.leftCount)}.`;
  if (better && !better.layoutName) return text;
  const locked = lockedCount === 0 ? "" : count === 1 ? " It is locked." : lockedCount === count ? " They are locked." : ` ${numbers.format(lockedCount)} of them ${lockedCount === 1 ? "is" : "are"} locked.`;
  if (better) return `${text}${locked} ${count === 1 ? "It is" : count === 2 ? "Both are" : `All ${numbers.format(count)} are`} whole in ${better.layoutName}.`;
  return `${text}${locked} ${isFreeform ? "Another layout or size" : "Another size"} can have a better place.`;
}

const nameOf = ({ layoutName }: Better) => (layoutName ? `Use ${layoutName}` : SHOW_EVERYBODY);

/** Offers only what helps. That is found out first, and until then nothing is said. `onFound` runs after each look at the photos, and when it is known what helps. */
export function createEverybodyNote(photos: CutPhotos, onFound: () => void, keepFocus: (change: () => void) => void, announce: (text: string) => void): EverybodyNote {
  const note = element("everybody-note");
  const text = element("everybody-note-text");
  const lookButton = element("look-at-cut");
  const betterButton = element("show-everybody");
  const presets = element("presets");
  let photoIds: readonly string[] = [];
  /** Nothing is said about them, because a preset has done what it could. One is asked about again after it has shown everybody. */
  let dismissedIds: ReadonlySet<string> = new Set();
  /** The last answer that is no undo step, and how many steps there were. It counts unless a later step says something else. */
  let answer = { isWanted: false, stepCount: 0 };
  let hasNewLook = false;
  /** The photos that the answers are about. */
  let knownIds: ReadonlySet<string> = new Set();
  /** What helps these photos with these choices. */
  let search: { readonly choices: object; readonly cutIds: string; readonly isDone: boolean; readonly better?: Better | undefined } | undefined;
  /** The button was pressed while it wasn't known yet whether that still helps. */
  let isPressed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const searchNow = () => (search && photos.arePlacedAsWith(search.choices) && search.cutIds === photoIds.join() ? search : undefined);
  const betterNow = () => searchNow()?.better;
  const hasToSay = () => !photos.choices.isMissingFine && !photos.isWaiting && photoIds.some((id) => !dismissedIds.has(id));

  /** From the undo steps, so undoing a swap brings the answer from before it back. */
  function isWanted(): boolean {
    const { steps } = photos;
    // Once steps are forgotten, the count is wrong. Then a photo moved by hand counts, whenever that was.
    const from = answer.isWanted && steps.length === maxUndoSteps ? 0 : answer.stepCount;
    const last = steps.slice(from).findLast(({ label }) => label === SHOW_EVERYBODY || BY_HAND.includes(label));
    return last ? last.label === SHOW_EVERYBODY : answer.isWanted;
  }

  const noteAnswer = (isWanted: boolean) => (answer = { isWanted, stepCount: photos.steps.length });

  /** Forgets the answer when this is another collage. */
  function followPhotos(): void {
    const { photoIds } = photos.choices;
    if (photoIds.every((id) => knownIds.has(id)) && photoIds.length > 0) return;
    if (!photoIds.some((id) => knownIds.has(id))) noteAnswer(false);
    knownIds = new Set([...knownIds, ...photoIds]);
  }

  function look(isAsked: boolean): void {
    clearTimeout(timer);
    timer = undefined;
    followPhotos();
    photoIds = photos.find();
    dismissedIds = new Set(hasNewLook && isWanted() ? photoIds : photoIds.filter((id) => dismissedIds.has(id)));
    hasNewLook = false;
    if (photoIds.length === 0) isPressed = false;
    else if ((isAsked || hasToSay()) && !searchNow()) findBetter();
    show();
    onFound();
  }

  function findBetter(): void {
    const { choices } = photos;
    const own = search = { choices, cutIds: photoIds.join(), isDone: false };
    void photos.findBetter().then((better) => {
      if (search !== own) return;
      if (!searchNow()) {
        // Undo can bring these choices back, and nobody has looked to the end for them.
        search = undefined;
        return lookLater(); // Not now: it would be about the photos from before the change.
      }
      search = { ...own, isDone: true, better };
      const isStillMeant = isPressed && better && nameOf(better) === betterButton.textContent;
      isPressed = false;
      if (isStillMeant) return useBetter();
      show();
      onFound();
    });
  }

  function show(): void {
    const found = searchNow();
    const isKnown = found?.isDone === true;
    const isShown = hasToSay() && (isKnown || !note.hidden); // It doesn't go for a moment after each change.
    const { isFreeform } = photos.choices;
    const says = isPressed ? `${missingText(photoIds.length)} Looking at other places…` : missingText(photoIds.length, isKnown ? { better: found.better, lockedCount: photoIds.filter(photos.isLocked).length, isFreeform } : undefined);
    if (isShown && (isKnown || isPressed) && (note.hidden || text.textContent !== says)) announce(says);
    text.textContent = says;
    writeOnButton(lookButton, photoIds.length === 1 ? "Look at it" : "Look at them");
    keepFocus(() => {
      if (isKnown) {
        betterButton.hidden = !found.better;
        if (found.better) writeOnButton(betterButton, nameOf(found.better));
      }
      note.hidden = !isShown;
      // On low windows it takes the place of the presets, but not from somebody who goes through them with the arrow keys.
      note.toggleAttribute("data-beside-presets", presets.querySelector(":focus-visible") !== null);
    });
  }

  function lookLater(): void {
    clearTimeout(timer);
    timer = setTimeout(() => (photos.isChanging ? lookLater() : look(false)), PAUSE_MS);
  }

  function useBetter(): void {
    const better = betterNow();
    if (!better) return;
    followPhotos();
    if (better.layoutName) noteAnswer(true); // The other step says it itself.
    dismissedIds = new Set();
    better.use();
    if (better.layoutName) return lookLater(); // The photos aren't there yet.
    look(true);
    if (photoIds.length === 0) announce("Everybody is shown now");
  }

  lookButton.addEventListener("click", () => photos.lookAtThem());
  betterButton.addEventListener("click", () => {
    if (searchNow()?.isDone) return useBetter();
    isPressed = true;
    if (searchNow()) show();
    else look(true); // Something has changed since.
  });
  element("dismiss-everybody-note").addEventListener("click", () => {
    isPressed = false;
    noteAnswer(false);
    photos.dismiss();
    show();
  });

  return {
    get photoIds() {
      return photoIds;
    },
    get better() {
      const better = betterNow();
      return better && nameOf(better);
    },
    get isWanted() {
      followPhotos();
      return isWanted();
    },
    noteNewLook() {
      hasNewLook = true;
    },
    follow: lookLater,
    letOtherGoFirst: () => (photos.isWaiting ? show() : lookLater()),
    look: () => look(true),
    useBetter,
  };
}
