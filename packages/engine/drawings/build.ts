// Writes the stickers' shapes for the app, in two files, and the drawings of patterns in a third. Usage: npm run build:stickers
import { writeFile } from "node:fs/promises";
import { deskDrawings } from "./desk-stickers.ts";
import { laterDrawings as laterOnes } from "./later-stickers.ts";
import { patternFile } from "./later-patterns.ts";
import { drawings } from "./stickers.ts";
import type { DrawnSticker } from "./stickers.ts";
import type { StickerPart } from "../src/sticker-drawing.ts";

const laterDrawings = { ...laterOnes, ...deskDrawings };

/** What the app starts with: what is needed to list the drawings and to give them a place. */
export function shapesFile(): string {
  const all: [string, DrawnSticker][] = [...Object.entries(drawings), ...Object.entries(laterDrawings).map(([id, drawing]): [string, DrawnSticker] => [id, { ...drawing, isLater: true }])];
  const lines = all.map(([id, { name, group, color, box, room, isLater }]) =>
    `  ${JSON.stringify(id)}: { name: ${JSON.stringify(name)}, group: ${JSON.stringify(group)}, color: ${JSON.stringify(color)}, box: [${box.join(", ")}]${room ? `, room: ${JSON.stringify(room)}` : ""}${isLater ? ", isLater: true" : ""} },\n`);
  return `// Made by npm run build:stickers. Change packages/engine/drawings instead.\nexport const shapes = {\n${lines.join("")}} as const;\n`;
}

/** The parts of all drawings, by their ids. */
export function laterPartsFile(): string {
  return `{\n${Object.entries({ ...drawings, ...laterDrawings }).map(([id, { parts }]) => `${JSON.stringify(id)}: ${JSON.stringify(parts.map(roundedPart))}`).join(",\n")}\n}\n`;
}

/** The drawings of each pattern. */
export function patternsFile(): string {
  const { shaders, ...drawings } = patternFile;
  return `{\n${Object.entries(drawings).map(([name, drawn]) => `${JSON.stringify(name)}: ${JSON.stringify(drawn.map((parts) => parts.map((part) => part.map((number) => Math.round(number * 100) / 100))))}`).join(",\n")},\n"shaders": ${JSON.stringify(shaders)}\n}\n`;
}

const roundedPart = (part: StickerPart): StickerPart => ({ ...part, path: rounded(part.path) });

/** Less than a pixel on a poster, and a smaller file. */
function rounded(path: string): string {
  return path.replace(/-?\d*\.?\d+(?:e-?\d+)?/g, (number) => `${Math.round(Number(number) * 100) / 100}`);
}

export const shapesPath = `${import.meta.dirname}/../src/sticker-shapes.ts`;
export const laterPartsPath = `${import.meta.dirname}/../../../apps/web/src/later-stickers.json`;
export const patternsPath = `${import.meta.dirname}/../../../apps/web/src/pattern-drawings.json`;

if (import.meta.main) {
  await writeFile(shapesPath, shapesFile());
  await writeFile(laterPartsPath, laterPartsFile());
  await writeFile(patternsPath, patternsFile());
}
