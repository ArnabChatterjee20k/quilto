import { expect, test } from "vitest";
import { withPhotosRenamed } from "../src/anime.ts";
import { ownOf, startingChoices } from "../src/collage-choices.ts";

test("everything chosen for a photo goes to its painted copy, on every page, and what people typed stays", () => {
  const caption = { text: "photo-1" };
  const choices = {
    ...startingChoices, photoIds: ["photo-1", "photo-2"], lockedPhotoIds: ["photo-2"], crops: { "photo-1": { zoom: 2 } }, captions: { "photo-1": caption as never },
    layout: { kind: "photomosaic", photoId: "photo-2", lockedAt: { "photo-1": 4 } } as never,
  };
  const withPages = { ...choices, pages: { before: [{ ...ownOf(choices), photoIds: ["photo-3"] }], after: [] } };
  const after = withPhotosRenamed(withPages, new Map([["photo-1", "photo-11"], ["photo-2", "photo-12"], ["photo-3", "photo-13"]]), (id) => (id === "photo-1" ? 1.5 : undefined));
  expect(after.photoIds).toEqual(["photo-11", "photo-12"]);
  expect(after.lockedPhotoIds).toEqual(["photo-12"]);
  expect(after.crops).toEqual({ "photo-11": { zoom: 2 } });
  expect(after.captions).toEqual({ "photo-11": caption });
  expect(after.layout).toMatchObject({ photoId: "photo-12", lockedAt: { "photo-11": 4 } });
  expect(after.pages!.before[0]!.photoIds).toEqual(["photo-13"]);
  expect(after.replacedShapes).toEqual({ "photo-11": 1.5 });
  expect(after.photoStyle).toBe(choices.photoStyle); // What has no photo in it is the same object.
});
