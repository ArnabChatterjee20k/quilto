import { expect, it } from "vitest";
import { addSticker, changeSticker, drawingOf, hasRoomForWords, parseStickers, readMoreDrawing, stickerSides } from "../src/index.ts";
import type { CollageSticker } from "../src/index.ts";
import { kite } from "./kite.ts";

const sticker: CollageSticker = { id: "k", drawing: "more", svg: kite, x: 0.5, y: 0.5, size: 0.2, angle: 0, color: [1, 0, 0, 1] };

it("reads paths and colors, and what the main color is in", () => {
  expect(readMoreDrawing(kite)).toEqual({
    name: "Kite", box: [-2, -1.5, 104, 103], color: "#ff8040", grain: 0.5,
    parts: [
      { path: "M50 0l50 40l-50 60l-50-60z", opacity: 1, color: [1, 128 / 255, 64 / 255, 1], ofMain: [1, 0] },
      { path: "M-100 0l300 100", line: 6, opacity: 0.45, within: "M50 0l50 40l-50 60l-50-60z", color: [32 / 255, 32 / 255, 32 / 255, 1] },
      { path: "M50 0c.5 40-10 60 0 100", line: 4, opacity: 1, color: [1, 192 / 255, 160 / 255, 1], ofMain: [0.5, 0.5] },
      { path: "M45 40l10 0l0 10l-10 0z", opacity: 1, color: [1, 1, 1, 1] },
    ],
  });
  // A drawing of lines alone has the color of its lines.
  expect(readMoreDrawing(kite.replaceAll("fill 1 0", "accent 1 0").replaceAll("fill 0.5", "accent 0.5"))!.color).toBe("#202020");
});

it("reads nothing else, because it can come from a file that somebody sent", () => {
  const [first] = kite.split("\n");
  const wrong: unknown[] = [
    undefined, 5, "", "<svg></svg>", `<?xml version="1.0"?>\n${kite}`, `${kite}<script>alert(1)</script>`,
    kite.replace("</svg>", "<script>alert(1)</script>\n</svg>"), kite.replace("</svg>", `<image href="https://example.com/a.png"/>\n</svg>`),
    kite.replace('fill="#ffffff"', 'fill="url(https://example.com/a)"'), kite.replace('fill="#ffffff"', 'fill="#ffffff" onload="alert(1)"'), kite.replace('fill="#ffffff"', 'fill="red"'),
    kite.replace("<title>Kite", "<title>&lt;b>"), kite.replace("M45 40", "M45e9 40"), kite.replace("M45 40", "A45 40"), kite.replace('width="4"', 'width="-4"'), kite.replace('opacity="0.45"', 'opacity="7"'),
    kite.replace("104 103", "0 103"), kite.replace('grain="0.5"', 'grain="3"'), kite.replace("#p0", "#p0\n"),
    `${first}\n</svg>`, `${first}\n<path clip-path="url(#c0)" fill="#ffffff" d="M0 0l1 1"/>\n</svg>`, // Nothing to be inside of.
    `${first}\n${'<path fill="#ffffff" d="M0 0l1 1"/>\n'.repeat(401)}</svg>`, `${first}\n<path fill="#ffffff" d="M0 0${"l1 1".repeat(20_000)}"/>\n</svg>`,
  ];
  for (const svg of wrong) expect(readMoreDrawing(svg), String(svg).slice(0, 300)).toBeUndefined();
});

it("stays with its sticker", () => {
  expect(parseStickers([sticker])).toEqual({ stickers: [sticker], problems: [] });
  expect(parseStickers([{ ...sticker, words: { text: "Hi", font: "caveat" }, html: "<b>" }]).stickers).toEqual([sticker]);
  for (const svg of [undefined, 3, "<svg>"]) expect(parseStickers([{ ...sticker, svg }])).toEqual({ stickers: [], problems: ["stickers[0].drawing is not one that there is."] });
  expect(parseStickers([{ ...sticker, drawing: "heart" }]).stickers[0]).not.toHaveProperty("svg");
  expect(addSticker([], sticker)).toEqual([sticker]);
  expect(changeSticker([sticker], "k", { angle: 20 })).toEqual([{ ...sticker, angle: 20 }]);
  expect(stickerSides(sticker)).toEqual([0.2, (103 / 104) * 0.2]);
  expect(drawingOf(sticker).name).toBe("Kite");
  expect(hasRoomForWords(sticker)).toBe(false);
});
