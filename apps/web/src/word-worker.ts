import type { Script, WordDrawing } from "@quilto/engine";
import { drawWord } from "./word-picture.ts";
import type { ScriptFonts } from "./word-picture.ts";

export interface WordRequest {
  readonly words: string;
  /** Where the fonts are that these words need. */
  readonly fonts: Readonly<Partial<Record<Script, string>>>;
}

/** Our own names, so that a font of the device is never used instead. */
const families = new Map<Script, Promise<string>>();
const known = (globalThis as unknown as { fonts: FontFaceSet }).fonts;

async function readFont(script: Script, address: string): Promise<string> {
  const response = await fetch(address), family = `quilto-letters-${script}`;
  if (!response.ok) throw new Error("A font file could not be read");
  known.add(await new FontFace(family, await response.arrayBuffer(), { weight: "800" }).load());
  return family;
}

/** Answers each request once, in their order. Without a drawing where it can't make one. */
let last: Promise<unknown> = Promise.resolve();
addEventListener("message", ({ data: { words, fonts } }: MessageEvent<WordRequest>) => {
  last = last.then(async () => {
    let drawing: WordDrawing | undefined;
    try {
      const read: Partial<Record<Script, string>> = {};
      for (const [script, address] of Object.entries(fonts) as [Script, string][]) {
        if (!families.has(script)) families.set(script, readFont(script, address));
        read[script] = await families.get(script)!;
      }
      drawing = drawWord(words, read satisfies ScriptFonts);
    } catch (error) {
      families.clear();
      console.warn("A word could not be drawn", error);
    }
    postMessage(drawing);
  });
});
