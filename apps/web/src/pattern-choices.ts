import { colorCountOf, isLaterPattern, patternLimits } from "@quilto/engine";
import type { Background, CanvasSize, ChosenPattern, Color, PatternOnTop, Thumbnail, TopPattern } from "@quilto/engine";
import { colorOf, colorsOf, contrast, hexOf, WHITE } from "./background-choices.ts";

export const patternSizes = { min: 0.4, max: 3 } as const;

/** `spacing` is in thousandths of the canvas width, like the other lengths a person chooses. `strength` is seen at once, and still leaves the background its color. */
const looks: Readonly<Record<TopPattern, { readonly name: string; readonly spacing: number; readonly strength: number }>> = {
  graffiti: { name: "Graffiti", spacing: 340, strength: 1 },
  stars: { name: "Stars", spacing: 180, strength: 1 },
  doodles: { name: "Doodles", spacing: 160, strength: 0.95 },
  splashes: { name: "Paint splashes", spacing: 340, strength: 1 },
  strokes: { name: "Brush strokes", spacing: 420, strength: 0.85 },
  sparkles: { name: "Sparkles", spacing: 190, strength: 1 },
  leaves: { name: "Leaves", spacing: 250, strength: 0.75 },
  hearts: { name: "Hearts", spacing: 180, strength: 0.8 },
  halftone: { name: "Halftone", spacing: 600, strength: 0.6 },
  confetti: { name: "Confetti", spacing: 500, strength: 1 },
  dots: { name: "Dots", spacing: 500, strength: 0.7 },
  lines: { name: "Lines", spacing: 500, strength: 0.4 },
  grid: { name: "Grid", spacing: 500, strength: 0.45 },
  waves: { name: "Waves", spacing: 500, strength: 0.6 },
  zigzag: { name: "Zigzag", spacing: 500, strength: 0.55 },
  checks: { name: "Checks", spacing: 500, strength: 0.4 },
  leopard: { name: "Leopard", spacing: 260, strength: 0.9 },
  zebra: { name: "Zebra", spacing: 330, strength: 0.85 },
  cow: { name: "Cow spots", spacing: 330, strength: 0.85 },
  paisley: { name: "Paisley", spacing: 330, strength: 0.8 },
  block: { name: "Block print", spacing: 260, strength: 0.95 },
  rangoli: { name: "Rangoli", spacing: 300, strength: 1 },
  alpona: { name: "Alpona", spacing: 300, strength: 0.9 },
  scallops: { name: "Scallops", spacing: 400, strength: 0.6 },
  terrazzo: { name: "Terrazzo", spacing: 260, strength: 1 },
  daisies: { name: "Daisies", spacing: 210, strength: 1 },
  clouds: { name: "Clouds", spacing: 260, strength: 0.8 },
  snowflakes: { name: "Snowflakes", spacing: 190, strength: 0.95 },
  tropical: { name: "Tropical leaves", spacing: 300, strength: 0.95 },
  map: { name: "Map lines", spacing: 420, strength: 0.7 },
  smileys: { name: "Smileys", spacing: 180, strength: 1 },
  squiggles: { name: "Squiggles", spacing: 240, strength: 1 },
  paws: { name: "Paw prints", spacing: 180, strength: 0.75 },
  fruit: { name: "Fruit", spacing: 200, strength: 1 },
};

export const patternName = (pattern: TopPattern) => looks[pattern].name;

/** The pattern as it starts, or in place of another one: its strength is its own, and the rest stays. */
export function startingPattern(pattern: TopPattern, before: ChosenPattern | null): ChosenPattern {
  const count = colorCountOf(pattern);
  return {
    pattern, colors: !before || before.colors === "auto" ? "auto" : Array.from({ length: count }, (_, i) => before.colors[i % before.colors.length]!),
    strength: looks[pattern].strength, size: before?.size ?? 1, angle: before?.angle ?? 0,
  };
}

let sampleOf: (background: Background) => Thumbnail | undefined = () => undefined;

/** For Auto on a picture. */
export function findSamplesWith(find: typeof sampleOf): void {
  sampleOf = find;
}

/** The pattern in canvas pixels and with its colors, for the engine and the renderer. */
export function patternFrom(chosen: ChosenPattern, background: Background, canvas: CanvasSize): PatternOnTop {
  const { pattern, strength, size, angle } = chosen;
  const spacing = (looks[pattern].spacing * size * canvas.width) / 1000;
  return {
    pattern, strength, angle, colors: patternColors(chosen, background).map(colorOf),
    spacing: Math.min(patternLimits.maxSpacing, Math.max(patternLimits.minSpacing, spacing)),
  };
}

/** For patterns with several colors, in the order in which they are tried. */
const paletteOnDark: Readonly<Partial<Record<TopPattern, readonly string[]>>> & { readonly usual: readonly string[] } = {
  usual: ["#ffffff", "#ff3d8b", "#28e0d0", "#ffcf33", "#8d7bff"],
  strokes: ["#f6efe4", "#e9a08e", "#6fb3a5", "#f2c879", "#a9b7e8"],
  leopard: ["#f3dcae", "#b9803f", "#8a5a2b"],
  block: ["#fff0e2", "#a5dcbc", "#ffcf5c", "#ffb8a0"],
  rangoli: ["#ff6fa3", "#ffc93d", "#ffffff", "#8a1f5c"],
  terrazzo: ["#fbeee0", "#f08a6c", "#7fc4b4", "#f4c866"],
  daisies: ["#ffffff", "#ffc53a", "#9fd08a"],
  tropical: ["#4fae7c", "#2f8a68", "#9fd08a", "#d9f0b4"],
  smileys: ["#ffd43b", "#ff9ec4", "#26222b", "#ffffff"],
  fruit: ["#ff4d5e", "#ffd84a", "#7fd98b", "#8e1230"],
};
const paletteOnLight: typeof paletteOnDark = {
  usual: ["#1c1c22", "#e5326e", "#1597a5", "#f08a24", "#5b4bd0"],
  splashes: ["#ff5a3c", "#2a6fdb", "#ffb81f", "#1c9c7c", "#7a3fc4"],
  confetti: ["#ff5d8f", "#ffb81f", "#2a9bd8", "#2fae7a", "#7a5fd6"],
  strokes: ["#4d7c72", "#e9a08e", "#ffffff", "#e8b04a", "#5f78a8"],
  leopard: ["#2a1c14", "#c98d4b", "#7a4a20"],
  block: ["#c8432f", "#2f6f63", "#e39a2d", "#7a2440"],
  rangoli: ["#d81e6b", "#f08a1f", "#6a2fa0"],
  terrazzo: ["#d9694a", "#2f6f73", "#e8b04a", "#5b4a6b"],
  daisies: ["#e8708f", "#f0a52e", "#5f9a6a", "#ffffff"],
  tropical: ["#2f7d5b", "#8bb560", "#1d5a4c", "#0f3a30"],
  smileys: ["#ffcf2e", "#ff8fb8", "#26222b", "#ffffff"],
  fruit: ["#e0343f", "#f2b51d", "#3d8f4f", "#7a1f3a"],
};
/** In place of a darker background's color, on light ones where they are seen well. */
const naturalOnLight: Readonly<Partial<Record<TopPattern, string>>> = { zebra: "#211e22", cow: "#211e22", clouds: "#6fa5d0", snowflakes: "#4f8fc4", paws: "#8a5a3c" };
/** They glow on a dark background. */
const GLOWING: ReadonlySet<TopPattern> = new Set(["stars", "sparkles"]);
const GOLD = "#ffe9a8";

/** The colors that are drawn, as "#rrggbb". */
export function patternColors({ pattern, colors }: Pick<ChosenPattern, "pattern" | "colors">, background: Background): readonly string[] {
  if (colors !== "auto") return colors;
  const behind = seenBehind(background);
  const middle = mean(behind);
  // White looks lighter on strong colors than dark does, so it is used wherever it is seen well on most of the background.
  const seenInWhite = seenShare(WHITE, behind);
  const isDark = seenInWhite >= 0.8 || seenInWhite >= seenShare(deep(middle), behind);
  if (colorCountOf(pattern) === 1) {
    if (isDark && GLOWING.has(pattern) && contrast(WHITE, middle) > 9) return [GOLD];
    const natural = isDark ? undefined : naturalOnLight[pattern];
    if (natural && seenShare(colorOf(natural), behind) >= 0.8) return [natural];
    return [hexOf(isDark ? mixed(middle, WHITE, 0.92) : deep(middle))];
  }
  const palettes = isDark ? paletteOnDark : paletteOnLight;
  const palette = palettes[pattern] ?? palettes.usual;
  const seen = palette.filter((hex) => behind.filter((color) => distance(colorOf(hex), color) < 0.3).length <= behind.length / 3);
  if (isLaterPattern(pattern)) {
    // Each color has its part, as red for cherries, so only one that isn't seen gives way.
    const others = palette.slice(3).filter((hex) => seen.includes(hex));
    return palette.slice(0, 3).map((hex) => (seen.includes(hex) ? hex : others.shift() ?? hex));
  }
  return [...seen, ...palette.filter((hex) => !seen.includes(hex))].slice(0, 3);
}

/** On how much of the background the color is seen well. */
const seenShare = (color: Color, behind: readonly Color[]) => behind.filter((other) => contrast(color, other) >= 2).length / behind.length;

/** How many areas along each side of a picture are looked at. */
const AREAS = 6;

/** The colors of the background. Of a picture, only those near its edges, because photos lie on the rest. */
function seenBehind(background: Background): readonly Color[] {
  const sample = sampleOf(background);
  if (!sample || !("blur" in background)) return colorsOf(background);
  const { width, height, pixels } = sample;
  const areas = Array.from({ length: AREAS * AREAS }, () => [0, 0, 0, 0] as [number, number, number, number]);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [column, row, i] = [Math.floor((x / width) * AREAS), Math.floor((y / height) * AREAS), (y * width + x) * 4];
    const [area, alpha] = [areas[row * AREAS + column]!, pixels[i + 3]! / 255];
    for (const channel of [0, 1, 2] as const) area[channel] += (pixels[i + channel]! / 255) * alpha + background.color[channel] * (1 - alpha);
    area[3]++;
  }
  const atEdge = areas.filter(([, , , count], i) => count > 0 && (i % AREAS === 0 || i % AREAS === AREAS - 1 || i < AREAS || i >= AREAS * (AREAS - 1)))
    .map(([red, green, blue, count]): Color => [red / count, green / count, blue / count, 1]);
  return background.kind === "image" && background.fit === "contain" ? [...atEdge, ...atEdge.map(() => background.color)] : atEdge;
}

const mean = (colors: readonly Color[]): Color => [0, 1, 2, 3].map((i) => colors.reduce((sum, color) => sum + color[i]!, 0) / colors.length) as unknown as Color;
/** Much darker, and still the same color. */
function deep(color: Color): Color {
  const gray = (color[0] + color[1] + color[2]) / 3;
  return color.map((channel) => Math.min(1, Math.max(0, (gray + (channel - gray) * 2.2) * 0.36))) as unknown as Color;
}
const mixed = (one: Color, other: Color, share: number): Color => [0, 1, 2, 3].map((i) => one[i]! * (1 - share) + other[i]! * share) as unknown as Color;
const distance = (one: Color, other: Color) => Math.hypot(...[0, 1, 2].map((i) => one[i]! - other[i]!));
