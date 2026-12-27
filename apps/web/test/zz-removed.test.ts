import { it } from "vitest";
import { writeFileSync } from "node:fs";
import * as now from "../src/collage-choices.ts"; import * as main from "../zz-main/src/collage-choices.ts"; import * as gap from "../zz-gap/src/collage-choices.ts";
import { peopleCutIn } from "../src/cut-faces.ts"; import { shapePlaces, usableOrder } from "@quilto/engine";
it("table", () => {
  let state = 7; const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const rows: string[] = [];
  for (const [form, count, words] of [["heart", 30], ["heart", 60], ["arrow", 20], ["letters", 60, "50"], ["star", 40], ["heart", 200], ["letters", 200, "LOVE"], ["heart", 1000], ["letters", 1000, "50"]] as const) {
    const rounds = count >= 1000 ? 10 : 100;
    const sum: Record<string, number[]> = { start: [0], main: [0, 0, 0, 0], gap: [0, 0, 0, 0], now: [0, 0, 0, 0] };
    for (let round = 0; round < rounds; round++) {
      const photos = new Map(Array.from({ length: count }, (_, i) => { const id = `photo-${i}`, [width, height] = ([[1600, 1200], [1200, 1600], [1600, 900], [1200, 1200]] as const)[Math.floor(random() * 4)]!;
        const faces = random() < 0.5 ? Array.from({ length: 1 + Math.floor(random() * 3) }, () => { const side = 0.1 + random() * 0.15; return { x: 0.05 + random() * (0.9 - side), y: 0.08 + random() * 0.45, width: side, height: side * width / height * 1.2 }; }) : undefined;
        return [id, { id, width, height, ...(faces && { crop: { zoom: 1, faces } }) }]; }));
      const photosOf = ({ photoIds }: { photoIds: readonly string[] }) => photoIds.map((id) => photos.get(id)!);
      const grid = { ...now.startingChoices, photoIds: [...photos.keys()], layout: { kind: "grid", columns: "auto" } } as any;
      const shaped = now.withShapeOrder({ ...grid, layout: { kind: "shape", form, ...(words && { words }) } }, grid, photosOf);
      const placed = (choices: any) => { const all = photosOf(choices), order = usableOrder(choices.layout.order, all.length), collage = now.collageFrom(choices, all.length); const inOrder = order.map((i) => all[i]!);
        return { ids: inOrder.map(({ id }) => id), missing: peopleCutIn({ collage, photos: inOrder, placements: Float32Array.from(shapePlaces(all, collage).flatMap(({ x, y, width, height }) => [x, y, width, height])), angles: undefined, crops: inOrder.map((p: any) => p.crop) }).missing }; };
      const before = placed(shaped); sum.start![0]! += before.missing;
      const gone = before.ids[Math.floor(random() * count)]!; const expected = before.ids.filter((id) => id !== gone);
      for (const [name, module] of Object.entries({ main, gap, now }) as [string, typeof now][]) {
        const from = performance.now(); let most = 0, last = from;
        const search = module.shapeOrderInSteps(module.withoutPhotos(shaped, new Set([gone])), shaped, photosOf);
        let step = search.next(); for (;;) { const at = performance.now(); most = Math.max(most, at - last); last = at; if (step.done) break; step = search.next(); }
        const took = performance.now() - from, after = placed(step.value);
        const s = sum[name]!; s[0]! += after.missing; s[1]! += after.ids.filter((id, i) => id !== expected[i]).length; s[2] = Math.max(s[2]!, took); s[3] = Math.max(s[3]!, most);
      }
    }
    rows.push(`${form} ${words ?? ""} ${count}: start ${(sum.start![0]! / rounds).toFixed(1)} | ` + ["main", "gap", "now"].map((name) => { const [a, b, c, d] = sum[name]!; return `${name} cut ${(a! / rounds).toFixed(1)} moved ${(b! / rounds).toFixed(1)} ms ${c!.toFixed(0)} longest part ${d!.toFixed(0)}`; }).join(" | "));
    writeFileSync("/tmp/removed.txt", rows.join("\n") + "\n");
  }
}, 3_000_000);
