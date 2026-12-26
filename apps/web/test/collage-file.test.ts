import { expect, test, vi } from "vitest";
import { photoFilters } from "@quilto/engine";
import { startingChoices } from "../src/collage-choices.ts";
import { packCollageFile, readCollageFile, UnusableFile } from "../src/collage-file.ts";
import { noteLeftChoices } from "../src/left-choices.ts";
import { KEPT_FORMAT, NEW_COLORS_FORMAT, NEWEST_FORMAT } from "../src/kept-collage.ts";

const collage = { format: KEPT_FORMAT, changedAt: 1234, choices: { ...startingChoices, photoIds: ["photo-0", "photo-7"], background: { kind: "image", imageId: "image-1", fit: "cover", color: [1, 1, 1, 1], blur: 0, grain: 0 } }, photoNames: ["a.jpg", "b.jpg"] } as const;
const original = new File(["original of a"], "a.jpg", { type: "image/jpeg", lastModified: 99 });
const whole = packCollageFile(collage, [{ id: "photo-0", picture: new Blob(["about a"]), original }, { id: "photo-7", picture: new Blob(["about b"]) }, { id: "image-1", original: new File(["behind"], "", { type: "image/png" }) }]);

const readBlob = (file: Blob) => readCollageFile(file.size, (start, end) => file.slice(start, end).arrayBuffer());
const problemOf = (file: Blob) => readBlob(file).then(() => "none", (error: unknown) => (error instanceof UnusableFile ? error.problem : error));

/** A file with this text, whose length can be a lie. */
function fileWith(text: unknown, rest = "", length?: number, mark = "QUILTO1\n"): Blob {
  const bytes = new TextEncoder().encode(typeof text === "string" ? text : JSON.stringify(text));
  const size = new DataView(new ArrayBuffer(4));
  size.setUint32(0, length ?? bytes.length, true);
  return new Blob([mark, size.buffer, bytes, rest]);
}

const picture = { id: "photo-0", pictureBytes: 2, originalBytes: 3, type: "image/png", lastModified: 5 };

test("a collage and its pictures come out of the file as they went in", async () => {
  const { collage: found, changedAt, pictures } = await readBlob(whole);
  expect(found).toEqual({ choices: collage.choices, photoNames: collage.photoNames, places: undefined });
  expect(changedAt).toBe(1234);
  expect(pictures.map(({ id, type, lastModified, originalBytes }) => ({ id, type, lastModified, originalBytes }))).toEqual([
    { id: "photo-0", type: "image/jpeg", lastModified: 99, originalBytes: 13 }, { id: "photo-7", type: "", lastModified: 0, originalBytes: 0 },
    { id: "image-1", type: "image/png", lastModified: expect.any(Number), originalBytes: 6 },
  ]);
  const parts = await Promise.all(pictures.map(({ start, pictureBytes, originalBytes }) => whole.slice(start, start + pictureBytes + originalBytes).text()));
  expect(parts).toEqual(["about aoriginal of a", "about b", "behind"]);
});

test("a file that was cut anywhere, or has something at its end, is damaged", async () => {
  for (let size = 0; size < whole.size; size += 1) expect(await problemOf(whole.slice(0, size)), `${size} bytes`).toBe(size < 8 ? "foreign" : "damaged");
  expect(await problemOf(new Blob([whole, "x"]))).toBe("damaged");
});

test("other files and newer ones are told apart", async () => {
  expect(await problemOf(new Blob(["\x89PNG\r\n\x1a\n and more of a picture"]))).toBe("foreign");
  expect(await problemOf(fileWith({}, "", undefined, "QUILTO2\n"))).toBe("newer");
  expect(await problemOf(fileWith({ collage: { ...collage, format: NEWEST_FORMAT + 1 }, pictures: [] }))).toBe("newer");
});

test("a file with filters that older versions don't know says so", async () => {
  const formatIn = async (file: Blob) => (JSON.parse(new TextDecoder().decode((await file.arrayBuffer()).slice(12, 12 + new DataView(await file.slice(8, 12).arrayBuffer()).getUint32(0, true)))) as { collage: { format: number } }).collage.format;
  const crisp = photoFilters.find(({ id }) => id === "crisp")!.adjustments;
  const file = packCollageFile({ ...collage, choices: { ...collage.choices, adjustments: crisp } }, [{ id: "photo-0" }, { id: "photo-7" }, { id: "image-1" }]);
  expect([await formatIn(whole), await formatIn(file)]).toEqual([KEPT_FORMAT, NEW_COLORS_FORMAT]);
  expect((await readBlob(file)).collage.choices.adjustments).toEqual(crisp);
});

test("a collage file, and what is noted while the page goes, have fonts for an older Quilto beside the new ones", async () => {
  const text = { id: "a", words: "Hi", x: 0.5, y: 0.5, width: 0.5, size: 0.1, angle: 0, font: "anton", color: [1, 1, 1, 1], align: "center", backing: { kind: "none" } } as const;
  const choices = { ...collage.choices, texts: [text] };
  const written = await packCollageFile({ ...collage, choices }, []).text();
  let noted = "";
  vi.stubGlobal("localStorage", { setItem: (_: string, value: string) => (noted = value) });
  noteLeftChoices("one", { choices, photoNames: [], places: undefined, had: [] });
  vi.unstubAllGlobals();
  for (const kept of [written, noted]) expect(kept).toContain('"font":"oswald","color":[1,1,1,1],"align":"center","backing":{"kind":"none"},"laterFont":"anton"');
});

test("what a stranger may have written is refused without reading it all", async () => {
  const wrong = [
    "not JSON", "null", "[]", {}, { collage }, { collage: null, pictures: [] }, { collage: { ...collage, choices: startingChoices }, pictures: [] },
    ...[{ ...picture, id: "photo-1" }, { ...picture, id: "../photo-0" }, { ...picture, pictureBytes: -1, originalBytes: 6 }, { ...picture, pictureBytes: 2.5 }, { ...picture, originalBytes: 1e300 }, { ...picture, originalBytes: "3" }, null]
      .map((each) => ({ collage, pictures: [each] })),
    { collage, pictures: [picture, picture] },
  ];
  for (const text of wrong) expect(await problemOf(fileWith(text, "12345")), JSON.stringify(text)).toBe("damaged");
  let mostRead = 0;
  const huge = readCollageFile(1e13, async (start, end) => {
    mostRead = Math.max(mostRead, end - start);
    return fileWith("{}", "", 4e9).slice(0, end - start).arrayBuffer();
  });
  await expect(huge).rejects.toMatchObject({ problem: "damaged" });
  expect(mostRead).toBeLessThan(100);
});

test("the text is checked before it is read", async () => {
  const parse = JSON.parse;
  let parsed = 0;
  JSON.parse = (...input) => (parsed++, parse(...input));
  try {
    const nested = (depth: number, open = "[", close = "]") => `{"collage":${JSON.stringify(collage)},"pictures":[${JSON.stringify(picture)}],"note":${open.repeat(depth)}1${close.repeat(depth)}}`;
    expect(await problemOf(fileWith(nested(19), "12345"))).toBe("none");
    expect(parsed).toBe(1);
    for (const text of [nested(20), nested(20, '{"a":', "}"), nested(20, '["\\\\",', "]"), "[".repeat(1e6)]) expect(await problemOf(fileWith(text, "12345")), text.slice(-60)).toBe("damaged");
    expect(parsed).toBe(1);
    // Brackets in words count for nothing.
    const names = ["[".repeat(500), `"${"{".repeat(500)}`, `\\"${"[".repeat(500)}\\`];
    expect((await readBlob(fileWith({ collage: { ...collage, photoNames: names.slice(1) }, pictures: [picture] }, "12345"))).collage.photoNames[0]).toBe(names[1]);
    expect(await problemOf(fileWith({ collage: { ...collage, photoNames: names }, pictures: [picture] }, "12345"))).toBe("none");
  } finally {
    JSON.parse = parse;
  }
  let mostRead = 0;
  const long = readCollageFile(1e9, async (start, end) => {
    mostRead = Math.max(mostRead, end - start);
    return fileWith("{}", "", 33_000_000).slice(0, end - start).arrayBuffer();
  });
  await expect(long).rejects.toMatchObject({ problem: "damaged" });
  expect(mostRead).toBeLessThan(100);
});

test("a type that is no image's and a wrong date are not taken over", async () => {
  const { pictures } = await readBlob(fileWith({ collage, pictures: [{ ...picture, type: "text/html", lastModified: "today" }] }, "12345"));
  expect(pictures[0]).toMatchObject({ type: "", lastModified: 0 });
});

test("a collage whose date is none or still to come was changed now", async () => {
  const dateFrom = async (changedAt: unknown) => (await readBlob(fileWith(JSON.stringify({ collage: { ...collage, changedAt: "DATE" }, pictures: [picture] }).replace('"DATE"', String(changedAt)), "12345"))).changedAt;
  const before = Date.now();
  expect(await dateFrom(before - 1)).toBe(before - 1);
  for (const date of [before + 60_000, 1e300, "1e999", 0, -5, 1.5, "null", '"today"', "{}"]) {
    const changedAt = await dateFrom(date);
    expect(changedAt >= before && changedAt <= Date.now(), `${date}`).toBe(true);
  }
});

test("only what Quilto can use is taken over", async () => {
  const strange = { ...collage, photoNames: ["x".repeat(5000), 7], note: "x", places: { shapes: [1e300] }, choices: { ...collage.choices, note: "x", margin: 1e300, lockedPhotoIds: ["photo-7", "photo-5"], captions: { "photo-0": { words: "Lake", side: "left" }, "photo-7": 3 } } };
  const { collage: found, pictures } = await readBlob(fileWith({ collage: strange, pictures: [{ ...picture, lastModified: 1e16 }] }, "12345"));
  expect(found).toEqual({ choices: { ...collage.choices, background: expect.anything(), lockedPhotoIds: ["photo-7"], captions: { "photo-0": { words: "Lake" } }, presetId: null, spacesFrom: null }, photoNames: ["x".repeat(1000), ""], places: undefined });
  expect(pictures[0]!.lastModified).toBe(0);
});

test("pictures of a size that Quilto never makes are refused before they are read", async () => {
  const problemWith = async (...sizes: Partial<typeof picture>[]) => {
    const pictures = sizes.map((each, i) => ({ ...picture, id: `photo-${i}`, ...each }));
    const start = new Uint8Array(await fileWith({ collage: { ...collage, choices: { ...startingChoices, photoIds: pictures.map(({ id }) => id) } }, pictures }).arrayBuffer());
    const size = pictures.reduce((sum, { pictureBytes, originalBytes }) => sum + pictureBytes + originalBytes, start.length);
    return readCollageFile(size, async (from, to) => {
      if (to > start.length) throw new Error("It reads a picture");
      return start.slice(from, to).buffer;
    }).then(() => "none", (error: unknown) => (error instanceof UnusableFile ? error.problem : error));
  };
  expect(await problemWith({ pictureBytes: 290_000, originalBytes: 900_000_000 }, { originalBytes: 900_000_000 })).toBe("none");
  expect(await problemWith({}, { pictureBytes: 310_000 })).toBe("damaged");
  expect(await problemWith({}, { originalBytes: 1_100_000_000 })).toBe("damaged");
  expect(await problemWith(...Array.from({ length: 4000 }, () => ({ pictureBytes: 290_000 })))).toBe("damaged");
});
