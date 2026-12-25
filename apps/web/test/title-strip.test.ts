import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { CollageText } from "@quilto/engine";
import { solid } from "../src/background-choices.ts";
import { canvasSizes } from "../src/collage-choices.ts";
import { textFrame, wordFrames } from "../src/text-drawing.ts";
import { asTitle, coveredByApps, noteOpenedTitle, placeTitle, withoutStrip } from "../src/title-strip.ts";

// Every letter is half as wide as high.
let ascent = 70;
/** What is drawn fills all of a canvas. */
const drawing = Object.fromEntries(["save", "restore", "setTransform", "clearRect", "translate", "rotate", "scale", "fillText"].map((name) => [name, () => {}]));
const letters = {
  ...drawing, canvas: { width: 512, height: 512 }, getImageData: () => ({ data: new Uint8ClampedArray(512 * 512 * 4).fill(255) }),
  measureText: (words: string) => ({ width: words.length * 50, actualBoundingBoxLeft: 0, actualBoundingBoxRight: words.length * 50, actualBoundingBoxAscent: ascent, actualBoundingBoxDescent: 20 }),
};
beforeAll(() => void vi.stubGlobal("OffscreenCanvas", class { getContext() { return letters; } }));
afterAll(() => void vi.unstubAllGlobals());

const story = canvasSizes["Story 9:16"]!;
const older: CollageText = {
  id: "title", words: "Mira & Jonas", x: 0.5, y: 0.5, width: 0.5, size: 0.07, angle: 0, font: "montserrat", color: [0, 0, 0, 1], align: "center",
  backing: { kind: "none" }, titleAt: "top",
};
const title: CollageText = { ...older, clearOfApps: true };

it("puts a new title in a story below what apps cover, and above it at the bottom", () => {
  for (const canvas of [story, { width: 2160, height: 3840 }, { width: 1081, height: 1920 }])
    for (const margin of [0, 60, 151].map((margin) => (margin * canvas.width) / 1080))
      for (const words of ["Mia", "Mira & Jonas", "All of us by the sea\n".repeat(9)]) {
        const covered = (canvas.height * 250) / 1920;
        expect(coveredByApps(canvas)).toBeCloseTo(covered);
        for (const titleAt of ["top", "bottom"] as const) {
          const { text, room } = placeTitle({ ...title, words, titleAt }, canvas, margin);
          const { y, height } = textFrame(text, canvas);
          const [near, far] = titleAt === "top" ? [y - height / 2, y + height / 2] : [canvas.height - y - height / 2, canvas.height - y + height / 2];
          expect(near).toBeGreaterThanOrEqual(covered - 0.01);
          expect(room.side).toBe(titleAt);
          expect(room.height + margin).toBeGreaterThan(far); // No photo is under it.
          expect(room.height).toBeLessThanOrEqual((canvas.height - margin * 2) * 0.4 + 0.01);
        }
      }
});

it("leaves the titles of kept collages and of other shapes where they are", () => {
  const { text } = placeTitle(older, story, 60);
  expect(textFrame(text, story).y - textFrame(text, story).height / 2).toBeCloseTo(39);
  for (const [name, canvas] of Object.entries(canvasSizes)) {
    if (name === "Story 9:16") continue;
    expect(coveredByApps(canvas), name).toBe(0);
    const [before, now] = [older, title].map((one) => placeTitle(one, canvas, 60)) as [ReturnType<typeof placeTitle>, ReturnType<typeof placeTitle>];
    expect(now.text.y).toBe(before.text.y);
    expect(now.room).toEqual({ ...before.room, keepsCornersOut: true });
  }
});

it("keeps letters that are higher than their line below what apps cover, and off the photos", () => {
  ascent = 200;
  try {
    for (const titleAt of ["top", "bottom"] as const) {
      const { text, room } = placeTitle({ ...title, words: "\u1ea4", titleAt }, story, 0);
      const [word] = wordFrames(text, story);
      const [top, bottom] = [word!.y - word!.height / 2, word!.y + word!.height / 2];
      if (titleAt === "top") expect(top).toBeGreaterThanOrEqual(249.99);
      else expect(bottom).toBeLessThanOrEqual(1670.01);
      expect(titleAt === "top" ? room.height - bottom : top - (story.height - room.height)).toBeGreaterThan(0);
    }
  } finally {
    ascent = 70;
  }
});

it("counts as new when a text becomes the title, until it is a text again", () => {
  expect(asTitle(older, "bottom", solid("#ffffff"))).toEqual({ titleAt: "bottom", clearOfApps: true });
  expect(withoutStrip(title)).not.toHaveProperty("clearOfApps");
});

it("keeps the room that a kept title had, in whatever font it is drawn now", () => {
  for (const [canvas, titleAt] of [[story, "top"], [story, "bottom"], [{ width: 1600, height: 1600 }, "top"]] as const) {
    const opened = { ...title, titleAt };
    const natural = placeTitle({ ...opened }, canvas, 60);
    for (const height of [natural.room.height * 0.7, natural.room.height, natural.room.height + 90]) {
      const room = { ...natural.room, height };
      noteOpenedTitle(opened, canvas, 60, room);
      for (const same of [{ ...opened }, { ...opened, color: [1, 0, 0, 1] as const, align: "left" as const }]) {
        const { text, room: now } = placeTitle(same, canvas, 60);
        expect(now).toEqual(room);
        const frame = textFrame(text, canvas);
        const [near, far] = titleAt === "top" ? [frame.y - frame.height / 2, frame.y + frame.height / 2] : [canvas.height - frame.y - frame.height / 2, canvas.height - frame.y + frame.height / 2];
        expect(near).toBeGreaterThanOrEqual(coveredByApps(canvas) - 0.01);
        expect(far).toBeLessThan(height + 60);
        if (height >= natural.room.height) expect(text.size).toBe(opened.size);
        if (height === natural.room.height) expect(text.y).toBeCloseTo(natural.text.y);
      }
      for (const changed of [{ ...opened, id: "other" }, { ...opened, words: "Mia and all of us" }, { ...opened, size: 0.06 }])
        expect(placeTitle(changed, canvas, 60).room).toEqual(placeTitle({ ...changed, id: "never kept" }, canvas, 60).room);
      expect(placeTitle({ ...opened }, canvas, 80).room.height).toBeCloseTo(placeTitle({ ...opened, id: "never kept" }, canvas, 80).room.height);
    }
  }
  noteOpenedTitle(title, story, 60, { side: "bottom", height: 5, keepsCornersOut: true });
  expect(placeTitle({ ...title }, story, 60).room.side).toBe("top");
});
