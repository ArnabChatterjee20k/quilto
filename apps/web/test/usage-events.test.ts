import { photoFilters } from "@quilto/engine";
import { describe, expect, it } from "vitest";
import { startingChoices } from "../src/collage-choices.ts";
import type { CollageChoices, Page } from "../src/collage-choices.ts";
import { idFromDesign } from "../src/page-changes.ts";
import { addressToCount, appAround, detailsOfExport, MOST_DETAILS } from "../src/usage-events.ts";

const choices: CollageChoices = { ...startingChoices, photoIds: ["a", "b", "c", "d", "e", "f"] };
const finished = { format: "png", way: "saved", pages: 1 } as const;
const sticker = { id: idFromDesign("love-song"), drawing: "heart", x: 0, y: 0, size: 0.1, angle: 0, color: [1, 0, 0, 1] } as const;
const page = { ...choices, photoIds: ["g"], stickers: [sticker] } as unknown as Page;

describe("what the website counts", () => {
  it("tells what an export looks like, in groups that can be compared", () => {
    expect(detailsOfExport(finished, { ...choices, presetId: "gallery", background: { kind: "surface", surface: "oak", centimeter: 50, angle: 0, color: [0, 0, 0, 1], grain: 0 }, photoStyle: { frame: { kind: "print", width: 9 } }, adjustments: photoFilters[0]!.adjustments }))
      .toMatchObject({ format: "png", way: "saved", photos: "5 to 9", preset: "gallery", background: "oak", frame: "print", filter: photoFilters[0]!.name, combination: "gallery + oak + print" });
  });

  it("knows the carousel design from its things on any page", () => {
    const { carousel, combination, extras } = detailsOfExport({ ...finished, format: "video", video: { look: "fly-in", seconds: 8.2 } }, { ...choices, areThingsAcross: true, pages: { before: [], after: [page] } });
    expect([carousel, String(combination).startsWith("carousel love-song + "), extras]).toEqual(["love-song", true, "stickers"]);
  });

  it("fits all that can be told at once", () => {
    const all = detailsOfExport({ ...finished, format: "video", video: { look: "fly-in", seconds: 8 } }, { ...choices, areThingsAcross: true, pages: { before: [], after: [page] } });
    expect(Object.values(all).filter((value) => value !== undefined).length).toBeLessThanOrEqual(MOST_DETAILS);
  });

  it("has nothing of what somebody wrote or named", () => {
    const secret = "Mum and Dad";
    const text = { id: secret, words: secret, x: 0.5, y: 0.5, width: 0.5, size: 0.1, angle: 0, font: "caveat", color: [0, 0, 0, 1], align: "center", backing: { kind: "none" }, followsBackground: false } as const;
    const all = detailsOfExport(finished, { ...choices, photoIds: [secret], presetId: secret, texts: [text], captions: { [secret]: { words: secret } } as unknown as CollageChoices["captions"], frameWords: { title: secret } as unknown as CollageChoices["frameWords"], background: { kind: "image", imageId: secret, name: secret, blur: 0 } as unknown as CollageChoices["background"] });
    expect(JSON.stringify(all)).not.toContain(secret);
    expect(all).toMatchObject({ preset: "own look", background: "own picture", extras: "texts, captions" });
  });

  it("leaves the design of a link out of the address, and keeps the campaign", () => {
    const { origin, pathname, search } = new URL("https://a.b/quilto/?utm_source=reel&token=secret#design=xyz");
    expect(addressToCount({ origin, pathname, search })).toBe("https://a.b/quilto/?utm_source=reel");
    expect(addressToCount({ origin, pathname, search: "" })).toBe("https://a.b/quilto/");
  });

  it("knows the apps that open links inside themselves", () => {
    expect(appAround("Mozilla/5.0 (iPhone) Mobile/15E148 Instagram 300.0")).toBe("Instagram");
    expect(appAround("Mozilla/5.0 (Windows NT 10.0) Chrome/140 Safari/537.36")).toBeUndefined();
  });
});
