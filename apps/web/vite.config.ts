import { copyFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import type { HtmlTagDescriptor, Plugin } from "vite";

const WEBSITE = "https://arnabchatterjee20k.github.io/quilto/";
const TITLE = "Quilto: a collage of your photos";
const DESCRIPTION = "Make a collage of your photos, a handful or a thousand at once. Your photos never leave your device.";

const link = (attrs: Record<string, string>): HtmlTagDescriptor => ({ tag: "link", attrs, injectTo: "head" });
const meta = (name: string, content: string): HtmlTagDescriptor => ({ tag: "meta", attrs: { [name.startsWith("og:") ? "property" : "name"]: name, content }, injectTo: "head" });

/**
 * Icon, link preview and home screen, only when the site is built with a base (`--base=/quilto/`). The desktop app is built without: it
 * has its own icon, and its page asks for nothing that it doesn't need.
 */
function website(): Plugin {
  const folder = `${import.meta.dirname}/website`;
  let base = "/";
  return {
    name: "website",
    apply: "build",
    configResolved(config) {
      ({ base } = config);
    },
    generateBundle() {
      if (base === "/") return;
      for (const fileName of readdirSync(folder)) this.emitFile({ type: "asset", fileName, source: readFileSync(`${folder}/${fileName}`) });
    },
    transformIndexHtml: (html) => (base === "/" ? undefined : {
      // The desktop app counts nothing, so only the website says that it does.
      html: html.replace(/\s*<link rel="icon" href="data:," \/>/, "").replace('<p id="credits">', '<p id="credits">This website counts visits, which styles are exported and where people stop, without cookies. Never your photos, your words or their names. '),
      tags: [
        meta("description", DESCRIPTION),
        meta("theme-color", "#161617"),
        link({ rel: "icon", href: `${base}icon-32.png`, sizes: "32x32" }),
        link({ rel: "icon", href: `${base}icon.svg`, type: "image/svg+xml", sizes: "any" }),
        link({ rel: "apple-touch-icon", href: `${base}icon-180.png` }),
        link({ rel: "manifest", href: `${base}manifest.webmanifest` }),
        link({ rel: "canonical", href: WEBSITE }),
        // Programs that show a link take only full addresses.
        meta("og:type", "website"),
        meta("og:site_name", "Quilto"),
        meta("og:title", TITLE),
        meta("og:description", DESCRIPTION),
        meta("og:url", WEBSITE),
        meta("og:image", `${WEBSITE}link-preview.jpg`),
        meta("og:image:width", "1200"),
        meta("og:image:height", "630"),
        meta("og:image:alt", "A collage of drawings in Quilto: boats, mountains, flowers and night skies"),
        meta("twitter:card", "summary_large_image"),
      ],
    }),
  };
}

/** Also writes 1.0 as 1. and 0.5 as .5. `a - -b` keeps its spaces, and so do lines with `#define`, where they have a meaning. Such a line also stays one of its own. */
const shorterLine = (line: string) => line.replace(/ ([-+*/=<>?:&|]+) (?![-+])/g, "$1").replace(/, /g, ",").replace(/\b(\d+)\.0\b/g, "$1.").replace(/\b0\.(?=\d)/g, ".");

/** The browser gets the shaders' text as it is written, so what is only for reading them is left out. */
function shorterShaders(): Plugin {
  return {
    name: "shorter-shaders",
    apply: "build",
    enforce: "pre",
    transform: {
      filter: { id: /packages\/renderer\/src\/(background-shaders|pattern-shaders|surface-shaders|shaders|photo-adjusting|photo-effects)\.ts$/ },
      handler: (code) => ({ code: code.replace(/^\s*\/\*\*?[^]*?\*\/\n/gm, "").replace(/\s*\/\/[^`\n]*/g, "").replace(/^\s+/gm, "").replace(/^(?!#).+$/gm, shorterLine).replace(/^([^#\n]*[;{}])\n(?=[\w}])/gm, "$1"), map: null }),
    },
  };
}

/**
 * What the page starts with stays in one file, however many files that come later use parts of it. Otherwise each new later file cuts it into
 * more pieces, which are larger together.
 */
let ofStart: ReadonlySet<string> | undefined;
function startFile(id: string, modules: { getModuleInfo(id: string): { readonly importedIds: readonly string[] } | null }): string | null {
  if (!ofStart) {
    const found = new Set([`${import.meta.dirname}/src/main.ts`]);
    for (const each of found) for (const imported of modules.getModuleInfo(each)?.importedIds ?? []) found.add(imported);
    ofStart = found;
  }
  return ofStart.has(id) ? "start" : null;
}

/** Large, and only few people need each, so one is only kept for a visit without a connection once somebody has used it. For each, the page says when it's missing. */
const RARELY_NEEDED = /\.woff2$|^video-worker-|^anime-model-|^ort-/;

/**
 * Whether the website keeps its files on the device, so that it opens without a connection. It stays in people's browsers, so taking the code
 * away wouldn't end it. To turn it off for everybody, set this to false and publish: then `site/offline-worker-off.js` takes its place under
 * the same name, and removes what was kept at each person's next visit. Leave that published for some months.
 */
const KEEPS_FILES = true;

/** Tells `src/offline-worker.ts` the names of this version's files. The browser takes it for a new one when they change. */
function namesForOfflineWorker(): Plugin {
  let folder = "";
  return {
    name: "names-for-offline-worker",
    apply: "build",
    configResolved({ root, build }) {
      folder = resolve(root, build.outDir);
    },
    closeBundle() {
      const names = readdirSync(`${folder}/assets`), path = `${folder}/${OFFLINE_WORKER}`;
      if (!KEEPS_FILES) return copyFileSync(`${import.meta.dirname}/site/offline-worker-off.js`, path);
      const text = readFileSync(path, "utf8");
      for (const word of ["__FILES__", "__NEEDED__"]) if (!text.includes(word)) throw new Error(`${OFFLINE_WORKER} has no place for ${word}`);
      writeFileSync(path, text.replace("__FILES__", names.join()).replace("__NEEDED__", names.filter((name) => !RARELY_NEEDED.test(name)).join()));
    },
  };
}

const OFFLINE_WORKER = "offline-worker.js";

export default defineConfig({
  plugins: [website(), shorterShaders(), namesForOfflineWorker()],
  build: {
    rolldownOptions: {
      input: { index: `${import.meta.dirname}/index.html`, "offline-worker": `${import.meta.dirname}/src/offline-worker.ts` },
      // It is in charge of the folder it lies in, and the browser looks for a new one under the same name.
      output: {
        entryFileNames: ({ name }) => (name === "offline-worker" ? OFFLINE_WORKER : "assets/[name]-[hash].js"),
        codeSplitting: { groups: [{ name: startFile, debugName: "start" }] },
      },
    },
  },
  // As modules, so that the AI is a file of its own, which only comes when somebody chooses it.
  worker: { format: "es", plugins: () => [shorterShaders()] },
});
