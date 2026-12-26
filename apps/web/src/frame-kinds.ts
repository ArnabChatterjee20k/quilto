import type { CanvasSize, Color, TextFont } from "@quilto/engine";

/** One line of the person's own words on a frame. */
export interface FrameWords {
  /** Frames that have the same one share its words, so another frame of the kind keeps them. */
  readonly id: "title" | "address";
  readonly label: string;
  /** Shown in the empty field. It is never on the frame. */
  readonly example: string;
  readonly font: TextFont;
}

export interface FrameKind {
  readonly name: string;
  readonly group: keyof typeof frameGroups;
  /** What it starts with. Lengths are in thousandths of the canvas's shorter side. */
  readonly width: number;
  readonly corners: number;
  readonly shadow: number;
  readonly space: number;
  /** The narrowest that still looks right. */
  readonly leastWidth?: number;
  /** One color, or a light and a dark one with a switch between them. Without any, it is dark or light, whichever is easier to see on the background. */
  readonly color?: Color | { readonly light: Color; readonly dark: Color };
  readonly words?: readonly FrameWords[];
  /** It never has round corners, so there is no slider for them. */
  readonly isSquare?: boolean;
  /** How far the collage is from the frame's outside, for a width. The canvas is there for one that has other proportions in some sizes. */
  sides(width: number, canvas: CanvasSize): { readonly side: number; readonly above: number; readonly below: number };
  /** Its drawing is in the file that comes only when somebody needs it. */
  readonly isLater?: boolean;
}

/** As they are called in the settings, in this order. */
export const frameGroups = { simple: "Simple", windows: "Windows" } as const;

const color = (red: number, green: number, blue: number): Color => [red / 255, green / 255, blue / 255, 1];
const even = (width: number) => ({ side: width, above: width, below: width });
/** Higher on a tall canvas: that is shown smaller on most screens, and its words have to be read there too. */
const barOf = (width: number, { width: across, height: down }: CanvasSize) => width * Math.min(1.18, Math.max(1, (down / across) * 0.7));
const title: FrameWords = { id: "title", label: "Words in the bar", example: "Summer 2026", font: "montserrat" };

/** All frames that can be around the whole collage. */
export const collageFrameKinds = {
  line: { name: "Thin line", group: "simple", width: 4, corners: 0, shadow: 0, space: 26, sides: even },
  border: { name: "White border", group: "simple", width: 34, corners: 0, shadow: 0.4, space: 45, color: color(255, 255, 255), sides: even },
  glass: { name: "Soft glass", group: "simple", width: 46, corners: 56, shadow: 0.25, space: 40, color: color(255, 255, 255), sides: even },
  print: {
    name: "Print", group: "simple", width: 40, corners: 4, shadow: 0.5, space: 45, color: color(252, 250, 245), sides: (width) => ({ side: width, above: width, below: width * 3.4 }),
    words: [{ id: "title", label: "Words on the frame", example: "Summer 2026", font: "caveat" }],
  },
  double: { name: "Double line", group: "simple", width: 22, corners: 0, shadow: 0, space: 24, leastWidth: 6, sides: even },
  wood: { name: "Wood", group: "simple", width: 44, corners: 3, shadow: 0.5, space: 45, leastWidth: 10, color: color(150, 98, 58), sides: even },
  mac: {
    name: "Mac window", group: "windows", width: 96, corners: 30, shadow: 0.6, space: 45, leastWidth: 45, color: { light: color(236, 236, 238), dark: color(50, 51, 55) }, words: [title],
    sides: (width, canvas) => ({ side: 2.5, above: barOf(width, canvas), below: 2.5 }),
  },
  windows: {
    name: "Windows window", group: "windows", width: 92, corners: 12, shadow: 0.6, space: 45, leastWidth: 45, color: { light: color(243, 243, 245), dark: color(36, 37, 41) }, words: [title],
    sides: (width, canvas) => ({ side: 2.5, above: barOf(width, canvas), below: 2.5 }),
  },
  browser: {
    name: "Browser", group: "windows", width: 80, corners: 26, shadow: 0.6, space: 45, leastWidth: 45, color: { light: color(222, 225, 230), dark: color(32, 33, 37) },
    words: [{ ...title, label: "Words on the tab" }, { id: "address", label: "Words in the address field", example: "summer-in-lisbon", font: "montserrat" }],
    sides: (width, canvas) => ({ side: 2.5, above: barOf(width, canvas) * 2.1, below: 2.5 }),
  },
  "old-computer": {
    name: "Old computer", group: "windows", isSquare: true, width: 82, corners: 0, shadow: 0.45, space: 45, leastWidth: 45, color: color(16, 42, 130), words: [title],
    sides: (width, canvas) => ({ side: 13, above: barOf(width, canvas) + 17, below: 13 }),
  },
} as const satisfies Record<string, FrameKind>;
