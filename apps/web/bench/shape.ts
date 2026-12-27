import { collagePresets, lookOf } from "@quilto/engine";
import { shapeOrderInSteps, startingChoices } from "../src/collage-choices.ts";

/** Each once, because the same one is remembered. */
const WORDS = ["2026", "50", "LOVE", "A&B", "7", "MIA", "1999", "HOME", "W", "365", "25", "MAX", "2027", "BEST", "18", "ZOE", "A", "88", "2030", "MOM", "40", "PARIS", "K", "1984"];

/** Processor time of the thread that does it, as on the main thread of a page and without what Node compiles and clears up beside it, to lay so many photos, most of them with people, in each of these words: all of it, and its longest part without a stop. The first one runs before the engine has got quick at it. */
export function timeWords(count: number): { readonly allMs: number; readonly longestPartMs: number }[] {
  const face = (x: number, y: number, width: number, height: number) => ({ x: x - width / 2, y, width, height });
  const people = [[face(0.5, 0.2, 0.42, 0.36)], [face(0.5, 0.11, 0.2, 0.17)], [], [0.25, 0.5, 0.75].map((x) => face(x, 0.34, 0.14, 0.2))];
  const photos = Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: i % 4 < 2 ? 900 : 1200, height: i % 4 < 2 ? 1200 : 900, crop: { zoom: 1, faces: people[i % 4]! } }));
  const before = { ...startingChoices, photoIds: photos.map(({ id }) => id) };
  const look = lookOf(collagePresets.find(({ id }) => id === "big-number")!, { ids: [], colors: [] });
  return WORDS.map((words) => {
    const steps = shapeOrderInSteps({ ...before, ...look, layout: { ...look.layout, kind: "shape", form: "letters", words } }, before, () => photos);
    const parts: number[] = [];
    while (true) {
      const started = process.threadCpuUsage();
      const step = steps.next();
      const { user, system } = process.threadCpuUsage(started);
      parts.push((user + system) / 1000);
      if (!step.done) continue;
      if (!("order" in step.value.layout)) throw new Error(`Nobody was moved in ${words}, so that part wasn't measured`);
      return { allMs: parts.reduce((sum, part) => sum + part, 0), longestPartMs: Math.max(...parts) };
    }
  });
}
