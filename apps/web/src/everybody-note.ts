const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
const numbers = new Intl.NumberFormat("en");
/** After the last change, so that nothing is looked at while something moves. */
const PAUSE_MS = 300;

/** What the note is about: photos in whose place someone's face is cut off. */
export interface CutPhotos {
  /** In the collage's order. */
  find(): readonly string[];
  /** Another object after each change of the collage. */
  readonly choices: object;
  /** While the person moves something, or photos are on their way. */
  readonly isChanging: boolean;
  /** Swaps photos as one step, if that helps. */
  showEverybody(): void;
  /** Leads through them. */
  lookAtThem(): void;
}

/** Says when somebody is missing from photos. */
export interface EverybodyNote {
  /** The photos that were cut the last time something changed. */
  readonly photoIds: readonly string[];
  /** Swapping photos was just tried for them. */
  readonly isAsGoodAsItGets: boolean;
  /** Call it when photos have another place, size or part to show. */
  follow(): void;
  /** Looks at the photos now, and not only once nothing moves. */
  look(): void;
  /** Swaps photos, and says what is left. */
  showEverybody(): void;
}

/** What is said about so many photos. Nothing about none. */
export function missingText(count: number, isAsGoodAsItGets = false): string {
  if (count === 0) return "";
  const text = count === 1 ? "1 photo doesn’t show everybody" : `${numbers.format(count)} photos don’t show everybody`;
  return isAsGoodAsItGets ? `${text}. Another layout or size can have a better place.` : `${text}.`;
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
  /** What was left after swapping, and the choices then. */
  let tried: { readonly choices: object; readonly leftIds: ReadonlySet<string> } | undefined;
  const isAsGoodAsItGets = () => tried?.choices === photos.choices && photoIds.every((id) => tried!.leftIds.has(id));
  let timer: ReturnType<typeof setTimeout> | undefined;

  function look(): void {
    clearTimeout(timer);
    timer = undefined;
    photoIds = photos.find();
    dismissedIds = new Set(photoIds.filter((id) => dismissedIds.has(id)));
    show();
    onFound();
  }

  function show(): void {
    const says = missingText(photoIds.length, isAsGoodAsItGets());
    const isShown = photoIds.some((id) => !dismissedIds.has(id));
    if (isShown && (note.hidden || text.textContent !== says)) announce(says);
    text.textContent = says;
    lookButton.textContent = photoIds.length === 1 ? "Look at it" : "Look at them";
    keepFocus(() => {
      showButton.hidden = isAsGoodAsItGets();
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
    photos.showEverybody();
    tried = { choices: photos.choices, leftIds: new Set(photos.find()) };
    dismissedIds = new Set();
    look();
    if (photoIds.length === 0) announce("Everybody is shown now");
  }

  lookButton.addEventListener("click", () => photos.lookAtThem());
  showButton.addEventListener("click", showEverybody);
  element("dismiss-everybody-note").addEventListener("click", () => {
    dismissedIds = new Set(photoIds);
    show();
  });

  return {
    get photoIds() {
      return photoIds;
    },
    get isAsGoodAsItGets() {
      return isAsGoodAsItGets();
    },
    follow: lookLater,
    look,
    showEverybody,
  };
}
