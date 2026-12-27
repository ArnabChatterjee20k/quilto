import { expect, it } from "vitest";
import { figuresOf, noAdjustments, outsideFigures, placeLayout, placePhotos, shapePlaces } from "@quilto/engine";
import type { Photo } from "@quilto/engine";
import { collageFrom, hasSameLook, isByDate, isOrderDue, mostSpacing, photosSwapped, startingChoices, withArrowByDate, withEverybodyInShape, withoutPhotos, withShapeOrder, withSpacesFor } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { inOneGo, photosCuttingFaces, placesShowingAgain } from "../src/cut-faces.ts";
import { ARROW_FORMAT, KEPT_FORMAT, readCollage, SHAPE_FORMAT } from "../src/kept-collage.ts";
import { spreadByDate } from "../src/page-changes.ts";
import { looksDifferent } from "../src/visible-change.ts";

const idsOf = (count: number) => Array.from({ length: count }, (_, i) => `photo-${i}`);
/** Every third one shows somebody at its side. */
const photosOf = ({ photoIds }: Pick<CollageChoices, "photoIds">): Photo[] => photoIds.map((id) => {
  const i = Number(id.slice(6));
  return { id, width: [900, 600, 700][i % 3]!, height: 700, ...(i % 3 === 0 && { crop: { zoom: 1, faces: [{ x: 0.05, y: 0.2, width: 0.2, height: 0.3 }] } }) };
});
const grid: CollageChoices = { ...startingChoices, photoIds: idsOf(30), layout: { kind: "grid", columns: "auto" } };
const inShape = (before: CollageChoices, changes: Partial<CollageChoices>) => withShapeOrder({ ...before, ...changes }, before, photosOf);
const heart = inShape(grid, { layout: { kind: "shape", form: "heart" } });
const orderOf = ({ layout }: CollageChoices) => (layout.kind === "shape" ? layout.order : undefined);
/** Which photo each place has. */
const placesOf = (choices: CollageChoices) => (orderOf(choices) ?? choices.photoIds.map((_, i) => i)).map((i) => choices.photoIds[i]);

it("asks for the order once, and then everybody stays", () => {
  expect(orderOf(heart)!.toSorted((a, b) => a - b)).toEqual(heart.photoIds.map((_, i) => i));
  expect(inShape(heart, {})).toEqual(heart);
  for (const changes of [{ gap: 20 }, { margin: 90 }, { adjustments: { ...noAdjustments, brightness: 9 } }, { lockedPhotoIds: ["photo-4"] }] as Partial<CollageChoices>[]) expect(orderOf(inShape(heart, changes))).toEqual(orderOf(heart));
  // Faces are found later than photos are added.
  const without = withShapeOrder({ ...grid, layout: { kind: "shape", form: "heart" } }, grid, (choices) => photosOf(choices).map(({ crop: _, ...photo }) => photo));
  expect(withShapeOrder({ ...without, gap: 9 }, without, photosOf).layout).toEqual(without.layout);
});

it("gives the same places when the same shape is chosen again, also when nobody was known before", () => {
  const layout = { kind: "shape", form: "heart" } as const;
  const unknown = withShapeOrder({ ...grid, layout }, grid, (choices) => photosOf(choices).map(({ crop: _, ...photo }) => photo));
  expect(orderOf(unknown)).not.toEqual(orderOf(heart));
  for (const before of [heart, unknown, inShape(grid, { layout: { kind: "shape", form: "star" } })]) expect(inShape(before, { layout: { ...layout } })).toEqual(heart);
});

it("puts the oldest photo where the arrow begins and the newest at its tip, and leaves alone what the person placed", () => {
  const arrow = inShape(grid, { layout: { kind: "shape", form: "arrow" } });
  const nobody = (choices: CollageChoices) => photosOf(choices).map(({ crop: _, ...photo }) => photo);
  const at = (id: string) => (id === "photo-5" ? undefined : 1000 - Number(id.slice(6)));
  const locked = { ...arrow, lockedPhotoIds: ["photo-3"], layout: { ...arrow.layout, order: [3, ...arrow.photoIds.map((_, i) => i).filter((i) => i !== 3)] } } as CollageChoices;
  const placed = placesOf(withArrowByDate(locked, at, nobody));
  expect([placed[0], placed[5]]).toEqual(["photo-3", "photo-5"]); // Where they were.
  const others = placed.filter((_, i) => i !== 0 && i !== 5).map((id) => at(id!)!);
  expect(others).toHaveLength(28);
  expect(others).toEqual(others.toSorted((a, b) => a - b));
  // Without dates nothing moves, and nor does it in another form.
  expect(placesOf(withArrowByDate(arrow, () => undefined, photosOf))).toEqual(placesOf(arrow));
  expect(withArrowByDate(heart, at, photosOf)).toBe(heart);
});

it("only closes the gap when a photo is removed, except for people it would cut, who trade places with one photo each", () => {
  // In every other photo, people stand on both sides.
  const groupsOf = (choices: Pick<CollageChoices, "photoIds">): Photo[] => photosOf(choices).map(({ crop: _, ...photo }) => (Number(photo.id.slice(6)) % 2 ? photo : { ...photo, crop: { zoom: 1, faces: [0.06, 0.74].map((x) => ({ x, y: 0.12, width: 0.2, height: 0.25 })) } }));
  const laid = (layout: CollageChoices["layout"]) => withShapeOrder({ ...grid, layout }, grid, groupsOf);
  const nobody = (choices: Pick<CollageChoices, "photoIds">) => photosOf(choices).map(({ crop: _, ...photo }) => photo);
  const remove = (choices: CollageChoices, ids: readonly string[], known = groupsOf) => withShapeOrder(withoutPhotos(choices, new Set(ids)), choices, known);
  const cutIn = (choices: CollageChoices) => {
    const photos = groupsOf(choices), order = orderOf(choices) ?? photos.map((_, i) => i), collage = collageFrom(choices, photos.length);
    const inOrder = order.map((photo) => photos[photo]!);
    const cut = photosCuttingFaces({ collage, photos: inOrder, placements: Float32Array.from(shapePlaces(photos, collage).flatMap(({ x, y, width, height }) => [x, y, width, height])), angles: undefined, crops: inOrder.map(({ crop }) => crop) });
    return cut.map((i) => inOrder[i]!.id);
  };
  const byDate = withArrowByDate(laid({ kind: "shape", form: "arrow", byDate: "due" }), (id) => 1000 - Number(id.slice(6)), groupsOf);
  let trades = 0;
  for (const shape of [laid({ kind: "shape", form: "heart" }), laid({ kind: "shape", form: "letters", words: "50" }), byDate]) {
    const before = placesOf(shape);
    for (const gone of [...before.map((id) => [id!]), [before[11]!, "photo-3"]]) {
      const left = before.filter((id) => !gone.includes(id!));
      expect(placesOf(remove(shape, gone, nobody))).toEqual(left);
      const after = remove(shape, gone), moved = left.filter((id, i) => id !== placesOf(after)[i]);
      expect(isByDate(after)).toBe(shape === byDate);
      const wereCut = cutIn(shape);
      if (shape === byDate) {
        const isWorse = cutIn(remove(shape, gone, nobody)).length > wereCut.filter((id) => !gone.includes(id)).length;
        expect(isOrderDue(after)).toBe(isWorse); // Sorted again, people find a whole place near them in time.
        if (!isWorse) expect(moved).toEqual([]);
        continue;
      }
      const inGap = cutIn(remove(shape, gone, nobody)).filter((id) => !wereCut.includes(id));
      expect(cutIn(after).filter((id) => !wereCut.includes(id))).toEqual([]);
      expect(moved.length).toBeLessThanOrEqual(2 * inGap.length);
      trades += inGap.length;
      // Whoever was placed by hand stays, also when the other photo of that swap is the one removed.
      const byHand = { ...shape, placesTaken: Object.fromEntries(inGap.map((id) => [id, gone[0]!])) };
      expect(placesOf(remove(byHand, gone))).toEqual(left);
      // And so does a photo with a crop by hand, whether it is cut or would have to make room.
      for (const hasCrop of [(id: string) => inGap.includes(id), (id: string) => !inGap.includes(id)]) {
        const cropped = { ...shape, crops: Object.fromEntries(shape.photoIds.filter(hasCrop).map((id) => [id, { zoom: 1, y: 0.4 }])) };
        const placed = placesOf(remove(cropped, gone));
        for (const [i, id] of left.entries()) if (cropped.crops[id!]) expect(placed[i]).toBe(id);
      }
    }
    const locked = { ...shape, lockedPhotoIds: [before[7]!, before[29]!] };
    const after = remove(locked, [before[2]!]);
    for (const id of locked.lockedPhotoIds) expect(movedFrom(locked, after, id)).toBeLessThanOrEqual(nearestTo(locked, after, id) + 0.01);
  }
  expect(trades).toBeGreaterThan(2);
});

const middlesOf = (choices: CollageChoices) => shapePlaces(photosOf(choices), collageFrom(choices, choices.photoIds.length)).map(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }));
const whereIs = (choices: CollageChoices, id: string) => middlesOf(choices)[placesOf(choices).indexOf(id)]!;
const movedFrom = (before: CollageChoices, after: CollageChoices, id: string) => Math.hypot(whereIs(after, id).x - whereIs(before, id).x, whereIs(after, id).y - whereIs(before, id).y);
/** How far the nearest place is from where the photo was. */
const nearestTo = (before: CollageChoices, after: CollageChoices, id: string) => Math.min(...middlesOf(after).map(({ x, y }) => Math.hypot(x - whereIs(before, id).x, y - whereIs(before, id).y)));

it("keeps a locked photo in the place nearest to where it was, in each removal, also when nobody is in the photos", () => {
  const nobody = (choices: Pick<CollageChoices, "photoIds">) => photosOf(choices).map(({ crop: _, ...photo }) => photo);
  for (const known of [nobody, photosOf]) {
    const laid = withShapeOrder({ ...grid, layout: { kind: "shape", form: "heart" } }, grid, known);
    for (const place of [4, 5, 10, 12, 20]) {
      const id = placesOf(laid)[place]!;
      let now: CollageChoices = { ...laid, lockedPhotoIds: [id] };
      for (const gone of [1, 3, 9, 14, 0, 7]) {
        const next = withShapeOrder(withoutPhotos(now, new Set([placesOf(now).filter((other) => other !== id)[gone]!])), now, known);
        expect(movedFrom(now, next, id)).toBeLessThanOrEqual(nearestTo(now, next, id) + 0.01);
        expect(next.lockedPhotoIds).toEqual([id]);
        now = next;
      }
    }
  }
});

/** In every other photo, people stand on both sides. */
const groupsIn = ({ photoIds }: Pick<CollageChoices, "photoIds">): Photo[] => photoIds.map((id) => {
  const i = Number(id.slice(6));
  return { id, width: [900, 600, 700][i % 3]!, height: 700, ...(i % 2 === 0 && { crop: { zoom: 1, faces: [0.06, 0.74].map((x) => ({ x, y: 0.12, width: 0.2, height: 0.25 })) } }) };
});

it("leaves a photo that was swapped by hand where it is, also when others go after its partner", () => {
  const many = { ...grid, photoIds: idsOf(40) };
  const laid = withShapeOrder({ ...many, layout: { kind: "shape", form: "heart" } }, many, groupsIn);
  const remove = (choices: CollageChoices, id: string) => withShapeOrder(withoutPhotos(choices, new Set([id])), choices, groupsIn);
  for (const [first, partner] of [["photo-2", "photo-9"], ["photo-8", "photo-21"], ["photo-14", "photo-30"], ["photo-26", "photo-3"]] as const) {
    const alone = remove(withShapeOrder({ ...laid, ...photosSwapped(laid, first, partner) }, laid, groupsIn), partner);
    for (const third of alone.photoIds.filter((id) => id !== first)) {
      const before = placesOf(alone).filter((id) => id !== third);
      expect(placesOf(remove(alone, third)).indexOf(first), `${first}, then ${third}`).toBe(before.indexOf(first));
    }
  }
});

/** Portraits, a few groups and a few photos without people, in many shapes. */
const mixed = ({ photoIds }: Pick<CollageChoices, "photoIds">): Photo[] => photoIds.map((id) => {
  const i = Number(id.slice(6)), side = [900, 1200, 1500][(i * 7) % 3]!;
  if (i % 9 === 4) return { id, width: 1500, height: side };
  const faces = i % 10 === 7 ? [0.05, 0.4, 0.76].map((x) => ({ x, y: 0.2 + (i % 3) * 0.05, width: 0.18, height: 0.3 })) : [{ x: 0.2 + (i % 5) * 0.1, y: 0.1 + (i % 4) * 0.08, width: 0.22 + (i % 3) * 0.06, height: 0.3 + (i % 3) * 0.05 }];
  return { id, width: i % 10 === 7 ? 1500 : 1000, height: i % 10 === 7 ? 1000 : side, crop: { zoom: 1, faces } };
});
const cutAmong = (choices: CollageChoices, photosOf: (choices: Pick<CollageChoices, "photoIds">) => Photo[]) => {
  const photos = photosOf(choices), order = orderOf(choices) ?? photos.map((_, i) => i), collage = collageFrom(choices, photos.length);
  const inOrder = order.map((photo) => photos[photo]!), places = shapePlaces(photos, collage);
  const cut = photosCuttingFaces({ collage, photos: inOrder, placements: Float32Array.from(places.flatMap(({ x, y, width, height }) => [x, y, width, height])), angles: undefined, crops: inOrder.map(({ crop }) => crop) });
  return cut.map((i) => inOrder[i]!.id);
};

it.each([{ form: "letters", words: "50" }, { form: "star" }, { form: "arrow" }, { form: "arrow", byDate: "due" }, { form: "heart" }] as const)("never cuts more people than before a removal, or than arranging all anew would, in $form", (shape) => {
  const many = { ...grid, photoIds: idsOf(60) }, at = (id: string) => 1000 - Number(id.slice(6));
  const sorted = (choices: CollageChoices) => (isOrderDue(choices) ? withArrowByDate(choices, at, mixed) : choices);
  let seed = 7;
  const random = (below: number) => (seed = (seed * 16807) % 2147483647) % below;
  let now = sorted(withShapeOrder({ ...many, layout: { kind: "shape", ...shape } }, many, mixed));
  const start = now;
  for (let i = 0; i < 100; i++) {
    if (i % 12 === 0) now = start; // Some one after the other.
    const gone = now.photoIds[random(now.photoIds.length)]!;
    const without = withoutPhotos(now, new Set([gone]));
    const [next, anew] = [sorted(withShapeOrder(without, now, mixed)), sorted(withShapeOrder(without, now, mixed, true))];
    const were = cutAmong(now, mixed).filter((id) => id !== gone), are = cutAmong(next, mixed), wouldBe = cutAmong(anew, mixed);
    expect(are.length, `${i}: ${gone}, ${were.length} before, ${wouldBe.length} anew`).toBeLessThanOrEqual(Math.max(were.length, wouldBe.length));
    now = next;
  }
});

it("shows as many people after several removals in a row as before the first, if arranging all anew would", () => {
  /** Half of them groups of one to four small faces near an edge, the others portraits. */
  const crowd = ({ photoIds }: Pick<CollageChoices, "photoIds">): Photo[] => photoIds.map((id) => {
    const i = Number(id.slice(6)), isGroup = i % 2 === 0, people = 1 + ((i >> 1) % 4);
    if (i % 30 === 11) return { id, width: 1200, height: 800 };
    const faces = isGroup ? Array.from({ length: people }, (_, person) => ({ x: 0.03 + ((i >> 2) % 3) * 0.04 + person * 0.21, y: 0.05 + (i % 7) * 0.1, width: 0.12, height: 0.2 })) : [{ x: 0.3, y: 0.15 + (i % 4) * 0.05, width: 0.35, height: 0.35 }];
    return { id, width: isGroup ? 1200 : 800, height: isGroup ? 800 : 1200, crop: { zoom: 1, faces } };
  });
  const many = { ...grid, photoIds: idsOf(60) };
  let seed = 11;
  const random = (below: number) => (seed = (seed * 16807) % 2147483647) % below;
  for (const shape of [{ form: "star" }, { form: "letters", words: "50" }, { form: "heart" }] as const) {
    const start = withShapeOrder({ ...many, layout: { kind: "shape", ...shape } }, many, crowd);
    for (let i = 0; i < 12; i++) {
      let now = start;
      const steps: number[] = [];
      for (let k = 0; k < 4; k++) {
        const without = withoutPhotos(now, new Set([now.photoIds[random(now.photoIds.length)]!]));
        const next = withShapeOrder(without, now, crowd), wouldBe = cutAmong(withShapeOrder(without, now, crowd, true), crowd).length;
        const were = cutAmong(start, crowd).filter((id) => next.photoIds.includes(id)).length, are = cutAmong(next, crowd).length;
        steps.push(are);
        expect(are, `${shape.form} ${i}: ${steps}`).toBeLessThanOrEqual(Math.max(were, wouldBe));
        now = next;
      }
    }
  }
});

it("trades with the nearest photo that shows everybody", () => {
  const ids = ["far", "near", "group", "next"];
  const at = (widths: readonly number[]) => ({
    collage: collageFrom({ ...grid, photoIds: ids }, 4), ids, angles: undefined, placements: Float32Array.from([0, 1200, 1800, 2400].flatMap((x, i) => [x, 0, widths[i]!, 400])),
    photos: ids.map((id) => ({ id, width: 900, height: 600 })), crops: ids.map((id) => (id === "group" ? { zoom: 1, faces: [0.02, 0.78].map((x) => ({ x, y: 0.3, width: 0.2, height: 0.3 })) } : undefined)),
  });
  expect(inOneGo(placesShowingAgain(at([600, 600, 600, 600]), at([600, 600, 300, 300]), new Set())).photoAt).toEqual([0, 2, 1, 3]);
});

it("sends three photos around when no two of them can trade places", () => {
  const ids = ["wide group", "narrow group", "nobody"];
  const groups: Record<string, readonly number[]> = { "wide group": [0.02, 0.83], "narrow group": [0.16, 0.69] };
  const at = (widths: readonly number[]) => ({
    collage: collageFrom({ ...grid, photoIds: ids }, 3), ids, angles: undefined, placements: Float32Array.from([0, 700, 1400].flatMap((x, i) => [x, 0, widths[i]!, 400])),
    photos: ids.map((id) => ({ id, width: 900, height: 600 })), crops: ids.map((id) => (groups[id] ? { zoom: 1, faces: groups[id].map((x) => ({ x, y: 0.3, width: 0.15, height: 0.3 })) } : undefined)),
  });
  const round = (staying: readonly string[]) => inOneGo(placesShowingAgain(at([600, 600, 420]), at([280, 600, 420]), new Set(staying)));
  expect(round([])).toEqual({ photoAt: [2, 0, 1], wereCut: new Set(), areCut: 0 });
  expect(round(["nobody"])).toEqual({ photoAt: [0, 1, 2], wereCut: new Set(), areCut: 1 });
});

it("places everybody after a removal when their faces weren't known before it", () => {
  const nobody = (choices: Pick<CollageChoices, "photoIds">) => groupsIn(choices).map(({ crop: _, ...photo }) => photo);
  const many = { ...grid, photoIds: idsOf(60) };
  const early = withShapeOrder({ ...many, layout: { kind: "shape", form: "heart" } }, many, nobody);
  const without = withoutPhotos(early, new Set(["photo-0"]));
  expect(placesOf(withShapeOrder(without, early, nobody))).toEqual(placesOf(early).filter((id) => id !== "photo-0"));
  expect(placesOf(withShapeOrder(without, early, groupsIn, true))).not.toEqual(placesOf(withShapeOrder(without, early, groupsIn)));
});

it("lays the first of several pages as if nobody had been removed", () => {
  const at = (id: string) => 1000 - Number(id.slice(6));
  for (const [count, pages] of [[30, 2], [40, 2], [60, 3]] as const) {
    const all = { ...grid, photoIds: idsOf(count) };
    const arrow = withArrowByDate(withShapeOrder({ ...all, layout: { kind: "shape", form: "arrow", byDate: "due" } }, all, groupsIn), at, groupsIn);
    const spread = spreadByDate(arrow, pages, at);
    expect(spread.photoIds.length).toBeLessThan(count);
    expect(withShapeOrder(spread, arrow, groupsIn)).toEqual(withShapeOrder(spread, arrow, groupsIn, true));
  }
});

it("sorts an arrow again when photos come or its size changes, until somebody moves photos by hand", () => {
  const at = (id: string) => 1000 - Number(id.slice(6));
  const byDate = (choices: CollageChoices) => (choices.layout.kind === "shape" ? choices.layout.byDate : undefined);
  const due = inShape(grid, { layout: { kind: "shape", form: "arrow", byDate: "due" } });
  expect(isOrderDue(due)).toBe(true);
  const done = withArrowByDate(due, at, photosOf);
  expect(byDate(done)).toBe("done");
  for (const changes of [{ gap: 20 }, { lockedPhotoIds: ["photo-4"] }]) expect(inShape(done, changes).layout).toEqual(done.layout);
  for (const changes of [{ photoIds: idsOf(33) }, { photoIds: [...idsOf(29), "photo-77"] }, { size: "Square" }] as Partial<CollageChoices>[]) expect(byDate(inShape(done, changes))).toBe("due");

  const swapped = inShape(done, photosSwapped(done, "photo-1", "photo-9"));
  expect(isByDate(swapped)).toBe(false);
  expect(orderOf(swapped)).toEqual(orderOf(done)); // Only the two have moved.
  expect(isByDate(inShape(done, { photoIds: done.photoIds.toReversed() }))).toBe(false);
  // Turned on again, the swapped ones go back to their dates too.
  expect(placesOf(withArrowByDate(inShape(swapped, { layout: { ...swapped.layout, byDate: "due" } as CollageChoices["layout"] }), at, photosOf))).toEqual(placesOf(done));

  const star = inShape(done, { layout: { ...done.layout, form: "star" } as CollageChoices["layout"] });
  expect([isByDate(star), byDate(star)]).toEqual([false, "done"]);
  expect(isByDate(inShape(star, photosSwapped(star, "photo-1", "photo-9")))).toBe(false);
  expect(isOrderDue(inShape(star, { layout: { ...star.layout, form: "arrow" } as CollageChoices["layout"] }))).toBe(true);
});

/** Heads high, low and at the side, three people side by side, and now and then nobody. */
const party = ({ photoIds }: Pick<CollageChoices, "photoIds">): Photo[] => photoIds.map((id, i) => {
  const face = (x: number, y: number, width: number, height: number) => ({ x: x - width / 2, y, width, height });
  const people = [
    [900, 1200, [face(0.5, 0.2, 0.42, 0.36)]], [800, 1200, [face(0.5, 0.2, 0.3, 0.22)]], [900, 1200, [face(0.48, 0.11, 0.2, 0.17)]], [1200, 900, [face(0.5, 0.2, 0.24, 0.34)]],
    [1200, 675, [face(0.5, 0.16, 0.16, 0.3)]],
  ] as const;
  const group = [1200, 900, [0.25, 0.5, 0.75].map((x) => face(x, 0.34, 0.14, 0.2))] as const;
  const [width, height, faces] = i % 6 === 5 ? ([1200, 800, []] as const) : i % 7 === 3 ? group : people[i % 5]!;
  return { id, width, height, crop: { zoom: 1, faces } };
});
const cutIn = (choices: CollageChoices) => {
  const photos = party(choices), collage = collageFrom(choices, photos.length);
  const { placements, angles } = placeLayout(photos, collage);
  return photosCuttingFaces({ collage, photos, placements, angles, crops: photos.map(({ crop }) => crop) }).map((i) => choices.photoIds[i]!);
};
const written = (words: string, count: number, photosOf: typeof party) => {
  const before = { ...grid, photoIds: idsOf(count) };
  return withShapeOrder({ ...before, layout: { kind: "shape", form: "letters", words } }, before, photosOf);
};

it("cuts nobody in a number or in letters, but for a group of three when there are few places", () => {
  for (const words of ["2026", "50", "A&B"]) for (const count of [12, 30, 130])
    expect(cutIn(written(words, count, party)).filter((id) => count > 12 || Number(id.slice(6)) % 7 !== 3), `${words} ${count}`).toEqual([]);
});

it("keeps an arrow in the order of dates but for a tenth of it, where that shows people", () => {
  for (const count of [12, 30, 130]) {
    const photoIds = idsOf(count), before = { ...grid, photoIds };
    const arrow = withShapeOrder({ ...before, layout: { kind: "shape", form: "arrow" } }, before, party);
    const byDate = withArrowByDate(arrow, (id) => Number(id.slice(6)), party);
    const moved = placesOf(byDate).map((id, i) => Math.abs(photoIds.indexOf(id!) - i));
    expect(Math.max(...moved), `${count}`).toBeLessThanOrEqual(Math.max(2, count / 10));
    expect(moved.filter((by) => by > 0).length, `${count}`).toBeGreaterThan(0);
    expect(cutIn(byDate).length, `${count}`).toBeLessThanOrEqual(2);
  }
});

it("moves the ones that are cut when faces are found later, but none that is locked or cropped by the person", () => {
  const early = written("2026", 30, (choices) => party(choices).map(({ crop: _, ...photo }) => photo));
  const cut = cutIn(early);
  expect(cut.length).toBeGreaterThan(3);
  const late = withEverybodyInShape(early, party);
  expect(cutIn(late).length).toBeLessThan(cut.length / 2);
  expect(placesOf(late).toSorted()).toEqual(early.photoIds.toSorted());
  expect(withEverybodyInShape(late, party)).toBe(late);

  const [locked, cropped] = [cut[0]!, cut[1]!];
  const staying = placesOf(withEverybodyInShape({ ...early, lockedPhotoIds: [locked], crops: { [cropped]: { zoom: 1 } } }, party));
  for (const id of [locked, cropped]) expect(staying.indexOf(id)).toBe(placesOf(early).indexOf(id));
});

it("leaves the locked photos where they are when the shape changes", () => {
  const lockedPhotoIds = ["photo-3", "photo-17", "photo-28"];
  const before = placesOf({ ...heart, lockedPhotoIds });
  const star = placesOf(inShape({ ...heart, lockedPhotoIds }, { layout: { ...heart.layout, form: "star" } as CollageChoices["layout"] }));
  expect(star.toSorted()).toEqual(before.toSorted());
  const own = placesOf(inShape({ ...grid, lockedPhotoIds }, { layout: { kind: "shape", form: "star" } }));
  for (const id of lockedPhotoIds) expect(own.indexOf(id)).toBe(grid.photoIds.indexOf(id));
});

it("leaves the locked photos where they are when the canvas gets another size", () => {
  const letters = inShape(grid, { layout: { kind: "shape", form: "letters", words: "50" } });
  const before = placesOf(letters);
  for (const size of ["Square", "Story 9:16", "Banner 2:1"] as const) {
    // The ones that would move.
    const lockedPhotoIds = before.filter((id, i) => id !== placesOf(inShape(letters, { size }))[i]).slice(0, 3) as string[];
    expect(lockedPhotoIds.length, size).toBeGreaterThan(0);
    const after = placesOf(inShape({ ...letters, lockedPhotoIds }, { size }));
    for (const id of lockedPhotoIds) expect(after.indexOf(id), size).toBe(before.indexOf(id));
  }
});

it("keeps the order of the photos that are left when others come or go", () => {
  const left = heart.photoIds.filter((_, i) => i % 5 !== 0);
  const order = placesOf(heart).filter((id) => left.includes(id!));
  expect(placesOf(withSpacesFor(heart, left))).toEqual(order);
  const more = [...heart.photoIds, "photo-90", "photo-91"];
  expect(placesOf(withSpacesFor(heart, more)).slice(0, 30)).toEqual(placesOf(heart));
});

it("swaps two photos and no other one", () => {
  const swapped = placesOf(inShape(heart, photosSwapped(heart, "photo-2", "photo-21")));
  expect(swapped).toEqual(placesOf(heart).map((id) => (id === "photo-2" ? "photo-21" : id === "photo-21" ? "photo-2" : id)));
});

it("is the same look with other words and in another order, and another one as a star", () => {
  const letters: CollageChoices = { ...grid, layout: { kind: "shape", form: "letters" } };
  expect(hasSameLook(letters, { ...letters, layout: { kind: "shape", form: "letters", words: "7", order: [1, 0] } })).toBe(true);
  expect(hasSameLook(letters, heart)).toBe(false);
});

it("draws no shadow in a shape, and has less room for a gap than rows have", () => {
  const withShadow: CollageChoices = { ...heart, photoStyle: { shadow: { strength: 0.4, softness: 20, distance: 5 } } };
  expect(collageFrom(withShadow, 30).photoStyle?.shadow).toBeUndefined();
  expect(collageFrom({ ...withShadow, isFreeform: true }, 30).photoStyle?.shadow).toBeDefined();
  expect(mostSpacing(heart, 400).gap).toBeLessThan(mostSpacing(grid, 400).gap);
});

it("ends the gap in letters where it stops getting wider, and draws a wider one that was kept as before", () => {
  for (const words of ["50", "2027", "A&B"]) for (const size of ["Photo 3:2", "Story 9:16"] as const) {
    const letters: CollageChoices = { ...grid, size, layout: { kind: "shape", form: "letters", words, isTall: true, isNeat: true } }, most = mostSpacing(letters, 30).gap;
    const placed = (gap: number) => placeLayout(photosOf(letters), collageFrom({ ...letters, gap }, 30)).placements;
    expect(most, words).toBeGreaterThan(3);
    for (let gap = 3; gap < most; gap++) expect(placed(gap + 1), `${words}, ${gap}`).not.toEqual(placed(gap));
    // What collages from before it ended there have.
    const asked = { ...collageFrom(letters, 30), gap: 400 };
    expect(placed(50)).toEqual(placeLayout(photosOf(letters), asked).placements);
  }
});

it("reads a kept shape, and takes only what it can use", () => {
  const read = (layout: unknown) => {
    const result = readCollage({ format: KEPT_FORMAT, changedAt: 5, choices: { ...grid, photoIds: ["photo-0", "photo-1"], layout }, photoNames: ["a", "b"] }, new Set(grid.photoIds));
    if (result.kind !== "collage") throw new Error();
    return result;
  };
  for (const layout of [{ kind: "shape", form: "heart" }, { kind: "shape", form: "letters", words: "7♥", order: [1, 0] }, { kind: "shape", form: "letters", example: "A" }]) expect(read(layout)).toMatchObject({ isRepaired: false, choices: { layout } });
  expect(read({ kind: "shape", form: "letters", words: "<b>é日5555" }).choices.layout).toEqual({ kind: "shape", form: "letters", words: "BÉ55" });
  for (const words of [5, null, "", "日", {}]) expect(read({ kind: "shape", form: "letters", words }).choices.layout).toEqual({ kind: "shape", form: "letters" });
  for (const example of [5, null, "", "日", {}]) expect(read({ kind: "shape", form: "letters", example }).choices.layout).toEqual({ kind: "shape", form: "letters" });
  for (const wrong of [{ form: "cat" }, {}, { form: "heart", order: "10" }, { form: "heart", order: [0.5] }, { form: "heart", order: [NaN] }, { form: "heart", order: { length: 1e9 } }]) {
    const { isRepaired, choices } = read({ kind: "shape", ...wrong });
    expect(isRepaired).toBe(true);
    expect(choices.layout.kind).toBe("justified");
  }
  // Numbers that fit no photo, or one twice, still give every photo one place.
  for (const order of [[7, 0], [0, 0], [-1, 1], [1], Array(100_000).fill(0)]) {
    const { choices } = read({ kind: "shape", form: "heart", order });
    const placements = placePhotos(photosOf(choices), collageFrom(choices, 2));
    expect(placements).toHaveLength(8);
    expect(placements.every(Number.isFinite)).toBe(true);
    expect([...placements.subarray(0, 4)]).not.toEqual([...placements.subarray(4)]);
  }
});

it("notices a face that the shape cuts off, and not one that it leaves", () => {
  const collage = collageFrom(heart, 30), placements = placePhotos(photosOf(heart), collage), figures = figuresOf(collage)!;
  const isCutAt = (spot: (outside: number) => boolean) => {
    for (let i = 0; i < 30; i++) for (let part = 0.1; part < 0.95; part += 0.1) {
      const [x, y, width, height] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
      if (!spot(outsideFigures(figures, x + width * part, y + height / 2))) continue;
      // As large as the tile, so that only the shape can cut it.
      const size = { width, height }, face = { x: part - 0.05, y: 0.45, width: 0.1, height: 0.1 };
      return photosCuttingFaces({ collage, placements, angles: undefined, photos: Array(30).fill(size).map((one, k) => (k === i ? one : { width: 100, height: 100 })), crops: Array.from({ length: 30 }, (_, k) => (k === i ? { zoom: 1, faces: [face] } : undefined)) }).includes(i);
    }
    throw new Error("no such place");
  };
  expect(isCutAt((outside) => outside > 60)).toBe(true);
  expect(isCutAt((outside) => outside < -200)).toBe(false);
});

it("can be seen when only the outline changes, and shows the background around it", () => {
  const picture = (choices: CollageChoices) => {
    const collage = { ...collageFrom(choices, 30), margin: 0, gap: 0 };
    return { collage, tiles: placeLayout(photosOf(grid), { ...collage, layout: grid.layout }) };
  };
  const [one, other] = [picture(heart), picture({ ...heart, layout: { kind: "shape", form: "star" } })];
  expect(looksDifferent(one, one)).toBe(false);
  expect(looksDifferent(one, other)).toBe(true);
  // The photos fill the canvas, so only the shape lets the background be seen.
  expect(looksDifferent(one, { ...one, collage: { ...one.collage, background: [0, 0, 0, 1] } })).toBe(true);
});

it("keeps the accents of a collage, and none comes to one that was kept without", () => {
  const opened = (words: string) => readCollage({ format: SHAPE_FORMAT, changedAt: 1, choices: { ...startingChoices, layout: { kind: "shape", form: "letters", words } } }, new Set()) as { choices: CollageChoices };
  expect(opened("JOSÉ").choices.layout).toEqual({ kind: "shape", form: "letters", words: "JOSÉ" });
  expect(opened("JOSE").choices.layout).toEqual({ kind: "shape", form: "letters", words: "JOSE" });
});

it("keeps whether an arrow is by date, and nothing else in its place", () => {
  const opened = (byDate: unknown) => (readCollage({ format: ARROW_FORMAT, changedAt: 1, choices: { ...startingChoices, layout: { kind: "shape", form: "arrow", byDate } } }, new Set()) as { choices: CollageChoices }).choices.layout;
  for (const byDate of ["due", "done"]) expect(opened(byDate)).toEqual({ kind: "shape", form: "arrow", byDate });
  for (const byDate of [undefined, true, "yes", {}]) expect(opened(byDate)).toEqual({ kind: "shape", form: "arrow" });
});

it("shows the example of its preset until something is written, and only what stands there decides the places", () => {
  const big = (words?: string, example?: string) => ({ layout: { kind: "shape", form: "letters", ...(words && { words }), ...(example && { example }) } }) as Pick<CollageChoices, "layout">;
  const letter = inShape(grid, big(undefined, "A"));
  expect(orderOf(inShape(letter, { layout: { ...letter.layout, words: "A" } as CollageChoices["layout"] }))).toEqual(orderOf(letter));
  expect(hasSameLook(letter, { ...letter, ...big("MIA") })).toBe(true);
  const figures = (changes: object) => figuresOf(collageFrom({ ...grid, ...changes }, 30));
  expect(figures(big(undefined, "A"))).toEqual(figures(big("A")));
  expect(figures(big("7", "A"))).toEqual(figures(big("7")));
  for (const example of [undefined, "", "?"]) expect(figures({ layout: { kind: "shape", form: "letters", example } })).toEqual(figures(big("50")));
});
