/**
 * Opens the built app on Linux and checks what only its window can get wrong. Needs WebKitWebDriver, Python and a screen, or
 * xvfb-run: xvfb-run npm run check:window -w @quilto/desktop
 * With `debug` it opens the debug app, which must have been built with test/reach-network.js in apps/web/dist.
 */
import { execFileSync, spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

const PROFILE = process.argv[2] ?? "release";
const APP = resolve(import.meta.dirname, "../src-tauri/target", PROFILE, "quilto-desktop");
let port = await freePort();
const MARK_BYTES = 100;
const WINDOWS = join(import.meta.dirname, "close-window.py");
/** Easy to tell apart, also after JPEG changed them a little. */
const COLORS = [[208, 32, 32], [32, 80, 208], [32, 160, 64], [208, 160, 32], [128, 32, 192], [32, 176, 176]] as const;

declare global {
  interface Window {
    savedFile?: Blob;
    folderChosen?: string;
    saving?: Promise<string>;
    /** What the page said to the console, and its errors. */
    messages?: string[];
    /** Why the app didn't keep small copies. */
    refused?: string[];
  }
}

const folder = await mkdtemp(join(tmpdir(), "quilto-window-"));
/** Not searched for what is left of photos. */
const outside = await mkdtemp(join(tmpdir(), "quilto-files-"));
// A second start finds the open window over this. A computer without a screen has none, and one with a screen can have a Quilto that is in use.
const bus = spawn("dbus-daemon", ["--session", "--nofork", "--print-address"], { stdio: ["ignore", "pipe", "ignore"] });
const busAddress = String((await once(bus.stdout, "data"))[0]).trim();
/** Where the dialog for a folder starts. */
await writeFile(join(folder, "user-dirs.dirs"), `XDG_PICTURES_DIR="${outside}"\n`);
const appEnvironment = { ...process.env, XDG_DATA_HOME: folder, XDG_CACHE_HOME: folder, XDG_CONFIG_HOME: folder, DBUS_SESSION_BUS_ADDRESS: busAddress };
const startDriver = (graphics = {}) => spawn("WebKitWebDriver", [`--port=${port}`], {
  cwd: outside, // Where the dialog for a file starts.
  stdio: "ignore",
  env: { ...appEnvironment, TAURI_AUTOMATION: "true", TAURI_WEBVIEW_AUTOMATION: "true", ...graphics },
});
let driver = startDriver();
/** Counts who reaches it. A real site could also be out of reach because this computer is offline. */
let visits = 0;
const site = createServer((_, response) => void (visits++, response.end("Hello"))).listen(0, "127.0.0.1");
let session = "";
let screen: ChildProcess | undefined;
/** For when something goes wrong. */
const seenPictures: string[] = [];
const messages: string[] = [];
/** The app ends a moment after its session. While it ends, it has no command line any more, but its driver still has it. */
const hasEnded = () => until(async () => {
  for (const which of [["-f", `^${APP}`], ["-x", "-P", String(driver.pid), "quilto-desktop"]]) {
    try {
      execFileSync("pgrep", which);
      return false;
    } catch {} // There is none.
  }
  return true;
}, "the app before this one doesn't end");
const open = async (...args: string[]) => {
  await hasEnded(); // Until then, a new one would only hand over to it.
  const { sessionId } = await ask("POST", "/session", { capabilities: { alwaysMatch: { "webkitgtk:browserOptions": { binary: APP, args } } } });
  session = `/session/${sessionId}`;
  await ask("POST", `${session}/timeouts`, { script: 60_000 });
  await until(() => inPage(() => document.querySelector("#choose-photos") !== null), "the page didn't open");
  await inPage(() => {
    window.messages = [];
    const note = (kind: string, text: unknown) => window.messages!.push(`${(performance.now() / 1000).toFixed(1)} s ${kind}: ${text}`);
    for (const kind of ["warn", "error"] as const) {
      const say = console[kind];
      console[kind] = (...words) => {
        note(kind, words.join(" "));
        say(...words);
      };
    }
    addEventListener("error", ({ message }) => note("error", message));
    addEventListener("unhandledrejection", ({ reason }) => note("unhandled", reason));
  });
};
const isKeptWhole = () => inPage(() => document.querySelector("#keeping")!.textContent === "Kept on this device");
const problems: string[] = [];
const expect = (isRight: boolean, problem: string) => void (isRight || problems.push(problem));

try {
  await driverAnswers();
  const saysThatItStarts = once(spawn("python3", [join(import.meta.dirname, "see-start.py"), "60"], { stdio: "inherit" }), "exit");
  await open();
  expect((await saysThatItStarts)[0] === 0, "the window doesn't say that Quilto is starting");
  // Then the app keeps no small copies, and nothing is wrong with it. small_copies.rs asks for as much.
  const roomAtStart = await inPage(() => window.roomToKeep!());
  if (roomAtStart < 100_000_000) throw new Error(`There is not enough room on the disk for this check. Quilto may use ${Math.floor(roomAtStart / 1e6)} MB of it, and it needs 100 MB. It leaves 5% of the disk free, but at least 2 GB and at most 10 GB.`);
  await inPage(() => {
    const { keep } = window.smallCopies!;
    window.refused = [];
    window.smallCopies!.keep = (...copy) => keep(...copy).catch((reason) => {
      window.refused!.push(String(reason));
      throw reason;
    });
  });

  // Six photos are drawn large enough for sharper copies, which WebKitGTK can show with wrong pixels.
  const paths = [];
  for (const [i, color] of COLORS.entries()) paths.push(await photoOf(color, `${i}.jpg`, i === COLORS.length - 1));
  await giveFiles("#choose-photos", paths);
  await until(() => inPage(() => document.querySelector("#status")!.textContent!.includes("Added 6 photos")), "the photos were not added");
  await new Promise((done) => setTimeout(done, 5000)); // Sharper copies come once the view was still for a moment.
  const seen = await colorsOf(await takePicture());
  await until(() => inPage(async () => (await window.smallCopies!.size()).count === 6), "there are not 6 small copies on the disk").catch(async (error: Error) => {
    // With "no room", the disk filled up during the check.
    throw new Error(`${error.message}. The app refused: ${(await inPage(() => window.refused!)).join(", ") || "none"}`);
  });
  for (const color of COLORS) expect(seen.has(String(nearest(color))), `the photo in rgb(${color}) is not shown`);

  // Sharper copies can hide thumbnails that are black (#1140). The presets are drawn with thumbnails alone.
  const seenInPresets = await colorsOf(await inPage(() => document.querySelector<HTMLCanvasElement>("#preset-strip canvas")!.toDataURL().split(",")[1]!));
  for (const color of COLORS) expect(seenInPresets.has(String(nearest(color))), `the photo in rgb(${color}) is not shown in the first preset`);

  // In the list they are larger than their thumbnails, also in a small window.
  const pressInPage = (label: string) => inPage((label) => [...document.querySelectorAll("button")].find((button) => button.textContent!.trim() === label && button.checkVisibility())!.click(), label);
  await pressInPage("All photos");
  await new Promise((done) => setTimeout(done, 5000));
  const seenInList = await colorsOf(await takePicture());
  for (const color of COLORS) expect(seenInList.has(String(nearest(color))), `the photo in rgb(${color}) is not shown in the list`);
  await pressInPage("Done");

  // The face finder comes with the app. What it found is kept with the photo.
  const facesOfPhotos = () => inPage(async () => {
    const files = await new Promise<Blob[]>((tell, fail) => {
      const opening = indexedDB.open("quilto");
      opening.onerror = () => fail(opening.error);
      opening.onsuccess = () => {
        const pictures = opening.result.transaction("pictures").objectStore("pictures").getAll();
        pictures.onsuccess = () => {
          opening.result.close();
          tell(pictures.result);
        };
      };
    });
    const texts = await Promise.all(files.map((file) => file.text()));
    return texts.flatMap((text) => /"faces":\[(\{?)/.exec(text)?.[1] ?? []);
  });
  await until(async () => (await facesOfPhotos()).length === COLORS.length, "faces were not looked for in all photos");
  expect((await facesOfPhotos()).filter((start) => start === "{").length === 1, "the only face was not found, or others were");

  const stored = await inPage(async () => (await navigator.storage.getDirectory()).kind);
  expect(stored === "directory", "there is no private storage");

  const room = await inPage(() => window.roomToKeep!());
  expect(Number.isInteger(room), `the room on the disk is ${room}`);

  // WebKitGTK has WebGL2 only on the page, so the page has to draw all that isn't a plain color.
  await inPage(() => {
    document.querySelector<HTMLElement>("aside details:has(#background-tab) > summary")!.click();
  });
  const behind = await photoOf([240, 200, 40], "behind.jpg");
  for (const [tab, colors] of [["gradient", undefined], ["pattern", undefined], ["photo", COLORS], ["image", [[240, 200, 40]]]] as const) {
    await inPage((name) => document.querySelector<HTMLElement>(`#background-tab [value=${name}]`)!.click(), tab);
    if (tab === "image") await giveFiles("#background-file", [behind]);
    await until(() => inPage(() => {
      const swatches = [...document.querySelectorAll<HTMLCanvasElement>("#background-choices canvas")];
      return swatches.length > 0 && swatches.every((canvas) => canvas.getContext("2d")!.getImageData(48, 48, 1, 1).data[3]! > 0);
    }), `a swatch in the tab ${tab} stays empty`);
    const shown = await inPage(async () => {
      const input = document.querySelector<HTMLInputElement>("#background-choices input")!;
      input.click();
      await new Promise((done) => setTimeout(done, 500));
      const swatch = input.closest("label")!.querySelector("canvas")!;
      return [...swatch.getContext("2d")!.getImageData(0, 0, swatch.width, swatch.height).data];
    });
    const { inMargin: saved, width, took } = await save();
    console.log(`${tab}: saved ${width} pixels wide in ${took} ms`);
    const seenInSwatch: readonly (readonly number[])[] = colors ?? pixelsOf(shown);
    const wrong = pixelsOf(saved).filter((pixel) => !seenInSwatch.some((color) => isNear(pixel, color)));
    expect(wrong.length === 0, `the saved ${tab} has ${wrong.length} pixels in other colors, such as rgb(${wrong[0]})`);
    if (!colors) expect(new Set(pixelsOf(saved).map(String)).size > 1, `the saved ${tab} has only one color`);
  }

  // A text needs a font file, on the page and in the worker that saves.
  await inPage(() => {
    document.querySelector<HTMLElement>("#text-section > summary")!.click();
    document.querySelector<HTMLElement>("#add-text")!.click();
    const words = document.querySelector<HTMLTextAreaElement>("#text-words")!;
    words.value = "Summer 2026";
    words.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await until(() => inPage(() => [...document.fonts].some(({ family, status }) => family.includes("quilto-") && status === "loaded")), "the font of a text was not loaded");

  // What the page must not be able to do.
  const address = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`;
  await inPage((url) => fetch(url, { mode: "no-cors" }).then(() => {}, () => {}), address);
  expect(visits === 0, "the page reached the network");
  if (PROFILE === "debug") { // An installer has no such file, and the page would write an error.
    const worker = await inPage((url) => new Promise<string>((tell) => {
      const started = new Worker("/reach-network.js");
      started.onmessage = ({ data }) => tell(data);
      started.onerror = () => tell("not started");
      started.postMessage(url);
    }), address);
    expect(worker === "refused", `the worker that tries the network: ${worker}`);
    expect(visits === 0, "a worker reached the network");
  }
  expect(await inPage((url) => new FontFace("Another", `url(${url}font.woff2)`).load().then(() => false, () => true), address), "a font came from another site");
  expect(visits === 0, "a font reached the network");
  const rulesOf = (path: string) => inPage(async (at) => (await fetch(at)).headers.get("content-security-policy") ?? "", path);
  const scripts = await inPage(() => performance.getEntriesByType("resource").map(({ name }) => name).filter((name) => name.endsWith(".js")));
  for (const path of ["/", ...scripts]) expect((await rulesOf(path)).includes("connect-src 'self'"), `${path} comes without the rules`);
  expect(await inPage(() => document.querySelector<HTMLInputElement>("#choose-photos")!.accept.endsWith(".quilto")), "the page's own script was refused, so no photos can be chosen");
  for (const command of ["plugin:dialog|open", "plugin:dialog|save", "plugin:event|listen", "plugin:window|close"]) {
    const answer = await inPage((name) => (window as any).__TAURI_INTERNALS__.invoke(name, {}).then(() => "allowed", String), command);
    expect(answer.includes("not allowed"), `${command} is not refused: ${answer}`);
  }
  await inPage(() => void (location.href = "https://example.com/"));
  await new Promise((done) => setTimeout(done, 1000));
  expect(await inPage(() => location.host === "localhost"), "the page opened another site");

  for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection"]) expect(await inPage((unused) => !(unused in window), name), `the page has ${name}`);

  // The next day it has to be complete, so that it can be saved without the files.
  await until(isKeptWhole, "the photos were not kept whole");
  const photos = await Promise.all(paths.map((path) => readFile(path)));
  const image = await readFile(behind);
  const marks = photos.map((photo) => photo.subarray(-MARK_BYTES));
  await endSession();
  for (const path of [...paths, behind]) await rm(path);
  await open();
  await until(() => inPage(() => document.querySelector("#photo-count")?.textContent === "6 photos"), "the collage was not kept");
  await until(isKeptWhole, "the collage came back without its whole photos");

  // The app asks one thing at a time. Another question would cover the first, or not react.
  const titles = () => execFileSync("python3", [WINDOWS], { encoding: "utf8" }).trim().split("\n");
  const isAsked = () => titles().filter((title) => title === "Quilto").length === 2;
  await inPage(() => {
    window.onbeforeunload = (event) => event.preventDefault(); // As if something would be lost.
  });
  closeTopmost("Quilto");
  await until(async () => isAsked(), "the app doesn't ask before it closes");
  await inPage(() => {
    window.saveFile!(new File(["picture"], "collage.png"), "collage.png", new AbortController().signal).then((folder) => (window.folderChosen = folder ?? "none"));
  });
  await new Promise((done) => setTimeout(done, 2000));
  expect(!titles().includes("Save File"), "a finished picture asks for its file while the app asks whether to close");
  const saveNow = (name: string) => inPage((name) => window.saveFile!(new File(["picture"], name), name, new AbortController().signal).then(() => "saved", (error: DOMException) => error.name), name);
  expect(await saveNow("second.png") === "UnknownError", "a second picture is not refused while the first waits for its file");
  closeTopmost("Quilto"); // The question, which keeps the app open.
  await until(async () => titles().includes("Save File"), "the picture doesn't ask for its file after the app stays open");
  closeTopmost("Quilto");
  await new Promise((done) => setTimeout(done, 2000));
  expect(!isAsked(), "the app asks whether to close while the picture asks for its file");
  closeTopmost("Save File");
  await until(() => inPage(() => window.folderChosen === "none"), "the picture's dialog doesn't close");
  for (const name of ["", "a\0b.png"]) expect(await saveNow(name) === "UnknownError", `${JSON.stringify(name)} is not refused as a file name`);
  await inPage(() => {
    window.onbeforeunload = null;
  });
  const { width, news } = await save();
  expect(news === "Your picture is now in Pictures", `after a restart it says: ${news}`);
  console.log(`after a restart: saved ${width} pixels wide`);
  await inPage(() => [...document.querySelectorAll<HTMLElement>("[data-small-copies] button")].at(-1)!.click());
  await until(() => inPage(async () => (await window.smallCopies!.size()).count === 0), "the small copies are still there");

  // When only the answer to a request is lost, Tauri sends the request again, so the app gets it twice.
  const loadAgain = async () => {
    await ask("POST", `${session}/refresh`, {});
    await until(() => inPage(() => document.querySelector("#choose-photos") !== null && window.smallCopies !== undefined).catch(() => false), "the page doesn't load again");
  };
  const loseAnswer = (to: { command: string; time: number }) => inPage(({ command, time }) => {
    const { fetch } = window;
    let count = 0;
    window.fetch = async (...request) => {
      const answer = await fetch(...request);
      if (String(request[0]).includes(command) && ++count === time) throw new TypeError("Load failed");
      return answer;
    };
  }, to);
  const agreeTo = async (title: string, what: string, ...by: readonly "open"[]) => {
    await until(async () => titles().includes(title), `${what} doesn't ask where it should go`);
    await until(async () => {
      if (!titles().includes(title)) return true;
      execFileSync("python3", [join(import.meta.dirname, "press-enter.py"), title, ...by]); // Too early, it does nothing.
      await new Promise((done) => setTimeout(done, 1000));
      return false;
    }, `the dialog doesn't take a place for ${what}`);
  };
  const size = 10_000_000; // Three parts.
  const right = Buffer.from(Uint8Array.from({ length: size }, (_, i) => Math.imul(i, 2_654_435_761) >>> 24));
  for (const [name, command, time] of [
    ["first.png", "write_picture", 1], ["middle.quilto", "write_picture", 2], ["last.quilto", "write_picture", 3], ["end.jpg", "finish_picture", 1],
  ] as const) {
    await loadAgain();
    await loseAnswer({ command, time });
    await inPage(({ name, size }) => {
      const file = new Blob([Uint8Array.from({ length: size }, (_, i) => Math.imul(i, 2_654_435_761) >>> 24)]);
      window.saving = window.saveFile!(file, name, new AbortController().signal).then((folder) => `saved in ${folder}`, String);
    }, { name, size });
    await agreeTo("Save File", name);
    const answer = await inPage(() => window.saving!);
    const saved = await readFile(join(outside, name)).catch(() => Buffer.alloc(0));
    expect(answer === `saved in ${basename(outside)}` && saved.equals(right), `with a lost answer, ${name} has ${saved.length} bytes and the page says: ${answer}`);
  }
  // Several pages go into one folder and replace nothing there.
  await loadAgain();
  await loseAnswer({ command: "open_in_folder", time: 1 });
  await writeFile(join(outside, "Trip 1.png"), "earlier");
  await inPage(() => {
    window.saving = window.chooseFolder!().then(async (folder) => {
      for (const name of ["Trip 1.png", "Trip 2.png", "../Trip 3.png"]) await folder!.write(new File([name], name), new AbortController().signal, () => {}).catch(() => (document.title = `not ${name}`));
      return `${folder!.name}, ${document.title}`;
    }, String);
  });
  await agreeTo("Choose a folder", "the pages", "open");
  const pages = await inPage(() => window.saving!);
  const written = await Promise.all(["Trip 1.png", "Trip 1 (2).png", "Trip 2.png", "../Trip 3.png"].map((name) => readFile(join(outside, name), "utf8").catch(() => "none")));
  expect(`${pages}: ${written.join()}` === `${basename(outside)}, not ../Trip 3.png: earlier,Trip 1.png,Trip 2.png,none`, `after saving pages the page says ${pages}, and the files have: ${written.join()}`);

  await loadAgain();
  await loseAnswer({ command: "keep_small_copy", time: 1 });
  const twice = await inPage(async () => {
    await window.smallCopies!.keep("twice", Uint8Array.of(1, 2));
    return [(await window.smallCopies!.size()).count, ...new Uint8Array(await window.smallCopies!.read("twice"))].join();
  });
  expect(twice === "1,1,2", `with a lost answer, the small copy comes back as ${twice}`);
  await inPage(() => window.smallCopies!.removeAll());

  // After a failed request, Tauri sends bytes as lists of numbers until the window closes. All that follows here goes that way.
  const cameBack = await inPage(async () => {
    const { fetch } = window;
    window.fetch = () => Promise.reject(new TypeError("Load failed"));
    await window.roomToKeep!();
    window.fetch = fetch;
    const kept = await window.smallCopies!.keep("a copy", Uint8Array.of(0, 255)).then(() => "kept", String);
    return [kept, ...new Uint8Array(await window.smallCopies!.read("a copy"))].join();
  });
  expect(cameBack === "kept,0,255", `after a failed request, a small copy comes back as ${cameBack}`);

  // A collage file opens with a second start, which only tells the window that is open, and with a first one.
  const collageFile = join(outside, "Lake days.quilto");
  await writeFile(collageFile, Buffer.from(await collageAsFile(), "base64"));
  const isEmpty = () => inPage(() => !document.body.hasAttribute("data-opening") && document.querySelector("#open-collage-file")!.checkVisibility()).catch(() => false);
  const hasSix = () => inPage(() => document.querySelector("#photo-count")?.textContent === "6 photos").catch(() => false);
  const startSecond = async (path: string) => {
    const [code] = await once(spawn(APP, [path], { env: appEnvironment, stdio: "ignore" }), "exit");
    expect(code === 0, `a second start with ${path} ended with ${code}`);
    expect(titles().filter((title) => title === "Quilto").length === 1, "a second start opened another window");
  };
  const readsFile = (file: number) => inPage((file) => (window as any).__TAURI_INTERNALS__.invoke("read_collage_file", { file, start: 0, end: 4 }).then(() => true, () => false), file);
  expect(!(await readsFile(0)) && !(await readsFile(1)), "the page can read a file that nobody opened");
  await inPage(() => document.querySelector<HTMLElement>("#new-collage")!.click());
  await until(isEmpty, "New doesn't lead to the start page");
  await startSecond(collageFile);
  await until(hasSix, "a second start with a collage file doesn't open it");
  await until(isKeptWhole, "the collage from the file is not kept whole");
  await writeFile(join(outside, "broken.quilto"), "QUILTO1\nbroken");
  await startSecond(join(outside, "broken.quilto"));
  const problem = () => inPage(() => document.querySelector("#open-file-text")!.textContent!);
  await until(async () => (await problem()) === "It is damaged, or a part of it is missing.", "a damaged file gets no message");
  await inPage(() => document.querySelector<HTMLElement>("#stop-opening-file")!.click());
  expect(await hasSix(), "a damaged file closes the open collage");

  // Undo ends when the window closes, so nothing of the photos stays on the disk, and there is nothing to ask.
  expect((await filesWith(marks)).length >= paths.length, "the photos are not found on the disk while they are kept");
  await inPage(() => document.querySelector<HTMLElement>("#new-collage")!.click());
  const listed = () => inPage(() => document.querySelector("#kept-collages li")?.textContent ?? "").catch(() => ""); // The page starts again.
  await until(async () => (await listed()).includes("6 photos"), "New doesn't lead to the earlier collage");
  await inPage(() => document.querySelector<HTMLElement>("#kept-collages li button:last-child")!.click());
  await until(async () => (await listed()).includes("Deleted"), "the collage can't be deleted");
  closeTopmost("Quilto");
  await until(() => inPage(() => false).catch(() => true), "the window asks after deleting the collage, or doesn't close");
  const left = await filesWith(marks);
  expect(left.length === 0, `after deleting the collage and closing, photos are still in ${left}`);

  // The first start with a file, on a computer where everything of the collage is gone.
  await ask("DELETE", session).catch(() => {}); // Its window is closed already.
  await open(collageFile);
  await until(hasSix, "starting with a collage file doesn't open it");
  await until(isKeptWhole, "the collage from the file is not kept whole after a start");
  await expectOriginals("a start with the file");
  for (const how of ["choosing the file", "dropping it"]) {
    await endSession();
    await hasEnded();
    for (const name of await readdir(folder)) await rm(join(folder, name), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    await open();
    if (how === "choosing the file") await giveFiles("#choose-collage-file", [collageFile]);
    else {
      // The driver can't drag a file. The page gets it from a field of its own, so it is one on the disk, too.
      await inPage(() => document.body.append(Object.assign(document.createElement("input"), { type: "file", id: "to-drop" })));
      await giveFiles("#to-drop", [collageFile]);
      await inPage(() => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(document.querySelector<HTMLInputElement>("#to-drop")!.files![0]!);
        document.body.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
      });
    }
    await until(hasSix, `${how} doesn't open it`);
    await until(isKeptWhole, `the collage is not kept whole after ${how}`);
    await expectOriginals(how);
  }

  /** Each photo is kept with its own bytes. WebKit tells what it really stored only after a restart. */
  async function expectOriginals(how: string): Promise<void> {
    await endSession();
    await open();
    await until(hasSix, `after ${how}, the collage was not kept`);
    const originals = await inPage(async () => {
      const files = await new Promise<Blob[]>((tell, fail) => {
        const opening = indexedDB.open("quilto");
        opening.onerror = () => fail(opening.error);
        opening.onsuccess = () => {
          const all = opening.result.transaction("originals").objectStore("originals").getAll();
          all.onsuccess = () => {
            opening.result.close();
            tell(all.result);
          };
        };
      });
      return Promise.all(files.map(async (file) => {
        let text = "";
        for (const byte of new Uint8Array(await file.arrayBuffer())) text += String.fromCharCode(byte);
        return btoa(text);
      }));
    });
    const kept = originals.map((base64) => Buffer.from(base64, "base64"));
    const given = [...photos, image]; // It is behind the collage.
    const wrong = given.filter((file) => !kept.some((original) => original.equals(file)));
    expect(wrong.length === 0 && kept.length === given.length, `after ${how}, ${wrong.length} files are not kept as they are: they have ${kept.map(({ length }) => length)} bytes instead of ${given.map(({ length }) => length)}`);
  }

  // With graphics from before WebGL2, a message comes instead of the start screen.
  await endSession();
  session = "";
  await hasEnded();

  // The person closes the window and starts Quilto again at once, the last time with a file.
  for (const name of await readdir(folder)) await rm(join(folder, name), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  const isOpen = () => titles().includes("Quilto");
  const start = (...files: string[]) => spawn(APP, files, { cwd: outside, env: appEnvironment, stdio: "ignore" });
  const running = () => {
    try {
      return execFileSync("pgrep", ["-f", `^${APP}`], { encoding: "utf8" }).trim().split("\n");
    } catch {
      return []; // There is none.
    }
  };
  // Xvfb starts over when its last window goes, and has no screen for a moment.
  screen = spawn("python3", ["-c", "import ctypes, time; ctypes.CDLL('libX11.so.6').XOpenDisplay(None); time.sleep(3600)"], { stdio: "ignore" });
  start();
  await until(async () => isOpen(), "a start without the driver opens no window");
  const closeAndStart = async (delay: number, files: readonly string[]): Promise<void> => {
    await new Promise((done) => setTimeout(done, 4000)); // Until the page can answer.
    const before = running();
    closeTopmost("Quilto");
    await new Promise((done) => setTimeout(done, delay));
    start(...files);
    let asks = false;
    await until(async () => {
      asks = isAsked();
      return asks || (isOpen() && !running().some((app) => before.includes(app)));
    }, `a start ${delay} ms after closing opens no window`);
    if (!asks) return;
    closeTopmost("Quilto"); // The page was too busy to say that nothing would be lost. So the app stays, and it goes once more.
    await closeAndStart(delay, files);
  };
  for (const delay of [0, 0, 20, 100, 300]) await closeAndStart(delay, []);
  await closeAndStart(0, [basename(collageFile)]);
  // The first picture of a new profile can take long, and only then the file opens.
  await until(async () => {
    for (const mark of marks) if ((await filesWith([mark])).length === 0) return false;
    return true;
  }, "a start with a file right after closing keeps nothing of it");
  await until(async () => {
    if (titles().includes("Quilto")) closeTopmost("Quilto"); // The app, or its question while it is still busy.
    await new Promise((done) => setTimeout(done, 4000));
    return running().length === 0;
  }, "the app with the file doesn't close");
  await hasEnded();
  await open();
  await until(hasSix, "a file that was opened right after closing got lost");
  await endSession();
  session = "";
  await hasEnded();
  driver.kill();
  port = await freePort();
  driver = startDriver({ MESA_GL_VERSION_OVERRIDE: "2.1", MESA_GLES_VERSION_OVERRIDE: "2.0" });
  await driverAnswers();
  await open();
  await until(() => inPage(() => document.querySelector("#no-graphics")!.checkVisibility()), "without WebGL2 there is no message");
  expect(await inPage(() => document.createElement("canvas").getContext("webgl2") === null), "there still is WebGL2, so the message wasn't tested");
  const words = await inPage(() => document.querySelector("#no-graphics")!.textContent!);
  expect(words.includes("Starting your computer again") && !words.includes("browser"), `without WebGL2 it says: ${words}`);
  // Here the page has to fail like this, once. It is only heard when the listening began before that.
  await inPage(() => {
    const expected = window.messages!.findIndex((message) => message.endsWith(" s unhandled: Error: WebGL2 is unavailable"));
    if (expected >= 0) window.messages!.splice(expected, 1);
  });
} catch (error) {
  problems.push(error instanceof Error ? error.message : String(error));
  messages.push(error instanceof Error ? `${error.stack}\n${error.cause ?? ""}` : "");
  await takePicture().catch(() => messages.push("The page gives no picture any more"));
} finally {
  if (session) await endSession().catch(() => {});
  await new Promise((done) => setTimeout(done, 1000)); // The driver ends the app a moment after its session.
  screen?.kill();
  driver.kill();
  bus.kill();
  site.close();
  await rm(outside, { recursive: true, force: true });
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); // The app may still be closing.
}
problems.push(...messages.filter((message) => / s (error|unhandled): /.test(message)).map((message) => `the page wrote ${message}`));
for (const problem of problems) console.error(`FAIL ${problem}`);
if (problems.length > 0) {
  const kept = join(import.meta.dirname, "../test-results");
  await rm(kept, { recursive: true, force: true });
  await mkdir(kept, { recursive: true });
  for (const [i, picture] of seenPictures.entries()) await writeFile(join(kept, `${i + 1}.png`), Buffer.from(picture, "base64"));
  await writeFile(join(kept, "messages.txt"), [...problems.map((problem) => `FAIL ${problem}`), ...messages].join("\n"));
  console.error(`What the page showed and said is in ${kept}`);
}
console.log(problems.length === 0 ? "The window works" : `${problems.length} problems`);
process.exitCode = problems.length === 0 ? 0 : 1;

async function takePicture(): Promise<string> {
  const picture = (await ask("GET", `${session}/screenshot`)) as string;
  seenPictures.push(picture);
  return picture;
}

async function endSession(): Promise<void> {
  messages.push(...(await inPage(() => window.messages ?? []).catch((error) => [`The page doesn't answer: ${error}`])));
  await ask("DELETE", session);
}

async function ask(method: string, path: string, body?: object): Promise<any> {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, { method, body: body && JSON.stringify(body) });
  const { value } = (await response.json()) as { value: any };
  if (value?.error) throw new Error(`${value.error}: ${value.message}`);
  return value;
}

/** Exports the collage with the dialog, and keeps the picture in the page instead of a file. */
async function save(): Promise<{ inMargin: number[]; width: number; took: number; news: string }> {
  await until(() => inPage(() => !document.querySelector<HTMLButtonElement>("#export")!.disabled), "Export stays off");
  return inPage(async () => {
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
    window.saveFile = async (file) => {
      window.savedFile = file as Blob;
      return "Pictures";
    };
    document.querySelector<HTMLElement>("#export")!.click();
    await wait(500);
    if (!document.querySelector<HTMLElement>("#share-picture")!.hidden) throw new Error("Share is offered, but the window can't share");
    const start = performance.now();
    document.querySelector<HTMLElement>("#save-picture")!.click();
    while (!("savedFile" in window)) {
      if (performance.now() - start > 50_000) throw new Error(`Nothing was saved: ${document.querySelector("#saving-result-text")!.textContent}`);
      await wait(100);
    }
    const took = Math.round(performance.now() - start);
    const picture = await createImageBitmap(window.savedFile as Blob);
    delete window.savedFile;
    while (document.querySelector<HTMLElement>("#saving-result")!.hidden) await wait(50);
    const news = document.querySelector("#saving-result-text")!.textContent!;
    const context = Object.assign(document.createElement("canvas"), { width: picture.width, height: 100 }).getContext("2d", { willReadFrequently: true })!;
    context.drawImage(picture, 0, 0);
    const inMargin = [1, 20, 40, 60, 80].flatMap((row) => [...context.getImageData(0, row, picture.width, 1).data]);
    return { inMargin, width: picture.width, took, news };
  });
}

/** Saves the collage itself, and gives the file in base64. */
async function collageAsFile(): Promise<string> {
  await until(() => inPage(() => !document.querySelector<HTMLButtonElement>("#export")!.disabled), "Export stays off");
  return inPage(async () => {
    const file = await new Promise<Blob>((resolve) => {
      window.saveFile = async (file) => (resolve((await (file as () => Promise<Blob>)())), "Collages");
      document.querySelector<HTMLElement>("#export")!.click();
      setTimeout(() => document.querySelector<HTMLElement>("#save-collage-file")!.click(), 500);
    });
    const bytes = new Uint8Array(await file.arrayBuffer());
    let text = "";
    for (let i = 0; i < bytes.length; i += 1000) text += String.fromCharCode(...bytes.subarray(i, i + 1000));
    return btoa(text);
  });
}

function closeTopmost(title: string): void {
  execFileSync("python3", [WINDOWS, title]);
}

async function filesWith(marks: readonly Buffer[]): Promise<string[]> {
  const files = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
  const contents = await Promise.all(files.map((file) => readFile(file).catch(() => Buffer.alloc(0))));
  return files.filter((_, i) => marks.some((mark) => contents[i]!.includes(mark)));
}

async function giveFiles(input: string, paths: readonly string[]): Promise<void> {
  const element = Object.values(await ask("POST", `${session}/element`, { using: "css selector", value: input }))[0];
  await ask("POST", `${session}/element/${element}/value`, { text: paths.join("\n") });
}

/** The path of a new photo in one color, or with a simple face in its middle. After it come bytes that no other file has. */
async function photoOf(color: readonly number[], name: string, hasFace = false): Promise<string> {
  const jpeg = await inPage(({ fill, hasFace }) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 1600, height: 1200 });
    const context = canvas.getContext("2d")!;
    context.fillStyle = fill;
    context.fillRect(0, 0, 1600, 1200);
    if (hasFace) {
      const oval = (x: number, y: number, across: number, down: number, color: string) => {
        context.fillStyle = color;
        context.beginPath();
        context.ellipse(800 + x * 200, 600 + y * 200, across * 200, down * 200, 0, 0, 7);
        context.fill();
      };
      const [skin, hair] = ["#8a5a3c", "#2a1c14"];
      oval(0, 1.2, 0.4, 0.7, skin);
      oval(0, -0.25, 1.02, 1.3, hair);
      oval(0, 0, 0.85, 1.15, skin);
      for (const side of [-1, 1]) {
        oval(side * 0.36, -0.32, 0.22, 0.05, hair);
        oval(side * 0.36, -0.1, 0.17, 0.09, "#ffffff");
        oval(side * 0.36, -0.1, 0.085, 0.09, hair);
      }
      oval(0, 0.25, 0.16, 0.1, "#0003");
      oval(0, 0.58, 0.32, 0.09, "#9a4038");
    }
    return canvas.toDataURL("image/jpeg").split(",")[1]!;
  }, { fill: `rgb(${color})`, hasFace });
  const path = join(folder, name);
  await writeFile(path, Buffer.concat([Buffer.from(jpeg, "base64"), randomBytes(MARK_BYTES)]));
  return path;
}

/** Runs the function in the page, so it can use nothing from here but its input. */
async function inPage<Answer, Input = undefined>(run: (input: Input) => Answer | Promise<Answer>, input?: Input): Promise<Answer> {
  const script = `const [input, done] = arguments; Promise.resolve(input).then(${run}).then((answer) => done({ answer }), (error) => done({ error: String(error) }));`;
  const { answer, error } = await ask("POST", `${session}/execute/async`, { script, args: [input ?? null] });
  if (error) throw new Error(error);
  return answer;
}

async function driverAnswers(): Promise<void> {
  await until(() => ask("GET", "/status").then(() => true, () => false), "WebKitWebDriver doesn't answer");
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  return port;
}

async function until(isTrue: () => Promise<boolean>, problem: string): Promise<void> {
  for (const end = Date.now() + 60_000; Date.now() < end; await new Promise((next) => setTimeout(next, 200))) if (await isTrue()) return;
  throw new Error(problem);
}

function nearest(color: readonly number[]): number {
  return COLORS.findIndex((other) => isNear(color, other));
}

function isNear(color: readonly number[], other: readonly number[]): boolean {
  return other.every((part, i) => Math.abs(part - color[i]!) <= 12);
}

function pixelsOf(rgba: readonly number[]): number[][] {
  return Array.from({ length: rgba.length / 4 }, (_, i) => rgba.slice(i * 4, i * 4 + 3));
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
