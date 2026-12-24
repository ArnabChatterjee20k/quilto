/** One undoable change. `state` is what undoing (or, in `redoSteps`, redoing) it brings back. */
export interface EditStep<State> {
  /** What the change did, for the UI: "Change gap". */
  readonly label: string;
  readonly state: State;
}

/**
 * The current state and the steps around it. State is plain immutable data. It holds photo ids, not files:
 * the app keeps each removed photo's File, under an id it never reuses, so undo can bring the photo back.
 */
export interface EditHistory<State> {
  readonly current: State;
  /** Oldest first: the last step is the next one to undo. */
  readonly undoSteps: readonly EditStep<State>[];
  /** The last step is the next one to redo. */
  readonly redoSteps: readonly EditStep<State>[];
  /** The open gesture, whose changes since `state` are not a step yet. */
  readonly gesture: EditStep<State> | null;
}

/** Older steps are forgotten. */
export const maxUndoSteps = 200;

export function startHistory<State>(state: State): EditHistory<State> {
  return { current: state, undoSteps: [], redoSteps: [], gesture: null };
}

/**
 * Makes `state` current. This adds a step, unless nothing changed or it belongs to the open gesture (same label).
 * An edit with another label splits the gesture: what it did so far, the edit, and the rest are separate steps.
 */
export function recordEdit<State>(history: EditHistory<State>, state: State, label: string): EditHistory<State> {
  if (isSame(history.current, state)) return history;
  if (history.gesture?.label === label) return { ...history, current: state };
  const settled = settleGesture(history);
  return moveTo(settled, state, addStep(settled.undoSteps, { label, state: settled.current }), []);
}

/** Starts a slider drag or similar. A gesture that was never ended is ended first and keeps its changes. */
export function beginGesture<State>(history: EditHistory<State>, label: string): EditHistory<State> {
  const settled = settleGesture(history);
  return { ...settled, gesture: { label, state: settled.current } };
}

/** Turns the gesture's changes into one step. Call it for interrupted gestures too; extra calls do nothing. */
export function endGesture<State>(history: EditHistory<State>): EditHistory<State> {
  return history.gesture ? { ...settleGesture(history), gesture: null } : history;
}

/** During a gesture, undoes what it did so far. The gesture stays open, so the rest of it becomes one new step. */
export function undo<State>(history: EditHistory<State>): EditHistory<State> {
  const settled = settleGesture(history);
  const step = settled.undoSteps.at(-1);
  if (!step) return settled;
  const redoSteps = [...settled.redoSteps, { label: step.label, state: settled.current }];
  return moveTo(settled, step.state, settled.undoSteps.slice(0, -1), redoSteps);
}

/** Does nothing during a gesture that has changed something, even if there are redo steps. */
export function redo<State>(history: EditHistory<State>): EditHistory<State> {
  const { current, gesture, redoSteps } = history;
  const step = redoSteps.at(-1);
  if (!step || (gesture && !isSame(gesture.state, current))) return history;
  return moveTo(history, step.state, addStep(history.undoSteps, { label: step.label, state: current }), redoSteps.slice(0, -1));
}

/** Turns what the open gesture did so far into a step and leaves the gesture open from here. */
function settleGesture<State>(history: EditHistory<State>): EditHistory<State> {
  const { gesture, current } = history;
  if (!gesture || isSame(gesture.state, current)) return history;
  return moveTo(history, current, addStep(history.undoSteps, gesture), []);
}

function moveTo<State>(
  history: EditHistory<State>,
  current: State,
  undoSteps: readonly EditStep<State>[],
  redoSteps: readonly EditStep<State>[],
): EditHistory<State> {
  return { current, undoSteps, redoSteps, gesture: history.gesture && { label: history.gesture.label, state: current } };
}

function addStep<State>(steps: readonly EditStep<State>[], step: EditStep<State>): readonly EditStep<State>[] {
  return [...steps, step].slice(-maxUndoSteps);
}

/** Compares plain objects and arrays by content, anything else (a File, a Map) by identity. */
export function isSame(a: unknown, b: unknown): boolean {
  if (a === b || Object.is(a, b)) return true;
  if (!isPlain(a) || !isPlain(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && isSame(a[key], b[key]));
}

function isPlain(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return Array.isArray(value) || prototype === Object.prototype || prototype === null;
}
