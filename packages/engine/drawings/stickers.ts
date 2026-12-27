import { around, both, box, circle, ellipse, moved, polygon, starCorners, strip, without } from "./path-shapes.ts";
import type { StickerDrawing, StickerPart, StickerTone } from "../src/sticker-drawing.ts";

export const fill = (tone: StickerTone, path: string): StickerPart => ({ tone, path });
export const line = (tone: StickerTone, width: number, path: string): StickerPart => ({ tone, path, line: width });
/** An area with a shade along its lower right edge. */
export const body = (path: string, depth = 6, tone: StickerTone = "color", shade: StickerTone = "dark"): StickerPart[] =>
  [fill(tone, path), fill(shade, without(path, moved(path, { right: -depth, down: -depth })))];
/** The same for an area with corners that go in, where a shade inside would be restless. */
export const raised = (path: string): StickerPart[] => [fill("dark", moved(path, { right: 3, down: 5 })), fill("color", path)];
/** A line with a second one below it, so it looks as solid as the areas. */
export const solidLine = (width: number, path: string): StickerPart[] => [line("dark", width, moved(path, { right: 2.5, down: 4 })), line("color", width, path)];
export const mirrored = (path: string) => moved(path, { isMirrored: true });

export const heart = "M44.5 86 C20 68 5 51 5 32 C5 18 16 8 29 8 C38 8 46 13 50 21 C54 13 62 8 71 8 C84 8 95 18 95 32 C95 51 80 68 55.5 86 Q50 90 44.5 86 Z";
export const heartGleam = "M18 35 C17 27 22 21 30 20";
export const star = polygon(starCorners(50, 53, 5, 49, 25), 9);
const sparkle = "M50 4 C54 32 68 46 96 50 C68 54 54 68 50 96 C46 68 32 54 4 50 C32 46 46 32 50 4 Z";
const balloon = "M50 6 C74 6 85 23 85 41 C85 61 67 76 50 81 C33 76 15 61 15 41 C15 23 26 6 50 6 Z";
export const balloonKnot = polygon([[50, 77], [58, 90], [42, 90]], 3);
const cone = "M44 20 Q50 10 56 20 L87 80 C70 93 30 93 13 80 Z";
const crown = polygon([[14, 80], [6, 32], [31, 52], [50, 20], [69, 52], [94, 32], [86, 80]], 5);
const flute = "M36 8 H64 L61 38 C59 54 41 54 39 38 Z";
const envelope = "M50 4 C77 4 91 23 91 42 C91 60 73 71 63 82 H37 C27 71 9 60 9 42 C9 23 23 4 50 4 Z";
const canopy = "M5 53 A45 45 0 0 1 95 53 Q83 43 72.5 53 Q61 43 50 53 Q39 43 27.5 53 Q17 43 5 53 Z";
const cloud = "M27 82 A21 21 0 0 1 22 41 A27 27 0 0 1 72 31 A25.5 25.5 0 0 1 77 82 Z";
const wing = "M50 50 C46 18 18 4 8 18 C0 32 18 56 50 55 Z";
const lowerWing = "M50 53 C30 50 13 62 19 78 C26 93 46 82 50 60 Z";
const petal = ellipse(50, 23, 12, 19);
const bubble = "M22 8 H98 Q114 8 114 24 V58 Q114 74 98 74 H56 L35 91 Q30 94 31 88 L33 74 H22 Q6 74 6 58 V24 Q6 8 22 8 Z";
const thought = "M30 66 A18 18 0 0 1 22 33 A21 21 0 0 1 54 17 A24 24 0 0 1 92 22 A20 20 0 0 1 106 60 A17 17 0 0 1 82 69 A20 20 0 0 1 52 71 A17 17 0 0 1 30 66 Z";
export const leaf = "M17 83 C2 46 32 8 89 9 Q93 9 93 13 C94 68 52 99 17 83 Z";
const pin = "M46 93 C38 80 15 60 15 38 A35 35 0 0 1 85 38 C85 60 62 80 54 93 Q50 98 46 93 Z";
const hull = "M11 68 H89 Q93 68 92 72 C89 86 78 92 66 92 H34 C22 92 11 86 8 72 Q7 68 11 68 Z";
const car = "M5 68 V58 C5 50 10 47 19 45 L29 30 C31 27 34 25 38 25 H62 C67 25 70 27 73 30 L85 45 C93 47 97 51 97 59 V68 Q97 75 90 75 H12 Q5 75 5 68 Z";
const scoop = "M22 46 C16 24 32 8 50 8 C68 8 84 24 78 46 C78 54 68 54 66 48 C64 56 54 58 52 49 C49 55 40 56 38 48 C35 54 24 54 22 46 Z";
const tulip = "M24 17 Q25 13 29 15 C35 18 39 23 41 28 L47 14 Q50 9 53 14 L59 28 C61 23 65 18 71 15 Q75 13 76 17 C83 44 72 62 50 62 C28 62 17 44 24 17 Z";
const tape = polygon([[6, 6], [114, 6], [110, 12], [114, 18], [110, 24], [114, 30], [110, 36], [6, 36], [10, 30], [6, 24], [10, 18], [6, 12]], 1.5);
const tag = polygon([[6, 40], [30, 12], [112, 12], [112, 68], [30, 68]], 8);
const scallops = around(circle(50, 14, 10.5), 12);
const [frontPeak, backPeak] = [polygon([[1, 88], [37, 16], [74, 88]], 7), polygon([[36, 88], [70, 34], [99, 88]], 7)];
const tent = polygon([[50, 14], [97, 88], [3, 88]], 7);

/** With what it looks like, the first part at the bottom. */
export type DrawnSticker = StickerDrawing & { readonly parts: readonly StickerPart[] };

/** Our own, drawn for Quilto. After a change, run `npm run build:stickers`. */
export const drawings = {
  heart: { name: "Heart", group: "love", color: "#ee5a63", box: [5, 8, 90, 80], parts: [...body(heart, 7), line("light", 7, heartGleam)] },
  hearts: {
    name: "Two hearts", group: "love", color: "#de78a8", box: [1.1, 4.2, 95.5, 87.8],
    parts: [
      ...body(moved(heart, { scale: 0.46, turn: 16, right: 24, down: -24 }), 4, "light", "color"),
      ...body(moved(heart, { scale: 0.72, turn: -12, right: -14, down: 15 }), 5), line("light", 5, moved(heartGleam, { scale: 0.72, turn: -12, right: -14, down: 15 })),
    ],
  },
  "heart-arrow": {
    name: "Heart with an arrow", group: "love", color: "#ee5a63", box: [1, 10, 95, 83],
    parts: [
      line("dark", 6, "M10 82 L92 14"), line("dark", 6, "M76 13 L93 13 L91 30"), line("dark", 6, "M4 74 L14 78 L17 90 M12 66 L22 71 L25 83"),
      ...body(moved(heart, { scale: 0.74, turn: 6, down: 2 }), 5), line("light", 5.5, moved(heartGleam, { scale: 0.74, turn: 6, down: 2 })),
    ],
  },
  star: { name: "Star", group: "love", color: "#f6b032", box: [7.1, 8, 85.8, 81.9], parts: [...body(star, 6), line("light", 6, "M44 29 L39 40")] },
  sparkles: {
    name: "Sparkles", group: "love", color: "#f6b032", box: [4.1, 1.1, 93.3, 94.8],
    parts: [
      ...body(moved(sparkle, { scale: 0.76, right: -11, down: 11 }), 4), fill("dark", moved(sparkle, { scale: 0.36, right: 31, down: -31 })),
      fill("light", moved(sparkle, { scale: 0.22, right: 36, down: 12 })), fill("light", moved(sparkle, { scale: 0.24, right: -14, down: -38 })),
    ],
  },
  "shooting-star": {
    name: "Shooting star", group: "love", color: "#f6b032", box: [2.5, 6.7, 93.1, 90.9],
    parts: [
      line("light", 7, "M44 26 C28 34 14 48 6 64"), line("color", 7, "M52 46 C38 56 24 72 16 90"), line("dark", 7, "M74 56 C62 66 52 78 46 94"),
      ...body(moved(star, { scale: 0.58, turn: 18, right: 20, down: -20 }), 4), line("light", 4.5, moved("M44 29 L39 40", { scale: 0.58, turn: 18, right: 20, down: -20 })),
    ],
  },
  rosette: {
    name: "Rosette", group: "love", color: "#5877d4", box: [8.1, 4.1, 83.8, 103.6],
    parts: [
      fill("dark", polygon([[34, 66], [20, 104], [34, 100], [42, 109], [54, 72]], 3)), fill("dark", polygon([[66, 66], [80, 104], [66, 100], [58, 109], [46, 72]], 3)),
      fill("color", `${moved(scallops, { scale: 0.9, down: -4 })} ${circle(50, 46, 35)}`), fill("light", circle(50, 46, 26)), fill("dark", moved(polygon(starCorners(50, 51, 5, 40, 20), 7), { scale: 0.46, down: -4 })),
    ],
  },
  "party-hat": {
    name: "Party hat", group: "party", color: "#8c60b3", box: [8.5, 0.4, 83, 95.9],
    parts: [
      ...body(cone, 6), fill("light", both(cone, "M10 45 Q50 60 90 38 V46 Q50 68 10 53 Z")), fill("light", both(cone, "M0 70 Q50 88 100 60 V68 Q50 96 0 78 Z")), fill("light", circle(47, 38, 4)), fill("light", `${circle(37, 65, 4)} ${circle(58, 66, 4)}`),
      line("dark", 9, "M13 82 C32 95 68 95 87 82"), fill("dark", moved(`${around(circle(50, 41, 7), 7)} ${circle(50, 50, 9)}`, { down: -36, scale: 0.85 })),
    ],
  },
  balloon: {
    name: "Balloon", group: "party", color: "#ee5a63", box: [15, 5.9, 70, 110.9],
    parts: [line("dark", 3.5, "M50 88 C42 96 58 104 50 115"), fill("dark", balloonKnot), ...body(balloon, 7), line("light", 7, "M27 41 C27 30 32 23 39 20")],
  },
  balloons: {
    name: "Balloons", group: "party", color: "#5877d4", box: [3.2, 4.7, 94.5, 110.8],
    parts: [
      line("dark", 3, "M28 60 C32 80 44 90 50 114 M74 56 C70 78 56 90 50 114 M50 76 V114"),
      ...body(moved(balloon, { scale: 0.62, turn: -10, right: -24, down: -14 }), 4, "light", "color"), ...body(moved(balloon, { scale: 0.62, turn: 10, right: 25, down: -18 }), 4, "dark", "dark"),
      fill("dark", moved(balloonKnot, { scale: 0.66, down: 8 })), ...body(moved(balloon, { scale: 0.68, down: 8 }), 5), line("light", 5, moved("M27 41 C27 30 32 23 39 20", { scale: 0.68, down: 8 })),
    ],
  },
  gift: {
    name: "Present", group: "party", color: "#3e9f91", box: [8, 7.7, 84, 84.4],
    parts: [
      ...body(box(15, 44, 70, 48, 7), 6), fill("light", box(42, 44, 16, 48, 0)), fill("dark", "M15 50 H85 V55 H15 Z"), fill("color", box(8, 32, 84, 19, 6)), fill("light", box(42, 32, 16, 19, 0)),
      line("light", 8, "M50 31 C38 6 14 8 20 22 C24 31 40 31 50 31 C60 31 76 31 80 22 C86 8 62 6 50 31"),
    ],
  },
  cake: {
    name: "Cake", group: "party", color: "#de78a8", box: [4, 2, 92, 94],
    parts: [
      ...body(box(12, 60, 76, 33, 6), 6), ...body(box(26, 34, 48, 28, 6), 6),
      fill("light", "M18 58 H82 Q88 58 88 64 V68 C88 76 77 76 77 69 C77 78 64 78 64 70 C64 77 51 77 51 70 C51 79 38 79 38 70 C38 77 25 77 25 69 C25 76 12 76 12 68 V64 Q12 58 18 58 Z"),
      fill("light", "M32 32 H68 Q74 32 74 38 V41 C74 48 64 48 64 42 C64 50 53 50 53 42 C53 48 42 48 42 42 C42 49 26 50 26 41 V38 Q26 32 32 32 Z"),
      line("dark", 5, "M38 30 V20 M50 30 V20 M62 30 V20"), fill("color", [38, 50, 62].map((x) => `M${x} 2 C${x + 6} 9 ${x + 4} 15 ${x} 15 C${x - 4} 15 ${x - 6} 9 ${x} 2 Z`).join(" ")), line("dark", 6, "M7 93 H93"),
    ],
  },
  bunting: {
    name: "Bunting", group: "party", color: "#f08a3c", box: [2.7, 5.7, 134.5, 49.9],
    parts: [
      fill("color", polygon([[11, 13], [35, 23], [18, 45]], 3)), fill("dark", polygon([[36, 23], [58, 28], [44, 53]], 3)), fill("light", polygon([[59, 28], [81, 28], [70, 57]], 3)),
      fill("dark", polygon([[82, 28], [104, 23], [96, 53]], 3)), fill("color", polygon([[105, 23], [129, 13], [122, 45]], 3)), line("dark", 4.5, "M5 8 C40 36 100 36 135 8"),
    ],
  },
  popper: {
    name: "Party popper", group: "party", color: "#f6b032", box: [6.8, 1, 92.8, 93.3],
    parts: [
      ...body(polygon([[5, 96], [27, 38], [63, 74]], 7), 5), fill("light", both(polygon([[5, 96], [27, 38], [63, 74]], 7), strip([5, 48], [55, 98], 7))), fill("dark", moved(ellipse(50, 50, 27, 10), { turn: 45, right: -4, down: 5 })),
      line("color", 6, "M48 46 C58 38 44 28 54 18 C60 12 54 6 50 4"), line("dark", 6, "M60 54 C66 40 74 54 82 44 C88 36 92 40 96 38"), line("light", 6, "M56 48 C66 42 70 30 78 24"),
      fill("color", `${circle(90, 14, 5)} ${circle(78, 68, 5)}`), fill("dark", `${circle(72, 8, 4)} ${circle(30, 20, 4.5)}`), fill("light", `${circle(95, 58, 4.5)} ${circle(34, 5, 4)}`),
    ],
  },
  crown: {
    name: "Crown", group: "party", color: "#f6b032", box: [0.5, 9.5, 99, 78.5],
    parts: [
      ...body(crown, 5), fill("color", `${circle(7, 30, 6.5)} ${circle(93, 30, 6.5)} ${circle(50, 17, 7.5)}`), fill("dark", box(12, 74, 76, 14, 5)), fill("light", `${circle(50, 60, 6)} ${circle(29, 63, 4.5)} ${circle(71, 63, 4.5)}`),
    ],
  },
  toast: {
    name: "Cheers", group: "party", color: "#f6b032", box: [2.6, 0.5, 94.8, 97],
    parts: [-1, 1].flatMap((side) => {
      const tilt = (path: string) => moved(path, { turn: 16, right: -23, down: 6, scale: 0.92, isMirrored: false });
      const at = (path: string) => (side < 0 ? tilt(path) : mirrored(tilt(path)));
      return [
        line("dark", 5.5, at("M50 48 V88 M37 90 H63")), fill("light", at(flute)), fill("color", at("M37.5 22 H62.5 L61 38 C59 54 41 54 39 38 Z")), fill("light", at(`${circle(47, 40, 2.6)} ${circle(54, 32, 2.2)}`)),
      ];
    }).concat(line("dark", 5, "M50 3 V13 M34 6 L38 14 M66 6 L62 14")),
  },
  rings: {
    name: "Rings", group: "party", color: "#f6b032", box: [4.5, 8, 91, 83.5],
    parts: [
      line("dark", 9, circle(66, 62, 25)), line("color", 9, circle(34, 62, 25)), line("dark", 9, "M43 52 A25 25 0 0 1 60 38"), line("light", 3.5, "M15 60 A20 20 0 0 1 25 45"),
      fill("light", polygon([[18, 8], [50, 8], [58, 18], [34, 38], [10, 18]], 3)), fill("color", polygon([[26, 18], [42, 18], [34, 36]], 1)), line("dark", 3, "M12 18 H56"),
    ],
  },
  plane: {
    name: "Plane", group: "travel", color: "#5877d4", box: [2.4, 8.5, 89.1, 89.1],
    parts: [
      fill("dark", moved(polygon([[50, 30], [97, 62], [97, 73], [50, 62], [3, 73], [3, 62]], 5), { turn: 45 })), fill("dark", moved(polygon([[50, 74], [70, 88], [70, 97], [50, 92], [30, 97], [30, 88]], 4), { turn: 45 })),
      ...body(moved("M50 -6 C58 -6 61 8 61 22 L59 84 C58 96 54 102 50 102 C46 102 42 96 41 84 L39 22 C39 8 42 -6 50 -6 Z", { turn: 45 }), 4), line("light", 5, moved("M44 12 Q50 7 56 12", { turn: 45 })),
    ],
  },
  suitcase: {
    name: "Suitcase", group: "travel", color: "#f08a3c", box: [6, 6, 88, 88],
    parts: [
      line("dark", 8, "M35 30 V18 Q35 10 43 10 H57 Q65 10 65 18 V30"), fill("dark", `${box(18, 82, 14, 12, 4)} ${box(68, 82, 14, 12, 4)}`), ...body(box(6, 26, 88, 61, 12), 6), fill("light", `${box(22, 26, 10, 61, 0)} ${box(68, 26, 10, 61, 0)}`),
      fill("dark", moved(heart, { scale: 0.26, down: 6 })),
    ],
  },
  camera: {
    name: "Camera", group: "travel", color: "#3e9f91", box: [4, 10, 92, 76],
    parts: [
      fill("dark", box(14, 18, 16, 14, 4)), fill("color", polygon([[30, 30], [37, 10], [63, 10], [70, 30]], 5)), ...body(box(4, 24, 92, 62, 13), 6), fill("light", circle(50, 55, 25)), fill("dark", circle(50, 55, 18)),
      line("light", 5, "M39 55 A11 11 0 0 1 50 44"), fill("light", circle(82, 38, 5)),
    ],
  },
  pin: { name: "Place", group: "travel", color: "#ee5a63", box: [15, 3, 70, 92.5], parts: [...body(pin, 6), fill("light", circle(50, 38, 21)), fill("dark", moved(heart, { scale: 0.29, down: -11 }))] },
  mountains: {
    name: "Mountains", group: "travel", color: "#5877d4", box: [3.1, 9, 93.6, 79],
    parts: [
      fill("light", circle(74, 22, 13)), fill("dark", backPeak), fill("color", frontPeak), line("light", 5, "M25 66 L19 78"),
      fill("light", both(frontPeak, "M20 10 H56 V44 L50 40 L44 50 L37 41 L30 51 L24 43 L10 50 Z")),
    ],
  },
  sailboat: {
    name: "Sailing boat", group: "travel", color: "#ee5a63", box: [7.8, 3.5, 84.4, 88.5],
    parts: [
      line("dark", 5, "M48 6 V70"), ...body("M54 10 Q54 5 58 8 C79 24 89 42 90 57 Q90 61 86 61 H58 Q54 61 54 57 Z", 5), fill("light", "M42 24 Q42 19 38 23 C24 34 15 46 11 57 Q10 61 14 61 H38 Q42 61 42 57 Z"), fill("dark", hull),
      line("light", 4.5, "M26 79 H74"),
    ],
  },
  tent: {
    name: "Tent", group: "travel", color: "#f08a3c", box: [5.4, 2, 89.1, 86],
    parts: [line("dark", 6, "M50 20 L41 5 M50 20 L59 5"), ...body(tent, 6), fill("dark", "M50 34 L70 88 H30 Z"), fill("light", "M50 34 L30 88 H22 C34 74 44 56 50 34 Z M50 34 L70 88 H78 C66 74 56 56 50 34 Z")],
  },
  "air-balloon": {
    name: "Hot-air balloon", group: "travel", color: "#ee5a63", box: [9, 4, 82, 108],
    parts: [
      line("dark", 3.5, "M40 80 L43 96 M60 80 L57 96"), ...body(envelope, 6), fill("light", "M50 4 C36 14 30 28 30 42 C30 58 38 72 42 82 H58 C62 72 70 58 70 42 C70 28 64 14 50 4 Z"),
      fill("color", "M50 4 C45 14 43 28 43 42 C43 58 46 72 47 82 H53 C54 72 57 58 57 42 C57 28 55 14 50 4 Z"), fill("dark", box(37, 94, 26, 18, 6)),
    ],
  },
  car: {
    name: "Car", group: "travel", color: "#f6b032", box: [5, 12, 92, 75],
    parts: [
      fill("dark", box(35, 12, 30, 12, 4)), ...body(car, 5), fill("light", `${polygon([[25, 46], [35, 32], [49, 32], [49, 46]], 3)} ${polygon([[54, 32], [65, 32], [76, 46], [54, 46]], 3)}`),
      fill("dark", `${circle(27, 75, 12)} ${circle(75, 75, 12)}`), fill("light", `${circle(27, 75, 5)} ${circle(75, 75, 5)} ${circle(91, 57, 4)}`),
    ],
  },
  sun: {
    name: "Sun", group: "seasons", color: "#f6b032", box: [4.1, 2, 91.8, 95],
    parts: [line("color", 8, around("M50 6 V15", 5)), line("dark", 8, around("M50 7 V14", 5, 36)), ...body(circle(50, 50, 27), 6), line("light", 6, "M32 47 A19 19 0 0 1 46 31")],
  },
  cloud: { name: "Cloud", group: "seasons", color: "#5877d4", box: [7.3, 17.6, 92.9, 64.4], parts: [...body(cloud, 6), line("light", 6, "M35 38 A17 17 0 0 1 50 28")] },
  rainbow: {
    name: "Rainbow", group: "seasons", color: "#de78a8", box: [0.9, 23.2, 118.6, 62.9],
    parts: [
      line("dark", 11.5, "M17 72 A43 43 0 0 1 103 72"), line("color", 11.5, "M28 72 A32 32 0 0 1 92 72"), line("light", 11.5, "M39 72 A21 21 0 0 1 81 72"),
      ...[0, 78].flatMap((right) => body(moved("M12 86 A10 10 0 0 1 10 66 A12 12 0 0 1 31 65 A10.500 10.500 0 0 1 31 86 Z", { right }), 3, "light", "color")),
    ],
  },
  umbrella: {
    name: "Umbrella", group: "seasons", color: "#8c60b3", box: [5, 2.5, 90, 95],
    parts: [line("dark", 7, "M50 6 V82 Q50 94 40 94 Q30 94 30 84"), fill("color", canopy), fill("dark", "M50 8 C78 14 80 40 72.500 53 Q83 43 95 53 A45 45 0 0 0 50 8 Z"), fill("light", "M50 8 C36 18 27.500 36 27.500 53 Q39 43 50 53 Q61 43 72.500 53 C72.500 36 64 18 50 8 Z")],
  },
  snowflake: {
    name: "Snowflake", group: "seasons", color: "#5877d4", box: [7.8, 4.3, 84.4, 91.5],
    parts: [line("dark", 7, around("M50 34 L37 25 M50 34 L63 25", 6)), line("color", 7.5, around("M50 50 V8 M50 21 L39 12 M50 21 L61 12", 6)), fill("light", circle(50, 50, 6.5))],
  },
  snowman: {
    name: "Snowman", group: "seasons", color: "#8cc4ee", box: [12.7, 1, 74.5, 97],
    parts: [
      line("dark", 4.5, "M28 62 L15 50 M72 62 L85 50"), ...body(circle(50, 72, 26), 6, "light", "color"), ...body(circle(50, 38, 19), 4, "light", "color"), line("color", 9, "M35 52 Q50 60 65 52 M61 54 L66 70"),
      fill("dark", box(35, 1, 30, 22, 4)), line("dark", 6, "M28 23 H72"), line("color", 5, "M37 16 H63"), fill("dark", `${circle(43, 35, 2.8)} ${circle(57, 35, 2.8)} ${circle(50, 72, 3)} ${circle(50, 83, 3)}`), fill("color", polygon([[48, 39], [48, 46], [64, 44]], 2)),
    ],
  },
  "fir-tree": {
    name: "Fir tree", group: "holidays", color: "#5aa860", box: [14.6, 0.8, 70.8, 97.3],
    parts: [
      fill("dark", box(42, 82, 16, 16, 4)), ...body(polygon([[50, 38], [88, 87], [12, 87]], 7), 5), ...body(polygon([[50, 22], [81, 64], [19, 64]], 7), 5), ...body(polygon([[50, 6], [73, 41], [27, 41]], 7), 5),
      fill("light", `${moved(star, { scale: 0.22, down: -40 })} ${circle(44, 33, 3.5)} ${circle(36, 55, 3.5)} ${circle(58, 53, 3.5)} ${circle(29, 78, 3.5)} ${circle(50, 74, 3.5)} ${circle(70, 78, 3.5)}`),
    ],
  },
  leaf: {
    name: "Leaf", group: "seasons", color: "#5aa860", box: [4.5, 8.9, 88.5, 86.6],
    parts: [fill("color", leaf), fill("dark", both(leaf, "M17 83 C40 62 60 42 93 9 L120 0 V120 H17 Z")), line("light", 5, "M7 93 C28 66 48 48 72 30 M44 53 L42 33 M31 67 L27 51 M44 53 L65 56 M31 67 L49 73")],
  },
  flower: {
    name: "Flower", group: "seasons", color: "#de78a8", box: [4, 4, 92, 92],
    parts: [fill("dark", around(petal, 6, 30)), fill("color", around(petal, 6)), fill("light", circle(50, 50, 14)), line("dark", 4, "M43 52 A8 8 0 0 0 57 52")],
  },
  tulip: {
    name: "Tulip", group: "seasons", color: "#de78a8", box: [14, 11.4, 72, 86.9],
    parts: [
      line("dark", 6.5, "M50 58 V95"), fill("dark", "M50 95 C48 74 34 64 14 64 C16 84 30 96 50 95 Z M50 95 C52 74 66 64 86 64 C84 84 70 96 50 95 Z"), ...body(tulip, 5), fill("light", "M50 28 C62 38 62 52 50 62 C38 52 38 38 50 28 Z"),
    ],
  },
  butterfly: {
    name: "Butterfly", group: "seasons", color: "#8c60b3", box: [6.1, 12.5, 87.8, 72.5],
    parts: [
      fill("dark", `${lowerWing} ${mirrored(lowerWing)}`), fill("color", `${wing} ${mirrored(wing)}`), fill("light", [ellipse(23, 30, 8, 7), ellipse(32, 71, 5, 5)].flatMap((spot) => [spot, mirrored(spot)]).join(" ")),
      line("dark", 7.5, "M50 40 V76"), line("dark", 3.5, "M50 38 C48 28 44 24 38 21 M50 38 C52 28 56 24 62 21"),
    ],
  },
  "ice-cream": {
    name: "Ice cream", group: "seasons", color: "#de78a8", box: [20.6, 1, 58.6, 98.3],
    parts: [
      fill("dark", polygon([[25, 44], [75, 44], [50, 102]], 6)), fill("color", both(polygon([[25, 44], [75, 44], [50, 102]], 6), strip([20, 92], [80, 32], 3.5))), fill("color", both(polygon([[25, 44], [75, 44], [50, 102]], 6), strip([80, 92], [20, 32], 3.5))), ...body(scoop, 6), line("light", 6, "M33 34 C32 25 37 20 43 18"), fill("dark", circle(57, 8, 7)),
    ],
  },
  pumpkin: {
    name: "Pumpkin", group: "holidays", color: "#f08a3c", box: [4, 6.5, 92, 85.5],
    parts: [
      line("dark", 9, "M50 30 C50 20 52 14 60 11"), fill("dark", `${ellipse(27, 60, 23, 28)} ${ellipse(73, 60, 23, 28)}`), fill("color", `${ellipse(36, 60, 20, 31)} ${ellipse(64, 60, 20, 31)}`), fill("light", ellipse(50, 60, 13, 32)),
      fill("color", ellipse(50, 60, 9.5, 32)),
    ],
  },
  arrow: { name: "Arrow", group: "words", color: "#ee5a63", box: [3, 19, 96.5, 66], parts: solidLine(12, "M9 52 C32 44 58 44 88 50 M66 25 L91 50 L66 75") },
  "curved-arrow": { name: "Curved arrow", group: "words", color: "#5877d4", box: [4, 8, 94.5, 92], parts: solidLine(12, "M10 14 C10 56 40 76 86 70 M65 47 L90 70 L67 90") },
  "loop-arrow": { name: "Arrow with a loop", group: "words", color: "#3e9f91", box: [1.5, 23.5, 119.5, 58], parts: solidLine(9, "M6 58 C28 84 68 74 66 44 C64 24 38 26 42 48 C47 74 84 72 112 30 M90 28 L113 28 L114 52") },
  bubble: { name: "Speech bubble", group: "words", color: "#5877d4", box: [6, 8, 111, 89], room: { area: [13, 13, 94, 56], on: ["color"] }, parts: raised(bubble) },
  thought: { name: "Thought bubble", group: "words", color: "#8cc4ee", box: [12, 9.8, 107.3, 86.3], room: { area: [32, 26, 66, 38], on: ["color"] }, parts: [...body(thought, 5), ...body(circle(33, 80, 8), 3), ...body(circle(17, 91, 5), 2)] },
  banner: {
    name: "Ribbon", group: "words", color: "#ee5a63", box: [5, 10, 140, 50], room: { area: [27, 19, 96, 22], on: ["color"] },
    parts: [
      fill("dark", `${polygon([[4, 22], [40, 22], [40, 60], [4, 60], [15, 41]], 3)} ${polygon([[146, 22], [110, 22], [110, 60], [146, 60], [135, 41]], 3)}`), fill("color", box(22, 10, 106, 40, 6)), line("light", 3, "M30 17 H120 M30 43 H120"),
    ],
  },
  burst: { name: "Burst", group: "words", color: "#f6b032", box: [5.3, 3.5, 122.4, 92], room: { area: [28, 26, 74, 42], on: ["color"] }, parts: raised(polygon(starCorners(65, 47, 14, 45, 34, 1.4), 4)) },
  circled: { name: "Drawn circle", group: "words", color: "#ee5a63", box: [2.7, 4.6, 116.5, 79.5], room: { area: [26, 28, 68, 32], on: [] }, parts: solidLine(6.5, "M80 11 C36 0 6 20 6 42 C6 68 40 80 72 76 C104 72 118 52 112 32 C104 10 64 8 34 20") },
  tag: {
    name: "Label", group: "words", color: "#3e9f91", box: [5.1, 6, 106.9, 62], room: { area: [38, 18, 66, 42], on: ["color"] },
    parts: [...body(tag, 5), fill("light", circle(26, 40, 6.5)), line("dark", 4, "M26 40 C12 38 2 24 10 8")],
  },
  tape: { name: "Tape", group: "words", color: "#de78a8", box: [6, 6, 107.6, 30], room: { area: [14, 9, 92, 24], on: ["color", "light"] }, parts: [fill("color", tape), ...[0, 1, 2, 3, 4, 5].map((i) => fill("light", both(tape, strip([1 + i * 20, 44], [25 + i * 20, -2], 6))))] },
} as const satisfies Record<string, DrawnSticker>;
