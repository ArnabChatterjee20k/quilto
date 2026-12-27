import { expect, test } from "vitest";
import { layPrints, MOST_BY_HAND } from "../src/prints.ts";
import { collagePresets, photoArea, placeLayout, onItsPhoto, photoHeldBy, placeThings, presetsIn, stickerDrawings } from "../src/index.ts";
import type { Collage, CollageSticker, Photo, PhotoFrame, PrintsPutDown } from "../src/index.ts";

const shapes = [[900, 600], [600, 900], [800, 800], [900, 1600], [1600, 900], [1000, 750], [750, 1000]] as const;
const photos = (count: number): Photo[] => Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: shapes[i % shapes.length]![0], height: shapes[i % shapes.length]![1] }));
const canvases = [[1080, 1920], [1080, 1080], [1920, 1080], [3000, 1000]] as const;
const frame: PhotoFrame = { kind: "print", width: 14 };

const ways: readonly (PrintsPutDown | true)[] = [true, "stuck in", "heap", "strewn"];
function collage(width: number, height: number, prints: PrintsPutDown | true = true): Collage {
  return { canvas: { width, height }, layout: { kind: "scatter", prints }, margin: width * 0.034, gap: width * 0.014, cornerRadius: 0, background: [1, 1, 1, 1], photoStyle: { frame } };
}
type Print = Record<"x" | "y" | "width" | "height" | "angle", number>;
function printsOf(all: readonly Photo[], width: number, height: number, way?: PrintsPutDown | true): Print[] {
  const { placements, angles } = placeLayout(all, collage(width, height, way));
  return all.map((_, i) => ({ x: placements[i * 4]!, y: placements[i * 4 + 1]!, width: placements[i * 4 + 2]!, height: placements[i * 4 + 3]!, angle: angles![i]! }));
}
/** Its corners, turned. */
function cornersOf({ x, y, width, height, angle }: Print) {
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([right, down]) => [x + width / 2 + ((right! * width) / 2) * cos - ((down! * height) / 2) * sin, y + height / 2 + ((right! * width) / 2) * sin + ((down! * height) / 2) * cos] as const);
}
function isOn({ x, y, width, height, angle }: Print, atX: number, atY: number): boolean {
  const [cos, sin, right, down] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180), atX - x - width / 2, atY - y - height / 2];
  return Math.abs(right * cos + down * sin) < width / 2 && Math.abs(down * cos - right * sin) < height / 2;
}
/** The part of a print that lies under those put on it later. */
function covered(prints: readonly Print[], i: number): number {
  const { x, y, width, height, angle } = prints[i]!, [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  let under = 0;
  for (let row = 0; row < 40; row++) for (let column = 0; column < 40; column++) {
    const [right, down] = [((column + 0.5) / 40 - 0.5) * width, ((row + 0.5) / 40 - 0.5) * height];
    if (prints.slice(i + 1).some((other) => isOn(other, x + width / 2 + right * cos - down * sin, y + height / 2 + right * sin + down * cos))) under++;
  }
  return under / 1600;
}

test("a print shows all of its photo, lies inside the canvas and is turned its own way", () => {
  for (const [width, height] of canvases) for (const count of [1, 2, 3, 4, 5, 6, 7, 24, 130]) {
    const all = photos(count), prints = printsOf(all, width, height), name = `${count} on ${width} x ${height}`;
    prints.forEach((print, i) => {
      const inside = photoArea(print.width, print.height, 0, frame, "rectangle");
      expect(Math.abs(Math.log(inside.width / inside.height / (all[i]!.width / all[i]!.height))), name).toBeLessThan(0.01);
      for (const [x, y] of cornersOf(print)) expect(x > -1 && x < width + 1 && y > -1 && y < height + 1, name).toBe(true);
      expect(Math.abs(print.angle), name).toBeGreaterThan(1.5);
    });
    expect(new Set(prints.map(({ angle }) => angle.toFixed(4))).size, name).toBe(count);
  }
});

test("a few prints reach over each other a little, and hide hardly anything", () => {
  for (const [width, height] of canvases) for (let count = 2; count <= MOST_BY_HAND; count++) for (let first = 0; first < shapes.length; first++) {
    const all = photos(count + first).slice(first), prints = printsOf(all, width, height);
    prints.forEach((_, i) => expect(covered(prints, i), `${i} of ${count} from ${first} on ${width} x ${height}`).toBeLessThan(0.09));
  }
});

test("each way of putting prints down keeps them whole and on the canvas, and has its own character", () => {
  for (const way of ways) for (const [width, height] of [...canvases, [1080, 1350]] as const) for (const count of [1, 2, 3, 4, 5, 6, 12, 43]) for (const first of count > 6 ? [0] : [0, 1, 4]) {
    const all = photos(count + first).slice(first), prints = printsOf(all, width, height, way), name = `${way}, ${count} from ${first} on ${width} x ${height}`;
    prints.forEach((print, i) => {
      const inside = photoArea(print.width, print.height, 0, frame, "rectangle");
      expect(Math.abs(Math.log(inside.width / inside.height / (all[i]!.width / all[i]!.height))), name).toBeLessThan(0.01);
      for (const [x, y] of cornersOf(print)) expect(x! > -1 && x! < width + 1 && y! > -1 && y! < height + 1, name).toBe(true);
      const under = covered(prints, i), turned = Math.abs(print.angle);
      if (way === "stuck in" || way === "strewn") expect(under, name).toBe(0);
      else expect(under, name).toBeLessThan(0.12);
      if (way === "strewn" || way === "heap") expect(turned > 2.9 && turned < 9.1, name).toBe(true);
    });
    if (way !== "stuck in") continue;
    const askew = prints.filter(({ angle }) => angle !== 0).length;
    expect(askew, name).toBe(count === 1 ? 0 : Math.max(1, Math.floor(count / 9)));
  }
});

test("a few prints fill a wide canvas well, with no corner left empty, whatever shapes they have", () => {
  const upright = [[750, 1000], [600, 900], [900, 1200]] as const, mixed = [[750, 1000], [1500, 1000], [750, 1000], [2400, 900], [900, 1200], [1500, 1000], [750, 1000], [900, 1200]] as const;
  for (const some of [upright, mixed]) for (const way of [true, "heap"] as const) for (const count of [4, 6, 7, 8, 9]) {
    const all = Array.from({ length: count }, (_, i): Photo => ({ id: `${i}`, width: some[i % some.length]![0], height: some[i % some.length]![1] }));
    const prints = printsOf(all, 1500, 1000, way), name = `${count} ${some === upright ? "upright" : "mixed"}, ${way}`;
    expect(prints.reduce((sum, { width, height }) => sum + width * height, 0) / 1_500_000, name).toBeGreaterThan(count === 4 ? 0.37 : 0.5);
    // In each row, neighbors touch or nearly do.
    prints.slice(1).forEach((print, i) => {
      const before = prints[i]!, isSameRow = Math.abs(print.y + print.height / 2 - before.y - before.height / 2) < 250 && print.x > before.x;
      if (isSameRow) expect(print.x - before.x - before.width, name).toBeLessThan(40);
    });
  }
});

test("in a heap, a print covers no more than the outer tenth of another one", () => {
  for (const [width, height] of [...canvases.slice(0, 3), [1500, 1000]] as const) for (const count of [2, 3, 4, 5, 6, 12]) for (let first = 0; first < shapes.length; first++) {
    const prints = printsOf(photos(count + first).slice(first), width, height, "heap");
    prints.forEach((print, i) => {
      const tenth = print.width / 10, inner = { ...print, x: print.x + tenth, y: print.y + tenth, width: print.width - tenth * 2, height: print.height - tenth * 2 };
      expect(covered([inner, ...prints.slice(i + 1)], 0), `${i} of ${count} from ${first} on ${width} x ${height}`).toBe(0);
    });
  }
});

test("in a notebook, what is stuck in lies on the paper and not on the rings, however many there are", () => {
  for (const [width, height] of [...canvases, [1500, 1000]] as const) for (const count of [1, 2, 3, 5, 6, 12, 40]) for (const angle of [0, 2, 352, -8]) {
    const centimeter = width / 20, all = photos(count), turned = Math.abs(angle > 180 ? angle - 360 : angle) * Math.PI / 180;
    /** Where the rings reach furthest to the right, at the top or at the bottom. */
    const ringsEnd = width / 2 - (5.75 * centimeter) / Math.cos(turned) + (height / 2) * Math.tan(turned);
    const inNotebook = { ...collage(width, height, "stuck in"), background: { kind: "surface", surface: "notebook", centimeter, angle, color: [1, 1, 1, 1], grain: 0 } } as const;
    const { placements } = placeLayout(all, inNotebook), name = `${count} on ${width} x ${height}`;
    for (let i = 0; i < count; i++) {
      expect(placements[i * 4]!, name).toBeGreaterThan(ringsEnd);
      expect(placements[i * 4]! + placements[i * 4 + 2]!, name).toBeLessThan(width);
      expect(placements[i * 4 + 1]!, name).toBeGreaterThan(0);
      expect(placements[i * 4 + 1]! + placements[i * 4 + 3]!, name).toBeLessThan(height);
    }
  }
});

test("neighbors among the presets on a surface put their prints down in another way", () => {
  const all = presetsIn("On a surface").map(({ layout }) => (layout.kind === "scatter" ? layout.prints : undefined));
  expect(new Set(all)).toEqual(new Set(ways));
  all.forEach((way, i) => i > 0 && expect(way, `${i}`).not.toBe(all[i - 1]));
});

test("one print is large, and leaves room for what it lies on", () => {
  const [print] = printsOf([{ id: "a", width: 900, height: 1600 }], 1080, 1920);
  expect(print!.width / 1080).toBeGreaterThan(0.62);
  expect(print!.width / 1080).toBeLessThan(0.78);
  for (const photo of [{ id: "a", width: 9000, height: 10 }, { id: "a", width: 10, height: 9000 }]) for (const [x, y] of cornersOf(printsOf([photo], 1080, 1920)[0]!)) expect(x > -1 && x < 1081 && y > -1 && y < 1921).toBe(true);
});

test("sizes that can't be used give no broken numbers", () => {
  for (const [width, height] of [[0, 100], [-5, 5], [NaN, 100], [1, 1]] as const) {
    const { placements, angles } = layPrints([{ id: "a", width: 0, height: NaN }, { id: "b", width: 5, height: 5 }], 0, 0, width, height, frame, true, () => new Float32Array(8));
    expect([...placements, ...angles].every(Number.isFinite), `${width} x ${height}`).toBe(true);
  }
});

const thing = (id: string, drawing: CollageSticker["drawing"]): CollageSticker => ({ id, drawing, x: 0, y: 0, size: 0.1, angle: 0, color: [0.5, 0.5, 0.5, 1], findsPlace: true, fromPreset: true });
const all = ["paper-tape", "paper-clip", "pressed-leaves", "coffee-ring", "pencil"] as const;

test("small things cover nothing that is taken, and go off a face that comes later", () => {
  for (const [width, height] of canvases) for (const count of [1, 2, 5]) for (const drawing of all) {
    const { placements, angles } = placeLayout(photos(count), collage(width, height));
    const around = { canvas: { width, height }, placements, angles, taken: [] };
    const [first] = placeThings([thing("a", drawing)], around);
    if (!first) continue; // There is not always room for it.
    const [x, y, half] = [first.x * width, first.y * height, 5];
    const [later] = placeThings([first], { ...around, taken: [{ left: x - half, right: x + half, top: y - half, bottom: y + half }] });
    if (later) expect(Math.hypot(later.x * width - x, later.y * height - y), `${drawing}, ${count} on ${width} x ${height}`).toBeGreaterThan(half);
  }
});

test("what lies beside the photos is never on one, also when the size changes, and a single photo leaves room for all of it", () => {
  const sizes = [[1080, 1350], [1080, 1920], [1920, 1080], [1080, 1080], [3000, 1000]] as const;
  for (const { id, things: preset = [] } of collagePresets) {
    if (preset.length === 0) continue;
    for (let first = 0; first < shapes.length; first++) for (const count of first === 0 ? [1, 2, 4] : [1]) {
      const some = photos(count + first).slice(first);
      let things = preset.map(({ drawing }) => thing(drawing, drawing));
      for (const [width, height] of [...sizes, sizes[0]]) {
        const { placements, angles } = placeLayout(some, collage(width, height)), prints = printsOf(some, width, height);
        const name = `${id}, ${count} from ${first} on ${width} x ${height}`;
        const placed = placeThings(things, { canvas: { width, height }, placements, angles, taken: [] });
        if (count === 1) expect(placed.map((one) => one.id), name).toEqual(preset.map(({ drawing }) => drawing));
        for (const { drawing, x, y, size, angle } of placed) {
          if (drawing === "paper-tape" || drawing === "paper-clip") continue;
          const [, , boxWidth, boxHeight] = stickerDrawings[drawing].box, unit = (size * width) / Math.max(boxWidth, boxHeight);
          const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
          let on = 0;
          for (let i = 0; i <= 30; i++) for (let k = 0; k <= 30; k++) {
            const [right, down] = [(i / 30 - 0.5) * boxWidth * unit, (k / 30 - 0.5) * boxHeight * unit];
            if (prints.some((print) => isOn(print, x * width + right * cos - down * sin, y * height + right * sin + down * cos))) on++;
          }
          expect(on, `${drawing}, ${name}`).toBe(0);
        }
        if (count === 1) things = [...placed];
      }
    }
  }
});

test("a thing beside the photos stays, and one that holds a photo goes along with it", () => {
  const { placements, angles } = placeLayout(photos(1), collage(1080, 1920));
  const around = { canvas: { width: 1080, height: 1920 }, placements, angles, taken: [] };
  const things = placeThings([thing("a", "paper-tape"), thing("b", "pencil")], around);
  expect(things.map(({ id }) => id)).toEqual(["a", "b"]);
  expect(placeThings(things, around)).toEqual(things);
  const [tape, pencil] = placeThings(things, { ...around, placements: placements.map((value, i) => (i === 1 ? value - 60 : value)) });
  expect((things[0]!.y - tape!.y) * 1920).toBeCloseTo(60, 0);
  expect(pencil).toEqual(things[1]);
});

test("tape and clips go with the photo that they hold: they move, turn and grow with it", () => {
  const canvas = { width: 1080, height: 1920 };
  for (const drawing of ["paper-tape", "paper-clip"] as const) for (const way of [true, "heap", "stuck in", "strewn"] as const) for (const count of [1, 5, 12]) {
    const base = collage(1080, 1920);
    const { placements, angles } = placeLayout(photos(count), { ...base, layout: { ...base.layout, prints: way } as typeof base.layout });
    const [first] = placeThings([thing("a", drawing)], { canvas, placements, angles, taken: [] });
    if (!first) continue;
    const name = `${drawing}, ${count}, ${way}`, held = photoHeldBy(first, { canvas, placements, angles })!;
    expect(onItsPhoto(first, held, { canvas, placements, angles }), name).toBe(first);
    // That photo goes elsewhere, is half as large, and turned by 30 degrees more.
    const [there, turned] = [placements.slice(), (angles ?? new Float32Array(count)).slice()];
    there.set([300, 700, placements[held.photo * 4 + 2]! / 2, placements[held.photo * 4 + 3]! / 2], held.photo * 4);
    turned[held.photo]! += 30;
    const moved = onItsPhoto(first, held, { canvas, placements: there, angles: turned });
    expect(moved.size, name).toBeCloseTo(first.size / 2, 5);
    expect((moved.angle - first.angle + 360) % 360, name).toBeCloseTo(30, 3);
    const again = photoHeldBy(moved, { canvas, placements: there, angles: turned })!;
    expect([again.photo, again.along, again.inside].map((value) => Math.round(value * 1000) + 0), name).toEqual([held.photo, held.along, held.inside].map((value) => Math.round(value * 1000) + 0));
  }
});

test("places are found quickly, also among 1,000 photos, since they are looked for while photos arrive and after each change", () => {
  const cpuMs = (run: () => unknown) => { const before = process.cpuUsage(); run(); const { user, system } = process.cpuUsage(before); return (user + system) / 1000; };
  for (const { id, layout, margin, things: preset = [] } of collagePresets) for (const count of preset.length > 0 ? [1, 24, 1000] : []) {
    const { placements, angles } = placeLayout(photos(count), { ...collage(2400, 1600), layout, gap: 12, margin: margin * 2.4 });
    const run = () => placeThings(preset.map(({ drawing }) => thing(drawing, drawing)), { canvas: { width: 2400, height: 1600 }, placements, angles, taken: [] });
    // The best of some, and far more than it needs, about 20 ms: looking at every photo for every place took 500 and more.
    expect(Math.min(...[1, 2, 3, 4].map(() => cpuMs(run))), `${id}, ${count} photos`).toBeLessThan(150);
  }
});

test("without room there is no thing, and without photos they stay", () => {
  const whole = { canvas: { width: 1000, height: 1000 }, placements: Float32Array.of(0, 0, 1000, 1000), angles: undefined, taken: [{ left: 0, right: 1000, top: 0, bottom: 1000 }] };
  expect(placeThings([thing("a", "paper-tape"), thing("b", "pencil")], whole)).toEqual([]);
  const things = [thing("a", "pencil")];
  expect(placeThings(things, { ...whole, placements: new Float32Array(0) })).toBe(things);
});

test("presets bring two things at most, and each knows how it lies", () => {
  for (const { id, group, things = [] } of collagePresets) {
    expect(things.length, id).toBeLessThanOrEqual(group === "On a surface" ? 2 : 0);
    for (const { drawing } of things) expect(stickerDrawings[drawing].group, id).toBe("desk");
  }
});
