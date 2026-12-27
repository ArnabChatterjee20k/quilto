import type { Background } from "./background.ts";
import { gradientPresets, meshPresets } from "./background-presets.ts";
import { blurredPhoto, collagePresets, lookOf, planks, presetPatterns } from "./collage-presets.ts";
import type { Backdrop, CollageLook, CollagePreset, PhotosToSuit } from "./collage-presets.ts";
import type { Layout } from "./collage.ts";
import { isSame } from "./edit-history.ts";
import type { PhotoFrame, PhotoStyle } from "./photo-style.ts";
import { photoGradient, photoMesh } from "./photo-colors.ts";

/** What Shuffle must leave as it is. */
export interface KeptParts {
  /** The layout with its gap and margin. */
  readonly layout: boolean;
  readonly background: boolean;
  /** Photos that the person chose stay large: only layouts with large photos, and none smaller than usual. With `layout` that is so anyway. */
  readonly large?: boolean;
}

/** Numbers from 0 up to 1, like Math.random. */
export type Random = () => number;

/** The photos in another order. Locked ones keep their place. */
export function shuffledPhotos(photoIds: readonly string[], lockedPhotoIds: readonly string[], random: Random): readonly string[] {
  const locked = new Set(lockedPhotoIds);
  const before = photoIds.filter((id) => !locked.has(id));
  const movable = [...before];
  for (let i = movable.length - 1; i > 0; i--) {
    const other = Math.floor(random() * (i + 1));
    [movable[i], movable[other]] = [movable[other]!, movable[i]!];
  }
  // With two or three photos the same order often comes back, and nothing would seem to happen.
  if (movable.every((id, i) => id === before[i])) movable.push(...movable.splice(0, 1));
  let next = 0;
  return photoIds.map((id) => (locked.has(id) ? id : movable[next++]!));
}

/** Arrangements that only Shuffle and the layout buttons have. Their gaps are for up to 24 photos, like a preset's. */
const ownArrangements: readonly Omit<CollagePreset, "name" | "group">[] = [
  { id: "circles", layout: { kind: "circles", isCentered: true }, gap: 10, margin: 40, corners: 0, photoStyle: {}, background: { kind: "transparent" }, suits: ["Vivid", "Warm", "Soft", "Cool"] },
];

/** The one that a look has its spaces from. */
export function arrangementOf(id: string | null): Omit<CollagePreset, "name" | "group"> | undefined {
  return [...collagePresets, ...ownArrangements].find((arrangement) => arrangement.id === id);
}

/** Another look: one preset's arrangement in front of a background that suits it. */
export function shuffledLook(current: CollageLook, photos: PhotosToSuit, keep: KeptParts, random: Random): CollageLook {
  const pick = <T>(from: readonly T[]) => from[Math.floor(random() * from.length)]!;
  const photoCount = photos.ids.length;
  const backdrops = backdropsFor(photos, photoCount > 0 ? pick(photos.ids) : undefined);
  const currentBackdrop = current.background.kind === "photo" ? "From photos"
    : [...backdrops].find(([, choices]) => choices.some((choice) => isSameBackground(choice, current.background)))?.[0];

  // Rounding photos that touch would only leave small holes between them, and hexagons and circles have no corners to round.
  const staysSquare = keep.layout && (isRound(current.layout) || (photoCount > 1 && (current.gap === 0 || current.layout.kind === "scatter")));
  // One large photo spreads into the middle, so those two are enough to choose from.
  const largeAt = random() < 0.5 ? "corner" : "center";
  const keepsLarge = keep.large && !keep.layout;
  // A heart or a number says something, so only the person chooses one.
  const all = [...collagePresets, ...ownArrangements].filter(({ layout }) => (keep.layout || layout.kind !== "shape") && (!keepsLarge || layout.kind === "feature")).map((preset) => {
    const look = lookOf(preset, photos);
    const layout: Layout = look.layout.kind === "feature" ? { ...look.layout, at: largeAt, ...(keepsLarge && { size: Math.max(0, look.layout.size ?? 0) }) } : look.layout;
    return { suits: preset.suits, look: { ...look, layout, ...(staysSquare ? { corners: 0, cornersFrom: null } : {}) } };
  });
  const isNew = ({ suits, look }: (typeof all)[number], needsSuiting: boolean) => {
    // On a single photo that stays in its place, rounder corners alone are hardly seen.
    const hasSameCorners = look.corners === current.corners || (keep.layout && photoCount === 1);
    const hasSameStyle = hasSameCorners && isAlike(look.photoStyle, current.photoStyle, keep.layout ? current.layout : look.layout, current.layout);
    if (keep.layout) return suits.length > 0 && !hasSameStyle;
    // With so few photos, other layouts put them in the same places.
    const looksAlike = look.margin === current.margin && hasSameStyle && (photoCount < 4 || isSameArrangement(look.layout, current.layout));
    return !looksAlike && (!keep.background || !needsSuiting || (suits.length > 0 && (currentBackdrop === undefined || suits.includes(currentBackdrop))));
  };
  let arrangements = all.filter((one) => isNew(one, true));
  if (arrangements.length === 0) arrangements = all.filter((one) => isNew(one, false)); // Few have large photos, and none of those may suit the background.
  const { suits, look } = pick(arrangements);

  const layout = look.layout.kind === "mosaic" ? { ...look.layout, seed: Math.floor(random() * 1_000_000) } : look.layout;
  const { gap, margin, spacesFrom } = keep.layout ? current : look;
  const background = keep.background ? current.background
    : suits.length === 0 ? look.background
    : pick(pick(suits.map((suit) => backdrops.get(suit)!.filter((choice) => !isSameBackground(choice, current.background))).filter(({ length }) => length > 0)));
  return { layout: keep.layout ? current.layout : layout, gap, margin, spacesFrom, corners: look.corners, cornersFrom: look.cornersFrom, photoStyle: look.photoStyle, background };
}

/** Whether two styles can hardly be told apart, each in its layout. */
function isAlike(one: PhotoStyle, other: PhotoStyle, oneLayout: Layout, otherLayout: Layout): boolean {
  const [a, b] = [one.shadow, other.shadow];
  const isShadowAlike = a && b ? Math.abs(a.strength - b.strength) < 0.11 && Math.abs(a.softness - b.softness) <= 8 && Math.abs(a.distance - b.distance) <= 2 : a === b;
  return isShadowAlike && isSame(frameSeenIn(oneLayout, one.frame), frameSeenIn(otherLayout, other.frame));
}

function isRound({ kind }: Layout): boolean {
  return kind === "honeycomb" || kind === "circles";
}

/** Only a shape has an outline for the wider edge, and on a hexagon or circle there is no room for tape. */
function frameSeenIn(layout: Layout, frame: PhotoFrame | undefined): PhotoFrame | undefined {
  if (frame?.kind === "tape" && isRound(layout)) return { kind: "print", width: frame.width };
  if (frame?.kind !== "border" || layout.kind === "shape") return frame;
  const { edge: _, ...line } = frame;
  return line;
}

function isSameArrangement(one: Layout, other: Layout): boolean {
  return one.kind === other.kind && (one.kind !== "feature" || other.kind !== "feature" || (one.at === other.at && (one.size ?? 0) === (other.size ?? 0)));
}

/** Bright enough to take the eye off the photos. They can still be chosen by hand. */
const tooLoud: ReadonlySet<string> = new Set(["electric", "limeade"]);

function backdropsFor({ colors }: PhotosToSuit, photoId: string | undefined): ReadonlyMap<Backdrop, readonly Background[]> {
  const backdrops = new Map<Backdrop, Background[]>([
    ["Pattern", Object.values(presetPatterns)],
    ["Wood", [planks]],
    ["From photos", [photoGradient(colors), photoMesh(colors), ...(photoId === undefined ? [] : [blurredPhoto(photoId)])]],
  ]);
  for (const { id, group, background } of [...gradientPresets, ...meshPresets]) if (!tooLoud.has(id)) backdrops.set(group, [...(backdrops.get(group) ?? []), background]);
  return backdrops;
}

/** Whether they differ in grain at most. */
function isSameBackground(one: Background, other: Background): boolean {
  return one === other || isSame({ ...one, grain: 0 }, { ...other, grain: 0 });
}
