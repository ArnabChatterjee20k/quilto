import { expect, it } from "vitest";
import { figuresOf, orderInShape, outlineOf, placeLayout } from "../src/index.ts";
import type { Collage, Photo, ShapeLayout } from "../src/index.ts";
import { placesForPeople, placesInShape } from "../src/photo-shape.ts";
import type { ShapePlace } from "../src/photo-shape.ts";
import { figuresIn, isInFigures, lettersIn, MOST_FIGURE_PARTS, outsideFigures } from "../src/shape-outline.ts";
import { drawingFrom, mapOf, parseWordDrawing } from "../src/word-drawing.ts";
import type { ShapeForm } from "../src/shape-outline.ts";

const letters = (words: string): ShapeForm => ({ form: "letters", words });
const forms: readonly ShapeForm[] = [{ form: "heart" }, { form: "star" }, { form: "circle" }, { form: "arrow" }, letters("50"), letters("MIA"), letters("A♥M"), letters("R&B8"), letters("JOSÉ"), letters("ÇĂŮ"), letters("ŴÏ"), ...["50", "MIA", "R&B8", "JOSÉ"].map((words) => ({ ...letters(words), isNeat: true as const }))];
/** Western, Central and Northern European ones. */
const ACCENTED = "ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞŸŒĀĂĄĆČĎĐĒĖĘĚĞĢĪĮİĶĹĻĽŁŃŅŇŊŌŐŔŘŚŞŠȘŢȚŤŦŪŮŰŲŴŶŹŻŽĦĠ";
const areas = [{ x: 30, y: 30, width: 840, height: 540 }, { x: 0, y: 40, width: 720, height: 720 }, { x: 20, y: 10, width: 500, height: 940 }];
const nameOf = (form: ShapeForm) => (form.form === "letters" ? form.words : form.form);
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
        if (outsideFigures(figures, x, y) > 0) continue;
        inForm++;
        if (places.some((place) => x >= place.x - 1 && x <= place.x + place.width + 1 && y >= place.y - 1 && y <= place.y + place.height + 1)) filled++;
      }
      expect(filled / inForm, `${nameOf(form)}, ${count}`).toBeGreaterThan(0.985);
    }
});

it("makes a circle as large as fits, round on every canvas", () => {
  for (const area of areas) {
    const size = Math.min(area.width, area.height);
    const figures = figuresIn({ form: "circle" }, area);
    const { box } = figures[0]!;
    expect(box.width).toBeCloseTo(size);
    expect(box.height).toBeCloseTo(size);
    for (let turn = 0; turn < 32; turn++) for (const far of [-20, 0, 20])
      expect(outsideFigures(figures, box.x + size / 2 + Math.cos(turn / 5) * (size / 2 + far), box.y + size / 2 + Math.sin(turn / 5) * (size / 2 + far))).toBeCloseTo(far);
  }
});

it("points an arrow to the right, or up in a tall space, with the first photo at its beginning and the last at its tip", () => {
  for (const area of areas) for (const count of [2, 12, 30, 130]) {
    const isUp = area.height > area.width;
    const { box } = figuresIn({ form: "arrow" }, area)[0]!;
    expect(isUp ? box.height > box.width : box.width > box.height).toBe(true);
    const along = placesInShape(photos(count), { form: "arrow" }, area, 6).map(({ x, y, width, height }) => (isUp ? box.y + box.height - y - height / 2 : x + width / 2 - box.x));
    expect(along).toEqual(along.toSorted((one, other) => one - other));
    const middle = (part: number, off: number) => outsideFigures(figuresIn({ form: "arrow" }, area), ...(isUp ? [box.x + box.width * (0.5 + off), box.y + box.height * (1 - part)] : [box.x + box.width * part, box.y + box.height * (0.5 + off)]) as [number, number]);
    expect(middle(0.97, 0)).toBeLessThan(0);
    expect(middle(0.97, 0.2)).toBeGreaterThan(0);
    expect(middle(0.2, 0.35)).toBeGreaterThan(0);
    expect(middle(0.5, 0.35)).toBeLessThan(0);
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

it("takes letters with their marks, digits, & and hearts, and nothing else", () => {
  for (const [written, drawn] of [["é Ü", "ÉÜ"], ["e\u0301", "É"], [ACCENTED.slice(0, 4).toLowerCase(), ACCENTED.slice(0, 4)], ["ắ", "A"], ["Ẃ", "Ẃ"], ["STRAẞE", "STRA"], ["x\u0301\u0302\u0301y", "XY"], ["ǅ", ""], ["a♥m", "A♥M"], ["a❤️m", "A♥M"], ["straße", "STRA"], ["12345", "1234"], ["😀日本", ""], ["", ""]] as const)
    expect(lettersIn(written), written).toBe(drawn);
  for (const letter of ACCENTED) expect(lettersIn(letter.toLowerCase()), letter).toBe(letter);
  for (const none of ["", "日本", "?"]) expect(figuresIn(letters(none), areas[0]!), none).toEqual(figuresIn(letters("50"), areas[0]!));
  for (const letter of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&♥") expect(placesInShape(photos(24), letters(letter), areas[0]!, 4), letter).toHaveLength(24);
});

it("makes all letters of a word equally high, whichever has a mark", () => {
  const area = areas[0]!;
  /** From where to where a column of the letter that is all stroke goes. */
  const ends = (words: string, at: number) => {
    const { box, ...figure } = figuresIn(letters(words), area)[at]!;
    const inside = Array.from({ length: area.y + area.height }, (_, y) => y).filter((y) => outsideFigures([{ box, ...figure }], box.x + 6, y) < 0);
    return [inside[0]!, inside.at(-1)!];
  };
  for (const words of ["HĤH", "HÉH", "HŅH", "HÅH", "HĘH"]) {
    const [first, ...others] = [...words].map((_, at) => ends(words, at)).filter((_, at) => "HÉ".includes(words[at]!));
    for (const other of others) for (const end of [0, 1]) expect(Math.abs(other[end]! - first![end]!), words).toBeLessThanOrEqual(1);
  }
});

it("fills every letter as soon as there is a photo for each, and no photo is only in a mark while there are few", () => {
  for (const words of ["É", "JÖRG", "JOSÉ", "ÄÖÜ", "ŽIŽI", "ĞÇİŞ", "ÇIØI", "ÍÍÍÍ", "ŅŠŽ", "ŐŰŐŰ"]) for (const area of areas) {
    const figures = figuresIn(letters(words), area);
    for (let count = words.length; count < words.length * 5 + 3; count++) {
      const places = placesInShape(photos(count), letters(words), area, 0);
      const label = `${words} with ${count} in ${area.width}`;
      expect(places, label).toHaveLength(count);
      let [all, empty] = [0, 0];
      for (let y = area.y; y < area.y + area.height; y += 5) for (let x = area.x; x < area.x + area.width; x += 5) {
        if (outsideFigures(figures, x, y) > -2) continue;
        all++;
        if (!places.some((place) => x >= place.x - 2 && x <= place.x + place.width + 2 && y >= place.y - 2 && y <= place.y + place.height + 2)) empty++;
      }
      expect(empty / all, label).toBeLessThan(0.02);
      if (count >= words.length * 5) continue;
      for (const { box, seam } of figures) if (seam !== undefined) {
        const isAbove = seam < box.y + box.height / 2;
        expect(places.filter(({ x, y, width, height }) => x >= box.x - 1 && x + width <= box.x + box.width + 1 && (isAbove ? y + height < seam + box.height * 0.05 : y > seam - box.height * 0.05)), label).toEqual([]);
      }
    }
  }
});

it("lets no photo reach from a letter into its mark once there are enough for both", () => {
  for (const words of ["É", "JOSÉ", "ÄÖÜ", "ŅŠŽ", "Ï"]) for (const count of [6, 20, 30, 130, 1000]) for (const area of areas) {
    if (count < words.length * 5) continue;
    const figures = figuresIn(letters(words), area), places = placesInShape(photos(count), letters(words), area, 0);
    for (const { box, seam } of figures) {
      if (seam === undefined) continue;
      const crossing = places.filter(({ x, y, width, height }) => x >= box.x - 1 && x + width <= box.x + box.width + 1 && y < seam - box.height * 0.02 && y + height > seam + box.height * 0.02);
      expect(crossing, `${words}, ${count}`).toEqual([]);
    }
    expect(figures.some(({ seam }) => seam !== undefined)).toBe(true);
  }
});

it("measures no hidden end of a piece as an outline, so that no frame runs through a photo", () => {
  for (const letter of `ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&♥${ACCENTED}`) for (const [width, height] of [[180, 180], [90, 180], [600, 180]] as const) {
    if (width === 90 && "ÅŮ".includes(letter)) continue; // The ring is hardly wider than two frames there.
    const figures = figuresIn(letters(letter), { x: 0, y: 0, width, height });
    const frame = (figures[0]!.box.height / (letter.normalize("NFD").length > 1 ? 1.32 : 1)) * 0.04; // Without the mark.
    // What is left inside the frame of a letter is one piece. A line across a stroke would cut it.
    const left = new Set<number>();
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (outsideFigures(figures, x + 0.5, y + 0.5) < -frame) left.add(y * width + x);
    const sizes: number[] = [];
    while (left.size > 0) {
      const next = [left.values().next().value!];
      let size = 0;
      for (left.delete(next[0]!); next.length > 0; size++) {
        const at = next.pop()!;
        for (const beside of [at - 1, at + 1, at - width, at + width]) if (left.delete(beside)) next.push(beside);
      }
      if (size > 2) sizes.push(size);
    }
    const [, mark] = letter.normalize("NFD");
    const isJoined = !mark || "ÅÇŞŢ".includes(letter) || mark === "\u0328"; // Ą and the like.
    expect(sizes, `${letter} in ${width}`).toHaveLength(isJoined ? 1 : "ÄËÏÖÜŸŐŰ".includes(letter) ? 3 : 2); // The letter and its mark. The ring on Ů only meets the ends of its strokes.
  }
});

it("draws no part of a letter where there are no photos", () => {
  for (const letter of `ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&♥${ACCENTED}`) for (const area of [...areas, { x: 0, y: 0, width: 250, height: 600 }]) {
    const [figures, places] = [figuresIn(letters(letter), area), placesInShape(photos(130), letters(letter), area, 0)];
    let [all, empty] = [0, 0];
    for (let y = area.y; y < area.y + area.height; y += 3) for (let x = area.x; x < area.x + area.width; x += 3) {
      if (outsideFigures(figures, x, y) > -1) continue;
      all++;
      if (!places.some((place) => x >= place.x - 1 && x <= place.x + place.width + 1 && y >= place.y - 1 && y <= place.y + place.height + 1)) empty++;
    }
    expect(empty / all, `${letter} in ${area.width}`).toBeLessThan(letter === "1" ? 0.04 : 0.015); // The tip of the 1 is too thin for a photo.
  }
});

it("draws some letters better than before and leaves the photos in them where they were", () => {
  const sum = (form: ShapeForm) => areas.map((area) => placesInShape(photos(30), form, area, 4).reduce((sum, { x, y, width, height }, i) => sum + (i + 1) * (x + 3 * y + 7 * width + 11 * height), 0).toFixed(2));
  expect(Object.fromEntries([..."2457GJRU"].map((letter) => [letter, sum(letters(letter))]))).toMatchInlineSnapshot(`
    {
      "2": [
        "1307317.71",
        "1638820.29",
        "1802727.66",
      ],
      "4": [
        "1299114.02",
        "1628104.69",
        "1714316.72",
      ],
      "5": [
        "1286145.83",
        "1610369.10",
        "1746455.07",
      ],
      "7": [
        "1165790.39",
        "1450522.52",
        "1564715.76",
      ],
      "G": [
        "1283161.70",
        "1606565.59",
        "1792685.22",
      ],
      "J": [
        "1248061.88",
        "1560061.50",
        "1793583.36",
      ],
      "R": [
        "1321517.00",
        "1657994.01",
        "1849208.75",
      ],
      "U": [
        "1267159.78",
        "1585589.71",
        "1803786.51",
      ],
    }
  `);
});

it("gives the same again, and nothing without photos or room", () => {
  const [all, form, area] = [photos(130), forms[1]!, areas[2]!];
  expect(placesInShape(all, form, area, 4)).toEqual(placesInShape(all, form, area, 4));
  expect(placesInShape([], form, area, 4)).toEqual([]);
  expect(placesInShape(all, form, { ...area, width: 0 }, 4)).toEqual([]);
});

it("measures how far a point is from the outline, so that edges can be smoothed and frames follow them", () => {
  const plain = { x: 0, y: 0, width: 200, height: 200 };
  for (const form of [...forms, ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&♥", ...ACCENTED].map((form) => (typeof form === "string" ? letters(form) : form))) {
    const figures = figuresIn(form, plain);
    for (const { parts } of figures) expect(parts.length, nameOf(form)).toBeLessThanOrEqual(MOST_FIGURE_PARTS);
    let inside = 0;
    for (let y = 0; y < 200; y += 3) for (let x = 0; x < 200; x += 3) {
      const here = outsideFigures(figures, x, y);
      if (here < 0) inside++;
      // Never more than it really is: one step can't change it by more than its length.
      expect(Math.abs(outsideFigures(figures, x + 1, y) - here), nameOf(form)).toBeLessThan(1.0001);
      expect(Math.abs(outsideFigures(figures, x, y + 1) - here), nameOf(form)).toBeLessThan(1.0001);
    }
    expect(inside, nameOf(form)).toBeGreaterThan(400);
  }
  // At a place without a corner: the left side of an I.
  const [i] = figuresIn(letters("I"), plain);
  expect(outsideFigures([i!], i!.box.x - 7, 100)).toBeCloseTo(7);
  expect(outsideFigures([i!], i!.box.x + 7, 100)).toBeCloseTo(-7);
});

it("is a layout, in which only the order says who is where", () => {
  const all = photos(60, (i) => i % 5 === 0);
  const collage: Collage = { canvas: { width: 1080, height: 1350 }, layout: { kind: "shape", form: "heart" }, margin: 40, gap: 8, cornerRadius: 0, background: [1, 1, 1, 1] };
  const placesOf = (collage: Collage, photos = all) => { const { placements } = placeLayout(photos, collage); return photos.map((_, i) => [...placements.subarray(i * 4, i * 4 + 4)].join()); };
  const usual = placesOf(collage);
  expect(new Set(usual).size).toBe(60);
  expect(outlineOf(collage)).toBe("rectangle");
  const order = orderInShape(all, collage);
  const arranged = placesOf({ ...collage, layout: { kind: "shape", form: "heart", order } });
  expect(arranged).not.toEqual(usual);
  order.forEach((photo, place) => expect(arranged[photo]).toBe(usual[place]));
  // Two photos that trade places in the collage's list trade them here, and nobody else moves.
  const traded = all.map((photo, i) => all[i === 3 ? 40 : i === 40 ? 3 : i] ?? photo);
  expect(placesOf(collage, traded)).toEqual(usual);
  for (const strange of [[59, 59, -1, 60, 0.5, NaN], []]) expect(new Set(placesOf({ ...collage, layout: { kind: "shape", form: "heart", order: strange } })).size).toBe(60);
  // Who stays, stays.
  const cut = order.findIndex((photo, place) => photo !== place && all[place]!.crop);
  expect(orderInShape(all, collage, new Set([cut]))[cut]).toBe(cut);
  expect(figuresOf(collage)).toHaveLength(1);
  expect(figuresOf({ ...collage, isFreeform: true })).toBeUndefined();
  expect(figuresOf({ ...collage, layout: { kind: "circles" } })).toBeUndefined();
});

it("does with one photo and up what it can", () => {
  for (const form of forms) for (let count = 1; count < 20; count++) {
    const places = placesInShape(photos(count), form, areas[1]!, 8);
    expect(places.length, `${nameOf(form)}, ${count}`).toBeGreaterThanOrEqual(count);
    for (const { width, height } of places) expect(Math.min(width, height)).toBeGreaterThan(0);
  }
});

it("has no thin line of photo across an opening, and no crack in a stroke", () => {
  const found: string[] = [];
  for (const letter of ["heart", "star", "circle", "arrow", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&♥", ...ACCENTED]) {
    // Not whole numbers, so that edges lie anywhere between the pixels.
    const canvas = { width: 301, height: 407 };
    const layout: ShapeLayout = letter === "heart" || letter === "star" || letter === "circle" || letter === "arrow" ? { kind: "shape", form: letter } : { kind: "shape", form: "letters", words: letter };
    const figures = figuresOf({ canvas, layout, gap: 0, margin: 13.3, cornerRadius: 0, background: [1, 1, 1, 1] })!;
    const far = Float32Array.from({ length: canvas.width * canvas.height }, (_, i) => outsideFigures(figures, (i % canvas.width) + 0.5, Math.floor(i / canvas.width) + 0.5));
    let [lines, cracks] = [0, 0];
    for (let y = 3; y < canvas.height - 3; y++) for (let x = 3; x < canvas.width - 3; x++) {
      const at = y * canvas.width + x, here = far[at]!;
      for (const step of [3, 3 * canvas.width]) {
        const [before, after] = [far[at - step]!, far[at + step]!];
        if (here < 0.5 && before > 1.5 && after > 1.5) lines++;
        if (here > -0.5 && before < -1.5 && after < -1.5) cracks++;
      }
    }
    // The tips of a star and the notches of a W are thin as well.
    if (lines > 12 || cracks > 45) found.push(`${letter}: ${lines} in openings, ${cracks} in strokes`);
  }
  expect(found).toEqual([]);
});

it("the same places are found once for photos in any order, and anew when anything else is different", () => {
  const [all, form, area] = [photos(60), forms[0]!, areas[0]!];
  const places = placesInShape(all, form, area, 4);
  expect(placesInShape([...all].reverse(), form, area, 4)).toBe(places);
  const others: Parameters<typeof placesInShape>[] = [[all.slice(1), form, area, 4], [all.map((photo) => ({ ...photo, width: photo.width * 1.3 })), form, area, 4], [all, letters("AB"), area, 4], [all, letters("AC"), area, 4], [all, form, { ...area, x: area.x + 9 }, 4], [all, form, { ...area, width: area.width * 0.8 }, 4], [all, form, area, 5]];
  for (const other of others) expect(placesInShape(...other)).not.toEqual(placesInShape(all, form, area, 4));
  for (const example of ["A", "25"]) expect(placesInShape(all, { form: "letters", example }, area, 4)).not.toEqual(placesInShape(all, { form: "letters" }, area, 4));
  expect(placesInShape(all, form, area, 4)).toEqual(places);
});

it("makes a heart taller where the space is tall, only if it may", () => {
  const [tall, wide] = [{ x: 0, y: 0, width: 900, height: 1800 }, { x: 0, y: 0, width: 1800, height: 900 }];
  const heightIn = (form: ShapeForm) => figuresIn(form, tall)[0]!.box.height;
  expect(heightIn({ form: "heart" })).toBeCloseTo(900 / 1.08);
  expect(heightIn({ form: "heart", isTall: true })).toBeCloseTo(900 / 0.8);
  expect(figuresIn({ form: "heart", isTall: true }, wide)).toEqual(figuresIn({ form: "heart" }, wide));
  const figures = figuresIn({ form: "heart", isTall: true }, tall), { box } = figures[0]!;
  const outsideNearTip = (x: number) => outsideFigures(figures, x, box.y + box.height - 20);
  expect(outsideNearTip(450)).toBeLessThan(0);
  for (const x of [330, 570]) expect(outsideNearTip(x)).toBeGreaterThan(0);
});

it("puts letters in rows where the space is tall and that makes them larger, only if it may", () => {
  const [tall, wide] = [{ x: 50, y: 50, width: 900, height: 1650 }, { x: 0, y: 0, width: 1800, height: 900 }];
  const rowsOf = (words: string, area = tall) => {
    const boxes = figuresIn({ form: "letters", words, isTall: true }, area).map(({ box }) => box), letters = [...words];
    for (const { x, y, width, height } of boxes) expect(x >= area.x - 0.1 && y >= area.y - 0.1 && x + width <= area.x + area.width + 0.1 && y + height <= area.y + area.height + 0.1, words).toBe(true);
    const tops = [...new Set(boxes.map(({ y }) => Math.round(y)))];
    return tops.map((top) => letters.filter((_, i) => Math.round(boxes[i]!.y) === top).join(""));
  };
  expect(rowsOf("2027")).toEqual(["20", "27"]);
  expect(rowsOf("A&B")).toEqual(["A", "&", "B"]);
  expect(rowsOf("A♥B")[0]).toBe("A");
  for (const words of ["7", "50", "MIA", "365"]) expect(rowsOf(words)).toEqual([words]);
  for (const words of ["2027", "A&B"]) {
    expect(figuresIn({ form: "letters", words, isTall: true }, wide)).toEqual(figuresIn({ form: "letters", words }, wide));
    expect(new Set(figuresIn({ form: "letters", words }, tall).map(({ box }) => box.y)).size, "a kept one stays").toBe(1);
  }
  const heights = figuresIn({ form: "letters", words: "2027", isTall: true }, tall).map(({ box }) => box.height);
  expect(Math.max(...heights)).toBeCloseTo(Math.min(...heights));
  expect(heights[0]! * 2).toBeGreaterThan(1650 * 0.9);
  // Marks have their room in each row, and all photos have a place.
  expect(new Set(figuresIn({ form: "letters", words: "ÉÇAÑ", isTall: true }, tall).map(({ box }) => Math.round(box.y + box.height))).size).toBeGreaterThan(1);
  for (const count of [4, 12, 40, 300]) expect(placesInShape(photos(count), { form: "letters", words: "2027", isTall: true }, tall, 6)).toHaveLength(count);
});

it("puts a word that a font drew in rows too, with no photo in two of them", () => {
  const drawingOf = (columns: number, lines: number, rows?: number) => ({
    ...drawingFrom({ columns, lines, distances: Float32Array.from({ length: columns * lines }, (_, i) => {
      const line = Math.floor(i / columns) % (lines / (rows ?? 1)), middle = lines / (rows ?? 1) / 2;
      return Math.max(Math.abs((i % columns) + 0.5 - columns / 2) - columns / 2 + 3, Math.abs(line + 0.5 - middle) - middle + 3);
    }) }), ...(rows && { rows }),
  });
  const drawn = { ...drawingOf(200, 50), inRows: drawingOf(100, 100, 2) }, form: ShapeForm = { form: "letters", words: "जन्मदिन", drawn, isTall: true, isNeat: true };
  const [tall, wide] = [{ x: 50, y: 50, width: 900, height: 1650 }, { x: 0, y: 0, width: 1800, height: 900 }];
  const [figure, ...others] = figuresIn(form, tall);
  expect([figure!.box.width, figure!.box.height, others.length]).toEqual([900, 900, 0]);
  for (const { y, height } of placesInShape(photos(20), form, tall, 6)) expect(y >= figure!.box.y + 449 || y + height <= figure!.box.y + 451, `${y} and ${height}`).toBe(true);
  expect(placesInShape(photos(20), form, tall, 6)).toHaveLength(20);
  for (const [other, area] of [[form, wide], [{ ...form, isTall: undefined }, tall]] as const) expect(figuresIn(other as ShapeForm, area)[0]!.map).toBe(mapOf(drawn));
  expect(parseWordDrawing(JSON.parse(JSON.stringify(drawn)))).toEqual(drawn);
  const { inRows: _, ...inOne } = drawn;
  for (const broken of [{}, { ...drawn.inRows, rows: 7 }, { ...drawn.inRows, rows: 3 }, { ...drawn.inRows, rows: undefined }, 5]) expect(parseWordDrawing({ ...inOne, inRows: broken })).toEqual(inOne);
});

/** Photos of which a side has only a strip of a stroke along it, thinner than a fifth of the photo. */
function strips(form: ShapeForm, area: (typeof areas)[number], count: number): number {
  const figures = figuresIn(form, area), isIn = (x: number, y: number) => outsideFigures(figures, x, y) <= 0;
  return placesInShape(photos(count), form, area, 12).filter((place) => [1, -1].some((inwards) => {
    const edge = inwards > 0 ? place.y : place.y + place.height;
    let [all, thin] = [0, 0];
    for (let i = 0; i < 20; i++) {
      const x = place.x + ((i + 0.5) * place.width) / 20;
      if (!isIn(x, edge + inwards * 0.5) || !isIn(x, edge - inwards * 14)) continue;
      all++;
      if (!isIn(x, edge + (inwards * place.height) / 5)) thin++;
    }
    return all > 5 && thin / all > 0.7;
  })).length;
}

it("ends rows of neat letters where strokes do, without strips of them in the next row", () => {
  let [former, neat] = [0, 0];
  for (const words of ["2", "7", "25", "50", "LOVE", "BEST", "A", "2027"]) for (const area of areas) for (const count of [12, 16, 20, 25, 30, 40, 50]) {
    former += strips(letters(words), area, count);
    neat += strips({ ...letters(words), isNeat: true }, area, count);
  }
  expect(former).toBeGreaterThan(12);
  expect(neat).toBeLessThan(former / 8);
});

/** The narrowest space between two photos, one beside or above the other. */
function gapIn(places: readonly ShapePlace[]): number {
  let least = Infinity;
  for (const one of places) for (const other of places) {
    const [across, down] = [Math.max(one.x, other.x) - Math.min(one.x + one.width, other.x + other.width), Math.max(one.y, other.y) - Math.min(one.y + one.height, other.y + other.height)];
    if (one !== other && Math.min(across, down) < -1) least = Math.min(least, Math.max(across, down));
  }
  return least;
}

it("keeps gaps in neat letters to an eighth of a stroke, but leaves the narrow ones and all that can just be seen", () => {
  const area = { x: 0, y: 0, width: 720, height: 720 };
  // The stroke of an I is as wide as its box.
  const form = { ...letters("I"), isNeat: true as const }, stroke = figuresIn(form, area)[0]!.box.width;
  const gapWith = (gap: number) => gapIn(placesInShape(photos(5), form, area, gap));
  expect(gapWith(stroke / 4)).toBeCloseTo(stroke / 8, 0);
  expect(gapWith(3)).toBeCloseTo(3);
  expect(gapWith(0)).toBeCloseTo(0);
  // The letters of a long word are so thin that an eighth of them couldn't be seen.
  const small = { x: 0, y: 0, width: 720, height: 40 };
  expect(gapIn(placesInShape(photos(8), { ...letters("MIA"), isNeat: true }, small, 6))).toBeCloseTo(2);
});

it("ends a row exactly where the bar of a neat T ends, not where the raster has it", () => {
  const form = { ...letters("T"), isNeat: true as const }, area = areas[0]!;
  const bar = figuresIn(form, area)[0]!.parts[0]!.numbers, end = bar[1]! + bar[3]!;
  const nearest = (shape: ShapeForm) => Math.min(...placesInShape(photos(9), shape, area, 0).map(({ y, height }) => Math.abs(y + height - end)));
  expect(nearest(letters("T"))).toBeGreaterThan(1);
  expect(nearest(form)).toBeLessThan(0.1);
});

it("gives the same places for a gap, whatever gap was asked for before", () => {
  const photos = Array.from({ length: 240 }, (_, i) => ({ id: `${i}`, width: i % 3 ? 4 : 3, height: i % 3 ? 3 : 4 }));
  const area = { x: 5, y: 9, width: 900, height: 700 }, form = { form: "letters", words: "R2", isTall: true, isNeat: true } as const;
  const asked = (words: string, gaps: readonly number[]) => gaps.map((gap) => placesInShape(photos, { ...form, words }, area, gap)).at(-1)!;
  const alone = asked("R2", [6]);
  asked("A", [1]); asked("B", [1]); asked("C", [1]); asked("D", [1]); // So that nothing of R2 is remembered.
  expect(asked("R2", [2, 9, 6])).toEqual(alone);
  expect(asked("R2", [2])).not.toEqual(alone);
});

it("knows whether a point is in a figure just as the distance says it", () => {
  const area = { x: 0, y: 0, width: 300, height: 260 };
  const forms = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&♥", "É", "Ç"].map((words) => ({ form: "letters", words }) as const);
  for (const form of [...forms, { form: "heart" }, { form: "star" }, { form: "circle" }, { form: "arrow" }] as const) {
    const figures = figuresIn(form, area, true);
    for (let y = 1.3; y < 260; y += 7) for (let x = 0.7; x < 300; x += 7) expect(isInFigures(figures, x, y), JSON.stringify([form, x, y])).toBe(outsideFigures(figures, x, y) <= 0);
  }
});
