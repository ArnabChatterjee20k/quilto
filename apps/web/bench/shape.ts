import { collagePresets, lookOf } from "@quilto/engine";
import { startingChoices, withShapeOrder } from "../src/collage-choices.ts";

/** Each once, because the same one is remembered. */
const WORDS = ["2026", "50", "LOVE", "A&B", "7", "MIA", "1999", "HOME", "W", "365", "25", "MAX", "2027", "BEST", "18", "ZOE", "A", "88", "2030", "MOM", "40", "PARIS", "K", "1984"];

/** How long it takes to lay so many photos, most of them with people, in each of these words, in processor time and in one go. The first one runs before the browser has got quick at it. */
export function timeWords(count: number): number[] {
  const face = (x: number, y: number, width: number, height: number) => ({ x: x - width / 2, y, width, height });
  const people = [[face(0.5, 0.2, 0.42, 0.36)], [face(0.5, 0.11, 0.2, 0.17)], [], [0.25, 0.5, 0.75].map((x) => face(x, 0.34, 0.14, 0.2))];
  const photos = Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: i % 4 < 2 ? 900 : 1200, height: i % 4 < 2 ? 1200 : 900, crop: { zoom: 1, faces: people[i % 4]! } }));
  const before = { ...startingChoices, photoIds: photos.map(({ id }) => id) };
  const look = lookOf(collagePresets.find(({ id }) => id === "big-number")!, { ids: [], colors: [] });
  return WORDS.map((words) => {
    const started = process.cpuUsage();
    withShapeOrder({ ...before, ...look, layout: { ...look.layout, kind: "shape", form: "letters", words } }, before, () => photos);
    const { user, system } = process.cpuUsage(started);
    return (user + system) / 1000;
  });
}
