import { writeOnButton } from "./button-words.ts";

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;

/** What the note is about: stickers on faces, by id. */
export interface CoveringStickers {
  find(): StickersOnFaces;
  /** Another object after each change of the collage. */
  readonly choices: object;
  /** Puts them where they cover nothing, as one step, and keeps them off faces in the next looks. After Undo, `find` leaves them out. Returns false when there is no such place. */
  moveAway(stickerIds: readonly string[]): boolean;
  /** So small that they cover no face, as one step. Returns false when none of them can be. */
  makeSmaller(stickerIds: readonly string[]): boolean;
}

export interface StickersOnFaces {
  /** Somebody put them there. */
  readonly put: readonly string[];
  /** Quilto put them there, because no place was free. */
  readonly withoutPlace: readonly string[];
}

/** Says when a sticker covers a face, after it was added or the photos have moved. */
export interface CoveringNote {
  /** Call it after another preset, layout or Shuffle, and when a sticker was added. Asks about each sticker until somebody answers. */
  ask(): void;
  /** Call it in each frame. The note goes when it isn't true any more. */
  follow(): void;
  readonly isShown: boolean;
}

/** `onShown` runs when the note comes, changes or goes. */
export function createCoveringNote(stickers: CoveringStickers, onShown: () => void, keepFocus: (change: () => void) => void, announce: (text: string) => void): CoveringNote {
  const note = element("covering-note");
  const text = element("covering-note-text");
  const moveButton = element("move-covering");
  /** To "Make smaller" and to "Move it": somebody can put a sticker on a face that Quilto had found no place for. */
  const [answeredSmaller, answeredMove] = [new Set<string>(), new Set<string>()];
  let shownIds: readonly string[] = [];
  let canMove = true;
  let shownFor: object | undefined;

  function show(ids: readonly string[]): void {
    shownIds = ids;
    shownFor = stickers.choices;
    if (ids.length === 0) {
      if (note.hidden) return;
      keepFocus(() => (note.hidden = true));
      return onShown();
    }
    text.textContent = ids.length === 1 ? "A sticker covers a face." : `${ids.length} stickers cover faces.`;
    writeOnButton(moveButton, canMove ? (ids.length === 1 ? "Move it" : "Move them") : "Make smaller");
    keepFocus(() => {
      moveButton.hidden = false;
      note.hidden = false;
    });
    onShown();
  }

  const answer = () => {
    for (const id of shownIds) (canMove ? answeredMove : answeredSmaller).add(id);
  };
  /** First those that can have a better place. */
  const showNext = () => {
    const { put, withoutPlace } = stickers.find();
    const ids = put.filter((id) => !answeredMove.has(id));
    canMove = ids.length > 0;
    show(canMove ? ids : withoutPlace.filter((id) => !answeredSmaller.has(id)));
  };
  moveButton.addEventListener("click", () => {
    const { length } = shownIds;
    const done = canMove ? "moved" : "made smaller";
    if (canMove ? stickers.moveAway(shownIds) : stickers.makeSmaller(shownIds)) {
      if (!canMove) answer(); // One that was moved can still come onto a face later, because a text lies on it.
      announce(length === 1 ? `Sticker ${done}` : `Stickers ${done}`);
      return showNext();
    }
    answer();
    text.textContent = "There is no place without a face.";
    announce(text.textContent);
    keepFocus(() => (moveButton.hidden = true));
  });
  element("dismiss-covering-note").addEventListener("click", () => {
    answer();
    showNext();
  });

  return {
    ask() {
      showNext();
      if (shownIds.length > 0) announce(text.textContent!);
    },
    follow() {
      if (note.hidden) return;
      if (shownFor === stickers.choices) return;
      const { put, withoutPlace } = stickers.find();
      const covering = new Set([...put, ...withoutPlace]);
      const ids = shownIds.filter((id) => covering.has(id));
      if (ids.length === shownIds.length) shownFor = stickers.choices;
      else show(ids);
    },
    get isShown() {
      return !note.hidden;
    },
  };
}
