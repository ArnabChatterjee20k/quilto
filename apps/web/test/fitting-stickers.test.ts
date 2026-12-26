import { collagePresets } from "@quilto/engine";
import { expect, it } from "vitest";
import { fittingStickers } from "../src/fitting-stickers.ts";

it("has stickers for every preset for an occasion, and for no others", () => {
  expect(Object.keys(fittingStickers).sort()).toEqual(collagePresets.filter(({ group }) => group === "Occasions").map(({ id }) => id).sort());
});
