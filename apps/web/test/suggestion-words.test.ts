import { collagePresets, suggestPresets } from "@quilto/engine";
import type { SuggestedPreset } from "@quilto/engine";
import { expect, test } from "vitest";
import { linesFor, wordsFor } from "../src/suggestion-words.ts";

const on = (year: number, month: number, day: number, hour = 12) => new Date(year, month - 1, day, hour).getTime();

test("dates are said by what the photos span", () => {
  expect(wordsFor({ kind: "day", from: on(2026, 6, 13), isEvening: false }, 12)).toBe("One day in June");
  expect(wordsFor({ kind: "day", from: on(2026, 10, 3, 19), isEvening: true }, 12)).toBe("One evening in October");
  expect(wordsFor({ kind: "days", from: on(2026, 5, 3), to: on(2026, 5, 9), days: 6 }, 12)).toBe("6 days in May");
  expect(wordsFor({ kind: "days", from: on(2026, 5, 30), to: on(2026, 6, 2), days: 4 }, 12)).toBe("4 days in May and June");
  expect(wordsFor({ kind: "months", from: on(2026, 1, 3), to: on(2026, 10, 9) }, 12)).toBe("January to October");
  expect(wordsFor({ kind: "months", from: on(2025, 11, 3), to: on(2026, 3, 9) }, 12)).toBe("Nov 2025 to Mar 2026");
});

test("a count says how many photos there are", () => {
  expect(wordsFor({ kind: "count" }, 12)).toBe("Good for 12 photos");
  expect(wordsFor({ kind: "faces" }, 12)).toBe("Close to faces");
  expect(wordsFor({ kind: "count" }, 39)).toBe("Good for 39 photos");
  expect(wordsFor({ kind: "count" }, 1000)).toBe("Room for all 1,000");
});

const photoIds = Array.from({ length: 12 }, (_, i) => `${i}`);
const free = { keepLayout: false, keepBackground: false, photoIds };

test("while the layout or the background is kept, the next reason that is still true takes over, or none", () => {
  const suggested: SuggestedPreset = { presetId: "spotlight", reason: { kind: "first-large" }, otherReasons: [{ kind: "count" }, { kind: "dark" }] };
  const line = (keepLayout: boolean, keepBackground: boolean) => linesFor([suggested], { keepLayout, keepBackground, photoIds })[0];
  expect([line(false, false), line(false, true), line(true, false), line(true, true)]).toEqual(["Your first photo large", "Your first photo large", "Dark photos", ""]);
  expect(linesFor([{ ...suggested, otherReasons: [{ kind: "groups" }] }], { keepLayout: true, keepBackground: true, photoIds })).toEqual(["Groups of people"]);
});

test("a line is there twice at most, then the next true reason, and at last what the look is", () => {
  const like = (presetId: string, ...otherReasons: SuggestedPreset["otherReasons"]): SuggestedPreset => ({ presetId, reason: { kind: "mixed-shapes" }, otherReasons });
  expect(linesFor([like("gallery"), like("linen"), like("taped-up", { kind: "count" }), like("gallery")], free)).toEqual(["Upright and wide photos", "Upright and wide photos", "Good for 12 photos", "Rows without cutting much"]);
  for (const count of [2, 3, 12, 40, 130]) {
    const photos = Array.from({ length: count }, (_, i) => ({ width: i % 2 ? 3 : 4, height: i % 2 ? 4 : 3 }));
    const lines = linesFor(suggestPresets(photos, [], { count: 12 }), { ...free, photoIds: photos.map((_, i) => `${i}`) });
    for (const line of lines) expect(lines.filter((other) => other === line).length, `${count}: ${lines.join(", ")}`).toBeLessThanOrEqual(2);
  }
  for (const { id, group } of collagePresets) if (group === "Occasions") expect(linesFor([{ presetId: id, reason: { kind: "count" }, otherReasons: [] }, { presetId: id, reason: { kind: "count" }, otherReasons: [] }, { presetId: id, reason: { kind: "count" }, otherReasons: [] }], free)[2], id).toMatch(/^[A-Z][a-z ]+$/);
});

test("nothing said about one photo speaks of several, of rows, columns or a grid", () => {
  const kinds = ["faces", "groups", "dark", "bright", "own-colors", "alike-color", "upright", "wide", "mixed-shapes", "same-shape", "count", "first-large"] as const;
  for (const keepLayout of [true, false]) for (const { id } of collagePresets) for (const kind of kinds) {
    const [line] = linesFor([{ presetId: id, reason: { kind }, otherReasons: [] }], { keepLayout, keepBackground: false, photoIds: ["0"] });
    expect(line, id).not.toMatch(/row|column|grid|side by side|strip|patchwork|laid out|photos|faces|first|1 photo/i);
  }
  const lines = linesFor(suggestPresets([{ width: 800, height: 1200 }], [], { count: 12 }), { ...free, photoIds: ["0"] });
  expect(lines.filter(Boolean).length, lines.join(", ")).toBeGreaterThan(6);
});

test("one photo has colors of its own", () => {
  expect(wordsFor({ kind: "own-colors" }, 1)).toBe("Your photo’s colors");
  expect(wordsFor({ kind: "own-colors" }, 2)).toBe("Your photos’ colors");
});

test("a background made of the photos is called what it is, as it can be dark", () => {
  const count: SuggestedPreset = { presetId: "daydream", reason: { kind: "count" }, otherReasons: [] };
  expect(linesFor([count, count, count, count], { ...free, keepLayout: true })).toEqual(Array(4).fill("From your own photos"));
});
