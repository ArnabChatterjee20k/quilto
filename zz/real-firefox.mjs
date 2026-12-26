// The Firefox that people have, told what to do through WebDriver BiDi.
import { spawn } from "node:child_process"; import { createServer } from "node:http"; import { mkdtempSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
const html = `<!doctype html><title>plain</title><h1 style="margin:0;height:300px">Hello</h1><script>const ask = (e) => e.preventDefault(); addEventListener("beforeunload", ask)</script>`;
createServer((q, r) => { r.setHeader("content-type", "text/html"); r.setHeader("cache-control", "no-store"); r.end(html); }).listen(4500);
const fox = spawn(process.env.FIREFOX ?? "firefox", ["--headless", "--remote-debugging-port", "9333", "--profile", mkdtempSync(join(tmpdir(), "fox-")), "about:blank"], { stdio: ["ignore", "inherit", "pipe"] });
await new Promise((done) => fox.stderr.on("data", (d) => String(d).includes("WebDriver BiDi listening") && done()));
const ws = new WebSocket("ws://127.0.0.1:9333/session"); await new Promise((a, b) => { ws.onopen = a; ws.onerror = b; });
let id = 0; const open = new Map(); const seen = [];
ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { open.get(m.id)(m); open.delete(m.id); } else { seen.push(m.method); if (m.method === "browsingContext.userPromptOpened") void send("browsingContext.handleUserPrompt", { context: m.params.context, accept: false }); } };
const send = (method, params) => new Promise((done) => { const n = ++id; open.set(n, done); ws.send(JSON.stringify({ id: n, method, params })); });
const wait = (ms) => new Promise((d) => setTimeout(d, ms));
const session = await send("session.new", { capabilities: { alwaysMatch: { unhandledPromptBehavior: { beforeUnload: "ignore", default: "ignore" } } } });
console.log("REAL", session.result?.capabilities?.browserName, session.result?.capabilities?.browserVersion, session.error ?? "");
await send("session.subscribe", { events: ["browsingContext.userPromptOpened", "browsingContext.load"] });
const stays = { "script reload": (c) => run(c, "setTimeout(() => location.reload())"), "script address": (c) => run(c, "setTimeout(() => (location.href = '/other'))"), "reload button": (c) => void send("browsingContext.reload", { context: c }), "closing the tab": (c) => void send("browsingContext.close", { context: c, promptUnload: true }) };
const thens = { "location.reload()": "location.reload()", "location.replace(href)": "location.replace(location.href)", "location.href = href": "location.href = location.href", "history.go(0)": "history.go(0)" };
const run = (c, expression) => send("script.evaluate", { expression, target: { context: c }, awaitPromise: false });
for (const [stay, leave] of [["none", null], ...Object.entries(stays)]) for (const [then, code] of Object.entries(thens)) {
  const c = (await send("browsingContext.create", { type: "tab" })).result.context;
  await send("browsingContext.navigate", { context: c, url: "http://localhost:4500/", wait: "complete" });
  await send("input.performActions", { context: c, actions: [{ type: "pointer", id: "m", actions: [{ type: "pointerMove", x: 50, y: 50 }, { type: "pointerDown", button: 0 }, { type: "pointerUp", button: 0 }] }] });
  seen.length = 0; if (leave) await leave(c); await wait(1200); const asked = seen.includes("browsingContext.userPromptOpened");
  await run(c, "removeEventListener('beforeunload', ask); globalThis.isOld = true"); seen.length = 0;
  await run(c, `setTimeout(() => ${code})`); await wait(1200);
  const old = await run(c, "globalThis.isOld === true");
  console.log(`REAL stayed: ${stay} (asked ${asked}) | then ${then} | ${seen.includes("browsingContext.load") ? "loads" : "NOTHING"} | still the old page: ${old.result?.result?.value ?? JSON.stringify(old).slice(0, 80)}`);
  void send("browsingContext.close", { context: c });
}
fox.kill(); process.exit();
