import { expect, test } from "vitest";
import { startingChoices } from "../src/collage-choices.ts";
import { packCollageFile, readCollageFile, UnusableFile } from "../src/collage-file.ts";
import { KEPT_FORMAT } from "../src/kept-collage.ts";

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
  expect(await problemOf(fileWith({ collage: { ...collage, format: KEPT_FORMAT + 1 }, pictures: [] }))).toBe("newer");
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

test("a type that is no image's and a wrong date are not taken over", async () => {
  const { pictures } = await readBlob(fileWith({ collage, pictures: [{ ...picture, type: "text/html", lastModified: "today" }] }, "12345"));
  expect(pictures[0]).toMatchObject({ type: "", lastModified: 0 });
});
