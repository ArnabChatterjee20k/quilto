import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

/**
 * Fails when the scripts that everybody loads at once have grown too large, sent with gzip. A little over what they were in December 2026.
 * Something that isn't needed before the first collage is seen can come later (see `later-sections.ts` and `parts.ts`). Else raise the limit
 * in the pull request that needs it, so that it is a decision.
 */
const limits = { "before the page can be used": 417, "with what follows right away": 466, "with the tools after that": 16 };

const folder = `${import.meta.dirname}/dist`;
const read = (path: string) => readFileSync(`${folder}${path}`, "utf8");
/** With all that they can't start without. */
function withImports(paths: readonly string[], all = new Set<string>()): Set<string> {
  for (const path of paths) {
    if (all.has(path)) continue;
    all.add(path);
    const from = [...read(path).matchAll(/(?:^|[;}])import\s*(?:[\w$*{}\s,]+from)?\s*["'`]\.\/([^"'`]+\.js)["'`]/g)].map(([, name]) => `/assets/${name}`);
    withImports(from, all);
  }
  return all;
}

const page = read("/index.html");
const first = withImports([...page.matchAll(/<(?:script|link)[^>]*(?:src|href)="[^"]*(\/assets\/[^"]+\.js)"/g)].map(([, path]) => path!));
const later = (name: string) => [...[...first].map(read).join("").matchAll(new RegExp(`(?:assets/|\\./)(${name}-[\\w-]+\\.js)`, "g"))].map(([, file]) => `/assets/${file}`);
const [next, tools] = [later("sections"), later("tools")];
if (first.size === 0 || next.length === 0 || tools.length === 0) throw new Error("The scripts of the page have other names now, so this doesn't know them any more");

const size = (paths: Iterable<string>) => [...paths].reduce((sum, path) => sum + gzipSync(read(path), { level: 9 }).length, 0);
const usual = withImports(next, new Set(first));
const sizes = { "before the page can be used": size(first), "with what follows right away": size(usual), "with the tools after that": size(withImports(tools, new Set(usual))) - size(usual) };
for (const [when, bytes] of Object.entries(sizes)) {
  const most = limits[when as keyof typeof limits] * 1000;
  console.log(`${(bytes / 1000).toFixed(1)} kB of scripts ${when}, at most ${most / 1000}`);
  if (bytes > most) process.exitCode = 1;
}
