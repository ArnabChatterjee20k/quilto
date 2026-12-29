import { around, both, box, circle, ellipse, moved, polygon, starCorners, strip, without } from "./path-shapes.ts";
import { balloonKnot, body, fill, heart, heartGleam, leaf, line, mirrored, raised, solidLine, star } from "./stickers.ts";
import type { DrawnSticker } from "./stickers.ts";

/** On the left and on the right. */
const twice = (path: string) => `${path} ${mirrored(path)}`;
/** Around (x, y) instead of the middle. */
const small = (path: string, x: number, y: number, scale: number, turn = 0) => moved(path, { scale, turn, right: x - 50, down: y - 50 });

const lips = "M4 50 C16 38 28 24 37 24 Q44 24 50 31 Q56 24 63 24 C72 24 84 38 96 50 C84 68 68 80 50 80 C32 80 16 68 4 50 Z";
const rose = "M50 6 C64 4 80 12 80 30 C80 48 66 60 50 60 C34 60 20 48 20 30 C20 12 36 4 50 6 Z";
const lock = "M44.5 92 C22 76 8 62 8 47 C8 36 17 29 28 29 H72 C83 29 92 36 92 47 C92 62 78 76 55.5 92 Q50 96 44.5 92 Z";
const cupcakeTop = "M14 56 C8 44 18 34 28 36 C28 24 40 18 46 22 C50 8 66 12 64 24 C76 22 82 32 76 38 C90 38 94 50 86 57 Q84 60 80 60 H20 Q16 60 14 56 Z";
const cupcakeCase = polygon([[17, 56], [83, 56], [73, 95], [27, 95]], 5);
const cup = "M24 10 H76 V34 C76 54 66 64 50 64 C34 64 24 54 24 34 Z";
const bowSide = "M50 42 C38 26 18 16 8 22 C1 28 2 58 8 64 C18 70 38 60 50 48 Z";
const bottle = "M42 6 H58 V28 C58 38 70 42 70 56 V90 Q70 97 63 97 H37 Q30 97 30 90 V56 C30 42 42 38 42 28 Z";
const frond = "M50 38 C40 20 18 16 4 32 C20 28 26 34 32 40 C38 36 44 36 50 38 Z";
const upperFrond = "M50 38 C46 20 28 4 14 8 C26 14 30 22 32 28 C40 28 46 32 50 38 Z";
const glass = "M8 34 H44 V46 C44 60 36 66 26 66 C14 66 8 58 8 46 Z";
const moon = "M62 6 A45 45 0 1 0 94 66 A38 38 0 0 1 62 6 Z";
const bolt = polygon([[58, 3], [16, 56], [46, 56], [36, 97], [84, 38], [54, 38], [68, 3]], 5);
const nut = "M20 46 H80 C80 70 66 84 53 95 Q50 97 47 95 C34 84 20 70 20 46 Z";
const nutCap = "M12 44 C12 26 30 18 50 18 C70 18 88 26 88 44 Q88 50 82 50 H18 Q12 50 12 44 Z";
const mushroomCap = "M5 50 C5 26 26 8 50 8 C74 8 95 26 95 50 Q95 60 85 60 H15 Q5 60 5 50 Z";
const beeBody = ellipse(54, 60, 36, 24);
const shell = "M50 90 C44 90 40 88 38 84 C20 76 4 58 6 42 Q8 34 16 36 C16 24 28 16 34 24 C38 10 62 10 66 24 C72 16 84 24 84 36 Q92 34 94 42 C96 58 80 76 62 84 C60 88 56 90 50 90 Z";
const stocking = "M32 20 H72 V56 C72 62 68 66 62 70 L36 92 C24 100 8 90 12 76 C14 68 24 66 32 58 Z";
const bell = "M50 14 C72 14 78 32 79 50 C80 64 84 70 90 76 Q94 82 86 82 H14 Q6 82 10 76 C16 70 20 64 21 50 C22 32 28 14 50 14 Z";
const gingerbread = "M50 4 C62 4 70 13 70 23 C70 30 67 35 63 38 C70 40 78 38 84 36 C94 33 98 46 89 50 C80 54 72 55 67 57 C68 66 74 74 79 82 C84 92 70 100 63 92 C57 85 53 80 50 76 C47 80 43 85 37 92 C30 100 16 92 21 82 C26 74 32 66 33 57 C28 55 20 54 11 50 C2 46 6 33 16 36 C22 38 30 40 37 38 C33 35 30 30 30 23 C30 13 38 4 50 4 Z";
const egg = "M50 4 C70 4 86 34 86 58 C86 82 70 96 50 96 C30 96 14 82 14 58 C14 34 30 4 50 4 Z";
const ghost = "M50 5 C74 5 86 22 86 44 V88 Q86 97 78 92 L70 86 L60 94 Q56 97 52 94 L50 92 L48 94 Q44 97 40 94 L30 86 L22 92 Q14 97 14 88 V44 C14 22 26 5 50 5 Z";
const lanternBody = "M36 24 H64 C84 26 94 38 94 52 C94 66 84 78 64 80 H36 C16 78 6 66 6 52 C6 38 16 26 36 24 Z";
const clover = "M50 52 C36 48 22 36 26 22 C29 12 44 12 50 24 C56 12 71 12 74 22 C78 36 64 48 50 52 Z";
const catHead = "M14 12 Q15 5 21 9 L38 21 Q50 18 62 21 L79 9 Q85 5 86 12 L90 50 C92 76 74 92 50 92 C26 92 8 76 10 50 Z";
const dogHead = "M50 10 C74 10 84 26 84 46 C84 56 82 62 78 68 C76 84 64 94 50 94 C36 94 24 84 22 68 C18 62 16 56 16 46 C16 26 26 10 50 10 Z";
const dogEar = "M26 16 C10 14 0 30 4 50 C6 62 14 66 20 60 C26 52 24 36 32 22 Z";
const mug = "M12 36 H74 V78 Q74 92 60 92 H26 Q12 92 12 78 Z";
const slice = "M12 26 Q50 8 88 26 L55 92 Q50 100 45 92 Z";
const page = "M50 24 C40 14 22 12 6 16 V78 C22 74 40 76 50 86 Z";
const house = polygon([[18, 42], [82, 42], [82, 92], [18, 92]], 5);
const controller = "M28 28 H72 C90 28 98 56 97 72 C96 84 82 86 76 76 C72 68 68 66 62 66 H38 C32 66 28 68 24 76 C18 86 4 84 3 72 C2 56 10 28 28 28 Z";
const berry = "M50 28 C66 18 90 24 88 46 C86 70 66 88 54 96 Q50 98 46 96 C34 88 14 70 12 46 C10 24 34 18 50 28 Z";
const pot = polygon([[24, 62], [76, 62], [69, 96], [31, 96]], 5);
const apple = "M50 30 C62 20 88 22 88 50 C88 76 70 98 58 94 Q50 91 42 94 C30 98 12 76 12 50 C12 22 38 20 50 30 Z";
const note = "M8 8 H92 V70 L70 92 H8 Z";
const ticket = "M11 20 H119 Q126 20 126 27 V40 A8 8 0 0 0 126 56 V69 Q126 76 119 76 H11 Q4 76 4 69 V56 A8 8 0 0 0 4 40 V27 Q4 20 11 20 Z";
const cane = "M27 90 V34 C27 -4 87 -4 87 34 V40 Q87 49 78 49 Q69 49 69 40 V34 C69 18 45 18 45 34 V90 Q45 99 36 99 Q27 99 27 90 Z";

/** More of our own. They came after the first ones, see `StickerDrawing.isLater`. */
export const laterDrawings = {
  "love-letter": {
    name: "Love letter", group: "love", color: "#de78a8", box: [5, 20, 90, 64],
    parts: [...body(box(5, 20, 90, 64, 8), 6), line("dark", 5, "M10 26 L43 53 Q50 58 57 53 L90 26"), fill("light", small(heart, 50, 57, 0.4)), fill("dark", small(heart, 50, 57, 0.24))],
  },
  kiss: { name: "Kiss", group: "love", color: "#ee5a63", box: [4, 24, 92, 56], parts: [fill("color", lips), fill("dark", both(lips, "M0 50 C24 54 36 46 44 47 Q50 50 56 47 C64 46 76 54 100 50 V100 H0 Z")), line("light", 5, "M20 49 C34 50 38 43 45 44 Q50 47 55 44 C62 43 66 50 80 49"), line("light", 4.5, "M40 68 Q50 71 60 68")] },
  rose: {
    name: "Rose", group: "love", color: "#ee5a63", box: [18, 5.7, 62, 94.6],
    parts: [
      line("dark", 6.5, "M50 56 V97"), fill("dark", "M50 88 C48 72 34 64 18 68 C20 82 34 92 50 88 Z M50 80 C52 66 64 58 80 60 C80 74 66 84 50 80 Z"), ...body(rose, 6),
      fill("light", "M50 14 C60 12 68 18 68 27 C68 38 60 44 50 44 C40 44 34 38 34 30 C34 22 42 18 48 22 C42 26 42 36 50 36 C57 36 60 32 60 27 C60 21 56 18 50 18 Z"),
    ],
  },
  "heart-lock": { name: "Heart with a lock", group: "love", color: "#f6b032", box: [8, -0.5, 84, 94.5], parts: [line("dark", 9, "M30 34 V22 C30 -2 70 -2 70 22 V34"), ...body(lock, 7), fill("dark", `${circle(50, 53, 7.5)} ${polygon([[47, 54], [53, 54], [57, 72], [43, 72]], 2)}`), line("light", 5.5, "M19 50 C18 44 22 40 28 39")] },
  "heart-balloon": { name: "Heart balloon", group: "love", color: "#ee5a63", box: [5, 3, 90, 112.8], parts: [line("dark", 3.5, "M50 86 C42 94 58 102 50 114"), fill("dark", moved(balloonKnot, { down: -2 })), ...body(moved(heart, { down: -5 }), 7), line("light", 7, moved(heartGleam, { down: -5 }))] },
  "drawn-heart": { name: "Drawn heart", group: "love", color: "#ee5a63", box: [4, 7, 95.1, 93], parts: solidLine(8, "M52 88 C30 72 8 54 8 32 C8 16 22 8 34 12 C44 15 49 24 50 34 C52 22 62 10 76 12 C92 14 96 32 90 46 C82 64 66 78 44 92") },

  cupcake: {
    name: "Cupcake", group: "party", color: "#de78a8", box: [12.2, 4.5, 77.9, 90.5],
    parts: [fill("dark", cupcakeCase), line("light", 4, "M35 66 L38 90 M50 66 V90 M65 66 L62 90"), ...body(cupcakeTop, 5), fill("light", `${small(box(47, 42, 6, 16, 3), 30, 48, 0.7, 40)} ${small(box(47, 42, 6, 16, 3), 46, 38, 0.7, -30)} ${small(box(47, 42, 6, 16, 3), 64, 48, 0.7, 60)} ${small(box(47, 42, 6, 16, 3), 47, 53, 0.7, 80)}`), fill("dark", circle(55, 12, 7.5))],
  },
  "disco-ball": {
    name: "Mirror ball", group: "party", color: "#8c60b3", box: [12, 0, 76, 94.3],
    parts: [
      line("dark", 4, "M50 2 V20"), ...body(circle(50, 56, 38), 7), fill("light", both(circle(50, 56, 38), `${box(26, 32, 11, 11, 1)} ${box(41, 46, 14, 12, 1)} ${box(60, 32, 10, 11, 1)} ${box(22, 62, 13, 11, 1)} ${box(60, 62, 12, 11, 1)} ${box(41, 76, 14, 9, 1)}`)),
      line("dark", 2.5, "M14 44 H86 M14 60 H86 M20 75 H80 M22 31 H78 M39 20 C30 44 30 68 39 92 M57 19 C63 44 63 68 57 93"),
    ],
  },
  music: { name: "Music notes", group: "party", color: "#5877d4", box: [5.3, 4.4, 83.7, 87], parts: [fill("dark", moved(polygon([[30, 14], [86, 4], [86, 20], [30, 30]], 3), { right: 3, down: 4 })), fill("color", polygon([[30, 14], [86, 4], [86, 22], [30, 32]], 3)), line("color", 7, "M33.5 22 V78 M82.5 14 V68"), ...body(moved(ellipse(50, 50, 16, 12), { turn: -18, right: -29, down: 29 }), 4), ...body(moved(ellipse(50, 50, 16, 12), { turn: -18, right: 20, down: 19 }), 4)] },
  trophy: {
    name: "Trophy", group: "party", color: "#f6b032", box: [6.4, 10, 87.1, 83],
    parts: [line("dark", 6.5, "M26 18 H10 C8 36 16 46 30 47 M74 18 H90 C92 36 84 46 70 47"), fill("dark", `${box(44, 60, 12, 20, 2)} ${box(26, 78, 48, 15, 5)}`), ...body(cup, 7), fill("light", moved(star, { scale: 0.32, down: -16 }))],
  },
  bow: { name: "Bow", group: "party", color: "#ee5a63", box: [3.1, 20.2, 93.8, 74.8], parts: [fill("dark", twice("M46 48 L24 88 L36 85 L42 95 L54 56 Z")), ...body(bowSide, 5), ...body(mirrored(bowSide), 5), line("dark", 4, "M38 40 L22 32 M38 49 L20 52 M62 40 L78 32 M62 49 L80 52"), fill("light", box(40, 33, 20, 24, 8))] },
  bottle: {
    name: "Bottle", group: "party", color: "#5aa860", box: [26.8, -16.2, 46.5, 113.3],
    parts: [...body(bottle, 6), fill("light", both(bottle, "M0 0 H100 V20 H0 Z")), fill("light", box(30, 58, 40, 24, 0)), fill("dark", small(star, 50, 70, 0.2)), line("dark", 4.5, "M50 -4 V-14 M36 0 L29 -8 M64 0 L71 -8")],
  },
  confetti: {
    name: "Confetti", group: "party", color: "#3e9f91", box: [10.5, 1.5, 84.7, 94],
    parts: [
      fill("color", `${circle(20, 22, 6)} ${circle(80, 62, 6.5)} ${small(box(38, 45, 24, 10, 2), 58, 18, 0.9, 35)} ${small(box(38, 45, 24, 10, 2), 24, 76, 0.9, -40)}`), fill("dark", `${circle(52, 46, 5.5)} ${circle(88, 26, 5)} ${small(box(38, 45, 24, 10, 2), 18, 48, 0.9, 70)} ${small(box(38, 45, 24, 10, 2), 84, 88, 0.9, 20)}`),
      fill("light", `${circle(36, 60, 5)} ${circle(38, 6, 4.5)} ${small(box(38, 45, 24, 10, 2), 74, 42, 0.9, -30)}`), line("color", 5.5, "M46 92 C52 84 44 78 52 70 C58 64 66 70 62 78"), line("light", 5.5, "M34 34 C30 28 38 24 34 18"),
    ],
  },

  "palm-tree": {
    name: "Palm tree", group: "travel", color: "#5aa860", box: [4, 7.4, 92, 89.6],
    parts: [line("dark", 9, "M50 38 C56 56 55 74 49 92"), fill("light", "M14 97 C20 82 80 82 86 97 Z"), fill("dark", twice(frond)), fill("color", twice(upperFrond)), fill("dark", `${circle(45, 43, 5)} ${circle(56, 43, 5)}`)],
  },
  compass: { name: "Compass", group: "travel", color: "#ee5a63", box: [10, 0.5, 80, 95.5], parts: [line("dark", 5, circle(50, 9, 6)), ...body(circle(50, 56, 40), 6), fill("light", circle(50, 56, 29)), fill("color", moved("M50 32 L58 56 H42 Z", { turn: 40, right: 4, down: 5 })), fill("dark", moved("M50 80 L58 56 H42 Z", { turn: 40, right: 4, down: 5 }))] },
  sunglasses: { name: "Sunglasses", group: "travel", color: "#1b1b1c", box: [0, 25, 100, 41], parts: [line("dark", 6, "M8 40 L3 28 M92 40 L97 28"), line("color", 7, "M42 42 Q50 36 58 42"), fill("color", twice(glass)), fill("light", "M16 40 H24 L16 52 Z M64 40 H72 L64 52 Z"), line("color", 5, "M8 36 H44 M56 36 H92")] },
  signpost: { name: "Signpost", group: "travel", color: "#f08a3c", box: [12, 4, 78.1, 94], parts: [fill("dark", box(45, 4, 10, 94, 4)), ...body(polygon([[14, 14], [76, 14], [92, 27], [76, 40], [14, 40]], 5), 4), fill("light", polygon([[86, 48], [26, 48], [10, 60], [26, 72], [86, 72]], 5)), line("dark", 4, "M24 27 H64 M38 60 H74")] },
  train: {
    name: "Train", group: "travel", color: "#3e9f91", box: [17.3, 6, 65.5, 93.8],
    parts: [line("dark", 5.5, "M32 82 L20 97 M68 82 L80 97 M27 90 H73"), ...body(box(18, 6, 64, 76, 15), 6), fill("light", `${box(26, 24, 21, 24, 4)} ${box(53, 24, 21, 24, 4)}`), fill("dark", box(37, 11, 26, 7, 3)), fill("light", `${circle(31, 65, 6)} ${circle(69, 65, 6)}`)],
  },
  lighthouse: {
    name: "Lighthouse", group: "travel", color: "#ee5a63", box: [7, 4.1, 86, 92.9],
    parts: [fill("light", polygon([[36, 38], [64, 38], [72, 90], [28, 90]], 2)), fill("color", both(polygon([[36, 38], [64, 38], [72, 90], [28, 90]], 2), "M0 38 H100 V52 H0 Z M0 66 H100 V79 H0 Z")), fill("light", box(40, 18, 20, 18, 0)), fill("dark", `${polygon([[34, 20], [50, 3], [66, 20]], 3)} ${box(31, 33, 38, 7, 2)} ${box(16, 87, 68, 10, 5)}`), line("dark", 4, "M26 22 L10 16 M26 30 H9 M74 22 L90 16 M74 30 H91")],
  },
  bicycle: { name: "Bicycle", group: "travel", color: "#5877d4", box: [1.3, 19, 117.5, 69.8], parts: [line("dark", 5.5, `${circle(24, 66, 20)} ${circle(96, 66, 20)}`), line("color", 6, "M24 66 L42 34 H80 L56 66 Z M42 34 L56 66 M96 66 L77 22 H88"), line("dark", 7, "M34 27 H50"), line("dark", 5, "M42 34 L40 28 M88 22 Q95 22 93 29"), fill("light", `${circle(56, 66, 5.5)} ${circle(24, 66, 4)} ${circle(96, 66, 4)}`)] },

  moon: { name: "Moon", group: "seasons", color: "#f6b032", box: [7, 4.9, 87, 90], parts: [...body(moon, 6), fill("light", `${circle(30, 48, 5.5)} ${circle(42, 72, 4)}`), fill("dark", moved(star, { scale: 0.24, right: 30, down: -14 }))] },
  lightning: { name: "Lightning", group: "seasons", color: "#f6b032", box: [17.9, 3, 64.2, 91.8], parts: body(bolt, 6) },
  acorn: { name: "Acorn", group: "seasons", color: "#f08a3c", box: [12, 1.8, 76, 94.3], parts: [line("dark", 6.5, "M50 20 C50 12 54 8 58 5"), ...body(nut, 7), fill("dark", nutCap), line("light", 4, "M26 34 L34 42 M42 28 L56 42 M62 28 L72 38 M34 28 L26 42 M56 28 L44 42 M74 34 L64 42"), line("light", 5, "M31 58 C33 66 37 72 42 77")] },
  mushroom: { name: "Mushroom", group: "seasons", color: "#ee5a63", box: [5, 8, 90, 88], parts: [...body("M38 52 H62 C62 68 66 78 70 88 Q72 96 62 96 H38 Q28 96 30 88 C34 78 38 68 38 52 Z", 5, "light", "color"), ...body(mushroomCap, 6), fill("light", `${circle(50, 27, 8.5)} ${circle(25, 42, 6.5)} ${circle(76, 41, 6.5)} ${circle(50, 50, 4.5)}`)] },
  bee: {
    name: "Bee", group: "seasons", color: "#f6b032", box: [4.3, 5.7, 94.9, 78.3],
    parts: [fill("light", `${moved(ellipse(50, 50, 13, 21), { turn: -24, right: -8, down: -23 })} ${moved(ellipse(50, 50, 13, 21), { turn: 20, right: 15, down: -24 })}`), line("dark", 3.5, "M22 46 C16 40 12 38 6 40 M28 42 C24 34 20 30 14 30"), ...body(beeBody, 5), fill("dark", both(beeBody, "M44 20 H54 V100 H44 Z M64 20 H74 V100 H64 Z")), fill("dark", `${circle(29, 56, 3.5)} ${polygon([[88, 54], [100, 60], [88, 66]], 2)}`)],
  },
  ladybird: {
    name: "Ladybird", group: "seasons", color: "#ee5a63", box: [-0.2, 3.8, 100.5, 93.8],
    parts: [line("dark", 4.5, "M42 18 C40 10 35 7 30 6 M58 18 C60 10 65 7 70 6 M16 44 L6 38 M12 60 H2 M18 76 L8 84 M84 44 L94 38 M88 60 H98 M82 76 L92 84"), fill("dark", circle(50, 26, 17)), ...body(circle(50, 59, 37), 6), line("dark", 5, "M50 24 V95"), fill("dark", [circle(32, 46, 6.5), circle(26, 66, 5.5), circle(39, 78, 5.5)].map(twice).join(" "))],
  },
  shell: { name: "Shell", group: "seasons", color: "#f08a3c", box: [5.8, 13.5, 88.3, 80.5], parts: [fill("dark", polygon([[34, 78], [66, 78], [72, 94], [28, 94]], 4)), ...body(shell, 5), line("light", 4.5, "M50 80 V28 M43 78 L30 36 M57 78 L70 36 M36 74 L16 48 M64 74 L84 48")] },
  sunflower: { name: "Sunflower", group: "seasons", color: "#f6b032", box: [3, 3, 94, 94], parts: [fill("light", around(ellipse(50, 17, 8, 14), 12, 15)), fill("color", around(ellipse(50, 17, 8, 14), 12)), fill("dark", circle(50, 50, 21)), fill("light", `${around(circle(50, 38, 2.2), 6)} ${circle(50, 50, 2.2)}`)] },
  // Its petals stay white, and its color is that of the middle.
  daisy: {
    name: "Daisy", group: "seasons", color: "#f0a02c", box: [3, 3, 94, 94], parts: [
      { tone: "white", path: around(ellipse(50, 18, 5.4, 15), 16, 11.25) }, { tone: "black", opacity: 0.16, path: around(ellipse(50, 18, 5.4, 15), 16, 11.25) },
      { tone: "white", path: around(ellipse(50, 18, 6.2, 15), 16) }, { tone: "black", opacity: 0.1, path: around(ellipse(50, 29, 1, 9), 16) },
      { tone: "black", opacity: 0.14, path: circle(50, 51, 15.5) }, fill("dark", circle(50, 50, 14.5)), fill("color", circle(49.4, 49.2, 12.8)), fill("light", `${around(circle(50, 42.5, 1.3), 8)} ${around(circle(50, 46.5, 1.2), 5)}`),
    ],
  },

  bauble: { name: "Bauble", group: "holidays", color: "#ee5a63", box: [14, 0.8, 72, 95.3], parts: [line("dark", 4.5, circle(50, 9, 6)), fill("dark", box(40, 14, 20, 14, 3)), ...body(circle(50, 60, 36), 7), fill("light", both(circle(50, 60, 36), "M0 52 L14 60 L26 50 L38 60 L50 50 L62 60 L74 50 L86 60 L100 52 V64 L86 72 L74 62 L62 72 L50 62 L38 72 L26 62 L14 72 L0 64 Z")), line("light", 5, "M27 41 C31 35 36 32 41 31")] },
  "candy-cane": { name: "Candy cane", group: "holidays", color: "#ee5a63", box: [27, 5.5, 60, 93.5], parts: [fill("light", cane), fill("color", both(cane, [strip([20, 92], [52, 76], 9), strip([20, 70], [52, 54], 9), strip([20, 48], [52, 32], 9), strip([28, 8], [50, 28], 9), strip([60, 0], [58, 26], 9), strip([92, 14], [66, 30], 9), strip([92, 46], [62, 36], 8)].join(" ")))] },
  "christmas-stocking": { name: "Stocking", group: "holidays", color: "#ee5a63", box: [11.4, 6, 66.6, 88.8], parts: [...body(stocking, 6), fill("dark", both(stocking, circle(16, 86, 19))), fill("light", box(26, 6, 52, 22, 8)), fill("light", moved(star, { scale: 0.22, right: 3, down: -8 }))] },
  bell: { name: "Bell", group: "holidays", color: "#f6b032", box: [8.7, 6, 82.7, 89], parts: [fill("dark", `${circle(50, 84, 11)} ${circle(50, 13, 7)}`), ...body(bell, 7), line("light", 5.5, "M32 48 C32 38 35 31 41 27")] },
  gingerbread: { name: "Gingerbread man", group: "holidays", color: "#c98246", box: [6, 4, 88, 91.3], parts: [...body(gingerbread, 4), fill("dark", twice(circle(43, 19, 2.8))), line("light", 3.5, "M42 27 Q50 33 58 27 M14 46 L20 41 M86 46 L80 41 M26 85 L34 90 M74 85 L66 90"), fill("light", `${circle(50, 46, 3.5)} ${circle(50, 58, 3.5)}`)] },
  candle: { name: "Candle", group: "holidays", color: "#ee5a63", box: [18, 2, 64, 94], parts: [fill("light", circle(50, 21, 19)), line("dark", 4, "M50 40 V28"), fill("dark", "M50 6 C60 17 58 30 50 30 C42 30 40 17 50 6 Z"), ...body(box(36, 38, 28, 52, 5), 6), fill("light", "M36 42 Q36 38 40 38 H60 Q64 38 64 42 V48 C64 54 57 54 57 49 C57 60 48 60 48 50 C48 55 36 56 36 48 Z"), fill("dark", box(18, 86, 64, 10, 5))] },
  egg: { name: "Easter egg", group: "holidays", color: "#de78a8", box: [14, 4, 72, 92], parts: [...body(egg, 7), fill("light", both(egg, "M0 36 L12 28 L25 38 L38 28 L50 38 L62 28 L75 38 L88 28 L100 36 V46 L88 38 L75 48 L62 38 L50 48 L38 38 L25 48 L12 38 L0 46 Z")), fill("light", [24, 41, 59, 76].map((x) => circle(x, 63, 4.5)).join(" ")), fill("dark", both(egg, "M0 74 H100 V81 H0 Z"))] },
  bunny: { name: "Bunny", group: "holidays", color: "#8cc4ee", box: [14.5, 3.7, 71, 92.3], parts: [...body(moved(ellipse(50, 26, 10, 25), { turn: -10, right: -5, down: 2 }), 4), ...body(moved(ellipse(50, 26, 10, 25), { turn: 14, right: 5, down: 2 }), 4), fill("light", `${moved(ellipse(50, 27, 4.5, 17), { turn: -10, right: -5, down: 2 })} ${moved(ellipse(50, 27, 4.5, 17), { turn: 14, right: 5, down: 2 })}`), ...body(ellipse(50, 68, 31, 28), 6), fill("light", ellipse(50, 77, 13, 10)), fill("dark", `${twice(circle(38, 63, 3.8))} ${polygon([[45, 70], [55, 70], [50, 76]], 2)}`), line("dark", 3, "M50 75 V80 M16 70 L30 73 M16 81 L30 79 M84 70 L70 73 M84 81 L70 79")] },
  ghost: { name: "Ghost", group: "holidays", color: "#8c60b3", box: [14, 5, 72, 90.5], parts: [...body(ghost, 6, "light", "color"), fill("dark", `${twice(ellipse(38, 38, 5, 7))} ${ellipse(50, 57, 7, 9)}`)] },
  lantern: { name: "Lantern", group: "holidays", color: "#ee5a63", box: [6, 0, 88, 106], parts: [line("dark", 4, "M50 2 V18 M50 84 V104 M42 88 V100 M58 88 V100"), ...body(lanternBody, 6), fill("light", without(ellipse(50, 52, 24, 28), ellipse(50, 52, 17, 28))), fill("dark", `${box(34, 16, 32, 11, 3)} ${box(34, 77, 32, 11, 3)}`)] },
  fireworks: { name: "Fireworks", group: "holidays", color: "#5877d4", box: [4.4, 4.4, 91.2, 91.2], parts: [line("color", 6, around("M50 34 V8", 8)), line("dark", 6, around("M50 30 V20", 8, 22.5)), fill("light", `${around(circle(50, 5, 4), 8, 22.5)} ${circle(50, 50, 6)}`)] },
  clover: { name: "Four-leaf clover", group: "holidays", color: "#5aa860", box: [12, 12, 78, 86.3], parts: [line("dark", 6.5, "M50 50 C54 70 60 84 74 95"), fill("dark", [45, 135, 225, 315].map((turn) => moved(clover, { turn, right: 2, down: 3 })).join(" ")), fill("color", around(clover, 4, 45)), line("light", 4, around("M50 45 V34", 4, 45))] },

  smile: { name: "Smile", group: "everyday", color: "#f6b032", box: [5, 5, 90, 90], parts: [...body(circle(50, 50, 45), 7), fill("dark", twice(ellipse(35, 40, 5.5, 8))), line("dark", 6, "M26 58 C32 76 68 76 74 58")] },
  paw: { name: "Paw", group: "everyday", color: "#8c60b3", box: [4.4, 10, 94.2, 84.4], parts: raised(`M50 48 C64 48 78 66 78 78 C78 92 62 90 50 88 C38 90 22 92 22 78 C22 66 36 48 50 48 Z ${twice(ellipse(37, 24, 10, 14))} ${twice(moved(ellipse(50, 50, 9, 13), { turn: -20, right: -36, down: -2 }))}`) },
  cat: { name: "Cat", group: "everyday", color: "#f08a3c", box: [4.3, 7.5, 91.5, 84.5], parts: [...body(catHead, 6), fill("light", `${ellipse(50, 74, 17, 12)} ${twice("M20 18 L31 26 Q24 30 22 36 Z")}`), fill("dark", `${twice(ellipse(33, 52, 5, 7))} ${polygon([[44, 65], [56, 65], [50, 72]], 2.5)}`), line("dark", 3.5, "M50 71 C50 80 40 80 38 76 M50 71 C50 80 60 80 62 76 M22 68 L6 65 M22 75 L8 79 M78 68 L94 65 M78 75 L92 79")] },
  dog: { name: "Dog", group: "everyday", color: "#c98246", box: [3.1, 10, 93.8, 84], parts: [...body(dogHead, 5), fill("light", ellipse(50, 74, 20, 17)), fill("dark", twice(dogEar)), fill("dark", `${twice(circle(37, 46, 5))} ${ellipse(50, 65, 9, 6.5)}`), line("dark", 4, "M50 70 V78 M38 78 C42 86 58 86 62 78")] },
  coffee: { name: "Coffee", group: "everyday", color: "#3e9f91", box: [12, 3.5, 83, 88.5], parts: [line("dark", 7, "M74 48 H80 C96 48 96 74 76 74"), line("light", 5, "M30 26 C24 19 36 14 30 6 M44 26 C38 19 50 14 44 6 M58 26 C52 19 64 14 58 6"), ...body(mug, 6), fill("light", small(heart, 42, 62, 0.28))] },
  pizza: { name: "Pizza", group: "everyday", color: "#f6b032", box: [6.5, 9, 87, 87], parts: [...body(slice, 5), line("dark", 11, "M12 24 Q50 5 88 24"), fill("dark", `${circle(38, 40, 7)} ${circle(62, 46, 7)} ${circle(48, 66, 6)}`), fill("light", `${circle(52, 32, 3)} ${circle(47, 52, 3)}`)] },
  book: { name: "Book", group: "everyday", color: "#5877d4", box: [0, 14.1, 100, 79.9], parts: [fill("dark", twice("M50 32 C40 22 20 20 0 24 V88 C20 84 40 86 50 94 Z")), fill("light", page), fill("color", mirrored(page)), line("dark", 4, "M50 26 V86"), line("color", 4, "M16 32 C26 31 34 33 40 37 M16 46 C26 45 34 47 40 51 M16 60 C26 59 34 61 40 65"), line("light", 4, "M84 32 C74 31 66 33 60 37 M84 46 C74 45 66 47 60 51 M84 60 C74 59 66 61 60 65")] },
  football: { name: "Football", group: "everyday", color: "#5aa860", box: [5, 5, 90, 90], parts: [...body(circle(50, 50, 45), 6, "light", "color"), fill("dark", `${polygon(Array.from({ length: 5 }, (_, i) => [50 + 15 * Math.sin(i * Math.PI * 0.4), 50 - 15 * Math.cos(i * Math.PI * 0.4)] as const), 1.5)} ${both(circle(50, 50, 45), around(polygon([[50, 76], [66, 86], [62, 102], [38, 102], [34, 86]], 1.5), 5))}`), line("dark", 4, around("M50 64 V78 M34 86 L19.5 78", 5))] },
  house: { name: "House", group: "everyday", color: "#f08a3c", box: [4.5, 9, 91, 83], parts: [fill("dark", box(66, 12, 11, 24, 2)), ...body(house, 6), fill("light", `${box(56, 54, 17, 17, 3)}`), fill("dark", "M28 92 V66 Q28 60 34 60 H40 Q46 60 46 66 V92 Z"), line("dark", 9, "M9 48 L46 15 Q50 12 54 15 L91 48")] },
  "graduation-cap": { name: "Graduation cap", group: "everyday", color: "#5877d4", box: [3.8, 14.9, 92.4, 71.1], parts: [fill("dark", "M24 46 H76 V72 C64 84 36 84 24 72 Z"), ...body(polygon([[50, 14], [98, 38], [50, 62], [2, 38]], 4), 4), line("light", 4, "M50 38 L86 46 V70"), fill("light", polygon([[82, 68], [90, 68], [93, 86], [79, 86]], 2))] },
  controller: { name: "Game controller", group: "everyday", color: "#8c60b3", box: [2.9, 7.8, 94.2, 74.7], parts: [line("dark", 4.5, "M50 28 C50 18 58 20 58 10"), ...body(controller, 5), line("light", 6.5, "M29 38 V54 M21 46 H37"), fill("light", `${circle(66, 46, 4)} ${circle(82, 46, 4)}`), fill("dark", `${circle(74, 38, 4)} ${circle(74, 54, 4)}`)] },
  strawberry: { name: "Strawberry", group: "everyday", color: "#ee5a63", box: [11.9, -2.6, 76.2, 99.6], parts: [...body(berry, 7), fill("light", [[32, 48], [50, 52], [68, 48], [41, 65], [59, 65], [50, 79]].map(([x, y]) => ellipse(x!, y!, 2.4, 3.8)).join(" ")), fill("dark", moved(polygon(starCorners(50, 50, 6, 30, 11), 3), { down: -24 })), line("dark", 6, "M50 24 C50 14 54 9 60 6")] },
  apple: { name: "Apple", group: "everyday", color: "#ee5a63", box: [12, 1.7, 76, 92.8], parts: [line("dark", 6, "M50 32 C49 22 46 16 41 11"), fill("dark", small(leaf, 65, 14, 0.3)), ...body(apple, 7), line("light", 6, "M24 50 C24 41 28 36 34 34")] },
  plant: { name: "Plant", group: "everyday", color: "#5aa860", box: [11.1, -2.8, 76.9, 98.8], parts: [line("dark", 5, "M50 64 V34"), fill("color", small(leaf, 69, 30, 0.44)), fill("color", small(mirrored(leaf), 30, 38, 0.44)), fill("dark", small(leaf, 50, 18, 0.36, -42)), fill("light", pot), fill("dark", box(19, 58, 62, 13, 4))] },

  sign: { name: "Wooden sign", group: "words", color: "#c98246", box: [6, 12, 118, 92], room: { area: [16, 20, 98, 36], on: ["color"] }, parts: [fill("dark", box(58, 60, 14, 44, 3)), ...body(box(6, 12, 118, 52, 6), 5), line("dark", 2.5, "M24 17 H46 M82 57.5 H106"), fill("light", `${circle(12, 18, 2.2)} ${circle(116, 18, 2.2)} ${circle(12, 57, 2.2)}`)] },
  "sticky-note": { name: "Sticky note", group: "words", color: "#f6b032", box: [8, 8, 84, 84], room: { area: [16, 18, 68, 50], on: ["color"] }, parts: [fill("color", note), fill("dark", "M70 92 V76 Q70 70 76 70 H92 Z"), fill("light", "M8 8 H92 V14 H8 Z")] },
  ticket: { name: "Ticket", group: "words", color: "#ee5a63", box: [4, 20, 122, 56], room: { area: [18, 29, 66, 38], on: ["color"] }, parts: [...body(ticket, 4), line("light", 3.5, "M93 28 V34 M93 42 V48 M93 56 V62"), fill("light", small(star, 107, 48, 0.17))] },
  underline: { name: "Underline", group: "words", color: "#ee5a63", box: [2.5, 6.6, 137.5, 32.9], parts: solidLine(7, "M6 20 C50 8 100 8 134 14 C96 16 56 22 36 32 C70 26 96 26 116 30") },
} as const satisfies Record<string, Omit<DrawnSticker, "isLater">>;
