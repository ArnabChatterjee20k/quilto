import { afterEach, beforeEach, expect, test, vi } from "vitest";

/** The files that can't be read, by a part of their name. */
let missing: readonly string[] = [];
let added: FakeFace[] = [];

class FakeFace {
  status = "unloaded";
  readonly loaded = new Promise(() => {});
  readonly source: string;
  constructor(_family: string, source: string) {
    this.source = source;
  }
}

beforeEach(() => {
  vi.resetModules();
  added = [];
  vi.stubGlobal("FontFace", FakeFace);
  vi.stubGlobal("document", { fonts: {
    add: (face: FakeFace) => added.push(face),
    delete: () => true,
    check: () => true, // As in Safari, also when a file could not be read.
    async load() {
      for (const face of added) face.status = missing.some((name) => face.source.includes(name)) ? "error" : "loaded";
      if (missing.length > 0) throw new Error("A network error occurred.");
    },
  } });
});
afterEach(() => vi.unstubAllGlobals());

test("a text has its font only when the files with its letters were read, whatever the browser says", async () => {
  const { hasTextFonts, loadTextFonts } = await import("../src/text-fonts.ts");
  const [latin, cyrillic] = [{ font: "montserrat", words: "Mia" }, { font: "montserrat", words: "МОРЕ" }] as const;
  expect(hasTextFonts([latin])).toBe(false);
  missing = ["cyrillic"];
  await loadTextFonts([latin, cyrillic]).catch(() => undefined);
  expect(hasTextFonts([latin])).toBe(true);
  expect(hasTextFonts([latin, cyrillic])).toBe(false);
  expect(hasTextFonts([{ font: "montserrat", words: "Mia 海" }])).toBe(true); // No file has that letter.
  missing = [];
  await loadTextFonts([cyrillic], true);
  expect(hasTextFonts([latin, cyrillic])).toBe(true);
});
