import { writeFile } from "node:fs/promises";
import { test } from "@playwright/test";

const list = () => (async () => {
  const names: string[] = [];
  for await (const name of ((await navigator.storage.getDirectory()) as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(name);
  return { names, databases: (await indexedDB.databases()).length, local: localStorage.length };
})();

for (const turn of [1, 2])
  test(`private folder ${turn}`, async ({ page }) => {
    await page.goto("/");
    console.log("LOOK start", turn, JSON.stringify(await page.evaluate(list)));
    await page.evaluate(async (turn) => {
      localStorage.setItem("mark", "1");
      await (await navigator.storage.getDirectory()).getFileHandle(`from-test-${turn}`, { create: true });
    }, turn);
    console.log("LOOK end", turn, JSON.stringify(await page.evaluate(list)));
  });

test("drop", async ({ page }) => {
  await page.goto("/");
  const path = test.info().outputPath("Lake days.QUILTO");
  await writeFile(path, Buffer.alloc(5000, 1));
  await page.evaluate(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.id = "look";
    document.body.append(input);
  });
  await page.locator("#look").setInputFiles(path);
  console.log("LOOK drop", JSON.stringify(await page.evaluate(async () => {
    const answers: unknown[] = [];
    for (const [kind, file] of [["memory", new File([new Uint8Array(5000)], "Lake days.QUILTO")], ["disk", document.querySelector<HTMLInputElement>("#look")!.files![0]!]] as const) {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(file);
      let before: unknown;
      await new Promise<void>((resolve) => {
        document.body.addEventListener("drop", (event) => {
          event.stopImmediatePropagation();
          const items = [...event.dataTransfer!.items];
          const entry = items[0]?.webkitGetAsEntry() as FileSystemFileEntry | null | undefined;
          const direct = items[0]?.getAsFile();
          before = { types: [...event.dataTransfer!.types], count: items.length, kind: items[0]?.kind, entry: entry && { name: entry.name, isFile: entry.isFile, isDirectory: entry.isDirectory }, direct: direct && [direct.name, direct.size] };
          if (!entry) return resolve();
          entry.file((found) => { Object.assign(before as object, { found: [found.name, found.size] }); resolve(); }, (error) => { Object.assign(before as object, { error: `${error.name} ${error.message}` }); resolve(); });
        }, { once: true });
        document.body.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
      });
      answers.push([kind, before]);
    }
    return answers;
  })));
});
