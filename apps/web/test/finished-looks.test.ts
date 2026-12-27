import { collagePresets, suggestPresets } from "@quilto/engine";
import type { PhotoColor, PhotoFacts } from "@quilto/engine";
import { describe, expect, it } from "vitest";
import { startingChoices } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { startingFrame } from "../src/collage-frame.ts";
import { finishedWith, finishesFor, hasFinish } from "../src/finished-looks.ts";
import type { Finish } from "../src/finished-looks.ts";
import { startingLight } from "../src/light-and-shadow.ts";

const photos = (count: number): PhotoFacts[] => Array.from({ length: count }, (_, i) => ({ width: [4, 3, 16, 1][i % 4]!, height: [3, 4, 9, 1][i % 4]! }));
const bright: PhotoColor[] = [{ color: [0.5, 0.72, 0.86, 1], share: 0.6 }, { color: [0.91, 0.85, 0.72, 1], share: 0.4 }];
const dark: PhotoColor[] = [{ color: [0.08, 0.09, 0.16, 1], share: 1 }];
const all = [3, 12, 40, 130].flatMap((count) => [bright, dark].map((colors) => suggestPresets(photos(count), colors, { count: 30 })));
const [filter, light, frame]: readonly Finish[] = [{ kind: "filter", filterId: "album", words: "" }, { kind: "light", shade: "palm", words: "" }, { kind: "frame", frame: "wood", words: "" }];

describe("finished looks", () => {
  it("are three of each six after the first six: a filter, a light and a frame", () => {
    for (const suggested of all) {
      const found = finishesFor(suggested);
      for (const { presetId } of suggested.slice(0, 6)) expect(found.has(presetId)).toBe(false);
      for (let from = 6; from + 6 <= suggested.length; from += 6) {
        const kinds = suggested.slice(from, from + 6).flatMap(({ presetId }) => found.get(presetId)?.kind ?? []);
        expect(kinds.toSorted()).toEqual(["filter", "frame", "light"]);
      }
    }
  });

  it("are of many kinds, and each one can be made", () => {
    const looks = all.flatMap((suggested) => [...finishesFor(suggested).values()]);
    expect(new Set(looks.map(({ words }) => words)).size).toBeGreaterThan(8);
    for (const finish of looks) for (const { background } of collagePresets) if (typeof background !== "string") expect(finishedWith(finish, startingChoices, { background })).toBeDefined();
  });

  it("are in the collage only with all of it", () => {
    for (const [i, finish] of ([filter, light, frame] as Finish[]).entries()) {
      expect(hasFinish(finish, startingChoices)).toBe(false);
      const chosen = { ...startingChoices, ...finishedWith(finish, startingChoices, {}) };
      expect([filter, light, frame].map((other) => hasFinish(other!, chosen))).toEqual([0, 1, 2].map((place) => place === i));
    }
    expect(hasFinish(light!, { ...startingChoices, lightAndShadow: startingLight("window") })).toBe(false);
  });

  it("replace nothing that the person chose, only what a look brought", () => {
    const with_ = (changes: Partial<CollageChoices>): CollageChoices => ({ ...startingChoices, ...changes });
    for (const finish of [filter, light, frame]) {
      expect(finishedWith(finish!, startingChoices, {})).toBeDefined();
      expect(finishedWith(finish!, with_({ keepBackground: true }), {})).toBeUndefined();
    }
    const brought = [filter, light, frame].map((finish) => finishedWith(finish!, startingChoices, {})!);
    expect(finishedWith(filter!, with_({ adjustments: brought[0]!.adjustments! }), {})).toBeUndefined();
    expect(finishedWith(filter!, with_({ adjustments: brought[0]!.adjustments!, fromLook: ["adjustments"] }), {})).toBeDefined();
    expect(finishedWith(light!, with_({ lightAndShadow: startingLight("window") }), {})).toBeUndefined();
    expect(finishedWith(light!, with_({ lightAndShadow: startingLight("window"), fromLook: ["lightAndShadow"] }), {})).toBeDefined();
    const wood = startingFrame("wood", startingChoices.background);
    expect(finishedWith(frame!, with_({ collageFrame: wood }), {})).toBeUndefined(); // Also as it comes.
    expect(finishedWith(frame!, with_({ collageFrame: wood, fromLook: brought[2]!.fromLook! }), {})).toBeDefined();
  });
});
