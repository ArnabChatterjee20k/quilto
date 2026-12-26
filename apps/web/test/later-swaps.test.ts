import { beforeEach, expect, it, vi } from "vitest";
import { startingChoices } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { createEditing } from "../src/editing.ts";
import { createLaterSwaps, PRESET } from "../src/later-swaps.ts";

const window = new EventTarget();
beforeEach(() => {
  vi.stubGlobal("addEventListener", window.addEventListener.bind(window));
});

/** Each search ends when `found` is called. */
function start() {
  const editing = createEditing({ ...startingChoices, photoIds: ["0", "1", "2"] }, () => {});
  const state = { isBusy: false, found: (_: boolean) => {} };
  const [swapped, interrupted] = [vi.fn(), vi.fn()];
  const later = createLaterSwaps(editing, (choices) => new Promise<CollageChoices>((resolve) => {
    state.found = (isBetter) => resolve(isBetter ? { ...choices, photoIds: ["2", "1", "0"] } : choices);
  }), () => state.isBusy, swapped, interrupted);
  const choosePreset = (gap: number) => {
    editing.change(PRESET, { gap, presetId: "gallery" });
    later.start();
  };
  return { editing, state, swapped, interrupted, later, choosePreset };
}
const rest = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

it("swaps in the step of the preset", async () => {
  const { editing, state, swapped, interrupted, later, choosePreset } = start();
  const before = editing.choices;
  choosePreset(9);
  expect([editing.choices.gap, editing.choices.photoIds, later.isRunning]).toEqual([9, ["0", "1", "2"], true]);
  await rest();
  state.found(true);
  await rest();
  expect(editing.choices).toMatchObject({ gap: 9, photoIds: ["2", "1", "0"], presetId: "gallery" });
  expect([swapped.mock.calls.length, interrupted.mock.calls.length, later.isRunning]).toEqual([1, 0, false]);
  editing.undo();
  expect(editing.choices).toBe(before);
  editing.redo();
  expect(editing.choices.photoIds).toEqual(["2", "1", "0"]);
});

it("waits until the preset is on screen", async () => {
  const { editing, state, choosePreset } = start();
  state.isBusy = true;
  choosePreset(9);
  await rest(40);
  state.found(true); // Nobody has looked yet.
  state.isBusy = false;
  await rest(40);
  expect(editing.choices.photoIds).toEqual(["0", "1", "2"]);
  state.found(true);
  await rest();
  expect(editing.choices.photoIds).toEqual(["2", "1", "0"]);
});

it("moves nothing after a press, a drag, another change or Undo", async () => {
  const things: ((editing: ReturnType<typeof start>["editing"], state: ReturnType<typeof start>["state"]) => void)[] = [
    () => window.dispatchEvent(new Event("pointerdown")),
    () => window.dispatchEvent(new Event("keydown")),
    (_, state) => (state.isBusy = true),
    (editing) => editing.change("Change gap", { gap: 30 }),
    (editing) => editing.undo(),
  ];
  for (const happen of things) {
    const { editing, state, swapped, interrupted, choosePreset } = start();
    choosePreset(9);
    await rest();
    happen(editing, state);
    state.found(true);
    await rest();
    expect(editing.choices.photoIds).toEqual(["0", "1", "2"]);
    expect([swapped.mock.calls.length, interrupted.mock.calls.length]).toEqual([0, 1]);
  }
});

it("goes by the last preset only", async () => {
  const { editing, state, swapped, interrupted, choosePreset } = start();
  choosePreset(9);
  await rest();
  const { found } = state;
  window.dispatchEvent(new Event("pointerdown"));
  choosePreset(12);
  found(true);
  await rest();
  expect([swapped.mock.calls.length, interrupted.mock.calls.length]).toEqual([0, 0]);
  state.found(false); // Everybody is shown already.
  await rest();
  expect([swapped.mock.calls.length, interrupted.mock.calls.length]).toEqual([0, 0]);
  expect(editing.choices).toMatchObject({ gap: 12, photoIds: ["0", "1", "2"] });
});

it("makes a step of its own when choosing the preset again made none", async () => {
  const { editing, state, later } = start();
  editing.change("Change gap", { gap: 30 });
  later.start();
  await rest();
  state.found(true);
  await rest();
  expect(editing.history.undoSteps.map(({ label }) => label)).toEqual(["Change gap", PRESET]);
});
