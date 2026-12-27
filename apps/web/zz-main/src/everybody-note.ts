import { maxUndoSteps } from "@quilto/engine";
import { SWAP_PHOTOS } from "./editing.ts";
import { writeOnButton } from "./button-words.ts";
const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
const numbers = new Intl.NumberFormat("en");
/** After the last change, so that nothing is looked at while something moves. */
const PAUSE_MS = 300;

/** The undo step of this answer. */
export const SHOW_EVERYBODY = "Show everybody";
/** Undo steps after which presets leave the photos where the person put them. */
const BY_HAND: readonly string[] = [SWAP_PHOTOS, "Move photo"];

/** What the note is about: photos in whose place someone's face is cut off. */
export interface CutPhotos {
  /** In the collage's order. */
  find(): readonly string[];
  /** Another object after each change of the collage. */
  readonly choices: { readonly photoIds: readonly string[] };
  /** Whether the photos are where they were with these choices, so what was found then still holds. */
  arePlacedAsWith(choices: object): boolean;
  /** What can be undone, oldest first. */
  readonly steps: readonly { readonly label: string }[];
  /** While the person moves something, or photos are on their way. */
  readonly isChanging: boolean;
  /** While another note counts more. This one comes back after it. */
  readonly isWaiting: boolean;
  /** Swaps photos as one step called `SHOW_EVERYBODY`, if that helps. */
  showEverybody(): void;
  /** Another layout that shows everybody, if there is one. It is one step too. Looks for it only as long as the photos stay where they are. */
  betterLayout(): Promise<BetterLayout | undefined>;
  isLocked(photoId: string): boolean;
  /** Leads through them. */
  lookAtThem(): void;
}

interface BetterLayout {
  readonly name: string;
  use(): void;
}

/** What swapping photos left as it is. */
interface Left {
  readonly lockedCount: number;
  readonly layoutName: string | undefined;
  /** For another layout. It takes a moment. */
  readonly isLooking: boolean;
}

/** Says when somebody is missing from photos. */
export interface EverybodyNote {
  /** The photos that were cut the last time something changed. */
  readonly photoIds: readonly string[];
  /** Swapping photos was just tried for them. */
  readonly isAsGoodAsItGets: boolean;
  /** Call it when photos have another place, size or part to show. */
  follow(): void;
  /** Call it when `isWaiting` has changed. */
  letOtherGoFirst(): void;
  /** The person asked for it, and that is their last word: no Dismiss came after it, and no photo was moved by hand. So a preset does it too, without a question. */
  readonly isWanted: boolean;
  /** Call it after a preset or Shuffle. When everybody is wanted, those did what they could, so nothing is said about what is left. */
  noteNewLook(): void;
  /** Looks at the photos now, and not only once nothing moves. */
  look(): void;
  /** Swaps photos, and says what is left. */
  showEverybody(): void;
}

/** What is said about so many photos. Nothing about none. */
export function missingText(count: number, left?: Left): string {
  if (count === 0) return "";
  const text = count === 1 ? "1 photo doesn’t show everybody" : `${numbers.format(count)} photos don’t show everybody`;
  if (!left) return `${text}.`;
  const { lockedCount, layoutName, isLooking } = left;
  const locked = lockedCount === 0 ? "" : count === 1 ? " It is locked." : lockedCount === count ? " They are locked." : ` ${numbers.format(lockedCount)} of them ${lockedCount === 1 ? "is" : "are"} locked.`;
  if (isLooking) return `${text}.${locked} Looking at other layouts…`;
  return `${text}.${locked} ${layoutName ? `The ${layoutName} layout shows everybody.` : "Another layout or size can have a better place."}`;
}

/** `onFound` runs after each look at the photos. */
export function createEverybodyNote(photos: CutPhotos, onFound: () => void, keepFocus: (change: () => void) => void, announce: (text: string) => void): EverybodyNote {
  const note = element("everybody-note");
  const text = element("everybody-note-text");
  const lookButton = element("look-at-cut");
  const showButton = element("show-everybody");
  const presets = element("presets");
  let photoIds: readonly string[] = [];
  /** They are fine as they are. One is asked about again after it has shown everybody. */
  let dismissedIds: ReadonlySet<string> = new Set();
  /** Says nothing until photos are added. */
  let isQuiet = false;
  /** The last answer that is no undo step, and how many steps there were. It counts unless a later step says something else. */
  let answer = { isWanted: false, stepCount: 0 };
  let hasNewLook = false;
  /** The photos that the answers are about. */
  let knownIds: ReadonlySet<string> = new Set();
  /** What was left after swapping, and the choices then. */
  let tried: { readonly choices: object; readonly leftIds: ReadonlySet<string>; readonly layout: BetterLayout | undefined; readonly isLooking: boolean } | undefined;
  const isAsGoodAsItGets = () => tried !== undefined && photos.arePlacedAsWith(tried.choices) && photoIds.every((id) => tried!.leftIds.has(id));
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** From the undo steps, so undoing a swap brings the answer from before it back. */
  function isWanted(): boolean {
    const { steps } = photos;
    // Once steps are forgotten, the count is wrong. Then a photo moved by hand counts, whenever that was.
    const from = answer.isWanted && steps.length === maxUndoSteps ? 0 : answer.stepCount;
    const last = steps.slice(from).findLast(({ label }) => label === SHOW_EVERYBODY || BY_HAND.includes(label));
    return last ? last.label === SHOW_EVERYBODY : answer.isWanted;
  }

  const noteAnswer = (isWanted: boolean) => (answer = { isWanted, stepCount: photos.steps.length });

  /** Forgets the answers that count no more. */
  function followPhotos(): void {
    const { choices } = photos;
    if (choices.photoIds.every((id) => knownIds.has(id)) && choices.photoIds.length > 0) return;
    isQuiet = false;
    if (!choices.photoIds.some((id) => knownIds.has(id))) noteAnswer(false); // Another collage.
    knownIds = new Set([...knownIds, ...choices.photoIds]);
  }

  function look(): void {
    clearTimeout(timer);
    timer = undefined;
    followPhotos();
    photoIds = photos.find();
    dismissedIds = new Set(hasNewLook && isWanted() ? photoIds : photoIds.filter((id) => dismissedIds.has(id)));
    hasNewLook = false;
    show();
    onFound();
  }

  function show(): void {
    const left = isAsGoodAsItGets() ? tried : undefined;
    const layout = left?.layout;
    const isLooking = left?.isLooking ?? false;
    const says = missingText(photoIds.length, left && { lockedCount: photoIds.filter(photos.isLocked).length, layoutName: layout?.name, isLooking });
    const isShown = !isQuiet && !photos.isWaiting && photoIds.some((id) => !dismissedIds.has(id));
    if (isShown && !isLooking && (note.hidden || text.textContent !== says)) announce(says);
    text.textContent = says;
    writeOnButton(lookButton, photoIds.length === 1 ? "Look at it" : "Look at them");
    keepFocus(() => {
      showButton.hidden = left !== undefined && !layout && !isLooking; // It keeps the focus while it is looking.
      writeOnButton(showButton, layout ? `Use ${layout.name}` : SHOW_EVERYBODY);
      note.hidden = !isShown;
      // On low windows it takes the place of the presets, but not from somebody who goes through them with the arrow keys.
      note.toggleAttribute("data-beside-presets", presets.querySelector(":focus-visible") !== null);
    });
  }

  function lookLater(): void {
    clearTimeout(timer);
    timer = setTimeout(() => (photos.isChanging ? lookLater() : look()), PAUSE_MS);
  }

  function showEverybody(): void {
    followPhotos();
    const before = photos.choices;
    photos.showEverybody();
    if (before === photos.choices) noteAnswer(true);
    isQuiet = false;
    const leftIds = new Set(photos.find());
    const { choices } = photos;
    const looking = tried = { choices, leftIds, layout: undefined, isLooking: leftIds.size > 0 };
    dismissedIds = new Set();
    if (looking.isLooking) void photos.betterLayout().then((layout) => {
      if (tried !== looking) return;
      if (!photos.arePlacedAsWith(choices)) {
        // Undo can bring these choices back, and nobody has looked to the end for them.
        tried = undefined;
        return lookLater(); // Not now: it would be about the photos from before the change.
      }
      tried = { ...looking, layout, isLooking: false };
      show();
    });
    look();
    if (photoIds.length === 0) announce("Everybody is shown now");
  }

  lookButton.addEventListener("click", () => photos.lookAtThem());
  showButton.addEventListener("click", () => {
    if (isAsGoodAsItGets() && tried?.isLooking) return;
    if (!isAsGoodAsItGets() || !tried?.layout) return showEverybody();
    tried.layout.use();
    lookLater();
  });
  element("dismiss-everybody-note").addEventListener("click", () => {
    isQuiet = true;
    noteAnswer(false);
    show();
  });

  return {
    get photoIds() {
      return photoIds;
    },
    get isAsGoodAsItGets() {
      return isAsGoodAsItGets();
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
    look,
    showEverybody,
  };
}
