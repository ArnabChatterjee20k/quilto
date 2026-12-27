import { exposureOf, isBlurry } from "@quilto/engine";
import type { FaceBox, Thumbnail } from "@quilto/engine";
import type { SwatchPicture } from "./swatch-drawing.ts";

export type SortKind = "alike" | "blurry" | "dark";

/** Why some alike photos aren't suggested: they could show somebody whom the best one doesn't, or nobody knows yet, or ever. */
export type Doubt = "different people" | "different picture" | "faces to come" | "faces unknown";

const doubts: Readonly<Record<Doubt, string>> = { "different people": "Maybe different people", "different picture": "Not sure these are the same", "faces to come": "Still comparing", "faces unknown": "Faces unknown" };
const nothingTicked: Readonly<Record<Doubt, string>> = { "different people": ", so nothing is ticked", "different picture": ", so nothing is ticked", "faces to come": ", nothing is ticked yet", "faces unknown": ", so nothing is ticked" };
/** When others of the group are ticked. */
const doubtsInSome: Readonly<Record<Doubt, string>> = { ...doubts, "different people": "Maybe different people where nothing is ticked", "different picture": "Not sure the unticked ones are the same", "faces unknown": "Faces unknown where nothing is ticked" };

/** Photos that somebody may not want in the collage. */
export interface SortGroup {
  readonly kind: SortKind;
  /** In a group of alike ones the best comes first. The others are in the order of the collage. */
  readonly photoIds: readonly string[];
  readonly doubt?: Doubt;
  /** Those that the doubt is about. Each photo is compared with the best one only, so what is known of the others holds. */
  readonly doubtfulIds?: readonly string[];
  /** Counted from 1, when there are several. Each page has groups of its own. */
  readonly page?: number;
}

/** What is known about the photos anyway. */
export interface MeasuredPhotos {
  pictureOf(photoId: string): SwatchPicture | undefined;
  /** "to come" while they are still to be looked for. */
  facesOf(photoId: string): readonly FaceBox[] | "to come" | undefined;
  /** Whether two that are nearly the same picture show the same people. Asked only once faces are known. When in doubt, they don't. */
  showSamePeople(photoId: string, otherId: string): boolean | "to come";
  /** Those that are nearly the same picture. */
  nearlySameAs(photoId: string): readonly string[];
  /** Its name and date stay the same wherever the photo is in the collage, also when it is added again. */
  fileOf(photoId: string): Pick<File, "name" | "lastModified">;
  /** The person did something with it: locked it, made it large, chose what it shows, wrote words under it, or put it somewhere. */
  isChosen(photoId: string): boolean;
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
/** Photos that are apart by less are equally sharp for the eye. How sharp the same one is differs a little from window to window. */
const EQUALLY_SHARP = 0.1;

/** After so many good ones that aren't like all others, the one that gathered the group is the best. In a series of 1,000 the search would take too long. */
const MOST_CANDIDATES = 20;

interface MeasuredPhoto {
  readonly id: string;
  readonly sharpness: number | undefined;
  readonly isVeryDark: boolean;
  readonly isTooBright: boolean;
  readonly light: number;
  /** Undefined when nobody knows. */
  readonly faceCount: number | undefined;
  /** False when looking for faces failed. */
  readonly canBeCompared: boolean;
  readonly file: Pick<File, "name" | "lastModified">;
  readonly isChosen: boolean;
}

/** Of two that are equally good, Shuffle must not change which one is the best. */
function byAge(one: MeasuredPhoto, other: MeasuredPhoto): number {
  if (one.file.lastModified !== other.file.lastModified) return one.file.lastModified - other.file.lastModified;
  const [first, second] = one.file.name === other.file.name ? [one.id, other.id] : [one.file.name, other.file.name];
  return first < second ? -1 : 1;
}

/** The one that nothing speaks against. */
function bestOf(photos: readonly MeasuredPhoto[]): MeasuredPhoto {
  const without = (some: readonly MeasuredPhoto[], isWorse: (photo: MeasuredPhoto) => boolean) => {
    const others = some.filter((photo) => !isWorse(photo));
    return others.length > 0 ? others : some;
  };
  const judged = without(photos, ({ canBeCompared }) => !canBeCompared); // Nothing could be compared with one of the others.
  const chosen = judged.filter(({ isChosen }) => isChosen);
  if (chosen.length === 1) return chosen[0]!;
  let left = without(chosen.length > 0 ? chosen : judged, ({ isVeryDark }) => isVeryDark);
  // Faces are found when they look this way, so with more of them fewer people have turned away. That says nothing while one photo is still to be looked at.
  if (photos.every(({ faceCount }) => faceCount !== undefined)) {
    const most = Math.max(...left.map(({ faceCount }) => faceCount!));
    left = left.filter(({ faceCount }) => faceCount === most);
  }
  left = without(left, ({ sharpness }) => isBlurry(sharpness));
  // Its edges say nothing, or an older version kept it without measuring it.
  left = without(left, ({ sharpness }) => sharpness === undefined);
  left = without(left, ({ isTooBright }) => isTooBright);
  const sharpest = Math.max(...left.map(({ sharpness = 0 }) => sharpness));
  left = left.filter(({ sharpness = 0 }) => sharpness > sharpest - EQUALLY_SHARP);
  return left.reduce((best, other) => (other.light > best.light || (other.light === best.light && byAge(other, best) < 0) ? other : best));
}

/**
 * Groups of photos to look through: alike ones first, then blurry ones, then very dark ones. Each photo is in one group only.
 * Every photo of an alike group looks like the best one, so that many small changes don't join photos with nothing in common.
 * The same view with and without somebody are two groups, so that neither decides which photo of the other one is the best.
 */
export function sortOut(photoIds: readonly string[], { pictureOf, facesOf, showSamePeople, nearlySameAs, fileOf, isChosen }: MeasuredPhotos): SortGroup[] {
  const measured = photoIds.flatMap((id, place) => {
    const picture = pictureOf(id);
    if (!picture) return [];
    const { isVeryDark, white, light } = knownExposureOf(picture.sample), { sharpness } = picture, faces = facesOf(id);
    return [{ id, place, file: fileOf(id), isChosen: isChosen(id), sharpness, isVeryDark, isTooBright: white > MOST_WHITE, light, faceCount: faces === "to come" ? undefined : faces?.length, canBeCompared: faces !== undefined, shape: picture.width / picture.height, alikeCount: nearlySameAs(id).length }];
  });
  const photoOf = new Map(measured.map((photo) => [photo.id, photo]));
  /** Photos that the person chose gather theirs first, and what nobody would keep comes last. */
  const isBad = ({ isVeryDark, isTooBright, sharpness }: MeasuredPhoto) => isVeryDark || isTooBright || isBlurry(sharpness);
  const inTurn = [...measured].sort((one, other) => Number(other.isChosen) - Number(one.isChosen) || Number(isBad(one)) - Number(isBad(other)) || (other.faceCount ?? 0) - (one.faceCount ?? 0) || other.alikeCount - one.alikeCount || byAge(one, other));
  const placeOf = new Map(measured.map(({ id, place }) => [id, place])), shapeOf = new Map(measured.map(({ id, shape }) => [id, shape]));
  // Someone who cut a photo or turned the phone wanted another picture.
  const hasShapeOf = (one: string, other: string) => Math.abs(Math.log(shapeOf.get(one)! / shapeOf.get(other)!)) < SAME_SHAPE;
  const hasFaces = (id: string) => Boolean(facesOf(id)?.length);
  /** `others` are those beside the best one. As long as one of them is still to be looked at, another can turn out to be the best. */
  const doubtsAbout = (best: string, others: readonly string[]): Pick<SortGroup, "doubt" | "doubtfulIds"> => {
    if ([best, ...others].some((id) => facesOf(id) === "to come")) return { doubt: "faces to come", doubtfulIds: others };
    const isKnown = (id: string) => facesOf(best) !== undefined && facesOf(id) !== undefined;
    const answers = new Map(others.filter(isKnown).map((id) => [id, showSamePeople(best, id)]));
    if ([...answers.values()].includes("to come")) return { doubt: "faces to come", doubtfulIds: others };
    const unsure = others.filter((id) => answers.get(id) !== true), different = unsure.filter((id) => answers.has(id));
    if (unsure.length === 0) return {};
    // Two people of one team can look the same, so when one of the people is another, all could be.
    const doubtfulIds = unsure.some(hasFaces) ? others.filter((id) => hasFaces(id) || unsure.includes(id)) : unsure;
    return { doubt: different.length === 0 ? "faces unknown" : different.some((id) => hasFaces(id) || hasFaces(best)) ? "different people" : "different picture", doubtfulIds };
  };
  const inPlace = (one: string, other: string) => placeOf.get(one)! - placeOf.get(other)!;
  /** All of them look like the one that `gathers` them. */
  const groupOf = (group: readonly string[], gathers: string): SortGroup => {
    const isLikeAll = (one: string) => {
      const alikeOnes = new Set(nearlySameAs(one));
      return one === gathers || group.every((other) => other === one || (alikeOnes.has(other) && hasShapeOf(one, other)));
    };
    let candidates = group.map((one) => photoOf.get(one)!), best = gathers;
    for (let i = 0; i < MOST_CANDIDATES; i++) {
      const candidate = bestOf(candidates);
      if (isLikeAll(candidate.id)) {
        best = candidate.id;
        break;
      }
      candidates = candidates.filter((one) => one !== candidate);
    }
    const rest = group.filter((one) => one !== best);
    return { kind: "alike", photoIds: [best, ...rest], ...doubtsAbout(best, rest) };
  };
  /** Those of a group that show the same without the person on its best photo, or with one: a small one may not have been found. */
  const othersIn = ({ photoIds: [best, ...rest], doubt, doubtfulIds = [] }: SortGroup): readonly string[] =>
    doubt === "faces to come" || doubt === "faces unknown" ? [] : rest.filter((id) => doubtfulIds.includes(id) && facesOf(id) !== undefined && !(hasFaces(id) && hasFaces(best!)));
  const grouped = new Set<string>();
  const alike: SortGroup[] = [];
  for (const { id } of inTurn) {
    if (grouped.has(id)) continue;
    const group = [id, ...nearlySameAs(id).filter((other) => placeOf.has(other) && !grouped.has(other) && hasShapeOf(id, other))].sort(inPlace);
    if (group.length === 1) continue;
    for (const one of group) grouped.add(one);
    const all = groupOf(group, id), others = othersIn(all);
    const gathers = inTurn.find((one) => others.includes(one.id))?.id;
    const second = gathers === undefined ? [] : others.filter((one) => one === gathers || (nearlySameAs(gathers).includes(one) && hasShapeOf(gathers, one)));
    if (second.length < 2) alike.push(all);
    else {
      const [best, ...rest] = all.photoIds.filter((one) => !second.includes(one));
      if (rest.length > 0) alike.push({ kind: "alike", photoIds: [best!, ...rest], ...doubtsAbout(best!, rest) });
      else grouped.delete(best!); // It can still be blurry or dark.
      alike.push(groupOf(second, gathers!));
    }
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

/** What Quilto would take out: all that look like the best one, except where it isn't sure, and what the person did something with. */
export const suggestedIn = ({ kind, photoIds, doubtfulIds }: SortGroup, isChosen: (photoId: string) => boolean): readonly string[] =>
  kind === "alike" ? photoIds.slice(1).filter((id) => !doubtfulIds?.includes(id) && !isChosen(id)) : [];

/** Of photos that stay together because the person has ticked some of them, though they turned out to be these `parts`. The others can show somebody whom the best one's part doesn't. */
export function doubtAmong(photoIds: readonly string[], best: string, parts: readonly SortGroup[]): Pick<SortGroup, "doubt" | "doubtfulIds"> {
  const own = parts.find((part) => part.photoIds.includes(best)), others = photoIds.filter((id) => id !== best && !own?.photoIds.includes(id));
  if (others.length > 0) return { doubt: "different people", doubtfulIds: [...others, ...(own?.doubtfulIds ?? [])] };
  return own?.doubt ? { doubt: own.doubt, doubtfulIds: own.doubtfulIds! } : {};
}

/** What stands beside a group, and what that has to do with its ticks as they are now. */
export function doubtText({ doubt, doubtfulIds, photoIds }: SortGroup, isTicked: (photoId: string) => boolean): string | undefined {
  if (!doubt || !photoIds.some(isTicked)) return doubt && doubts[doubt] + nothingTicked[doubt];
  return (doubtfulIds!.some(isTicked) ? doubts : doubtsInSome)[doubt];
}

/** For the line that leads to them. Only what could go has a number, or nearly all photos of a trip would sound bad. */
export function sortText(groups: readonly SortGroup[], isChosen: (photoId: string) => boolean): string {
  const suggested = groups.flatMap((group) => suggestedIn(group, isChosen).map((id) => ({ id, page: group.page }))), count = suggested.length;
  const pages = new Set((count > 0 ? suggested : groups).flatMap(({ page }) => page ?? [])).size;
  const where = pages > 1 ? ` on ${pages} pages` : "";
  if (count === 0) return `Some photos${where} look ${kindsText(groups)}.`;
  return `${count === 1 ? `1 photo${where} looks like another one and could go` : `${numbers.format(count)} photos${where} look like others and could go`}.`;
}

/** What is left of the groups when only these photos are there. One photo alone is like no other. */
export function groupsWith(photoIds: ReadonlySet<string>, groups: readonly SortGroup[]): SortGroup[] {
  return groups.map(({ kind, photoIds: ids, doubt, doubtfulIds, page }) => {
    const doubtful = doubtfulIds?.filter((id) => photoIds.has(id)) ?? [];
    return { kind, ...(page && { page }), photoIds: ids.filter((id) => photoIds.has(id)), ...(doubt && doubtful.length > 0 && { doubt, doubtfulIds: doubtful }) };
  }).filter(({ kind, photoIds: ids }) => ids.length > (kind === "alike" ? 1 : 0));
}
