import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { keepFiles } from "../site/keep-files.ts";

const DAY = 24 * 60 * 60 * 1000;
let folder: string;
beforeEach(async () => { folder = await mkdtemp(join(tmpdir(), "quilto-site-")); });
afterEach(() => rm(folder, { recursive: true }));

/** Builds a version with these files, publishes it and returns what the site then has. */
async function publish(files: Record<string, string>, day: number, mostBytes?: number): Promise<{ count: number | undefined; assets: string[] }> {
  const site = join(folder, "site"), assets = join(site, "assets");
  await rm(site, { recursive: true, force: true });
  await mkdir(assets, { recursive: true });
  for (const [name, text] of Object.entries(files)) await writeFile(join(assets, name), text);
  const count = await keepFiles(site, join(folder, "kept"), day * DAY, mostBytes);
  for (const [name, text] of Object.entries(files)) expect(await readFile(join(assets, name), "utf8")).toBe(text);
  return { count, assets: (await readdir(assets)).sort() };
}

test("the first version has nothing to keep, and says so", async () => {
  expect(await publish({ "a-1.js": "a" }, 0)).toEqual({ count: undefined, assets: ["a-1.js"] });
});

test("files stay for days after they were replaced, also when they were old by then", async () => {
  await publish({ "a-1.js": "a", "font.woff2": "f" }, 0);
  // Nothing was published for a month, and a page can have been opened just before.
  expect(await publish({ "a-2.js": "b", "font.woff2": "f" }, 30)).toEqual({ count: 1, assets: ["a-1.js", "a-2.js", "font.woff2"] });
  expect((await publish({ "a-3.js": "c", "font.woff2": "f" }, 32)).assets).toEqual(["a-1.js", "a-2.js", "a-3.js", "font.woff2"]);
  expect((await publish({ "a-4.js": "d", "font.woff2": "f" }, 35)).assets).toEqual(["a-2.js", "a-3.js", "a-4.js", "font.woff2"]);
  expect((await publish({ "a-4.js": "d", "font.woff2": "f" }, 50)).assets).toEqual(["a-4.js", "font.woff2"]);
});

test("a file that comes back counts as new again", async () => {
  await publish({ "a-1.js": "a" }, 0);
  await publish({ "a-2.js": "b" }, 1);
  await publish({ "a-1.js": "a" }, 2);
  expect((await publish({ "a-3.js": "c" }, 10)).assets).toEqual(["a-1.js", "a-3.js"]);
});

test("with too much to keep, those that were replaced last stay", async () => {
  for (let i = 1; i <= 5; i++) await publish({ [`a-${i}.js`]: "x".repeat(100) }, i / 10, 250);
  expect((await publish({ "a-6.js": "x".repeat(100) }, 0.6, 250)).assets).toEqual(["a-4.js", "a-5.js", "a-6.js"]);
});

test("a damaged note of what was kept stops the publish", async () => {
  await publish({ "a-1.js": "a" }, 0);
  await writeFile(join(folder, "kept", "left.json"), "{");
  await expect(publish({ "a-2.js": "b" }, 1)).rejects.toThrow();
});
