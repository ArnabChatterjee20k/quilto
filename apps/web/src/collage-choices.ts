import type { Background, CanvasSize, Collage, Color, Layout } from "@quilto/engine";

/** Everything the person decided about the collage: what undo and redo step through. */
export interface CollageChoices {
  /** In collage order. A photo that turns out to be unreadable stays listed here and is left out of the picture. */
  readonly photoIds: readonly string[];
  /** Photos that keep their place: they can't be swapped, and stay put when others are removed. */
  readonly lockedPhotoIds: readonly string[];
  readonly layout: Layout;
  /** A name in `canvasSizes`. */
  readonly size: string;
  /** Lengths are in thousandths of the canvas width, so they look the same at every size. */
  readonly gap: number;
  readonly margin: number;
  readonly corners: number;
  /** A pattern's spacing is in thousandths too. Whole, also when it was made from the photos, so it stays the same when they change. */
  readonly background: Background;
}

export const canvasSizes: Readonly<Record<string, CanvasSize>> = {
  "Square": { width: 2160, height: 2160 },
  "Post 4:5": { width: 1080, height: 1350 },
  "Story 9:16": { width: 1080, height: 1920 },
  "Wide 16:9": { width: 1920, height: 1080 },
  "Photo 3:2": { width: 2400, height: 1600 },
  "Banner 2:1": { width: 3000, height: 1500 },
  "A4 print": { width: 2480, height: 3508 },
  "A3 print": { width: 4961, height: 3508 },
  "Desktop 16:10": { width: 2560, height: 1600 },
};

export const startingChoices: CollageChoices = {
  photoIds: [],
  lockedPhotoIds: [],
  layout: { kind: "justified", rows: "auto" },
  size: "Photo 3:2",
  gap: 14,
  margin: 56,
  corners: 0,
  background: solid("#ffffff"),
};

export const widestGap = 50;
export const roundestCorners = 80;

/** How large the gap and corners can get before more would only shrink the photos to slivers. */
export function mostSpacing({ size, margin }: CollageChoices, photoCount: number): { gap: number; corners: number } {
  const canvas = canvasSizes[size]!;
  const height = (canvas.height / canvas.width) * 1000;
  const averageCell = Math.sqrt(((1000 - margin * 2) * (height - margin * 2)) / Math.max(1, photoCount));
  return {
    gap: Math.max(1, Math.min(widestGap, Math.floor(averageCell / 3))),
    corners: Math.max(1, Math.min(roundestCorners, Math.floor(averageCell))),
  };
}

/** The choices in canvas pixels, for the engine and the renderer. */
export function collageFrom(choices: CollageChoices, photoCount: number): Collage {
  const canvas = canvasSizes[choices.size]!;
  const most = mostSpacing(choices, photoCount);
  const pixels = (thousandths: number) => (thousandths * canvas.width) / 1000;
  const { background } = choices;
  return {
    canvas,
    layout: choices.layout,
    gap: pixels(Math.min(choices.gap, most.gap)),
    margin: pixels(choices.margin),
    cornerRadius: pixels(Math.min(choices.corners, most.corners)),
    background: background.kind === "pattern" ? { ...background, spacing: pixels(background.spacing) } : background,
  };
}

/** From "#rrggbb". */
export function solid(hex: string): Background {
  const channel = (start: number) => parseInt(hex.slice(start, start + 2), 16) / 255;
  return { kind: "solid", color: [channel(1), channel(3), channel(5), 1], grain: 0 };
}

export function hexOf([red, green, blue]: Color): string {
  return `#${[red, green, blue].map((channel) => Math.round(channel * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** The choices with these photos gone. Locked photos keep their place, and the others close the holes around them. */
export function withoutPhotos(choices: CollageChoices, goneIds: ReadonlySet<string>): CollageChoices {
  const { photoIds } = choices;
  const lockedPhotoIds = choices.lockedPhotoIds.filter((id) => !goneIds.has(id));
  const locked = new Set(lockedPhotoIds);
  const others = photoIds.filter((id) => !goneIds.has(id) && !locked.has(id));
  const left: string[] = [];
  // From the end, so a locked photo whose place no longer exists moves to the last free one.
  const count = others.length + locked.size;
  let place = count;
  photoIds.toReversed().forEach((id, fromEnd) => {
    if (!locked.has(id)) return;
    place = Math.min(place - 1, photoIds.length - 1 - fromEnd);
    left[place] = id;
  });
  for (let i = 0; i < count; i++) left[i] ??= others.shift()!;
  return { ...choices, photoIds: left, lockedPhotoIds };
}

export function photosSwapped({ photoIds, lockedPhotoIds }: CollageChoices, first: string, second: string): readonly string[] {
  if (lockedPhotoIds.includes(first) || lockedPhotoIds.includes(second)) return photoIds;
  return photoIds.map((id) => (id === first ? second : id === second ? first : id));
}
