import { it } from "vitest";
import type { Photo } from "@quilto/engine";
import { collageFrom, startingChoices } from "../src/collage-choices.ts";
import { createEditing } from "../src/editing.ts";
import { createShowEverybody } from "../src/everybody.ts";
import { createFreeform } from "../src/freeform.ts";
import { createLayoutPlaces } from "../src/layout-places.ts";
import type { PhotoLibrary } from "../src/photo-library.ts";
it("time", () => {
  for (const [count, share] of [[12, 4], [30, 4], [60, 4], [60, 2.2], [120, 4], [240, 4], [480, 8], [1000, 8]] as const) for (const careful of [false, true]) {
    let last = 5; const random = () => (last = (last * 48271) % 2147483647) / 2147483647;
    const group: Photo[] = Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: [1500, 1000, 1333][i % 3]!, height: [1000, 1500, 1000][i % 3]! }));
    const photosOf = (ids: readonly string[]) => ids.map((id) => group[Number(id)]!);
    const editing = createEditing({ ...startingChoices, photoIds: group.map(({ id }) => id) }, () => {});
    const places = createLayoutPlaces();
    const make = (missingIn: Parameters<typeof createFreeform>[2]["missingIn"]) => createFreeform(editing, places, { photos: group, photosOf: ({ photoIds }: { photoIds: readonly string[] }) => photosOf(photoIds), missingIn, collage: collageFrom(editing.choices, count), view: { scale: 1, offsetX: 0, offsetY: 0 }, windowWidth: 1200 } as never);
    const usual = make(() => []);
    const face = (x: number) => ({ x, y: 0.3, width: 0.12, height: 0.2, left: x - .06, top: .2, right: x + .06, bottom: .4 });
    const { missingIn } = createShowEverybody(places, usual, { photosOf } as Partial<PhotoLibrary> as PhotoLibrary, () => ({ zoom: 1, faces: [face(0.35), face(0.65)] }) as never);
    usual.start();
    const { arrangement } = usual;
    editing.change("Move", { arrangement: { ...arrangement, tiles: arrangement.tiles.map((tile, i) => (i % share < 1 ? { ...tile, x: tile.x + (random() - 0.5) * tile.width, y: tile.y + (random() - 0.5) * tile.height } : tile)) } });
    let calls = 0;
    const freeform = make(careful ? (c, a) => (calls++, missingIn(c, a)) : () => []);
    const times = ["Square", "Post 4:5", "A4 print", "Story 9:16"].map((size) => { const start = performance.now(); const got = freeform.arrangementIn(editing.choices, { ...editing.choices, size } as never); return `${(performance.now() - start).toFixed(0)}${got === editing.choices.arrangement ? "(none)" : ""}`; });
    console.log("OUT", count, "photos, 1 of", share, "moved", careful ? `with faces, ${calls} looks` : "without", times.join(" "), "ms");
  }
}, 100000);
