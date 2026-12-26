import { collagePresets, lookOf } from "@quilto/engine";
import { startingChoices, withShapeOrder } from "../src/collage-choices.ts";

/** How long it takes to lay so many photos, most of them with people, in a number that wasn't asked for before. */
export function timeNumber(words: string, count: number): number[] {
  const face = (x: number, y: number, width: number, height: number) => ({ x: x - width / 2, y, width, height });
  const people = [[face(0.5, 0.2, 0.42, 0.36)], [face(0.5, 0.11, 0.2, 0.17)], [], [0.25, 0.5, 0.75].map((x) => face(x, 0.34, 0.14, 0.2))];
  const photos = Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: i % 4 < 2 ? 900 : 1200, height: i % 4 < 2 ? 1200 : 900, crop: { zoom: 1, faces: people[i % 4]! } }));
  const before = { ...startingChoices, photoIds: photos.map(({ id }) => id) };
  const look = lookOf(collagePresets.find(({ id }) => id === "big-number")!, { ids: [], colors: [] });
  return Array.from({ length: 24 }, (_, i) => {
    const started = performance.now();
    withShapeOrder({ ...before, ...look, gap: 4 + i / 10, layout: { kind: "shape", form: "letters", words } }, before, () => photos);
    return performance.now() - started;
  });
}
