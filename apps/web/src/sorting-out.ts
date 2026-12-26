import { exposureOf, isBlurry } from "@quilto/engine";
import type { FaceBox, Thumbnail } from "@quilto/engine";
import type { SwatchPicture } from "./swatch-drawing.ts";

export type SortKind = "alike" | "blurry" | "dark";

/** Photos that somebody may not want in the collage. */
export interface SortGroup {
  readonly kind: SortKind;
  /** In a group of alike ones the best comes first. The others are in the order of the collage. */
  readonly photoIds: readonly string[];
}

/** What is known about the photos anyway. */
export interface MeasuredPhotos {
  pictureOf(photoId: string): SwatchPicture | undefined;
  facesOf(photoId: string): readonly FaceBox[] | undefined;
  /** Those that are nearly the same picture. */
  nearlySameAs(photoId: string): readonly string[];
}

/** Width to height may differ by so much, as a logarithm. Between 4:3 and 3:2 it is 0.12. */
const SAME_SHAPE = 0.1;

const exposures = new WeakMap<Thumbnail, ReturnType<typeof exposureOf>>();

/** Asked again after each change of the photos. */
function knownExposureOf(sample: Thumbnail): ReturnType<typeof exposureOf> {
  let exposure = exposures.get(sample);
  if (!exposure) exposures.set(sample, (exposure = exposureOf(sample)));
  return exposure;
}

/** With more of it white, a photo is too bright to be the best one. */
const MOST_WHITE = 0.2;
/** Photos that are apart by less are equally sharp for the eye. */
const SHARPNESS_STEP = 0.1;

/**
 * Groups of photos to look through: alike ones first, then blurry ones, then very dark ones. Each photo is in one group only.
 * Every photo of an alike group looks like the best one, so that many small changes don't join photos with nothing in common.
 */
export function sortOut(photoIds: readonly string[], { pictureOf, facesOf, nearlySameAs }: MeasuredPhotos): SortGroup[] {
  const measured = photoIds.flatMap((id, place) => {
    const picture = pictureOf(id);
    if (!picture) return [];
    const { isVeryDark, white } = knownExposureOf(picture.sample), { sharpness } = picture;
    return [{ id, place, sharpness, isVeryDark, isTooBright: white > MOST_WHITE, faceCount: facesOf(id)?.length ?? 0, shape: picture.width / picture.height, alikeCount: nearlySameAs(id).length }];
  });
  // Faces are found when they look this way, so with more of them fewer people have turned away.
  const steps = (sharpness = 1) => Math.round(sharpness / SHARPNESS_STEP);
  const best = [...measured].sort((one, other) =>
    Number(one.isVeryDark) - Number(other.isVeryDark) || other.faceCount - one.faceCount || Number(isBlurry(one.sharpness)) - Number(isBlurry(other.sharpness))
    || Number(one.isTooBright) - Number(other.isTooBright) || steps(other.sharpness) - steps(one.sharpness) || other.alikeCount - one.alikeCount || one.place - other.place);
  const placeOf = new Map(measured.map(({ id, place }) => [id, place])), shapeOf = new Map(measured.map(({ id, shape }) => [id, shape]));
  // Someone who cut a photo or turned the phone wanted another picture.
  const hasShapeOf = (one: string, other: string) => Math.abs(Math.log(shapeOf.get(one)! / shapeOf.get(other)!)) < SAME_SHAPE;
  const grouped = new Set<string>();
  const alike: SortGroup[] = [];
  for (const { id } of best) {
    if (grouped.has(id)) continue;
    const others = nearlySameAs(id).filter((other) => placeOf.has(other) && !grouped.has(other) && hasShapeOf(id, other)).sort((one, other) => placeOf.get(one)! - placeOf.get(other)!);
    if (others.length === 0) continue;
    const group = [id, ...others];
    for (const one of group) grouped.add(one);
    alike.push({ kind: "alike", photoIds: group });
  }
  const firstPlace = (group: SortGroup) => Math.min(...group.photoIds.map((id) => placeOf.get(id)!));
  alike.sort((one, other) => firstPlace(one) - firstPlace(other));
  const left = measured.filter(({ id }) => !grouped.has(id));
  const dark = left.filter(({ isVeryDark }) => isVeryDark);
  const blurry = left.filter(({ isVeryDark, sharpness }) => !isVeryDark && isBlurry(sharpness));
  return [...alike, { kind: "blurry", photoIds: blurry.map(({ id }) => id) } as const, { kind: "dark", photoIds: dark.map(({ id }) => id) } as const].filter((group) => group.photoIds.length > 0);
}

const words: Readonly<Record<SortKind, string>> = { alike: "alike", blurry: "blurry", dark: "dark" };
const numbers = new Intl.NumberFormat("en");

/** For example "alike, blurry or dark". */
export function kindsText(groups: readonly SortGroup[]): string {
  const kinds = [...new Set(groups.map(({ kind }) => words[kind]))], last = kinds.pop() ?? "";
  return `${kinds.length > 0 ? `${kinds.join(", ")} or ` : ""}${last}`;
}

/** For the line that leads to them. */
export function sortText(groups: readonly SortGroup[]): string {
  const count = groups.reduce((sum, { photoIds }) => sum + photoIds.length, 0);
  return `${count === 1 ? "1 photo looks" : `${numbers.format(count)} photos look`} ${kindsText(groups)}.`;
}

/** What is left of the groups when only these photos are there. One photo alone is like no other. */
export function groupsWith(photoIds: ReadonlySet<string>, groups: readonly SortGroup[]): SortGroup[] {
  return groups.map(({ kind, photoIds: ids }) => ({ kind, photoIds: ids.filter((id) => photoIds.has(id)) })).filter(({ kind, photoIds: ids }) => ids.length > (kind === "alike" ? 1 : 0));
}
