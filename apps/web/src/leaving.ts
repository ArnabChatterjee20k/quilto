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

/** Waits until the collage is kept, and asks when something of it can't be. Then the given function leaves it. */
export function createLeaving(collage: LeftCollage, announce: (text: string) => void): (leave: () => void) => Promise<void> {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const dialog = element<HTMLElementTagNameMap["ui-dialog"]>("leave-dialog");
  const anyway = element("leave-anyway");
  /** Goes up with each press and each Cancel, so only the last one counts. */
  let attempt = 0;
  let leaveNow = () => {};

  function show(title: string, text: string, isQuestion: boolean): void {
    element("leave-title").textContent = title;
    element("leave-text").textContent = text;
    element("stay").textContent = isQuestion ? "Stay" : "Cancel";
    anyway.hidden = !isQuestion;
    if (dialog.open) announce(`${title} ${text}`); // Opening it reads it out.
    dialog.open = true;
  }

  const stay = () => void attempt++;
  dialog.addEventListener("openchange", ({ detail }) => !detail.value && stay());
  element("stay").addEventListener("click", () => {
    stay();
    dialog.open = false;
  });
  anyway.addEventListener("click", () => leaveNow());

  return async (leave) => {
    const mine = ++attempt;
    leaveNow = leave;
    const timer = setTimeout(() => {
      if (mine === attempt) show("Keeping your photos…", "Quilto goes on as soon as this collage is kept on this device.", false);
    }, SAY_WAITING_AFTER_MS);
    await collage.whenKept();
    clearTimeout(timer);
    if (mine !== attempt) return;
    const lost = collage.whatIsLost();
    if (lost) show("Leave this collage?", lost, true);
    else leave();
  };
}
