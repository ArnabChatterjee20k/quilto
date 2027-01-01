/** Downloads the models of the AI styles into `public/models`, before the website is built: node site/anime-models.ts */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { models, type ModelFile } from "../src/anime-models.ts";

const folder = `${import.meta.dirname}/../public/models`;
const isRight = (bytes: Uint8Array, { sha256 }: ModelFile) => createHash("sha256").update(bytes).digest("hex") === sha256;

await mkdir(folder, { recursive: true });
const files = Object.values(models).flatMap((style): ModelFile[] => ("head" in style ? [style.photo, style.head] : [style.photo]));
await Promise.all(files.map(async (file) => {
  const path = `${folder}/${file.name}`, there = await readFile(path).catch(() => undefined);
  if (there && isRight(there, file)) return;
  const answer = await fetch(file.from), bytes = new Uint8Array(await answer.arrayBuffer());
  if (!answer.ok || !isRight(bytes, file)) throw new Error(`${file.from} isn't the file it was (${answer.status})`);
  await writeFile(path, bytes);
  console.log(`${file.name} is there`);
}));
console.log(`All ${files.length} models are right`);
