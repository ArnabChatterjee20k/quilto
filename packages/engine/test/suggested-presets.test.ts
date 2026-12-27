import { describe, expect, it } from "vitest";
import { collagePresets, ideasFor, suggestPresets, usualPageCount } from "../src/index.ts";
import type { PhotoColor, PhotoFacts } from "../src/index.ts";

const named = new Map(collagePresets.map((preset) => [preset.id, preset]));
const color = (red: number, green: number, blue: number, share: number): PhotoColor => ({ color: [red, green, blue, 1], share });
const colorful = [color(0.5, 0.72, 0.86, 0.5), color(0.91, 0.85, 0.72, 0.3), color(0.36, 0.54, 0.35, 0.2)];
const night = [color(0.08, 0.09, 0.16, 0.7), color(0.18, 0.16, 0.29, 0.2), color(0.94, 0.65, 0.29, 0.1)];
const pale = [color(0.96, 0.94, 0.9, 0.8), color(0.85, 0.82, 0.78, 0.2)];
const shapes = [[4, 3], [3, 4], [16, 9], [1, 1]] as const;
const photos = (count: number, changes: (i: number) => Partial<PhotoFacts> = () => ({})): PhotoFacts[] =>
  Array.from({ length: count }, (_, i) => ({ width: shapes[i % 4]![0], height: shapes[i % 4]![1], ...changes(i) }));
const people = (count: number) => Array.from({ length: count }, (_, i) => ({ x: 0.1 + i * 0.2, y: 0.2, width: 0.15, height: 0.2 }));
const on = (month: number, day: number, hour = 12) => new Date(2026, month - 1, day, hour).getTime();
const reasons = (facts: PhotoFacts[], colors: readonly PhotoColor[] = colorful) => suggestPresets(facts, colors).map(({ reason }) => reason);
const kinds = (facts: PhotoFacts[], colors: readonly PhotoColor[] = colorful) => reasons(facts, colors).map(({ kind }) => kind);

const sets: [string, PhotoFacts[], readonly PhotoColor[]][] = [2, 3, 5, 12, 40, 130, 1000].flatMap((count): [string, PhotoFacts[], readonly PhotoColor[]][] => [
  [`${count} of a trip`, photos(count, (i) => ({ takenAt: on(5, 3) + (i / count) * 5 * 864e5 })), colorful],
  [`${count} of a party`, photos(count, (i) => ({ faces: people(i % 4), takenAt: on(6, 13, 18) + i * 6e4 })), night],
  [`${count} of food`, photos(count, () => ({ width: 1, height: 1 })), pale],
  [`${count} about which nothing is known`, photos(count), []],
]);

describe("suggestPresets", () => {
  it("offers six different presets that share neither layout nor background with all others", () => {
    for (const [name, facts, colors] of sets) {
      const suggested = suggestPresets(facts, colors);
      expect(suggested, name).toHaveLength(6);
      expect(new Set(suggested.map(({ presetId }) => presetId)).size, name).toBe(6);
      const presets = suggested.map(({ presetId }) => named.get(presetId)!);
      expect(new Set(presets.map(({ layout }) => layout.kind)).size, name).toBeGreaterThanOrEqual(3);
      expect(new Set(suggested.map(({ reason }) => reason.kind)).size, name).toBeGreaterThanOrEqual(colors.length === 0 ? 2 : facts.length < 4 ? 3 : 4);
    }
  });

  it("gives the same for the same photos, and nothing for none", () => {
    for (const [, facts, colors] of sets) expect(suggestPresets(facts, colors)).toEqual(suggestPresets(structuredClone(facts), structuredClone(colors)));
    expect(suggestPresets([], colorful)).toEqual([]);
  });

  it("never guesses a birthday, a wedding, a festival, a baby, love or a pet", () => {
    for (const [name, facts, colors] of sets) {
      for (const { presetId, reason } of suggestPresets(facts, colors, { count: 200 })) {
        const { group, layout } = named.get(presetId)!;
        if (group === "Occasions") expect({ travel: ["days"], "year-in-review": ["months"], "best-friends": ["groups"], party: ["groups"] }[presetId], `${name}: ${presetId}`).toContain(reason.kind);
        expect(layout, name).not.toMatchObject({ form: "letters" });
      }
    }
  });

  it("can say Best friends for groups, but never first, and lets photos without a search count for neither", () => {
    let isThere = false;
    for (const count of [3, 5, 12, 40]) for (const colors of [colorful, night, pale, []]) {
      const ids = suggestPresets(photos(count, () => ({ faces: people(3) })), colors).map(({ presetId }) => presetId);
      expect(ids[0]).not.toBe("best-friends");
      isThere ||= ids.includes("best-friends");
    }
    expect(isThere).toBe(true);
    expect(kinds(photos(40, (i) => (i < 10 ? { faces: people(3) } : {})))).toContain("groups");
    expect(kinds(photos(40, (i) => ({ faces: people(i < 10 ? 3 : 0) })))).not.toContain("groups");
  });

  it("leaves out presets that the caller says are not good enough", () => {
    const [first] = suggestPresets(photos(12), colorful);
    const others = suggestPresets(photos(12), colorful, { isGood: (id) => id !== first!.presetId });
    expect(others).toHaveLength(6);
    expect(others.map(({ presetId }) => presetId)).not.toContain(first!.presetId);
    expect(suggestPresets(photos(12), colorful, { isGood: () => false })).toEqual([]);
  });

  it("speaks of dates only when it knows those of most photos, and they fit", () => {
    const dated = (count: number, when: (i: number) => number) => reasons(photos(count, (i) => ({ takenAt: when(i) })));
    expect(dated(12, (i) => on(5, 3 + (i % 5)))).toContainEqual({ kind: "days", days: 5, from: on(5, 3), to: on(5, 7) });
    // Until four in the morning, it is still the evening before.
    expect(dated(12, (i) => on(6, 13, 18 + i % 9))).toContainEqual({ kind: "day", from: on(6, 13, 18), isEvening: true });
    expect(dated(12, (i) => on(1 + i, 5))).toContainEqual({ kind: "months", from: on(1, 5), to: on(12, 5) });
    const isAboutDates = ({ kind }: { kind: string }) => ["day", "days", "months"].includes(kind);
    expect(reasons(photos(12, (i) => (i < 8 ? { takenAt: on(5, 3) } : {}))).some(isAboutDates)).toBe(false);
    // Two visits, half a year apart.
    expect(dated(12, (i) => on(i % 2 ? 2 : 9, 3)).some(isAboutDates)).toBe(false);
  });

  it("speaks of faces, darkness and shapes only when they are there", () => {
    expect(kinds(photos(12, () => ({ faces: people(3) })))).toContain("groups");
    for (const faces of [undefined, []]) for (const kind of ["groups", "faces"]) expect(kinds(photos(12, () => ({ ...(faces && { faces }) })))).not.toContain(kind);
    expect(kinds(photos(12), night)).toContain("dark");
    for (const colors of [colorful, pale]) expect(kinds(photos(12), colors)).not.toContain("dark");
    expect(kinds(photos(12), night)).not.toContain("bright");
    expect(kinds(photos(12), [])).not.toEqual(expect.arrayContaining(["dark", "bright", "alike-color"]));
    expect(kinds(photos(12, () => ({ width: 1, height: 1 })))).toContain("same-shape");
    expect(kinds(photos(12))).not.toContain("same-shape");
    expect(kinds(photos(12, () => ({ width: 1, height: 1 })))).not.toContain("wide");
  });

  it("suggests none that was marked low, and no strips or shapes for too few photos", () => {
    for (const [name, facts, colors] of sets) for (const { presetId } of suggestPresets(facts, colors)) {
      expect(["edge-to-edge", "picnic", "deckchair", "photo-booth", "checkerboard", "bright-star", "gold-initials", "new-year", "pastel-name"], name).not.toContain(presetId);
      if (facts.length <= 5) expect(["photo-booth", "film-strip"], name).not.toContain(presetId);
      if (facts.length <= 12) expect(named.get(presetId)!.layout.kind, name).not.toBe("shape"); // Too few to see an arrow or a star.
    }
  });

  it("speaks of several photos only when there are some", () => {
    const upright = { width: 3, height: 4 };
    for (const colors of [colorful, night, pale]) for (const faces of [people(1), people(3)]) {
      const alone = suggestPresets(photos(1, () => ({ ...upright, faces })), colors).flatMap(({ reason, otherReasons }) => [reason, ...otherReasons]).map(({ kind }) => kind);
      expect(alone.length).toBeGreaterThan(0);
      for (const kind of ["faces", "groups", "upright", "wide", "mixed-shapes", "same-shape", "dark"]) expect(alone).not.toContain(kind);
    }
    expect(kinds(photos(2, () => ({ faces: people(1) })))).not.toContain("faces");
    expect(kinds(photos(3, (i) => ({ faces: people(i === 0 ? 3 : 0) })))).not.toContain("groups");
    expect(kinds(photos(2, () => ({ faces: people(3) })))).toContain("groups");
    expect(kinds(photos(3, () => ({ faces: people(1) })))).toContain("faces");
  });

  it("puts no groups of people in circles or hexagons, which cut them", () => {
    for (const count of [12, 40, 130]) for (const { presetId } of suggestPresets(photos(count, () => ({ faces: people(3) })), colorful)) {
      expect(["circles", "honeycomb"], `${count}: ${presetId}`).not.toContain(named.get(presetId)!.layout.kind);
    }
  });

  it("puts dark photos on no pale or loud background", () => {
    for (const count of [5, 12, 40, 130]) for (const { presetId } of suggestPresets(photos(count), night)) {
      expect(["gallery", "classic", "museum-wall", "pop", "sunshine", "magazine"], `${count}`).not.toContain(presetId);
    }
  });

  it("gives more in sixes without changing the ones before, each once and with a reason of its own", () => {
    for (const [name, facts, colors] of sets) {
      const all = suggestPresets(facts, colors, { count: 30 });
      expect(all.slice(0, 6), name).toEqual(suggestPresets(facts, colors));
      expect(all.slice(0, 12), name).toEqual(suggestPresets(facts, colors, { count: 12 }));
      expect(all.length, name).toBeGreaterThanOrEqual(facts.length >= 12 ? 18 : 12); // Two rounds of More ideas.
      expect(new Set(all.map(({ presetId }) => presetId)).size, name).toBe(all.length);
      for (let from = 6; from + 6 <= Math.min(18, all.length); from += 6) {
        const six = all.slice(from, from + 6).map(({ presetId }) => named.get(presetId)!);
        expect(new Set(six.map(({ layout }) => layout.kind)).size, `${name} from ${from}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("has at most two ideas for what else can be made, and only those that fit", () => {
    const yearLong = (count: number) => photos(count, (i) => ({ takenAt: on(1 + (i % 12), 5) }));
    expect(ideasFor(photos(12, (i) => ({ takenAt: on(5, 3 + (i % 5)) })))).toEqual([{ kind: "video" }]);
    expect(ideasFor(photos(19))).toEqual([]);
    expect(ideasFor(photos(20))).toEqual([{ kind: "pages", count: usualPageCount(20) }]);
    expect(ideasFor(yearLong(60))).toEqual([{ kind: "pages", count: usualPageCount(60) }, { kind: "year", year: 2026 }]);
    expect(ideasFor(photos(130))).toEqual([{ kind: "pages", count: usualPageCount(130) }, { kind: "photomosaic" }]);
    const isPages = expect.objectContaining({ kind: "pages" });
    expect(ideasFor(photos(60, (i) => ({ takenAt: on(6, 13, 18) + i * 6e4 })))).toEqual([isPages]); // One evening is no year.
    expect(ideasFor(photos(60, (i) => ({ takenAt: new Date(2025 + (i % 2), i % 12, 5).getTime() })))).not.toContainEqual(expect.objectContaining({ kind: "year" }));
    expect(ideasFor(photos(60, (i) => (i < 20 ? { takenAt: on(1 + (i % 12), 5) } : {})))).toEqual([isPages]); // Of most, nobody knows when.
    expect(ideasFor([])).toEqual([]);
  });

  it.each([1, 2, 5, 12, 39, 300, 1000])("has six for %i photos before anybody looked at them, and the others come behind these", (count) => {
    const first = suggestPresets(photos(count), [], { isLookedAt: false });
    expect(first).toHaveLength(count === 1 ? 5 : 6); // Others for one photo need its colors.
    for (const { presetId, reason } of first) {
      const { layout, background } = named.get(presetId)!;
      expect(["circles", "honeycomb", "shape"]).not.toContain(layout.kind); // They could cut faces.
      expect(typeof background).not.toBe("string"); // Colors aren't known yet.
      expect(["wide", "upright", "count", "mixed-shapes", "same-shape", "first-large"]).toContain(reason.kind);
    }
    const all = suggestPresets(photos(count, () => ({ faces: people(3), takenAt: on(6, 13, 18) })), night, { count: 12, first });
    expect(all.slice(0, first.length)).toEqual(first);
    expect(new Set(all.map(({ presetId }) => presetId)).size).toBe(all.length);
    expect(all.length).toBeGreaterThan(first.length);
  });

  it.each([1, 6, 39, 300])("never has the preset of the collage for %i photos", (count) => {
    for (const isLookedAt of [true, false]) {
      const [first] = suggestPresets(photos(count), pale, { isLookedAt });
      const others = suggestPresets(photos(count), pale, { isLookedAt, chosenId: first!.presetId });
      expect(others.map(({ presetId }) => presetId)).not.toContain(first!.presetId);
      expect(others.length).toBeGreaterThanOrEqual(4);
      expect(suggestPresets(photos(count), pale, { isLookedAt, count: 30, chosenId: first!.presetId }).map(({ presetId }) => presetId)).not.toContain(first!.presetId);
    }
  });

  it("has no shape for photos of people, whose heads its edges would cut", () => {
    const shapesFor = (faces: number) => suggestPresets(photos(39, () => ({ faces: people(faces) })), colorful, { count: 12 }).filter(({ presetId }) => named.get(presetId)!.layout.kind === "shape");
    expect(shapesFor(1)).toEqual([]);
    expect(shapesFor(0)).not.toEqual([]);
  });

  it("speaks of wide photos only when most are", () => {
    const some = (wide: number) => suggestPresets(Array.from({ length: 39 }, (_, i) => (i < wide ? { width: 3, height: 2 } : { width: 2, height: 3 })), [], { count: 60, isLookedAt: false });
    const isWide = ({ reason, otherReasons }: ReturnType<typeof some>[number]) => [reason, ...otherReasons].some(({ kind }) => kind === "wide");
    expect(some(19).some(isWide)).toBe(false);
    expect(some(35).some(isWide)).toBe(true);
  });

  it("is quick with ten thousand photos", () => {
    const many = photos(10_000, (i) => ({ faces: people(i % 3), takenAt: on(1, 1) + i * 36e5 }));
    const start = performance.now();
    suggestPresets(many, colorful, { count: 30 });
    ideasFor(many);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
