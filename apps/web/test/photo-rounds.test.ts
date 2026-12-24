import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPhotoRounds } from "../src/photo-rounds.ts";

/** Stand in for the note's elements, new for each test, because the buttons keep their listeners. */
const newElements = () => ({ "photo-round": note(), "next-in-round": note(), "solve-round": note(), "dismiss-round": note() });
let elements = newElements();
function note() {
  return Object.assign(new EventTarget(), { hidden: true, textContent: "", ariaLabel: "" });
}
beforeEach(() => {
  elements = newElements();
  vi.stubGlobal("document", { querySelector: (selector: string) => elements[selector.slice(1) as keyof typeof elements] });
});
afterEach(() => vi.unstubAllGlobals());

const press = (id: keyof typeof elements) => elements[id].dispatchEvent(new Event("click"));
const shownNote = () => (elements["photo-round"].hidden ? undefined : elements["next-in-round"].textContent);

function start() {
  const picked: string[] = [];
  const found = { people: ["a", "b"], small: ["b", "c", "d"] };
  const rounds = createPhotoRounds((id) => picked.push(id), (change) => change());
  const people = rounds.add({ label: "People", next: "Next photo", find: () => found.people });
  const small = rounds.add({ label: "Small", next: "Next small photo", find: () => found.small });
  return { picked, found, rounds, people, small };
}

it("goes around, and leaves out what is solved", () => {
  const { picked, found, rounds, small } = start();
  small.start();
  expect(shownNote()).toBe("Next small photo, 2 of 3");
  for (let i = 0; i < 3; i++) press("next-in-round");
  expect(picked).toEqual(["b", "c", "d", "b"]);
  found.small = ["b", "d"];
  rounds.follow();
  expect(shownNote()).toBe("Next small photo, 2 of 2");
  press("next-in-round");
  found.small = ["d"];
  rounds.follow();
  expect(shownNote()).toBeUndefined(); // It is picked already.
  found.small = [];
  rounds.follow();
  found.small = ["b", "c"];
  rounds.follow();
  expect(shownNote()).toBeUndefined(); // All were solved, so it is over.
});

it("comes back when only the shown photo was left and others have the problem again", () => {
  const { picked, found, rounds, small } = start();
  small.start();
  found.small = ["b"];
  rounds.follow();
  expect(shownNote()).toBeUndefined();
  found.small = ["a", "b", "c", "d"];
  rounds.follow();
  expect(shownNote()).toBe("Next small photo, 3 of 4");
  press("next-in-round");
  expect(picked).toEqual(["b", "c"]);
});

it("shows one note at a time: the one that was added first, whichever started first", () => {
  const { picked, people, small } = start();
  small.start();
  people.start();
  expect([shownNote(), elements["photo-round"].ariaLabel]).toEqual(["Next photo, 2 of 2", "People"]);
  press("next-in-round");
  expect(picked).toEqual(["b", "a", "b"]);
  press("dismiss-round");
  expect([shownNote(), elements["photo-round"].ariaLabel]).toEqual(["Next small photo, 2 of 3", "Small"]);
  press("dismiss-round");
  expect(shownNote()).toBeUndefined();
});

it("the other note comes back when the first one's photos are solved", () => {
  const { found, rounds, people, small } = start();
  people.start();
  small.start();
  expect(shownNote()).toBe("Next photo, 2 of 2");
  found.people = [];
  rounds.follow();
  expect(shownNote()).toBe("Next small photo, 2 of 3");
});

it("a single photo is picked without a note", () => {
  const { picked, found, small } = start();
  found.small = ["c"];
  small.start();
  expect([picked, shownNote()]).toEqual([["c"], undefined]);
});

it("offers one step for all of them, also for the only photo that is left", () => {
  const picked: string[] = [];
  let [found, isPossible, runs] = [["a", "b"], true, 0];
  const rounds = createPhotoRounds((id) => picked.push(id), (change) => change());
  const solve = { text: "Solve all", get isPossible() { return isPossible; }, run: () => void runs++ };
  const round = rounds.add({ label: "People", next: "Next photo", find: () => found, solve });
  const solveShown = () => !elements["photo-round"].hidden && !elements["solve-round"].hidden;
  expect(solveShown()).toBe(false);
  round.start();
  expect([shownNote(), solveShown(), elements["solve-round"].textContent]).toEqual(["Next photo, 2 of 2", true, "Solve all"]);
  found = ["a"];
  rounds.follow();
  expect([elements["next-in-round"].hidden, solveShown()]).toEqual([true, true]);
  isPossible = false;
  rounds.follow();
  expect(solveShown()).toBe(false);
  isPossible = true;
  found = ["a", "b"];
  round.start();
  press("solve-round");
  expect([runs, shownNote()]).toEqual([1, undefined]);
});
