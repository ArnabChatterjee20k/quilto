import { beginGesture, endGesture, recordEdit, redo, startHistory, undo } from "@quilto/engine";
import type { EditHistory } from "@quilto/engine";
import type { CollageChoices } from "./collage-choices.ts";

/** The person's choices, and every change to them with undo and redo. */
export interface Editing {
  readonly choices: CollageChoices;
  readonly history: EditHistory<CollageChoices>;
  /** One undo step named `label`, or part of the open drag when that has the same label. */
  change(label: string, changed: Partial<CollageChoices>): void;
  /** Changes with this label are one undo step until `endDrag`. */
  startDrag(label: string): void;
  endDrag(): void;
  /** Goes back to where the drag began. Changes are ignored until `endDrag`. Returns false when there is no drag. */
  cancelDrag(): boolean;
  undo(): void;
  redo(): void;
  /** Takes back the last step as if it never happened. */
  forgetLastStep(): void;
}

/** `onChange` runs after every change to the choices or the undo steps, and when a change is ignored. */
export function createEditing(start: CollageChoices, onChange: (before: CollageChoices) => void): Editing {
  let history = startHistory(start);
  let isCancelled = false;

  function moveTo(next: EditHistory<CollageChoices>): void {
    const before = history.current;
    if (next === history) return;
    history = next;
    onChange(before);
  }

  return {
    get choices() {
      return history.current;
    },
    get history() {
      return history;
    },
    change(label, changed) {
      if (isCancelled) onChange(history.current); // So the control goes back to the value in use.
      else moveTo(recordEdit(history, { ...history.current, ...changed }, label));
    },
    startDrag(label) {
      isCancelled = false;
      moveTo(beginGesture(history, label));
    },
    endDrag() {
      isCancelled = false;
      moveTo(endGesture(history));
    },
    cancelDrag() {
      const { gesture } = history;
      if (!gesture) return false;
      isCancelled = true;
      moveTo(endGesture(recordEdit(history, gesture.state, gesture.label)));
      return true;
    },
    undo: () => moveTo(undo(history)),
    redo: () => moveTo(redo(history)),
    forgetLastStep: () => moveTo({ ...undo(history), redoSteps: [] }),
  };
}

/** Every photo that undo or redo can still bring back, and the current ones. */
export function reachablePhotoIds({ current, undoSteps, redoSteps, gesture }: EditHistory<CollageChoices>): Set<string> {
  // Most steps leave the photos alone and share one list.
  const lists = new Set([current, ...[...undoSteps, ...redoSteps, ...(gesture ? [gesture] : [])].map((step) => step.state)].map(({ photoIds }) => photoIds));
  return new Set([...lists].flat());
}

/** Whether redo would do something now. Its steps wait while a drag has changed something. */
export function canRedo({ redoSteps, gesture, current }: EditHistory<CollageChoices>): boolean {
  return redoSteps.length > 0 && (!gesture || gesture.state === current);
}

export function canUndo({ undoSteps, gesture, current }: EditHistory<CollageChoices>): boolean {
  return undoSteps.length > 0 || (gesture !== null && gesture.state !== current);
}
