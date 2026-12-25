/**
 * Puts the files of earlier versions beside the new ones, so that a page that has been open since then still finds them:
 * node site/keep-files.ts [folder with the built site] [folder that is there again at the next publish]
 */
import { appendFile, copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

const KEPT_MS = 4 * 24 * 60 * 60 * 1000;
/** A website of GitHub may have 1 GB. */
const MOST_BYTES = 300_000_000;
/** In the kept folder: since when each file is in no version any more. */
const LEFT = "left.json";

/** Returns how many files of earlier versions the site has now, or undefined when none were kept, as before the first publish. */
export async function keepFiles(site: string, kept: string, now = Date.now(), mostBytes = MOST_BYTES): Promise<number | undefined> {
  const assets = join(site, "assets"), files = join(kept, "assets");
  await mkdir(files, { recursive: true });
  const [current, before] = [await readdir(assets), await readdir(files)];
  const leftBefore: Record<string, number> = before.length > 0 ? JSON.parse(await readFile(join(kept, LEFT), "utf8")) : {};
  const leftAt = (name: string) => leftBefore[name] ?? now;
  const left: Record<string, number> = {};
  let bytes = 0;
  // Those that left last are the likeliest to be needed.
  for (const name of before.filter((name) => !current.includes(name)).sort((one, other) => leftAt(other) - leftAt(one))) {
    const file = join(files, name);
    bytes += (await stat(file)).size;
    if (now - leftAt(name) > KEPT_MS || bytes > mostBytes) await rm(file);
    else {
      left[name] = leftAt(name);
      await copyFile(file, join(assets, name));
    }
  }
  for (const name of current) await copyFile(join(assets, name), join(files, name));
  await writeFile(join(kept, LEFT), JSON.stringify(left));
  return before.length > 0 ? Object.keys(left).length : undefined;
}

if (import.meta.main) {
  const [site, kept] = process.argv.slice(2);
  const count = await keepFiles(site!, kept!);
  const text = count === undefined ? "No files of earlier versions were found. Pages that are open now have to be loaded again. This is right only for the first publish."
    : `${count} files of earlier versions stay beside the new ones.`;
  console.log(count === undefined ? `::warning::${text}` : text);
  if (process.env["GITHUB_STEP_SUMMARY"]) await appendFile(process.env["GITHUB_STEP_SUMMARY"], `${text}\n`);
}
