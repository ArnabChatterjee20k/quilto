# AGENTS.md: how to work in the Quilto repo

Quilto is a collage builder that stays smooth with 1,000 photos. It runs in the browser, with a desktop app planned. Photos never leave the device.

## Hard rules

1. **Never hold the originals decoded.** 1,000 photos at 12 MP are about 49 GB decoded. Keep the `File`, decode it in a worker straight to a small thumbnail, and close every `ImageBitmap` as soon as it is used.
2. **No DOM element per photo.** The collage is drawn with WebGL2.
3. **The engine has no DOM.** `packages/engine` is pure functions that also run in workers and Node.
4. **Pointer, wheel and slider input never waits on photo work.** Decode off the main thread, and cap the thumbnails uploaded to the GPU in one frame.
5. **Interfaces are `packages/engine/src/collage.ts` and `packages/renderer/src/renderer.ts`.** A change to either is called out in the PR.
6. **UI controls use `@ui-sdk/web`**, only in `apps/web`. Animate only `transform` and `opacity`, and honor `prefers-reduced-motion`.
7. **Follow** `.claude/skills/engineering-workflow/SKILL.md`. Visible changes also need `.claude/skills/usage-verifier/SKILL.md`.

## Layout

```
packages/engine     collage model, layouts, view math (no DOM)
packages/renderer   WebGL2 drawing and thumbnail atlas
apps/web            the app: import workers, input, UI, saving, browser tests, benchmarks
apps/desktop        the same app in a window of its own, with Tauri: see its README
crates/imaging      writes PNG and JPEG piece by piece, in Rust
crates/faces        finds where faces are in a small picture, in Rust
```

## Performance targets

- 60 fps while panning and zooming 1,000 photos on a real GPU
- Layout change under 50 ms
- No main-thread task over 50 ms during import

## Commands

```bash
npm install
npm run typecheck
npm test
npm run dev -w @quilto/web
npm run e2e -w @quilto/web
npm run check:pictures -w @quilto/web   # saved pictures against the preview
npm run check:site -w @quilto/web       # the built site (npm run build -w @quilto/web -- --base=/quilto/) in its folder of a server
npm run bench -w @quilto/web
npm run bench:keeping -w @quilto/web   # storing the collage, and opening it again
npm run bench:gpu -w @quilto/web   # in a visible window, with the real graphics card
```

Imports use `.ts` extensions. Packages export `src/index.ts`, so there is no build step in development. The crates are kept in the repo as compiled wasm, so only changing them needs Rust: run `npm run build:imaging` or `npm run build:faces` and commit the new wasm file. CI fails when one doesn't match its source. Never commit photos of people; tests draw their faces. Never use `git stash`, and stop every server and browser you start.

## Untrusted input

Photos can be broken or hostile. One bad file must not stop the others. Cap how many decodes run at once, and report failures by file name without inserting names as HTML.

## The kept collage

The browser keeps the last collage and its photos (`apps/web/src/keeping-worker.ts`). A new field of `CollageChoices` needs a reader in `kept-collage.ts`; a stored collage without it gets the usual value. Raise `KEPT_FORMAT` only when an older version would misread what is stored. What leaves the collage must also leave the storage. Take the limits for reading from what sets the value, never a copy of them. Only the person deletes: what can't be read or decoded in one visit stays stored, is named, and is tried again at the next. Where the faces are is kept in the picture's record; without it, faces are looked for once more.

## Naming

Name things after what they are to their reader. No `Helper`, `Utils`, `Manager`, `Data` or `Info`. Reuse the terms in `collage.ts`: photo, canvas, layout, placement, view.
