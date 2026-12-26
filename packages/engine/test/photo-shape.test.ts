import { expect, it } from "vitest";
import type { Photo } from "../src/index.ts";
import { placesForPeople, placesInShape } from "../src/photo-shape.ts";
import type { ShapePlace } from "../src/photo-shape.ts";
import { figuresIn, lettersIn } from "../src/shape-outline.ts";
import type { ShapeForm } from "../src/shape-outline.ts";

const letters = (words: string): ShapeForm => ({ kind: "letters", words });
const forms: readonly ShapeForm[] = [{ kind: "heart" }, { kind: "star" }, { kind: "circle" }, letters("50"), letters("MIA"), letters("A♥M"), letters("R&B8")];
const areas = [{ x: 30, y: 30, width: 840, height: 540 }, { x: 0, y: 40, width: 720, height: 720 }, { x: 20, y: 10, width: 500, height: 940 }];
const nameOf = (form: ShapeForm) => (form.kind === "letters" ? form.words : form.kind);
const photos = (count: number, hasPeople = (_: number) => false): Photo[] => Array.from({ length: count }, (_, i) => ({
  id: `${i}`, width: [1500, 1000, 1333][i % 3]!, height: [1000, 1500, 1000][i % 3]!,
  ...(hasPeople(i) && { crop: { zoom: 1, faces: [{ x: 0.4, y: 0.3, width: 0.2, height: 0.2 }] } }),
}));

it("gives every photo a place of its own that shows more than a third of it and is no long strip", () => {
  for (const form of forms)
    for (const area of areas)
      for (const count of [20, 40, 130, 1000]) {
        const places = placesInShape(photos(count), form, area, 4);
        const label = `${nameOf(form)}, ${count} photos, ${area.width}x${area.height}`;
        expect(places, label).toHaveLength(count);
        for (const { x, y, width, height, seen } of places) {
          expect(seen, label).toBeGreaterThan(1 / 3);
          expect(Math.max(width / height, height / width), label).toBeLessThan(3.01);
          expect(Math.min(x - area.x, y - area.y, area.x + area.width - x - width, area.y + area.height - y - height), label).toBeGreaterThan(-0.01);
        }
        const sorted = [...places].sort((one, other) => one.x - other.x);
        sorted.forEach((one, i) => {
          for (let k = i + 1; k < sorted.length && sorted[k]!.x < one.x + one.width - 0.01; k++)
            expect(Math.min(one.y + one.height, sorted[k]!.y + sorted[k]!.height) - Math.max(one.y, sorted[k]!.y), label).toBeLessThan(0.01);
        });
      }
});

it("fills the form, except for the space between photos", () => {
  for (const form of forms)
    for (const count of [20, 130, 1000]) {
      const area = areas[0]!;
      const places = placesInShape(photos(count), form, area, 0);
      const figures = figuresIn(form, area);
      let [inForm, filled] = [0, 0];
      for (let y = area.y; y < area.y + area.height; y += 4) for (let x = area.x; x < area.x + area.width; x += 4) {
        if (!figures.some((figure) => figure.isIn(x, y))) continue;
        inForm++;
        if (places.some((place) => x >= place.x - 1 && x <= place.x + place.width + 1 && y >= place.y - 1 && y <= place.y + place.height + 1)) filled++;
      }
      expect(filled / inForm, `${nameOf(form)}, ${count}`).toBeGreaterThan(0.985);
    }
});

it("moves each row against the one above, so that a letter's straight parts have no grid", () => {
  const places = placesInShape(photos(1000), letters("I"), { x: 0, y: 0, width: 300, height: 300 }, 0);
  const rows = [...new Set(places.map(({ y }) => y))].map((y) => places.filter((place) => place.y === y)).filter((row) => row.length > 2);
  expect(rows.length).toBeGreaterThan(5);
  for (const [i, row] of rows.slice(1).entries()) {
    const width = row.reduce((sum, place) => sum + place.width, 0) / row.length;
    const ends = (row: readonly ShapePlace[]) => row.slice(1).map(({ x }) => x);
    // Rows of n and n + 1 photos meet somewhere, but not everywhere.
    const apart = ends(row).map((x) => Math.min(...ends(rows[i]!).map((other) => Math.abs(x - other))) / width);
    expect(apart.reduce((sum, each) => sum + each, 0) / apart.length, `row ${i + 1}`).toBeGreaterThan(0.1);
  }
});

it("puts photos with people where nothing is cut, as long as there is such a place", () => {
  for (const form of forms)
    for (const count of [40, 130]) {
      const all = photos(count, (i) => i % 4 === 1);
      const places = placesInShape(all, form, areas[1]!, 4);
      const order = placesForPeople(all, places);
      expect([...order].sort((one, other) => one - other)).toEqual(all.map((_, i) => i));
      const cut = (photo: number, place: ShapePlace) => all[photo]!.crop && place.seen < 0.97;
      expect(places.filter((place, i) => cut(i, place)).length, nameOf(form)).toBeGreaterThan(0);
      if (places.some((place, i) => cut(order[i]!, place)))
        expect(places.filter(({ seen, width, height }, i) => seen >= 0.97 && width / height > 0.7 && !all[order[i]!]!.crop), nameOf(form)).toEqual([]);
    }
  const everybody = photos(40, () => true);
  expect(placesForPeople(everybody, placesInShape(everybody, forms[0]!, areas[0]!, 4))).toEqual(everybody.map((_, i) => i));
});

it("takes letters, digits, & and hearts, and nothing else", () => {
  for (const [written, drawn] of [["É Ü", "EU"], ["a♥m", "A♥M"], ["a❤️m", "A♥M"], ["straße", "STRA"], ["12345", "1234"], ["😀日本", ""], ["", ""]] as const)
    expect(lettersIn(written), written).toBe(drawn);
  expect(figuresIn(letters("日本"), areas[0]!)).toEqual([]);
  expect(placesInShape(photos(5), letters("?"), areas[0]!, 4)).toEqual([]);
  for (const letter of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&♥") expect(placesInShape(photos(24), letters(letter), areas[0]!, 4), letter).toHaveLength(24);
});

it("gives the same again, and nothing without photos or room", () => {
  const [all, form, area] = [photos(130), forms[1]!, areas[2]!];
  expect(placesInShape(all, form, area, 4)).toEqual(placesInShape(all, form, area, 4));
  expect(placesInShape([], form, area, 4)).toEqual([]);
  expect(placesInShape(all, form, { ...area, width: 0 }, 4)).toEqual([]);
});
