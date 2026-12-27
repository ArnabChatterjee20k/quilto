import { describe, expect, test } from "vitest";
import { noAdjustments } from "@quilto/engine";
import type { CollageText } from "@quilto/engine";
import { INK, solid } from "../src/background-choices.ts";
import { photoReplaced, photosSwapped, startingChoices, withoutFormerLook, withoutPhotos } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { startingFrame } from "../src/collage-frame.ts";
import { arePlacedAlike } from "../src/everybody.ts";
import { startingLight } from "../src/light-and-shadow.ts";
import { canRedo, canUndo, createEditing, differsOnlyInAdjustments, differsOnlyInCrops, differsOnlyOverPhotos, looksTheSame, photosSwappedByHand, reachablePhotoIds, SWAP_PHOTOS } from "../src/editing.ts";

const title: CollageText = {
  id: "t", words: "Mia is 7!", x: 0.5, y: 0.5, width: 0.5, size: 0.1, angle: 0, font: "oswald", color: [0, 0, 0, 1], align: "center", backing: { kind: "none" },
};
test("remembers what a look brought until somebody changes that part, also with Undo", () => {
  const brought = { ...startingChoices, photoIds: ["a"], matching: { strength: 30, photoId: null }, fromLook: ["lightAndShadow", "matching"] as const };
  const editing = createEditing(brought, () => {});
  editing.change("Gap", { gap: 3 });
  expect(editing.choices.fromLook).toEqual(["lightAndShadow", "matching"]);
  editing.change("Match photos", { matching: { strength: 50, photoId: null } });
  expect(editing.choices.fromLook).toEqual(["lightAndShadow"]);
  expect(withoutFormerLook(editing.choices)).toEqual({ lightAndShadow: null, fromLook: [] });
  editing.undo();
  expect(withoutFormerLook(editing.choices)).toEqual({ lightAndShadow: null, matching: startingChoices.matching, fromLook: [] });
});

test("only a frame that a look brought goes with the next one, and Keep background holds on to it", () => {
  const collageFrame = startingFrame("wood", startingChoices.background);
  const framed = { ...startingChoices, collageFrame };
  expect(withoutFormerLook(framed)).toEqual({ fromLook: [] });
  const brought = { ...framed, fromLook: ["collageFrame"] as const };
  expect(withoutFormerLook(brought)).toEqual({ collageFrame: null, fromLook: [] });
  expect(withoutFormerLook({ ...brought, keepBackground: true })).toEqual({ fromLook: ["collageFrame"] });
});

test("doesn't place photos anew when somebody changes what a look brought", () => {
  const brought: CollageChoices = { ...startingChoices, photoIds: ["a"], lightAndShadow: startingLight("palm"), fromLook: ["lightAndShadow", "adjustments", "matching"] };
  const editing = createEditing(brought, () => {});
  editing.change("Filter", { adjustments: { ...startingChoices.adjustments, saturation: 20 } });
  const { choices } = editing;
  expect([differsOnlyInAdjustments(choices, brought), arePlacedAlike(choices, brought)]).toEqual([true, true]);
  editing.change("Light and shadow", { lightAndShadow: null });
  expect([differsOnlyOverPhotos(editing.choices, choices), arePlacedAlike(editing.choices, choices)]).toEqual([true, true]);
});

const startEditing = (onChange = () => {}) => createEditing({ ...startingChoices, photoIds: ["a", "b"] }, onChange);

test("a cancelled drag leaves no step, and the rest of it is ignored until it ends", () => {
  let calls = 0;
  const editing = startEditing(() => calls++);
  editing.startDrag("Gap");
  editing.change("Gap", { gap: 20 });
  expect(canUndo(editing.history)).toBe(true);
  expect(editing.cancelDrag()).toBe(true);
  const callsBefore = calls;
  editing.change("Gap", { gap: 30 });
  expect(calls).toBe(callsBefore + 1); // The control still has to go back.
  expect(editing.choices.gap).toBe(startingChoices.gap);
  editing.endDrag();
  expect(canUndo(editing.history)).toBe(false);
  editing.change("Gap", { gap: 30 });
  expect(editing.choices.gap).toBe(30);
  expect(editing.cancelDrag()).toBe(false);
});

test("undo brings back the captions of removed and replaced photos, and the marked preset stays", () => {
  const editing = startEditing();
  const captions = { a: { words: "Mia" }, b: { words: "Grandma" } };
  editing.change("Caption", { captions });
  expect(editing.choices.presetId).toBe(startingChoices.presetId);
  editing.change("Replace photo", photoReplaced(editing.choices, "a", "new", 1));
  editing.change("Remove photo", withoutPhotos(editing.choices, new Set(["b"])));
  expect(editing.choices.captions).toEqual({});
  editing.undo();
  editing.undo();
  expect(editing.choices.captions).toBe(captions);
  editing.redo();
  expect(editing.choices.captions).toEqual({ b: { words: "Grandma" } });
});

test("undo brings a removed photo back to its place in a heart, a number and a grid with wide places, and photos that are lost later leave the others where they are", () => {
  const photoIds = [..."abcdef"];
  for (const [layout, removed, lost] of [
    [{ kind: "shape", form: "heart", order: [5, 3, 4, 0, 2, 1] }, { order: [4, 2, 3, 1, 0], isTall: true }, { order: [4, 2, 3, 0, 1] }],
    [{ kind: "shape", form: "letters", words: "50", order: [5, 3, 4, 0, 2, 1] }, { order: [4, 2, 3, 1, 0], isTall: true, isNeat: true }, { order: [4, 2, 3, 0, 1] }],
    [{ kind: "grid", columns: "auto", wide: [3, 5] }, { wide: [2, 4] }, { wide: [2, 4] }],
  ] as const) {
    const editing = startEditing();
    editing.change("Layout", { photoIds, layout } as Partial<CollageChoices>);
    editing.change("Remove photo", withoutPhotos(editing.choices, new Set(["a"])));
    expect(editing.choices.layout).toEqual({ ...layout, ...removed });
    editing.undo();
    expect(editing.choices.layout).toEqual(layout);
    expect(editing.choices.photoIds).toEqual(photoIds);
    editing.forgetPhotos(["b"]);
    expect(editing.choices.layout).toEqual({ ...layout, ...lost });
    editing.redo();
    expect(editing.choices.photoIds).toEqual([..."cdef"]);
    expect(editing.choices.layout).toEqual({ ...layout, ...removed, ...("order" in layout ? { order: [3, 1, 2, 0] } : { wide: [1, 3] }) });
  }
});

test("a correction is no step of its own, also while somebody types", () => {
  const editing = startEditing();
  editing.startDrag("Edit letters");
  editing.change("Edit letters", { gap: 40 });
  editing.correct((choices) => ({ ...choices, photoIds: ["b", "a"] }));
  expect(editing.choices.photoIds).toEqual(["b", "a"]);
  editing.endDrag();
  expect(editing.history.undoSteps).toHaveLength(1);
  editing.undo();
  expect(editing.choices.photoIds).toEqual(["a", "b"]);
  editing.redo();
  expect(editing.choices.photoIds).toEqual(["b", "a"]);
});

test("an older title follows another background in the same undo step", () => {
  const texts: CollageText[] = [{ ...title, color: INK, titleAt: "top" }];
  const editing = createEditing({ ...startingChoices, texts, background: solid("#ffffff") }, () => {});
  editing.change("Space", { gap: 40 });
  expect(editing.choices.texts).toBe(texts);
  editing.change("Preset", { background: solid("#123524") });
  expect(editing.choices.texts[0]).toMatchObject({ followsBackground: true, withShadow: true });
  editing.undo();
  expect(editing.choices.texts).toBe(texts);
});

test("typing in a caption and taking it back leaves no step", () => {
  const editing = createEditing({ ...startingChoices, photoIds: ["a"], captions: { a: { words: "Mia" } } }, () => {});
  editing.startDrag("Edit caption");
  editing.change("Edit caption", { captions: { a: { words: "Mian" } } });
  editing.change("Edit caption", { captions: { a: { words: "Mia" } } });
  editing.endDrag();
  expect(editing.history.undoSteps).toEqual([]);
});

test("captions of an older collage get a size that can be read only once somebody changes one, their look or the preset", () => {
  const captions = { a: { words: "Mia" }, b: { words: "Grandma" } };
  const older = (captionLook: CollageChoices["captionLook"], had: CollageChoices["captions"] = captions) => createEditing({ ...startingChoices, photoIds: ["a", "b"], captions: had, captionLook }, () => {});
  for (const look of [null, {}, { place: "under" }] as const) {
    const editing = older(look);
    editing.change("Gap", { gap: 30 });
    editing.change("Order", { photoIds: ["b", "a"] });
    editing.change("Replace photo", photoReplaced(editing.choices, "a", "new", 1));
    editing.change("Remove photo", withoutPhotos(editing.choices, new Set(["new"])));
    expect(editing.choices.captionLook).toBe(look);
    editing.change("Caption", { captions: { b: { words: "Granny" } } });
    expect(editing.choices.captionLook).toEqual({ ...look, size: "medium" });
    editing.undo();
    expect(editing.choices.captionLook).toBe(look);
  }
  for (const changed of [{ captions: { a: captions.a } }, { captions: { ...captions, a: { words: "Mia", side: "top" } } }, { captionLook: { font: "caveat" } }, { presetId: "blush" }] as const) {
    const editing = older({});
    editing.change("Change", changed);
    expect(editing.choices.captionLook).toMatchObject({ size: "medium" });
  }
  const chosen = older({ size: "large" });
  chosen.change("Preset", { presetId: "blush" });
  expect(chosen.choices.captionLook).toEqual({ size: "large" });
  const first = older({}, {});
  first.change("Caption", { captions: { a: { words: "Mia" } } });
  expect(first.choices.captionLook).toEqual({ size: "medium" });
});

test("typing a caption needs no new layout, but it is something to see and to keep", () => {
  const before = startingChoices;
  const after = { ...before, captions: { a: { words: "Mia" } } };
  expect(differsOnlyOverPhotos(after, before)).toBe(true);
  expect(differsOnlyOverPhotos({ ...after, captionLook: { place: "under" } }, after)).toBe(true);
  expect(differsOnlyOverPhotos({ ...after, lightAndShadow: startingLight("palm") }, after)).toBe(true);
  expect(differsOnlyOverPhotos({ ...after, gap: 3 }, before)).toBe(false);
  expect(differsOnlyOverPhotos({ ...before, captions: {} }, { ...before, gap: 3 })).toBe(false);
  expect(looksTheSame(before, after)).toBe(false);
});

test("the preset goes when the look changes, and comes back with undo", () => {
  const editing = startEditing();
  editing.change("Preset", { corners: 5, presetId: "blush" });
  editing.change("Lock", { lockedPhotoIds: ["a"], corners: 5 });
  editing.change("Add text", { texts: [title] });
  expect(editing.choices.presetId).toBe("blush");
  editing.change("Corners", { corners: 6 });
  expect(editing.choices.presetId).toBeNull();
  editing.undo();
  expect(editing.choices.presetId).toBe("blush");
});

test("redo waits while a drag has changed something", () => {
  const editing = startEditing();
  editing.change("Gap", { gap: 20 });
  editing.undo();
  editing.startDrag("Margin");
  expect(canRedo(editing.history)).toBe(true);
  editing.change("Margin", { margin: 1 });
  expect(canRedo(editing.history)).toBe(false);
});

test("removed photos stay reachable as long as undo or redo can bring them back", () => {
  const editing = startEditing();
  editing.change("Remove photo", { photoIds: ["b"] });
  expect(reachablePhotoIds(editing.history)).toEqual(new Set(["a", "b"]));
  editing.undo();
  editing.change("Add 1 photo", { photoIds: ["a", "b", "c"] });
  editing.undo();
  expect(reachablePhotoIds(editing.history)).toEqual(new Set(["a", "b", "c"]));
  editing.change("Gap", { gap: 20 });
  expect(reachablePhotoIds(editing.history)).toEqual(new Set(["a", "b"]));
});

test("crops are told apart from other changes, and equal ones are no step", () => {
  const editing = startEditing();
  const { choices } = editing;
  editing.change("Crop photo", { crops: { a: { zoom: 2 } } });
  expect(differsOnlyInCrops(editing.choices, choices)).toBe(true);
  expect(differsOnlyInCrops({ ...editing.choices, gap: 20 }, choices)).toBe(false);
  expect(differsOnlyInCrops({ ...choices, gap: 20 }, choices)).toBe(false);
  expect(editing.history.undoSteps).toHaveLength(1);
});

test("a text change is told from others, and stays when an unreadable photo is forgotten", () => {
  const editing = startEditing();
  const { choices } = editing;
  editing.change("Add text", { texts: [title] });
  expect(differsOnlyOverPhotos(editing.choices, choices)).toBe(true);
  expect(differsOnlyOverPhotos({ ...editing.choices, gap: 20 }, choices)).toBe(false);
  expect(differsOnlyOverPhotos({ ...choices, gap: 20 }, choices)).toBe(false);
  editing.forgetPhotos(["b"]);
  expect(editing.choices.texts).toEqual([title]);
  editing.undo();
  expect(editing.choices.texts).toEqual([]);
});

test("the photo behind the collage stays reachable without being in it", () => {
  const editing = startEditing();
  editing.change("Background", { background: { kind: "photo", photoId: "b", blur: 0.3, color: [1, 1, 1, 1], grain: 0 } });
  editing.change("Remove photo", { photoIds: ["a"] });
  for (let i = 0; i < 300; i++) editing.change(`Step ${i}`, { gap: i % 50 });
  expect(reachablePhotoIds(editing.history)).toEqual(new Set(["a", "b"]));
});

describe("forgetPhotos", () => {
  test("keeps the steps that changed the shadow or the frame", () => {
    const editing = startEditing();
    editing.change("Shadow", { photoStyle: { shadow: { strength: 0.35, softness: 26, distance: 7 } } });
    editing.change("Frame", { photoStyle: { frame: { kind: "print", width: 9 } } });
    editing.forgetPhotos(["a"]);
    expect(editing.history.undoSteps.map(({ label }) => label)).toEqual(["Shadow", "Frame"]);
  });

  test("keeps the steps that changed the colors of the photos", () => {
    const editing = startEditing();
    editing.change("Photo colors", { adjustments: { ...noAdjustments, warmth: 20 } });
    editing.change("Fade", { adjustments: { ...noAdjustments, warmth: 20, fade: 5 } });
    editing.change("Warmth", { ownAdjustments: { b: noAdjustments } });
    editing.change("Match photos", { matching: { strength: 60, photoId: null } });
    editing.forgetPhotos(["a"]);
    expect(editing.history.undoSteps.map(({ label }) => label)).toEqual(["Photo colors", "Fade", "Warmth", "Match photos"]);
  });

  test("keeps the steps that changed a caption, and takes out those that only did it for a forgotten photo", () => {
    const editing = startEditing();
    editing.change("Caption", { captions: { a: { words: "Mia" } } });
    editing.change("Caption", { captions: { a: { words: "Mia" }, b: { words: "Grandma" } } });
    editing.change("Caption", { captions: { a: { words: "Mia" }, b: { words: "Grandma and Bob" } } });
    editing.forgetPhotos(["a"]);
    expect(editing.history.undoSteps.map(({ state }) => state.captions)).toEqual([{}, { b: { words: "Grandma" } }]);
    expect(editing.choices.captions).toEqual({ b: { words: "Grandma and Bob" } });
  });

  test("takes out a step that only wrote down where photos were put automatically, but none that moved one", () => {
    const tile = (photoId: string, x: number) => ({ photoId, x, y: 0, width: 10, height: 10, angle: 0, locked: false });
    const [a, b, c, movedC] = [tile("a", 0), tile("b", 20), tile("c", 40), tile("c", 90)];
    const arranged = (...tiles: typeof a[]) => ({ arrangement: { width: 100, height: 100, tiles } });
    const editing = startEditing();
    editing.change("Move photo", { isFreeform: true, ...arranged(a, b) });
    editing.change("Add c", { photoIds: ["a", "b", "c"], ...arranged(a, b) });
    editing.change("Add bad", { photoIds: ["a", "b", "c", "bad"], ...arranged(a, b, c) });
    editing.change("Move c", arranged(a, b, movedC));
    editing.change("Send back", arranged(movedC, a, b));
    editing.undo();
    editing.forgetPhotos(["bad"]);
    expect(editing.history.undoSteps.map((step) => step.label)).toEqual(["Move photo", "Add c", "Move c"]);
    expect(editing.history.redoSteps.map((step) => step.label)).toEqual(["Send back"]);
    expect(editing.choices.arrangement!.tiles).toContain(movedC);

    const other = startEditing();
    other.change("Add c", { photoIds: ["a", "b", "c"], isFreeform: true, ...arranged(a, b) });
    other.change("Move c", arranged(a, b, movedC));
    other.change("Add bad", { photoIds: ["a", "b", "c", "bad"] });
    other.forgetPhotos(["bad"]);
    expect(other.history.undoSteps.map((step) => step.label)).toEqual(["Add c", "Move c"]);
  });

  test("takes out the step that added them, also under later steps", () => {
    const editing = startEditing();
    editing.change("Add 2 photos", { photoIds: ["a", "b", "bad", "worse"] });
    editing.change("Grid layout", { layout: { kind: "grid", columns: "auto" } });
    editing.forgetPhotos(["bad", "worse"]);
    expect(editing.choices.photoIds).toEqual(["a", "b"]);
    expect(editing.choices.layout.kind).toBe("grid");
    expect(editing.history.undoSteps.map((step) => step.label)).toEqual(["Grid layout"]);
    editing.undo();
    expect(editing.choices).toEqual({ ...startingChoices, photoIds: ["a", "b"] });
    expect(canUndo(editing.history)).toBe(false);
  });

  test("a length counts as the person's own, unless the look it came with is said", () => {
    const editing = startEditing();
    editing.change("Space", { margin: startingChoices.margin });
    expect(editing.choices).toMatchObject({ spacesFrom: null, cornersFrom: "gallery" });
    editing.undo();
    expect(editing.choices.spacesFrom).toBe("gallery");
    editing.change("Corners", { corners: 9 });
    expect(editing.choices).toMatchObject({ spacesFrom: "gallery", cornersFrom: null });
    editing.change("Preset", { gap: 14, margin: 44, corners: 0, spacesFrom: "blush", cornersFrom: "blush" });
    editing.change("Rows", { layout: { kind: "justified", rows: 3 } });
    expect(editing.choices).toMatchObject({ spacesFrom: "blush", cornersFrom: "blush" });
  });

  test("remembers the look that the spaces and the style had last, after they were changed too", () => {
    const editing = startEditing();
    editing.change("Preset", { gap: 14, margin: 44, corners: 0, spacesFrom: "blush", cornersFrom: "blush" });
    editing.change("Gap", { gap: 3 });
    editing.change("Corners", { corners: 9 });
    expect(editing.choices).toMatchObject({ spacesFrom: null, cornersFrom: null, usuals: { spaces: "blush", style: "blush" } });
    for (let i = 0; i < 3; i++) editing.undo();
    expect(editing.choices.usuals).toEqual(startingChoices.usuals);
  });

  test("leaves an open drag open, with or without a change so far", () => {
    for (const gap of [14, 20]) {
      const editing = startEditing();
      editing.change("Add 1 photo", { photoIds: ["a", "b", "bad"] });
      editing.startDrag("Gap");
      if (gap !== startingChoices.gap) editing.change("Gap", { gap });
      editing.forgetPhotos(["bad"]);
      expect(editing.choices.gap).toBe(gap);
      expect(canUndo(editing.history)).toBe(gap !== startingChoices.gap);
      editing.change("Gap", { gap: 30 });
      editing.endDrag();
      expect(editing.history.undoSteps.map((step) => step.label)).toEqual(["Gap"]);
      editing.undo();
      expect(editing.choices).toEqual({ ...startingChoices, photoIds: ["a", "b"] });
    }
  });

  test("keeps the steps that did something else, and redo", () => {
    const editing = startEditing();
    editing.change("Add 2 photos", { photoIds: ["a", "b", "bad", "c"] });
    editing.change("Remove photo", { photoIds: ["a", "b", "c"] });
    editing.change("Swap photos", { photoIds: ["b", "a", "c"] });
    editing.undo();
    editing.undo();
    editing.forgetPhotos(["bad"]);
    expect(editing.history.undoSteps.map((step) => step.label)).toEqual(["Add 2 photos"]);
    expect(editing.history.redoSteps.map((step) => step.label)).toEqual(["Swap photos"]);
    editing.redo();
    expect(editing.choices.photoIds).toEqual(["b", "a", "c"]);
  });
});

test("texts go with the last photo that could not be opened, also while one is typed", () => {
  for (const ends of [true, false]) {
    const editing = createEditing(startingChoices, () => {});
    editing.change("Add 1 photo", { photoIds: ["a"] });
    editing.startDrag("Add text");
    editing.change("Add text", { texts: [title] });
    if (ends) editing.endDrag();
    editing.forgetPhotos(["a"]);
    editing.endDrag();
    expect(editing.choices.texts).toEqual([]);
    expect(canUndo(editing.history)).toBe(false);
  }
});

test("the preset goes with its picture behind when no photo could be opened", () => {
  for (const [background, presetId] of [[startingChoices.background, "blush"], [{ kind: "photo", photoId: "a", blur: 0.5, color: [0, 0, 0, 1], grain: 0 }, null]] as const) {
    const editing = createEditing(startingChoices, () => {});
    editing.change("Add 1 photo", { photoIds: ["a"] });
    editing.change("Preset", { background, presetId: "blush" });
    editing.forgetPhotos(["a"]);
    expect(editing.choices).toMatchObject({ background: startingChoices.background, presetId });
  }
});

test("a correction of a text is in every step and is none itself", () => {
  const editing = startEditing();
  editing.change("Add text", { texts: [title] });
  editing.change("Gap", { gap: 20 });
  editing.change("Remove text", { texts: [] });
  editing.undo();
  const steps = editing.history.undoSteps.length;
  editing.correctTexts((text) => (text === title ? { ...text, width: 0.7 } : text), (_, after) => after);
  expect(editing.choices.texts).toEqual([{ ...title, width: 0.7 }]);
  expect(editing.history.undoSteps).toHaveLength(steps);
  editing.undo();
  expect(editing.choices).toMatchObject({ gap: startingChoices.gap, texts: [{ width: 0.7 }] });
  editing.undo();
  expect(editing.choices.texts).toEqual([]);
  editing.redo();
  editing.redo();
  editing.redo();
  expect(editing.choices.texts).toEqual([]);
  editing.undo();
  expect(editing.choices.texts).toEqual([{ ...title, width: 0.7 }]);
});

test("only locks and settings for later changes leave the picture as it was", () => {
  const editing = startEditing();
  const before = editing.choices;
  editing.startDrag("Gap");
  expect(looksTheSame(editing.choices, before)).toBe(true);
  for (const unseen of [{ lockedPhotoIds: ["a"] }, { keepLayout: true }, { keepBackground: true }, { presetId: "classic" }, { largePhotoIds: ["a"] }]) expect(looksTheSame({ ...before, ...unseen }, before)).toBe(true);
  const large = { ...before, photoIds: [..."abcdef"], layout: { kind: "feature", at: "corner" }, largePhotoIds: ["a", "b"] } as const;
  expect(looksTheSame({ ...large, largePhotoIds: ["a"] }, large)).toBe(false);
  expect(looksTheSame({ ...large, layout: before.layout, largePhotoIds: ["a"] }, { ...large, layout: before.layout })).toBe(true);
  for (const seen of [{ photoIds: ["a"] }, { gap: 20 }, { crops: { a: { zoom: 2 } } }, { size: "A4 print" }, { texts: [title] }, { later: 1 }]) expect(looksTheSame(before, { ...before, ...seen } as typeof before)).toBe(false);
});

test("knows which photos the person swapped, and not those that Shuffle did", () => {
  const editing = createEditing({ ...startingChoices, photoIds: ["a", "b", "c", "d", "e"] }, () => {});
  const swapped = () => [...photosSwappedByHand(editing.history)].sort();
  editing.change("Shuffle", photosSwapped(editing.choices, "a", "b"));
  expect(swapped()).toEqual([]);
  editing.change(SWAP_PHOTOS, photosSwapped(editing.choices, "c", "e"));
  expect(swapped()).toEqual(["c", "e"]);
  editing.change("Shuffle", photosSwapped(editing.choices, "a", "d"));
  expect(swapped()).toEqual(["c", "e"]);
  editing.undo();
  editing.undo();
  expect(swapped()).toEqual([]);
});

test("Hindi and Bengali letters of captions and on the frame go with their font once the person changes something about them", () => {
  const captions = { a: { words: "ভালোবাসা" }, b: { words: "Mia" } }, frameWords = { title: "जन्मदिन" }, usual: CollageChoices = { ...startingChoices, photoIds: ["a", "b"], captions, frameWords };
  const after = (changed: Partial<CollageChoices>, before = usual) => {
    const editing = createEditing(before, () => {});
    editing.change("Something", changed);
    return editing.choices;
  };
  expect(after({ gap: 3 })).toMatchObject({ captionLook: usual.captionLook, frameWords });
  expect(after({ gap: 3 }).frameWords).toEqual(frameWords);
  expect(after({ captions: { ...captions, b: { words: "Mira" } } }).captionLook).toMatchObject({ ownLetters: true });
  expect(after({ captionLook: { font: "caveat", size: "large" } }).captionLook).toEqual({ font: "caveat", size: "large", ownLetters: true });
  expect(after({ captionLook: { font: "caveat", size: "large" } }, { ...usual, captions: { b: captions.b } }).captionLook).toEqual({ font: "caveat", size: "large" });
  expect(after({ frameWords: { title: "जन्म" } }).frameWords).toEqual({ title: "जन्म", ownLetters: true });
  expect(after({ frameWords: { title: "Mia" } }).frameWords).toEqual({ title: "Mia" });
  expect(after({ collageFrame: startingFrame("card", startingChoices.background) }).frameWords).toEqual({ ...frameWords, ownLetters: true });
});
