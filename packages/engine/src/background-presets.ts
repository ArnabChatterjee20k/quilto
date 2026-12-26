import type { Background, Color, ColorStop, GlowBackground, GlowForm } from "./background.ts";

export type BackgroundGroup = "Neutral" | "Soft" | "Warm" | "Cool" | "Dark" | "Vivid";

export interface BackgroundPreset {
  /** Saved in collages, so it never changes or gets reused. */
  readonly id: string;
  readonly name: string;
  readonly group: BackgroundGroup;
  readonly background: Background;
}

/** Quiet ones first: most photos look better on them. */
export const gradientPresets: readonly BackgroundPreset[] = [
  linear("linen", "Linen", "Neutral", 160, "#f8f3e9", "#e4d9c6"),
  linear("paper", "Paper", "Neutral", 180, "#fdfdfb", "#ecebe7"),
  linear("fog", "Fog", "Neutral", 180, "#f0f3f6", "#cfd8e0"),
  linear("oat", "Oat", "Neutral", 145, "#eadcc6", "#c9b291"),
  linear("sage", "Sage", "Neutral", 155, "#e6ebdf", "#b9c6ae"),
  linear("rosy-clay", "Rosy clay", "Neutral", 150, "#f1dad4", "#cd9f96"),
  linear("stone", "Stone", "Neutral", 170, "#d6d3cd", "#a09b93"),
  radial("slate", "Slate", "Neutral", 0.5, 0.25, "#84909c", "#444e5a"),
  linear("charcoal", "Charcoal", "Neutral", 170, "#474543", "#201f1e"),

  linear("blush", "Blush", "Soft", 150, "#fdebe8", "#f3bfc4"),
  linear("cantaloupe", "Cantaloupe", "Soft", 160, "#ffdaa6", "#ffc083"),
  radial("butter", "Butter", "Soft", 0.1, 0, "#fffbe6", "#f8dc86"),
  linear("pistachio", "Pistachio", "Soft", 150, "#f1f7da", "#c2dc98"),
  linear("mint", "Mint", "Soft", 160, "#ecf8dc", "#9edbd0"),
  linear("morning-sky", "Morning sky", "Soft", 180, "#a5cdf2", "#e4ecf1", "#fcefdf"),
  linear("shore", "Shore", "Soft", 180, "#86c5dd", "#d9eeea", "#f5dfb4"),
  linear("lilac", "Lilac", "Soft", 145, "#e2e8fc", "#d2b5ec"),
  linear("sorbet", "Sorbet", "Soft", 120, "#ffd8b8", "#f5b9dc"),

  linear("rose-gold", "Rose gold", "Soft", 135, "#f7ded2", "#e6b3a3", "#f8e6dc"),
  linear("bubblegum", "Bubblegum", "Soft", 130, "#ffd1e3", "#c9d6ff"),

  linear("golden-hour", "Golden hour", "Warm", 180, "#ffe7a8", "#fbb07a", "#d9798a"),
  linear("honey", "Honey", "Warm", 150, "#f9d777", "#e0912f"),
  linear("apricot", "Apricot", "Warm", 140, "#ffcf98", "#f58c66"),
  linear("coral", "Coral", "Warm", 155, "#ffb58c", "#e4507a"),
  linear("terracotta", "Terracotta", "Warm", 160, "#dd9470", "#a14a30"),
  linear("cinnamon", "Cinnamon", "Warm", 150, "#c08c60", "#6b3f26"),
  linear("rosewood", "Rosewood", "Warm", 150, "#d08a7c", "#5c2342"),

  linear("lavender-field", "Lavender field", "Cool", 180, "#dfe3fb", "#a99be0", "#6b5aa8"),
  linear("glacier", "Glacier", "Cool", 170, "#d2f0f3", "#6db2d4"),
  linear("lagoon", "Lagoon", "Cool", 150, "#86e3cf", "#1d8bb0"),
  linear("harbor", "Harbor", "Cool", 165, "#6f9fb2", "#224a60"),
  linear("denim", "Denim", "Cool", 155, "#93b8de", "#3a4a8c"),
  linear("iris", "Iris", "Cool", 145, "#b3adf4", "#5c4dc2"),
  linear("moss", "Moss", "Cool", 155, "#b4c078", "#556730"),
  linear("pine", "Pine", "Cool", 160, "#86b382", "#14484a"),

  linear("midnight", "Midnight", "Dark", 170, "#2c3a70", "#0b0f26"),
  linear("deep-sea", "Deep sea", "Dark", 170, "#10566a", "#041a26"),
  linear("night-forest", "Night forest", "Dark", 160, "#23493b", "#08170f"),
  linear("plum", "Plum", "Dark", 150, "#6c2b5a", "#150b28"),
  linear("espresso", "Espresso", "Dark", 160, "#543b2f", "#1a100b"),
  linear("northern-sky", "Northern sky", "Dark", 175, "#0b1230", "#1d3f66", "#2f8f86"),
  radial("ember", "Ember", "Dark", 0.5, 1, "#a63a22", "#220a10"),

  linear("tangerine", "Tangerine", "Vivid", 135, "#ffa53a", "#ff3f74"),
  linear("limeade", "Limeade", "Vivid", 140, "#e6ee4a", "#20b574"),
  linear("electric", "Electric", "Vivid", 135, "#2f8bff", "#7a2be6"),
  linear("mango", "Mango", "Vivid", 140, "#fff04f", "#ff9a3c", "#ff5f6d"),
  linear("sundown", "Sundown", "Vivid", 180, "#4a36a8", "#a5469c", "#ea667a", "#ffb765"),
];

export const meshPresets: readonly BackgroundPreset[] = [
  mesh("cashmere", "Cashmere", "Neutral", [[0, 0, "#f7f0e4"], [1, 0.1, "#e9d9c6"], [0.9, 1, "#d8c4b0"], [0.1, 0.9, "#eee6db"]]),
  mesh("overcast", "Overcast", "Neutral", [[0.2, -0.1, "#eef1f3"], [1.1, 0.3, "#b9c5d0"], [0.6, 1.1, "#e2e2e0"], [-0.1, 0.8, "#a5b3c0"]]),
  mesh("petals", "Petals", "Soft", [[0, 0.2, "#ffe0d6"], [0.8, -0.1, "#f7bdd0"], [1.1, 0.8, "#dcc3f5"], [0.3, 1.1, "#fff3de"]]),
  mesh("sea-glass", "Sea glass", "Soft", [[-0.1, 0.1, "#d4f3de"], [0.7, -0.1, "#a5dedb"], [1.1, 0.9, "#bcd6f5"], [0.2, 1.1, "#f4f9df"]]),
  mesh("first-light", "First light", "Soft", [[0.2, -0.1, "#bcd5f6"], [1.1, 0.2, "#dccdf6"], [0.8, 1.1, "#ffc9b4"], [-0.1, 0.9, "#ffeabf"]]),
  mesh("macaron", "Macaron", "Soft", [[0, 0, "#ffd9e6"], [1, -0.1, "#fff1c9"], [1.1, 1, "#cdeedd"], [-0.1, 0.9, "#d9d2fb"]]),
  mesh("orchard", "Orchard", "Warm", [[0.1, -0.1, "#ffdc8f"], [1.1, 0.2, "#f99c5e"], [0.8, 1.1, "#d24f54"], [-0.1, 0.8, "#f6b068"]]),
  mesh("desert", "Desert", "Warm", [[0.3, -0.1, "#f0d0a8"], [1.1, 0.3, "#d08a68"], [0.7, 1.1, "#87413f"], [-0.1, 0.7, "#cd7657"]]),
  mesh("reef", "Reef", "Cool", [[-0.1, 0.1, "#a6ecd8"], [0.8, -0.1, "#45b5d6"], [1.1, 0.9, "#3a69b0"], [0.2, 1.1, "#5bb5a4"]]),
  mesh("wisteria", "Wisteria", "Cool", [[0.1, -0.1, "#cfc4f7"], [1.1, 0.2, "#86a2ee"], [0.8, 1.1, "#5254bd"], [-0.1, 0.8, "#a878d6"]]),
  mesh("aurora", "Aurora", "Dark", [[-0.1, 0, "#081428"], [0.75, -0.1, "#158070"], [1.1, 0.9, "#080e20"], [0.2, 1.1, "#4c3585"], [0.45, 0.5, "#0f3a52"]]),
  mesh("velvet", "Velvet", "Dark", [[0.2, -0.1, "#7a2355"], [1.1, 0.2, "#2f1350"], [0.8, 1.1, "#0d0716"], [-0.1, 0.9, "#451428"]]),
  mesh("night-out", "Night out", "Dark", [[-0.1, 0, "#5a1056"], [1.1, 0.1, "#0b0814"], [0.5, 0.5, "#0b0814"], [1.05, 1.05, "#123f6b"], [0, 1.1, "#0b0814"]]),
  mesh("emerald", "Emerald", "Dark", [[0.15, -0.1, "#14755b"], [1.1, 0.2, "#083028"], [0.75, 1.1, "#0e4d3e"], [-0.1, 0.85, "#041a16"]]),
  mesh("tropics", "Tropics", "Vivid", [[0, -0.1, "#35c4a8"], [1.1, 0.1, "#ffd84a"], [0.9, 1.1, "#ff5a8a"], [-0.1, 0.9, "#2f7de8"]]),
  mesh("carnival", "Carnival", "Vivid", [[0, -0.1, "#ffbb2e"], [1.1, 0.1, "#ff4488"], [0.9, 1.1, "#6a35ea"], [-0.1, 0.9, "#ff6446"]]),
  mesh("champagne", "Champagne", "Neutral", [[0.1, -0.1, "#fffaf0"], [1.1, 0, "#f0dcb4"], [0.55, 0.45, "#fcf3e0"], [1.05, 1.1, "#ecd3a2"], [-0.1, 0.9, "#f3e2c0"], [0.4, 1.1, "#f8ecd2"]]),
  mesh("color-powder", "Color powder", "Vivid", [[-0.1, 0, "#ff3d8b"], [0.5, -0.1, "#ff8a3c"], [1.1, 0, "#ffd21f"], [1.1, 1.05, "#17c3a2"], [0.5, 1.1, "#2f8df0"], [-0.1, 1.05, "#8a3ff0"], [0.5, 0.5, "#ffd9ea"]]),
];

/** One of each form. */
export const glowPresets: readonly { readonly name: string; readonly background: GlowBackground }[] = [
  glow("Tide", "tide", "#050b18", "#1c4dff", "#16e6cf"),
  glow("Halo", "halo", "#08070f", "#ff3da5", "#5566ff"),
  glow("Flare", "flare", "#0f0413", "#ff1a72", "#ff8a1f"),
  glow("Ribbon", "ribbon", "#04100d", "#00c281", "#d2f51e"),
  glow("Eclipse", "eclipse", "#0b0508", "#ffc23d", "#ff1c3a"),
  glow("Lava", "lava", "#0d0509", "#e3143c", "#ffab5e"),
  glow("Beam", "beam", "#0a0614", "#6a26ff", "#ff35b8"),
  glow("Horizon", "horizon", "#06050f", "#ff7657", "#a01fff"),
  glow("Fold", "fold", "#050a1c", "#1a3dff", "#86efff"),
  glow("Stage light", "stage-light", "#060a16", "#59c8ff", "#3a3cf0"),
  glow("Arch", "arch", "#ffffff", "#8d5bff", "#ff6fc0"),
  glow("Two corners", "two-corners", "#ffffff", "#ff7a4d", "#ff5fa8"),
];

/** The first row to show, before the groups. */
export const suggestedPresetIds: readonly string[] = ["linen", "fog", "first-light", "charcoal", "apricot", "reef"];

function linear(id: string, name: string, group: BackgroundGroup, angle: number, ...colors: string[]): BackgroundPreset {
  return { id, name, group, background: { kind: "linear-gradient", angle, stops: evenStops(colors), grain: 0 } };
}

function radial(id: string, name: string, group: BackgroundGroup, x: number, y: number, ...colors: string[]): BackgroundPreset {
  return { id, name, group, background: { kind: "radial-gradient", x, y, radius: 1, stops: evenStops(colors), grain: 0 } };
}

function mesh(id: string, name: string, group: BackgroundGroup, points: [x: number, y: number, hex: string][]): BackgroundPreset {
  return { id, name, group, background: { kind: "mesh", points: points.map(([x, y, hex]) => ({ x, y, color: colorFromHex(hex) })), grain: 0 } };
}

function glow(name: string, form: GlowForm, color: string, first: string, second: string): { name: string; background: GlowBackground } {
  return { name, background: { kind: "glow", form, angle: 0, color: colorFromHex(color), first: colorFromHex(first), second: colorFromHex(second), grain: 0 } };
}

function evenStops(colors: string[]): ColorStop[] {
  return colors.map((hex, i) => ({ position: i / (colors.length - 1), color: colorFromHex(hex) }));
}

function colorFromHex(hex: string): Color {
  const channel = (start: number) => parseInt(hex.slice(start, start + 2), 16) / 255;
  return [channel(1), channel(3), channel(5), 1];
}
