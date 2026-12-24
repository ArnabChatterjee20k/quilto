import { describe, expect, it } from "vitest";
import { beginGesture, endGesture, maxUndoSteps, recordEdit, redo, startHistory, undo } from "../src/index.ts";
import type { Collage, EditHistory, Photo } from "../src/index.ts";

interface Edited {
  readonly collage: Collage;
  readonly photos: readonly Photo[];
  readonly crops?: Readonly<Record<string, { readonly x: number; readonly y: number }>>;
}

const start: Edited = deepFreeze({
  collage: {
    canvas: { width: 1600, height: 900 }, layout: { kind: "grid", columns: "auto" },
    margin: 8, gap: 4, cornerRadius: 0, background: [1, 1, 1, 1],
  },
  photos: Array.from({ length: 5 }, (_, i) => ({ id: `photo-${i}`, width: 400, height: 300 })),
});

/** Also makes a later change to the value throw. What is frozen already counts as done. */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) Object.values(Object.freeze(value)).forEach(deepFreeze);
  return value;
}

const withGap = (state: Edited, gap: number): Edited => deepFreeze({ ...state, collage: { ...state.collage, gap } });
const setGap = (history: EditHistory<Edited>, gap: number) => recordEdit(history, withGap(history.current, gap), "Change gap");
const labels = (history: EditHistory<unknown>) => history.undoSteps.map((step) => step.label);

describe("edit history", () => {
  it("undoes and redoes edits with their labels, and stops at both ends", () => {
    const first = startHistory(start);
    const edited = setGap(setGap(first, 10), 20);
    const undone = undo(edited);
    expect(undone.current.collage.gap).toBe(10);
    expect(undone.redoSteps.at(-1)?.label).toBe("Change gap");
    expect(undo(undone).current).toBe(start);
    expect(undo(undo(undone)).current).toBe(start);
    expect(redo(undone)).toEqual(edited);
    expect(redo(edited)).toBe(edited);
    expect(undo(first)).toBe(first);
  });

  it("brings removed photos back in place", () => {
    const history = startHistory(start);
    const photos = start.photos.filter((photo) => photo.id !== "photo-1" && photo.id !== "photo-3");
    const removed = recordEdit(history, { ...start, photos }, "Remove 2 photos");
    const later = setGap(removed, 30);
    expect(undo(undo(later)).current.photos).toBe(start.photos);
    expect(redo(undo(undo(later))).current.photos).toBe(photos);
  });

  it("adds no step for a change with equal content, and keeps redo", () => {
    const history = undo(setGap(startHistory(start), 10));
    expect(recordEdit(history, structuredClone(start), "Change gap")).toBe(history);
    expect(history.redoSteps).toHaveLength(1);
  });

  it("notices every kind of content change", () => {
    const history = startHistory<unknown>(start);
    const file = new File(["a"], "a.jpg");
    const changes: unknown[] = [
      { ...start, photos: start.photos.toReversed() },
      { ...start, photos: start.photos.slice(1) },
      { ...start, crops: undefined },
      { ...start, crops: { "photo-1": { x: 0.5, y: 0 } } },
      { ...start, collage: { ...start.collage, background: [1, 1, 1, 0.5] } },
      null,
    ];
    for (const state of changes) expect(recordEdit(history, state, "Edit").undoSteps).toHaveLength(1);
    // Values without comparable content count as changed unless they are the same object.
    for (const [before, after] of [[file, new File(["b"], "b.jpg")], [new Map([[1, 1]]), new Map([[1, 2]])], [[], {}], [{ a: undefined }, { b: undefined }]])
      expect(recordEdit(startHistory<unknown>({ value: before }), { value: after }, "Edit").undoSteps).toHaveLength(1);
    for (const [before, after] of [[file, file], [NaN, NaN], [0, -0]])
      expect(recordEdit(startHistory<unknown>({ value: before }), { value: after }, "Edit").undoSteps).toHaveLength(0);
  });

  it("drops redo steps after a new edit", () => {
    const history = setGap(undo(undo(setGap(setGap(startHistory(start), 10), 20))), 99);
    expect(history.redoSteps).toEqual([]);
    expect(undo(history).current).toBe(start);
  });

  it("keeps only the newest steps", () => {
    let history = startHistory(start);
    for (let gap = 100; gap < 100 + maxUndoSteps + 50; gap++) history = setGap(history, gap);
    expect(history.undoSteps).toHaveLength(maxUndoSteps);
    for (let i = 0; i < maxUndoSteps + 50; i++) history = undo(history);
    expect(history.current.collage.gap).toBe(149);
    expect(history.redoSteps).toHaveLength(maxUndoSteps);
  });

  describe("gestures", () => {
    const drag = (history: EditHistory<Edited>, gaps: readonly number[]) => gaps.reduce(setGap, beginGesture(history, "Change gap"));

    it("turns a drag into one step", () => {
      const history = endGesture(drag(startHistory(start), [5, 6, 7, 8]));
      expect(labels(history)).toEqual(["Change gap"]);
      expect(history.current.collage.gap).toBe(8);
      expect(undo(history).current).toBe(start);
      expect(endGesture(history)).toBe(history);
    });

    it("adds no step and keeps redo when a drag returns to where it began", () => {
      const history = endGesture(drag(undo(setGap(startHistory(start), 50)), [5, 6, 4]));
      expect(history.undoSteps).toEqual([]);
      expect(redo(history).current.collage.gap).toBe(50);
    });

    it("keeps an interrupted drag as its own step when the next one begins", () => {
      const next = endGesture([1, 2].reduce(
        (history, margin) => recordEdit(history, { ...history.current, collage: { ...history.current.collage, margin } }, "Change margin"),
        beginGesture(drag(startHistory(start), [5, 6]), "Change margin"),
      ));
      expect(labels(next)).toEqual(["Change gap", "Change margin"]);
      expect(undo(next).current.collage).toMatchObject({ gap: 6, margin: 8 });
    });

    it("undoes the drag so far and makes the rest of it one new step", () => {
      const undone = undo(drag(startHistory(start), [5, 6]));
      expect(undone.current).toBe(start);
      expect(redo(endGesture(undone)).current.collage.gap).toBe(6);
      const rest = endGesture([7, 8].reduce(setGap, undone));
      expect(labels(rest)).toEqual(["Change gap"]);
      expect(rest.redoSteps).toEqual([]);
      expect(undo(rest).current).toBe(start);
    });

    it("ignores redo once the drag has changed something", () => {
      const dragging = drag(startHistory(start), [5, 6]);
      expect(redo(dragging)).toBe(dragging);
      const history = endGesture(setGap(redo(dragging), 7));
      expect(labels(history)).toEqual(["Change gap"]);
      expect(undo(history).current).toBe(start);

      const returned = endGesture(setGap(redo(drag(undo(setGap(startHistory(start), 50)), [5, 6])), 4));
      expect(redo(returned).current.collage.gap).toBe(50);
    });

    it("redoes during a drag that has not changed anything", () => {
      const history = redo(beginGesture(undo(setGap(startHistory(start), 50)), "Change gap"));
      expect(history.current.collage.gap).toBe(50);
      expect(labels(endGesture([51, 52].reduce(setGap, history)))).toEqual(["Change gap", "Change gap"]);
    });

    it("splits around another edit without adding a step per movement", () => {
      const dragging = drag(startHistory(start), [5, 6]);
      const added = recordEdit(dragging, { ...dragging.current, photos: start.photos.slice(1) }, "Remove photo");
      expect(labels(endGesture([7, 8, 9].reduce(setGap, added)))).toEqual(["Change gap", "Remove photo", "Change gap"]);
    });
  });

  it("matches a simple timeline for random operations", () => {
    let forgotten = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const random = seededRandom(seed);
      const pick = (count: number) => Math.floor(random() * count);
      // Every settled value in order, where we are in it, and what is on screen.
      let timeline: { value: number; label: string }[] = [{ value: 0, label: "" }];
      let position = 0;
      let shown = 0;
      let open: string | null = null;
      const settle = (label: string) => {
        if (shown === timeline[position]!.value) return;
        timeline = [...timeline.slice(0, position + 1), { value: shown, label }];
        position++;
        if (timeline.length > maxUndoSteps + 1) { timeline.shift(); position--; forgotten++; }
      };
      const stateOf = (value: number) => deepFreeze({ settings: { gap: value }, photos: [value] });

      let history = startHistory(stateOf(0));
      const operations: string[] = [];
      // Every fortieth run is edit-heavy and long enough to pass the step limit.
      const long = seed % 40 === 0;
      for (let i = 0; i < (long ? 600 : 60); i++) {
        const operation = long && random() < 0.7 ? 0 : pick(5);
        const label = ["gap", "margin"][pick(2)]!;
        deepFreeze(history);
        if (operation === 0) {
          const value = pick(4);
          operations.push(`edit ${label} ${value}`);
          if (value !== shown) {
            if (open !== null && open !== label) settle(open);
            shown = value;
            if (open !== label) settle(label);
          }
          history = recordEdit(history, stateOf(value), label);
        } else if (operation === 1) {
          operations.push(`begin ${label}`);
          if (open !== null) settle(open);
          open = label;
          history = beginGesture(history, label);
        } else if (operation === 2) {
          operations.push("end");
          if (open !== null) settle(open);
          open = null;
          history = endGesture(history);
        } else {
          operations.push(operation === 3 ? "undo" : "redo");
          if (operation === 3) {
            if (open !== null) settle(open);
            position = Math.max(position - 1, 0);
            shown = timeline[position]!.value;
          } else if (shown === timeline[position]!.value) {
            // Redo leaves a drag that has changed something alone.
            position = Math.min(position + 1, timeline.length - 1);
            shown = timeline[position]!.value;
          }
          history = operation === 3 ? undo(history) : redo(history);
        }
        const trace = `seed ${seed}: ${operations.slice(-12).join(", ")}`;
        expect(history.current, trace).toEqual(stateOf(shown));
        expect(history.gesture, trace).toEqual(open === null ? null : { label: open, state: stateOf(timeline[position]!.value) });
        expect(labels(history), trace).toEqual(timeline.slice(1, position + 1).map((step) => step.label));
        expect(history.undoSteps.map((step) => step.state.photos[0]), trace).toEqual(timeline.slice(0, position).map((step) => step.value));
        expect(history.redoSteps.toReversed(), trace).toEqual(
          timeline.slice(position + 1).map((step) => ({ label: step.label, state: stateOf(step.value) })),
        );
      }
    }
    expect(forgotten).toBeGreaterThan(0);
  });
});

/** Mulberry32: small, repeatable random numbers from 0 to 1. */
function seededRandom(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}
