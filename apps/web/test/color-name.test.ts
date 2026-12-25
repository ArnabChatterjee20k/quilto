import { collagePresets } from "@quilto/engine";
import { expect, it } from "vitest";
import { colorOf } from "../src/background-choices.ts";
import { colorName } from "../src/color-name.ts";

it.each([
  ["#ffd447", "Yellow"], ["#e9e4da", "Beige"], ["#f3dfae", "Beige"], ["#6b2433", "Dark red"], ["#22252b", "Dark grey"], ["#2b2724", "Dark grey"],
  ["#ffffff", "White"], ["#000000", "Black"], ["#808080", "Grey"], ["#d8d8d8", "Light grey"],
  ["#d02020", "Red"], ["#f08020", "Orange"], ["#8d6547", "Brown"], ["#5b3d29", "Dark brown"], ["#20a040", "Green"], ["#103818", "Dark green"], ["#20b0b0", "Turquoise"],
  ["#2050d0", "Blue"], ["#263b5e", "Dark blue"], ["#a9cfe6", "Light blue"], ["#8020c0", "Purple"], ["#e06090", "Pink"], ["#f4c8c8", "Light pink"],
  // Dull and dark ones, as photos have them.
  ["#c0b0a0", "Beige"], ["#bfa58a", "Beige"], ["#d2b48c", "Beige"], ["#c9b291", "Beige"], ["#997570", "Brown"], ["#cd9f96", "Pink"],
  ["#747c84", "Grey"], ["#978a84", "Grey"], ["#a09b93", "Grey"], ["#95a3a6", "Grey"], ["#1e1411", "Black"],
  ["#666633", "Olive"], ["#6f6c0a", "Olive"], ["#808000", "Olive"], ["#800080", "Purple"], ["#430541", "Dark purple"], ["#5c2342", "Dark purple"],
  ["#ff0000", "Red"], ["#ffa500", "Orange"], ["#ffff00", "Yellow"], ["#0000ff", "Blue"], ["#000080", "Dark blue"], ["#ff1493", "Pink"], ["#800000", "Dark red"], ["#b8860b", "Brown"], ["#cc5c0a", "Orange"], ["#008000", "Green"], ["#fffaf0", "Beige"], ["#90ee90", "Light green"], ["#1a1a1a", "Black"],
])("calls %s %s", (hex, name) => expect(colorName(colorOf(hex))).toBe(name));

it("has a word for every color", () => {
  const names = new Set<string>();
  for (let r = 0; r <= 255; r += 15) for (let g = 0; g <= 255; g += 15) for (let b = 0; b <= 255; b += 15) names.add(colorName([r / 255, g / 255, b / 255, 1]));
  for (const name of names) expect(name).toMatch(/^(Dark |Light )?[a-z]+$/i);
  expect(names.size).toBeGreaterThan(20);
});

it("the colors behind the presets have the names that a person would give them", () => {
  const named = collagePresets.flatMap(({ name, background }) => (typeof background !== "string" && background.kind === "solid" ? [[name, colorName(background.color)]] : []));
  expect(Object.fromEntries(named)).toMatchObject({ Sunshine: "Yellow", Prints: "Beige", Exhibition: "Dark red", "Edge to edge": "Black" });
});
