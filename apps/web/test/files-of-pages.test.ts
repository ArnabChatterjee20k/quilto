import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pdfFile } from "../src/pdf-file.ts";
import { chooseFolder, saveFiles } from "../src/save-files.ts";
import { zipOf } from "../src/zip-file.ts";

const { signal } = new AbortController();
const textOf = async (file: Blob) => new TextDecoder("latin1").decode(await file.arrayBuffer());

describe("a ZIP with pictures", () => {
  it("has each under its name, as it is, where the list says", async () => {
    const files = [new File(["123456789"], "Été 1.png"), new File([new Uint8Array(9_000_000).fill(7)], "Été 2.png")];
    const parts: number[] = [];
    const zip = await zipOf(files, "Été.zip", signal, (part) => parts.push(part), new Date(2026, 11, 26, 17, 30, 10));
    const view = new DataView(await zip.arrayBuffer());
    const end = zip.size - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 10, true)).toBe(2);
    let entry = view.getUint32(end + 16, true);
    for (const file of files) {
      expect(view.getUint32(entry, true)).toBe(0x02014b50);
      const nameBytes = view.getUint16(entry + 28, true);
      const start = view.getUint32(entry + 42, true);
      expect(view.getUint32(start, true)).toBe(0x04034b50);
      for (const at of [entry + 46, start + 30]) expect(new TextDecoder().decode(new Uint8Array(view.buffer, at, nameBytes))).toBe(file.name);
      expect(await zip.slice(start + 30 + nameBytes, start + 30 + nameBytes + file.size).arrayBuffer()).toEqual(await file.arrayBuffer());
      if (file === files[0]) expect(view.getUint32(entry + 16, true)).toBe(0xcbf43926); // What CRC-32 gives for these nine digits.
      entry += 46 + nameBytes;
    }
    expect(entry).toBe(end);
    expect(parts.at(-1)).toBe(1);
  });

  it("ends at once when it is canceled", async () => {
    const canceling = new AbortController();
    canceling.abort();
    await expect(zipOf([new File(["x"], "a.png")], "a.zip", canceling.signal)).rejects.toThrow();
  });
});

describe("a PDF with pictures", () => {
  it("has a page for each, upright or wide as it is, and says where all is", async () => {
    const pages = [{ jpeg: new Blob(["first"]), width: 2160, height: 2700, points: 810 }, { jpeg: new Blob(["the second"]), width: 3000, height: 2000, points: 600 }];
    const text = await textOf(pdfFile(pages, "Zoë.pdf", "Zoë"));
    expect([...text.matchAll(/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map(([, width, height]) => [width, height])).toEqual([["810.00", "1012.50"], ["600.00", "400.00"]]);
    expect(text).toContain("/Title <FEFF005A006F00EB>");
    const list = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)![1]);
    const lines = text.slice(list).split("\n");
    const [, count] = lines[1]!.split(" ").map(Number);
    for (let i = 1; i < count!; i++) expect(text.slice(Number(lines[i + 2]!.slice(0, 10)))).toMatch(new RegExp(`^${i} 0 obj\n`));
    for (const [, length, content] of text.matchAll(/\/Length (\d+) >>\nstream\n([^]*?)\nendstream/g)) expect(content).toHaveLength(Number(length));
  });

  it("makes no page larger than viewers open", async () => {
    expect(await textOf(pdfFile([{ jpeg: new Blob(["x"]), width: 1000, height: 4000, points: 10_000 }], "a.pdf", "a"))).toContain("MediaBox [0 0 3600.00 14400.00]");
  });
});

describe("a folder for several files", () => {
  const inFolder = new Map<string, string>();
  const broken = { name: "" };
  const noZip = () => Promise.reject(new Error("There is a folder"));
  beforeEach(() => {
    inFolder.clear();
    broken.name = "";
    const handleOf = (name: string) => ({
      name,
      createWritable: async () => new WritableStream<Uint8Array>({
        write(bytes) {
          if (name === broken.name) throw new DOMException("Full", "QuotaExceededError");
          inFolder.set(name, inFolder.get(name)! + new TextDecoder().decode(bytes));
        },
      }),
    });
    vi.stubGlobal("window", {
      showDirectoryPicker: async () => ({
        name: "Trip",
        async getFileHandle(name: string, { create = false } = {}) {
          if (!inFolder.has(name) && !create) throw new DOMException("None", "NotFoundError");
          if (create) inFolder.set(name, "");
          return handleOf(name);
        },
        removeEntry: async (name: string) => void inFolder.delete(name),
      }),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("never replaces what is in it", async () => {
    inFolder.set("Lake 1.png", "earlier").set("Lake 1 (2).png", "earlier too");
    const folder = await chooseFolder();
    if (!folder || folder === "canceled") throw new Error("no folder");
    expect(await saveFiles([new File(["one"], "Lake 1.png"), new File(["two"], "Lake 2.png")], folder, noZip, signal, () => {})).toEqual({ kind: "saved", folder: "Trip", isZip: false });
    expect(Object.fromEntries(inFolder)).toEqual({ "Lake 1.png": "earlier", "Lake 1 (2).png": "earlier too", "Lake 1 (3).png": "one", "Lake 2.png": "two" });
  });

  it("has no empty file after one didn’t fit", async () => {
    broken.name = "Lake 2.png";
    const folder = await chooseFolder();
    if (!folder || folder === "canceled") throw new Error("no folder");
    expect(await saveFiles([new File(["one"], "Lake 1.png"), new File(["two"], "Lake 2.png")], folder, noZip, signal, () => {})).toEqual({ kind: "partly saved", folder: "Trip", count: 1, problem: { kind: "no room" } });
    expect([...inFolder.keys()]).toEqual(["Lake 1.png"]);
  });

  it("tells a person who changed their mind from a browser that doesn’t ask", async () => {
    vi.stubGlobal("window", { showDirectoryPicker: () => Promise.reject(new DOMException("No", "AbortError")) });
    expect(await chooseFolder()).toBe("canceled");
    vi.stubGlobal("window", { showDirectoryPicker: () => Promise.reject(new DOMException("No", "SecurityError")) });
    expect(await chooseFolder()).toBeUndefined();
    vi.stubGlobal("window", {});
    expect(await chooseFolder()).toBeUndefined();
  });
});
