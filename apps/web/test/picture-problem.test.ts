import { expect, test } from "vitest";
import { HeldUpPhotos, problemOf, UndecodedPhoto, UnreadablePhotos, withoutNames } from "../src/picture-problem.ts";

test("an unknown problem keeps the browser's words and what caused it", () => {
  const cause = new DOMException("The source image could not be decoded.", "InvalidStateError");
  expect(problemOf(new Error("not decoded", { cause }))).toEqual({ kind: "unknown", reason: "Error: not decoded (InvalidStateError: The source image could not be decoded.)" });
  expect(problemOf(new UndecodedPhoto("a.jpg", cause))).toEqual({ kind: "unknown", undecoded: "a.jpg", reason: expect.not.stringContaining("a.jpg") });
  expect(problemOf("text")).toEqual({ kind: "unknown", reason: "text" });
  expect(problemOf(new UnreadablePhotos(["a.jpg"]))).toEqual({ kind: "unreadable photos", names: ["a.jpg"] });
  expect(problemOf(new HeldUpPhotos(["a.jpg"]))).toEqual({ kind: "held up photos", names: ["a.jpg"] });
});

test("a report has no file names, also where one is a part of another or looks like a pattern", () => {
  expect(withoutNames("can't read a.jpg, my a.jpg and $& (1).png twice: $& (1).png", ["a.jpg", "my a.jpg", "$& (1).png", ""])).toBe("can't read [a file], [a file] and [a file] twice: [a file]");
});
