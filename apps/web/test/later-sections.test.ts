import { afterEach, beforeEach, expect, test, vi } from "vitest";

interface Example {
  isOpen: boolean;
  follow(count: number): void;
  open(): void;
}
let made: string[];
beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("addEventListener", () => {});
  vi.stubGlobal("removeEventListener", () => {});
  vi.doMock("../src/sections.ts", () => ({ canMakeVideo: () => "yes" }));
  made = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const example = (name: string): Example => ({ isOpen: true, follow: (count) => made.push(`${name} follows ${count}`), open: () => made.push(`${name} opens`) });
const meanwhile: Example = { isOpen: false, follow() {}, open() {} };

test("a stand-in answers until the start is over, then the last of each repeated call is made again and all others go through", async () => {
  const { later, loadSections, sectionsReady } = await import("../src/later-sections.ts");
  const section = later(() => example("it"), meanwhile, ["follow"]);
  const { follow } = section; // Somebody kept it.
  let start = () => {};
  const tell = vi.fn();
  loadSections(new Promise<void>((resolve) => (start = resolve)), tell);
  section.follow(1);
  section.follow(2);
  section.open(); // Not repeated: it would come over something else later.
  await vi.waitFor(() => new Promise((resolve) => setTimeout(resolve, 30)));
  expect([section.isOpen, ...made]).toEqual([false]);
  start();
  await sectionsReady;
  expect(section.isOpen).toBe(true);
  expect(made).toEqual(["it follows 2"]);
  follow(3);
  section.open();
  expect(made).toEqual(["it follows 2", "it follows 3", "it opens"]);
  expect(tell.mock.calls).toEqual([["ready"]]);
});

test("one that can’t be made says so and doesn’t take the others with it", async () => {
  const { later, loadSections } = await import("../src/later-sections.ts");
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const broken = later<Example>(() => {
    throw new Error("No room");
  }, meanwhile);
  const other = later(() => example("other"), meanwhile);
  const tell = vi.fn();
  loadSections(Promise.reject(new Error("The storage didn’t open")), tell);
  await vi.waitFor(() => expect(tell).toHaveBeenCalled());
  expect(tell.mock.calls).toEqual([["failed"]]);
  expect(error).toHaveBeenCalledOnce();
  expect([broken.isOpen, other.isOpen]).toEqual([false, true]);
});

test("of a call that says something new each time, none is forgotten", async () => {
  const { later, loadSections, sectionsReady } = await import("../src/later-sections.ts");
  const section = later(() => example("it"), meanwhile, ["open"], ["follow"]);
  for (const count of [1, 2]) {
    section.open();
    section.follow(count);
  }
  loadSections(Promise.resolve(), () => {});
  await sectionsReady;
  expect(made).toEqual(["it follows 1", "it opens", "it follows 2"]);
});
