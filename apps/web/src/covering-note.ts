import { writeOnButton } from "./button-words.ts";

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;

/** What the note is about: stickers that somebody put where faces are now. */
export interface CoveringStickers {
  find(): readonly string[];
  /** Another object after each change of the collage. */
  readonly choices: object;
  /** Puts them where they cover nothing, as one step. Returns false when there is no such place. */
  moveAway(stickerIds: readonly string[]): boolean;
}

/** Says when a sticker covers a face after the photos have moved. */
export interface CoveringNote {
  /** Call it after another preset, layout or Shuffle. Asks only once about each sticker. */
  ask(): void;
  /** Call it in each frame. The note goes when it isn't true any more. */
  follow(): void;
}

export function createCoveringNote(stickers: CoveringStickers, keepFocus: (change: () => void) => void, announce: (text: string) => void): CoveringNote {
  const note = element("covering-note");
  const text = element("covering-note-text");
  const moveButton = element("move-covering");
  /** Only those that were on screen: the note can wait behind another message. */
  const asked = new Set<string>();
  let shownIds: readonly string[] = [];
  let shownFor: object | undefined;

  function show(ids: readonly string[]): void {
    shownIds = ids;
    shownFor = stickers.choices;
    if (ids.length === 0) return keepFocus(() => (note.hidden = true));
    text.textContent = ids.length === 1 ? "A sticker covers a face." : `${ids.length} stickers cover faces.`;
    writeOnButton(moveButton, ids.length === 1 ? "Move it" : "Move them");
    keepFocus(() => {
      moveButton.hidden = false;
      note.hidden = false;
    });
  }

  const answer = () => {
    for (const id of shownIds) asked.add(id);
  };
  moveButton.addEventListener("click", () => {
    answer();
    const { length } = shownIds;
    if (stickers.moveAway(shownIds)) {
      show([]);
      return announce(length === 1 ? "Sticker moved" : "Stickers moved");
    }
    text.textContent = "There is no place without a face.";
    announce(text.textContent);
    keepFocus(() => (moveButton.hidden = true));
  });
  element("dismiss-covering-note").addEventListener("click", () => {
    answer();
    show([]);
  });

  return {
    ask() {
      const ids = stickers.find().filter((id) => !asked.has(id));
      show(ids);
      if (ids.length > 0) announce(text.textContent!);
    },
    follow() {
      if (note.hidden) return;
      if (shownIds.some((id) => !asked.has(id)) && note.checkVisibility()) for (const id of shownIds) asked.add(id);
      if (shownFor === stickers.choices) return;
      const covering = new Set(stickers.find());
      const ids = shownIds.filter((id) => covering.has(id));
      if (ids.length === shownIds.length) shownFor = stickers.choices;
      else show(ids);
    },
  };
}
