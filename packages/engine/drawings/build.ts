// Writes the stickers' shapes for the app. Usage: npm run build:stickers
import { writeFile } from "node:fs/promises";
import { drawings } from "./stickers.ts";

/** The file that the app reads. */
export function shapesFile(): string {
  const lines = Object.entries(drawings).map(([id, { name, group, color, box, parts, ...more }]) =>
    `  ${JSON.stringify(id)}: { name: ${JSON.stringify(name)}, group: ${JSON.stringify(group)}, color: ${JSON.stringify(color)}, box: [${box.join(", ")}],${"room" in more ? ` room: ${JSON.stringify(more.room)},` : ""} parts: [\n${parts.map((part) => `    ${JSON.stringify({ ...part, path: rounded(part.path) })},\n`).join("")}  ] },\n`);
  return `// Made by npm run build:stickers. Change packages/engine/drawings/stickers.ts instead.\nexport const shapes = {\n${lines.join("")}} as const;\n`;
}

/** Less than a pixel on a poster. */
function rounded(path: string): string {
  return path.replace(/-?\d*\.?\d+(?:e-?\d+)?/g, (number) => `${Math.round(Number(number) * 1000) / 1000}`);
}

if (import.meta.main) await writeFile(`${import.meta.dirname}/../src/sticker-shapes.ts`, shapesFile());
