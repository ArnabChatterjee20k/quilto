/**
 * Opens the built app on Linux and checks what only its window can get wrong. Needs WebKitWebDriver and a screen, or
 * xvfb-run: xvfb-run npm run check:window -w @quilto/desktop
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const APP = resolve(import.meta.dirname, "../src-tauri/target", process.argv[2] ?? "release", "quilto-desktop");
const PORT = 4478;
/** Easy to tell apart, also after JPEG changed them a little. */
const COLORS = [[208, 32, 32], [32, 80, 208], [32, 160, 64], [208, 160, 32], [128, 32, 192], [32, 176, 176]] as const;

const folder = await mkdtemp(join(tmpdir(), "quilto-window-"));
const driver = spawn("WebKitWebDriver", [`--port=${PORT}`], {
  stdio: "ignore",
  env: { ...process.env, TAURI_AUTOMATION: "true", TAURI_WEBVIEW_AUTOMATION: "true", XDG_DATA_HOME: folder, XDG_CACHE_HOME: folder },
});
let session = "";
const problems: string[] = [];
const expect = (isRight: boolean, problem: string) => void (isRight || problems.push(problem));

try {
  await until(() => ask("GET", "/status").then(() => true, () => false), "WebKitWebDriver doesn't answer");
  const { sessionId } = await ask("POST", "/session", { capabilities: { alwaysMatch: { "webkitgtk:browserOptions": { binary: APP, args: [] } } } });
  session = `/session/${sessionId}`;
  await until(() => inPage(() => document.querySelector("#choose-photos") !== null), "the page didn't open");

  // Six photos are drawn large enough for sharper copies, which WebKitGTK can show with wrong pixels.
  const paths = [];
  for (const [i, color] of COLORS.entries()) {
    const jpeg = await inPage((fill) => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 1600, height: 1200 });
      const context = canvas.getContext("2d")!;
      context.fillStyle = fill;
      context.fillRect(0, 0, 1600, 1200);
      return canvas.toDataURL("image/jpeg").split(",")[1]!;
    }, `rgb(${color})`);
    paths.push(join(folder, `${i}.jpg`));
    await writeFile(paths[i]!, Buffer.from(jpeg, "base64"));
  }
  const input = Object.values(await ask("POST", `${session}/element`, { using: "css selector", value: "#choose-photos" }))[0];
  await ask("POST", `${session}/element/${input}/value`, { text: paths.join("\n") });
  await until(() => inPage(() => document.querySelector("#status")!.textContent!.includes("Added 6 photos")), "the photos were not added");
  await new Promise((done) => setTimeout(done, 5000)); // Sharper copies come once the view was still for a moment.
  const seen = await colorsOf(await ask("GET", `${session}/screenshot`));
  for (const color of COLORS) expect(seen.has(String(nearest(color))), `the photo in rgb(${color}) is not shown`);

  const stored = await inPage(async () => (await navigator.storage.getDirectory()).kind);
  expect(stored === "directory", "there is no private storage");
  const backgroundsWork = await inPage(() => new OffscreenCanvas(1, 1).getContext("webgl2") !== null);
  expect(backgroundsWork, "a canvas away from the page has no WebGL2");

  // What the page must not be able to do.
  const reached = await inPage(() => fetch("https://example.com/", { mode: "no-cors" }).then(() => true, () => false));
  expect(!reached, "the page reached the network");
  for (const command of ["plugin:dialog|open", "plugin:dialog|save", "plugin:event|listen", "plugin:window|close"]) {
    const answer = await inPage((name) => (window as any).__TAURI_INTERNALS__.invoke(name, {}).then(() => "allowed", String), command);
    expect(answer.includes("not allowed"), `${command} is not refused: ${answer}`);
  }
  await inPage(() => void (location.href = "https://example.com/"));
  await new Promise((done) => setTimeout(done, 1000));
  expect(await inPage(() => location.host === "localhost"), "the page opened another site");
} finally {
  if (session) await ask("DELETE", session).catch(() => {});
  driver.kill();
  await rm(folder, { recursive: true, force: true });
}
for (const problem of problems) console.error(`FAIL ${problem}`);
console.log(problems.length === 0 ? "The window works" : `${problems.length} problems`);
process.exitCode = problems.length === 0 ? 0 : 1;

async function ask(method: string, path: string, body?: object): Promise<any> {
  const response = await fetch(`http://127.0.0.1:${PORT}${path}`, { method, body: body && JSON.stringify(body) });
  const { value } = (await response.json()) as { value: any };
  if (value?.error) throw new Error(`${value.error}: ${value.message}`);
  return value;
}

/** Runs the function in the page, so it can use nothing from here but its input. */
async function inPage<Answer, Input = undefined>(run: (input: Input) => Answer | Promise<Answer>, input?: Input): Promise<Answer> {
  const script = `const [input, done] = arguments; Promise.resolve(input).then(${run}).then((answer) => done({ answer }), (error) => done({ error: String(error) }));`;
  const { answer, error } = await ask("POST", `${session}/execute/async`, { script, args: [input ?? null] });
  if (error) throw new Error(error);
  return answer;
}

async function until(isTrue: () => Promise<boolean>, problem: string): Promise<void> {
  for (const end = Date.now() + 60_000; Date.now() < end; await new Promise((next) => setTimeout(next, 200))) if (await isTrue()) return;
  throw new Error(problem);
}

function nearest(color: readonly number[]): number {
  const distance = (other: readonly number[]) => Math.max(...other.map((part, i) => Math.abs(part - color[i]!)));
  return COLORS.findIndex((other) => distance(other) <= 12);
}

/** The numbers in COLORS that cover at least 1% of a screenshot. */
async function colorsOf(png: string): Promise<Set<string>> {
  const pixels = await inPage(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const context = Object.assign(document.createElement("canvas"), { width: 200, height: 125 }).getContext("2d", { willReadFrequently: true })!;
    context.imageSmoothingEnabled = false;
    context.drawImage(image, 0, 0, 200, 125);
    return [...context.getImageData(0, 0, 200, 125).data];
  }, png);
  const counts = new Map<string, number>();
  for (let i = 0; i < pixels.length; i += 4) {
    const found = String(nearest(pixels.slice(i, i + 3)));
    counts.set(found, (counts.get(found) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, count]) => count > (pixels.length / 4) * 0.01).map(([found]) => found));
}
