import "@ui-sdk/web/dialog";

/** What takes less time is not worth saying. */
const SAY_WAITING_AFTER_MS = 1000;

/** The collage that is about to be left. */
export interface LeftCollage {
  /** Ends when everything is kept that can be. */
  whenKept(): Promise<void>;
  /** What would be gone after leaving now, or nothing. */
  whatIsLost(): string;
}

export interface Leaving {
  /** Waits until the collage is kept, and asks when something of it can't be. Then the given function leaves it. */
  leave(leave: () => void): Promise<void>;
  /** Call it when something else can be lost than before, so an open question stays true. */
  noteChange(): void;
}

export function createLeaving(collage: LeftCollage, announce: (text: string) => void): Leaving {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const dialog = element<HTMLElementTagNameMap["ui-dialog"]>("leave-dialog");
  const anyway = element("leave-anyway");
  /** Goes up with each press and each Cancel, so only the last one counts. */
  let attempt = 0;
  let leaveNow = () => {};
  /** What the open question says would be gone. */
  let asked: string | undefined;

  function show(title: string, text: string, isQuestion: boolean): void {
    asked = undefined;
    element("leave-title").textContent = title;
    element("leave-text").textContent = text;
    element("stay").textContent = isQuestion ? "Stay" : "Cancel";
    anyway.hidden = !isQuestion;
    if (dialog.open) announce(`${title} ${text}`); // Opening it reads it out.
    dialog.open = true;
  }

  /** With nothing when it is kept after all. */
  function ask(lost: string): void {
    anyway.textContent = lost ? "Leave anyway" : "Leave";
    show("Leave this collage?", lost || "It is kept on this device now.", true);
    asked = lost;
  }

  const stay = () => {
    attempt++;
    asked = undefined;
  };
  dialog.addEventListener("openchange", ({ detail }) => !detail.value && stay());
  element("stay").addEventListener("click", () => {
    stay();
    dialog.open = false;
  });
  anyway.addEventListener("click", () => {
    asked = undefined;
    leaveNow();
  });

  async function leaveWhenKept(leave: () => void): Promise<void> {
    const mine = ++attempt;
    leaveNow = leave;
    const timer = setTimeout(() => {
      if (mine === attempt) show("Keeping your photos…", "Quilto goes on as soon as this collage is kept on this device.", false);
    }, SAY_WAITING_AFTER_MS);
    await collage.whenKept();
    clearTimeout(timer);
    if (mine !== attempt) return;
    const lost = collage.whatIsLost();
    if (lost) ask(lost);
    else leave();
  }

  return {
    leave: leaveWhenKept,
    async noteChange() {
      if (asked === undefined) return;
      const mine = attempt;
      await collage.whenKept();
      if (mine !== attempt || asked === undefined) return;
      // It doesn't leave by itself: the person may just be about to stay.
      const lost = collage.whatIsLost();
      if (lost !== asked) ask(lost);
    },
  };
}
