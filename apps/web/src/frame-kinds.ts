import type { CanvasSize, Color, TextFont } from "@quilto/engine";

/** One line of the person's own words on a frame. */
export interface FrameWords {
  /** Frames that have the same one share its words, so another frame of the kind keeps them. */
  readonly id: "title" | "address" | "second" | "third" | "month";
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
  /** What its title says when somebody chooses it and has written none. Nobody would recognize it without. */
  readonly startsWith?: string;
  /** All corners of the photos are like the upper ones, also when the frame is far wider below. */
  readonly isRoundInside?: boolean;
  /** Fonts of what stands on every one of them, which has only plain Latin letters and digits. */
  readonly printed?: readonly TextFont[];
  /** It never has round corners, so there is no slider for them. */
  readonly isSquare?: boolean;
  /** How far the collage is from the frame's outside, for a width. Where words would leave an empty place, the photos have it until there are some. The canvas is there for one that has other proportions in some sizes. */
  sides(width: number, canvas: CanvasSize, words: Readonly<Partial<Record<FrameWords["id"], string>>>): { readonly side: number; readonly above: number; readonly below: number };
  /** Its drawing is in the file that comes only when somebody needs it. */
  readonly isLater?: boolean;
}

/** As they are called in the settings, in this order. */
export const frameGroups = { simple: "Simple", windows: "Windows", screens: "Screens", paper: "Paper", things: "Things" } as const;

const color = (red: number, green: number, blue: number): Color => [red / 255, green / 255, blue / 255, 1];
const even = (width: number) => ({ side: width, above: width, below: width });
/** The same for those with more words. A tall canvas has room above and below its photos. */
const tallOf = (width: number, { width: across, height: down }: CanvasSize) => width * Math.min(1.5, Math.max(1, (down / across) * 0.85));
const isWide = ({ width, height }: CanvasSize) => width > height * 1.1;
const line = (id: FrameWords["id"], label: string, example: string, font: TextFont): FrameWords => ({ id, label, example, font });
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
  music: {
    name: "Music player", group: "screens", width: 60, corners: 52, shadow: 0.6, space: 45, leastWidth: 36, color: { light: color(247, 247, 249), dark: color(27, 28, 33) }, isLater: true, isRoundInside: true, printed: ["montserrat"],
    words: [line("title", "Song", "Summer 2026", "montserrat"), line("second", "Artist", "The four of us", "montserrat")],
    sides: (width, canvas) => ({ side: width * 0.45, above: width * 0.45, below: tallOf(width, canvas) * (isWide(canvas) ? 2.1 : 3.5) }),
  },
  viewfinder: {
    name: "Viewfinder", group: "screens", width: 52, corners: 18, shadow: 0.5, space: 40, leastWidth: 34, color: color(17, 18, 20), isLater: true, printed: ["montserrat"],
    words: [line("title", "Words below", "Day 3", "montserrat")], sides: (width, canvas) => ({ side: width * 0.3, above: tallOf(width, canvas), below: tallOf(width, canvas) }),
  },
  video: {
    name: "Video player", group: "screens", width: 54, corners: 22, shadow: 0.6, space: 45, leastWidth: 36, color: color(21, 22, 26), isLater: true, printed: ["montserrat"],
    words: [line("title", "Title", "Our week by the sea", "montserrat")], sides: (width, canvas) => ({ side: 3, above: tallOf(width, canvas), below: tallOf(width, canvas) * 1.75 }),
  },
  post: {
    name: "Post", group: "screens", width: 62, corners: 26, shadow: 0.5, space: 45, leastWidth: 36, color: { light: color(255, 255, 255), dark: color(24, 25, 29) }, isLater: true,
    words: [line("title", "Name", "Mia and Tom", "montserrat"), line("second", "Below the name", "Lisbon", "montserrat"), line("third", "Below the photos", "The best week of the year", "montserrat")],
    sides: (width, canvas) => ({ side: 2.5, above: tallOf(width, canvas) * 1.6, below: tallOf(width, canvas) * (isWide(canvas) ? 1.35 : 2.2) }),
  },
  code: {
    name: "Code editor", group: "screens", width: 46, corners: 20, shadow: 0.6, space: 45, leastWidth: 32, color: { light: color(246, 247, 250), dark: color(31, 34, 46) }, isLater: true, printed: ["courier-prime"],
    words: [line("title", "Words on the tab", "summer.js", "courier-prime")], sides: (width, canvas) => ({ side: width * 1.5, above: tallOf(width, canvas) * 1.45, below: width * 0.6 }),
  },
  game: {
    name: "Old game", group: "screens", isSquare: true, width: 66, corners: 0, shadow: 0.4, space: 45, leastWidth: 40, color: color(44, 33, 88), isLater: true, printed: ["courier-prime"],
    words: [line("title", "Player", "Team Lisbon", "courier-prime")], sides: (width, canvas) => ({ side: width * 0.45, above: tallOf(width, canvas) * 1.4, below: width * 0.45 }),
  },
  magazine: {
    name: "Magazine cover", group: "paper", width: 72, corners: 2, shadow: 0.6, space: 45, leastWidth: 46, color: color(250, 247, 241), isLater: true, startsWith: "MEMORIES",
    words: [line("title", "Name of the magazine", "Summer", "fraunces"), line("second", "First line", "Seven days in Lisbon", "oswald"), line("third", "Second line", "With all photos of the trip", "montserrat")],
    sides: (width, canvas) => ({ side: width * 0.36, above: tallOf(width, canvas) * (isWide(canvas) ? 1.95 : 2.5), below: tallOf(width, canvas) * 1.45 }),
  },
  newspaper: {
    name: "Newspaper", group: "paper", isSquare: true, width: 68, corners: 0, shadow: 0.45, space: 45, leastWidth: 46, color: color(240, 236, 226), isLater: true, startsWith: "Good News",
    words: [line("title", "Name of the newspaper", "The Family Post", "fraunces"), line("second", "Date", "12 July 2026", "fraunces"), line("third", "Headline", "Everybody was there", "fraunces")],
    sides: (width, canvas) => ({ side: width * 0.42, above: tallOf(width, canvas) * (isWide(canvas) ? 1.95 : 2.05), below: tallOf(width, canvas) * (isWide(canvas) ? 1.4 : 2.3) }),
  },
  ticket: {
    name: "Ticket", group: "paper", width: 78, corners: 20, shadow: 0.5, space: 45, leastWidth: 50, color: color(247, 215, 140), isLater: true,
    words: [line("title", "Event", "Our summer", "oswald"), line("second", "Row and seat", "Row 7, seat 12", "montserrat")],
    sides: (width, canvas) => ({ side: width * 0.42, above: width * 0.42, below: tallOf(width, canvas) * 2 }),
  },
  calendar: {
    name: "Calendar page", group: "paper", width: 66, corners: 8, shadow: 0.5, space: 50, leastWidth: 48, color: color(253, 252, 249), isLater: true, printed: ["montserrat", "fraunces"],
    words: [line("month", "Month", "2026-07", "fraunces"), line("title", "Words beside the month", "In Lisbon", "caveat")],
    sides: (width, canvas) => ({ side: width * 0.38, above: tallOf(width, canvas) * 0.95, below: tallOf(width, canvas) * (isWide(canvas) ? 2.2 : 3.6) }),
  },
  stamp: {
    name: "Postage stamp", group: "paper", isSquare: true, width: 52, corners: 0, shadow: 0.5, space: 45, leastWidth: 36, color: color(251, 248, 240), isLater: true,
    words: [line("title", "Place", "Lisbon", "fraunces"), line("second", "Value", "50", "fraunces")],
    sides: (width, canvas) => ({ side: width, above: width, below: tallOf(width, canvas) * 1.9 }),
  },
  card: {
    name: "Trading card", group: "paper", width: 62, corners: 36, shadow: 0.6, space: 45, leastWidth: 44, color: color(233, 182, 62), isLater: true, startsWith: "Favorites",
    words: [line("title", "Name", "Mia", "oswald"), line("second", "What is special", "Finds every ice cream shop", "montserrat")],
    sides: (width, canvas, { second }) => ({ side: width * 0.56, above: tallOf(width, canvas) * 1.5, below: second ? tallOf(width, canvas) * 1.75 : width * 0.56 }),
  },
  notebook: {
    name: "Spiral notebook", group: "paper", width: 66, corners: 18, shadow: 0.5, space: 52, leastWidth: 40, color: color(253, 252, 247), isLater: true, startsWith: "Notes",
    words: [line("title", "Words on the page", "What a day", "caveat"), line("second", "Second line", "with everybody by the sea", "caveat")],
    sides: (width, canvas) => ({ side: width * 0.42, above: tallOf(width, canvas) * 1.1, below: tallOf(width, canvas) * 2.1 }),
  },
  cassette: {
    name: "Cassette", group: "things", width: 58, corners: 30, shadow: 0.6, space: 45, leastWidth: 48, color: color(52, 55, 64), isLater: true, printed: ["oswald"],
    words: [line("title", "Words on the label", "Songs for the road", "caveat")],
    sides: (width, canvas) => ({ side: width * 0.62, above: tallOf(width, canvas) * 1.35, below: tallOf(width, canvas) * 2.6 }),
  },
  slide: {
    name: "Slide", group: "things", width: 68, corners: 22, shadow: 0.55, space: 45, leastWidth: 50, color: color(243, 239, 229), isLater: true, printed: ["montserrat"],
    words: [line("title", "Words above", "Lisbon 1978", "caveat")],
    sides: (width, canvas) => ({ side: width, above: tallOf(width, canvas) * 1.35, below: tallOf(width, canvas) * 1.2 }),
  },
} as const satisfies Record<string, FrameKind>;
