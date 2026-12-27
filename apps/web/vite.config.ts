import { readdirSync, readFileSync } from "node:fs";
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
      html: html.replace(/\s*<link rel="icon" href="data:," \/>/, ""),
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

/** Whoever gets the fonts gets their licenses with them, on the website and in the desktop app. */
function licensesOfFonts(): Plugin {
  const folder = `${import.meta.dirname}/src/fonts`;
  return {
    name: "licenses-of-fonts",
    apply: "build",
    generateBundle() {
      const names = (readdirSync(folder, { recursive: true }) as string[]).filter((name) => name.endsWith("-LICENSE.txt")).sort();
      this.emitFile({ type: "asset", fileName: "licenses/fonts.txt", source: names.map((name) => readFileSync(`${folder}/${name}`, "utf8").trim()).join(`\n\n${"=".repeat(60)}\n\n`) });
    },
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

export default defineConfig({ plugins: [website(), licensesOfFonts(), shorterShaders()], worker: { plugins: () => [shorterShaders()] } });
