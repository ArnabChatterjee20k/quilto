// Saves and cancels in plain Chromium. ATTACH=1 listens to the workers as Playwright does.
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
const { CHROME, PORT = "4491", ATTACH, TIMES = "100", SIDE = "1600", PHOTOS = "4", TOUCH, URL: address = "http://localhost:4183/" } = process.env;
const chrome = spawn(CHROME, ["--headless", "--no-sandbox", "--disable-gpu-sandbox", "--enable-unsafe-swiftshader", `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(`${tmpdir()}/cancel-again-`)}`, "--window-size=1200,800", ...(TOUCH ? ["--blink-settings=primaryPointerType=2,availablePointerTypes=2"] : []), "about:blank"], { stdio: "ignore" });
process.on("exit", () => chrome.kill("SIGKILL"));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let target;
for (let i = 0; !target && i < 100; i++) { await sleep(200); target = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).then((all) => all.find(({ type }) => type === "page"), () => undefined); }
const socket = new WebSocket(target.webSocketDebuggerUrl); await new Promise((resolve) => (socket.onopen = resolve));
let last = 0; const waiting = new Map(); const sessions = new Map();
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => { waiting.set(++last, { resolve, reject }); socket.send(JSON.stringify({ id: last, method, params, sessionId })); });
socket.onmessage = ({ data }) => {
  const { id, result, error, method, params } = JSON.parse(data);
  if (id) { const w = waiting.get(id); waiting.delete(id); return error ? w.reject(new Error(error.message)) : w.resolve(result); }
  if (method === "Target.attachedToTarget") {
    const s = params.sessionId; sessions.set(s, params.targetInfo.url.split("/").at(-1));
    for (const [m, p] of [["Runtime.enable"], ["Network.enable"], ["Runtime.runIfWaitingForDebugger"], ["Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }]]) send(m, p, s).catch(() => {});
  }
  if (method === "Target.detachedFromTarget") sessions.delete(params.sessionId);
};
const run = async (expression) => { const { result, exceptionDetails } = await send("Runtime.evaluate", { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true }); if (exceptionDetails) throw new Error(JSON.stringify(exceptionDetails).slice(0, 400)); return result.value; };
const until = async (expression, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await run(`return Boolean(${expression})`)) return true; await sleep(50); } return false; };
if (ATTACH) await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
await send("Page.enable"); await send("Page.navigate", { url: address }); await sleep(3000);
const press = (text, within = "document") => `[...${within}.querySelectorAll("button, label, summary")].find((b) => b.textContent.trim().startsWith(${JSON.stringify(text)}) && b.checkVisibility()).click();`;
const choose = (text, within) => `{ const nameOf = (r) => r.getAttribute("aria-label") ?? (r.closest("label") ?? r.labels?.[0] ?? r).textContent.trim(); const all = [...document.querySelectorAll(${JSON.stringify(within)} + " :is(input[type=radio], [role=radio])")]; const one = all.find((r) => nameOf(r).startsWith(${JSON.stringify(text)})) ?? all.find((r) => nameOf(r).includes(${JSON.stringify(text)})); if (!one) throw new Error("no " + ${JSON.stringify(text)} + " in " + all.map(nameOf)); one.click(); }`;
await run(`const files = new DataTransfer();
  for (let i = 0; i < ${PHOTOS}; i++) { const c = new OffscreenCanvas(${SIDE}, ${SIDE} * 0.75), x = c.getContext("2d"); const g = x.createLinearGradient(0, 0, c.width, c.height); g.addColorStop(0, "hsl(" + i * 80 + " " + (40 + i % 50) + "% 50%)"); g.addColorStop(1, "#124"); x.fillStyle = g; x.fillRect(0, 0, c.width, c.height); files.items.add(new File([await c.convertToBlob({ type: "image/jpeg" })], i + ".jpg", { type: "image/jpeg", lastModified: 1e12 })); }
  const input = document.querySelector('input[type=file][multiple]'); input.files = files.files; input.dispatchEvent(new Event("change", { bubbles: true }));`);
if (!(await until(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Export" && b.checkVisibility() && !b.disabled)`, 120000))) throw new Error("no Export");
await sleep(3000);
await run(press("Photo colors", `document.querySelector("aside")`)); await sleep(500);
await run(choose("Bold", "#filter-groups"));
await sleep(1500);
await run(choose("Vivid", "#photo-looks"));
await sleep(8000 + 150 * PHOTOS);
const isOurs = (pid) => { for (let p = +pid; p > 1; p = +/PPid:\s+(\d+)/.exec(readFileSync(`/proc/${p}/status`, "utf8"))[1]) if (p === chrome.pid) return true; return false; };
const threads = () => { const found = []; for (const pid of readdirSync("/proc").filter((n) => /^\d+$/.test(n))) try { if (!readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("type=renderer") || !isOurs(pid)) continue; for (const t of readdirSync(`/proc/${pid}/task`)) if (readFileSync(`/proc/${pid}/task/${t}/comm`, "utf8").startsWith("DedicatedWorker")) found.push(t); } catch {} return found; };
const files = () => run(`let n = 0; for await (const name of (await navigator.storage.getDirectory()).keys()) n += /^(picture|unfinished)/.test(name); return n;`);
const memory = (type = "renderer") => { let kb = 0; for (const pid of readdirSync("/proc").filter((n) => /^\d+$/.test(n))) try { if (readFileSync(`/proc/${pid}/cmdline`, "utf8").includes(`type=${type}`) && isOurs(pid)) kb += +/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, "utf8"))[1]; } catch {} return Math.round(kb / 1024); };
console.log(`little memory: ${await run(`return matchMedia("(pointer: coarse)").matches`)}`);
console.log(`at rest: ${threads().length} worker threads, ${memory()} MB, sessions ${sessions.size}`);
let lingering = 0, left = 0, notDetached = 0;
for (let i = 1; i <= +TIMES; i++) {
  const before = new Set(threads());
  await run(press("Export")); await sleep(150);
  await run(choose("Large print", "#export-dialog"));
  await run(choose("JPEG", "#export-dialog"));
  await run(press("Save image", `document.querySelector("#export-dialog")`));
  for (let n = 0; n < 200 && threads().filter((t) => !before.has(t)).length < 2; n++) await sleep(20);
  const most = threads().filter((t) => !before.has(t)).length;
  const wait = Math.random() * 600; await sleep(wait);
  const canceled = await run(`const b = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Cancel" && b.checkVisibility()); b?.click(); return Boolean(b);`);
  if (!canceled) { console.log(`${i}: finished before Cancel`); await sleep(1000); continue; }
  const at = Date.now(); let extra = [], n = 0;
  while (Date.now() - at < 14000) { await sleep(100); extra = threads().filter((t) => !before.has(t)); n = await files(); if (!extra.length && !n && ![...sessions.values()].some((u) => /picture-worker/.test(u))) break; }
  const open = [...sessions.values()].filter((u) => /picture-worker/.test(u)).length;
  if (extra.length) lingering++; if (n) left++; if (open > notDetached) notDetached = open;
  if (i % 20 === 0 || extra.length || n) console.log(`${i}: canceled after ${Math.round(wait)} ms, up to ${most} new threads; ${Date.now() - at} ms after Cancel: ${extra.length} still there, ${n} files, ${open} sessions not detached, ${threads().length} threads, ${memory()} MB`);
}
console.log(`memory page/graphics: ${memory()} / ${memory("gpu-process")} MB`); await run(press("Export")); await sleep(300); await run(press("Save image", `document.querySelector("#export-dialog")`)); const from = Date.now(); const isSaved = await until(`/Downloads|ready|saved/i.test(document.querySelector("#saving-result").textContent)`, 120000); console.log(`the next save: ${isSaved ? "done" : "NOT done"} after ${Date.now() - from} ms: ${(await run(`return document.querySelector("#saving-result").textContent`)).trim().replace(/\s+/g, " ").slice(0, 80)}`);
await sleep(20000); console.log(`at the end: ${threads().length} threads, ${memory()} MB`);
console.log(`RESULT attach=${Boolean(ATTACH)}: of ${TIMES}, ${lingering} with a thread that stayed, ${left} with a file that stayed, ${notDetached} sessions never detached`);
process.exit();
