import { writeOnButton } from "./button-words.ts";
const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
const numbers = new Intl.NumberFormat("en");

/** Photos the person may want to look at one after the other, because they have the same problem. */
export interface PhotosToSee {
  /** What they have in common, for screen readers. */
  readonly label: string;
  /** What the button says before the number, such as "Next small photo". */
  readonly next: string;
  /** Those that have the problem now, in the collage's order. */
  find(): readonly string[];
  /** One button for all of them, while there is something to do. It ends the round. */
  readonly solve?: { readonly text: string; readonly isPossible: boolean; run(): void };
}

export interface PhotoRound {
  /** Picks the first one and leads to the others, around and around. */
  start(): void;
}

/** One note above the photo's buttons leads through photos, also while the person changes them. Solved ones drop out. */
export interface PhotoRounds {
  /** When several rounds are on, the note is about the one that was added first. The others wait until it is over or dismissed. */
  add(photos: PhotosToSee): PhotoRound;
  /** Call it when photos have another place, size or part to show. */
  follow(): void;
}

export function createPhotoRounds(pick: (photoId: string) => void, keepFocus: (change: () => void) => void): PhotoRounds {
  const note = element("photo-round");
  const nextButton = element("next-in-round");
  const solveButton = element("solve-round");
  const rounds: Round[] = [];
  /** Also for the only photo that is left, if all can be solved. */
  const isShown = (round: Round) => round.nextPlace !== undefined || (round.isOn && round.photos.solve?.isPossible === true);

  function showNote(): void {
    const shown = rounds.find(isShown);
    if (shown) {
      note.ariaLabel = shown.photos.label;
      writeOnButton(nextButton, `${shown.photos.next}, ${shown.nextPlace}`);
      writeOnButton(solveButton, shown.photos.solve?.text ?? "");
    }
    const [hidesNext, hidesSolve] = [shown?.nextPlace === undefined, shown?.photos.solve?.isPossible !== true];
    if (note.hidden === (shown !== undefined) || nextButton.hidden !== hidesNext || solveButton.hidden !== hidesSolve)
      keepFocus(() => ([note.hidden, nextButton.hidden, solveButton.hidden] = [shown === undefined, hidesNext, hidesSolve]));
  }

  function goOn(round: Round): void {
    const id = round.goOn();
    showNote();
    if (id !== undefined) pick(id);
  }

  nextButton.addEventListener("click", () => goOn(rounds.find(isShown)!));
  solveButton.addEventListener("click", () => {
    const round = rounds.find(isShown)!;
    round.end();
    showNote();
    round.photos.solve!.run();
  });
  element("dismiss-round").addEventListener("click", () => {
    rounds.find(isShown)?.end();
    showNote();
  });

  return {
    add(photos) {
      const round = createRound(photos);
      rounds.push(round);
      return {
        start() {
          round.begin();
          goOn(round);
        },
      };
    },
    follow() {
      if (rounds.filter((round) => round.follow()).length > 0) showNote();
    },
  };
}

type Round = ReturnType<typeof createRound>;

function createRound(photos: PhotosToSee) {
  let photoIds: readonly string[] = [];
  let shownId: string | undefined;
  /** Undefined while the round isn't on. */
  let nextId: string | undefined;

  /** The first of these from this place on and around. */
  function nextFrom(index: number, among: readonly string[]): string | undefined {
    const still = new Set(among);
    return [...photoIds.slice(index), ...photoIds.slice(0, index)].find((id) => still.has(id));
  }

  return {
    photos,
    get isOn() {
      return nextId !== undefined;
    },
    /** Such as "2 of 5". Undefined when there is no other photo to go to. */
    get nextPlace(): string | undefined {
      if (nextId === undefined || nextId === shownId) return undefined;
      return `${numbers.format(photoIds.indexOf(nextId) + 1)} of ${numbers.format(photoIds.length)}`;
    },
    begin() {
      photoIds = photos.find();
      shownId = undefined;
      nextId = photoIds[0];
    },
    /** The photo to show now. */
    goOn(): string | undefined {
      shownId = nextId;
      if (shownId !== undefined) nextId = nextFrom(photoIds.indexOf(shownId) + 1, photoIds);
      return shownId;
    },
    /** Returns whether the round is on. */
    follow(): boolean {
      if (nextId === undefined) return false;
      const found = photos.find();
      nextId = nextFrom(photoIds.indexOf(nextId), found);
      photoIds = found;
      if (nextId !== undefined && nextId === shownId) nextId = nextFrom(photoIds.indexOf(nextId) + 1, photoIds); // It was the only one, and others can be back.
      return true;
    },
    end() {
      nextId = undefined;
    },
  };
}
