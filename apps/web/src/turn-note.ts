import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { setText } from "./set-text.ts";

/** Says right by the collage that turning it would show more of the photo that a photomosaic forms. In Settings, that stands below the photos to choose from. */
export interface TurnNote {
  /** Call it after For you made a photomosaic. */
  ask(): void;
  /** Call it in each frame. The note goes as soon as it isn't true any more. */
  follow(): void;
}

/** `cutIn` gives how much is cut off, or nothing when turning doesn't help or its face is whole. */
export function createTurnNote(editing: Editing, cutIn: (choices: CollageChoices) => number | undefined, keepFocus: (change: () => void) => void, announce: (text: string) => void): TurnNote {
  const element = (id: string) => document.querySelector<HTMLElement>(`#${id}`)!;
  const [note, text] = [element("turn-note"), element("turn-note-text")];
  let seen: CollageChoices | undefined;
  const hide = () => keepFocus(() => (note.hidden = true));
  element("turn-for-photo").addEventListener("click", () => {
    hide();
    element("turn-size").click(); // The same step as in the Size section.
    announce("The collage is turned");
  });
  element("dismiss-turn-note").addEventListener("click", hide);
  return {
    ask() {
      const cut = cutIn(editing.choices);
      seen = editing.choices;
      if (cut === undefined) return;
      setText(text, `About ${Math.min(90, Math.round(cut * 10) * 10)}% of that photo is cut off.`);
      keepFocus(() => (note.hidden = false));
      announce(text.textContent!);
    },
    follow() {
      if (note.hidden || seen === editing.choices) return;
      seen = editing.choices;
      if (cutIn(editing.choices) === undefined) hide();
    },
  };
}
