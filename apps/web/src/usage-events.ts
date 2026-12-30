import { collagePresets, isSame, noAdjustments, photoEffects, photoFilters } from "@quilto/engine";
import type { Background, PhotoAdjustments } from "@quilto/engine";
import { photoIdsOfAllPages, sizeName } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { FinishedExport } from "./counting.ts";
import { designOfThing } from "./page-changes.ts";

/**
 * Appwrite Analytics, without cookies and without anything kept on the device. Only names of Quilto's own choices are sent: no photo, no word
 * that somebody wrote, no name of a file or of a saved look, no color, and no link to a design.
 */
const EVENTS = "https://sgp.cloud.appwrite.io/v1/analytics/properties/6b34ae690037f60164d0/events";
const PROJECT = "6a113777000db893b12e";
/** Copies of the website elsewhere aren't counted. */
const HOST = "arnabchatterjee20k.github.io";
const GIVE_UP_MS = 10_000;

/** What the service takes at most, in pairs. */
export const MOST_DETAILS = 16;
type Details = Readonly<Record<string, string | number | undefined>>;

/** The visit, where it comes from, and once the page is left or hidden, for how long it was looked at. Appwrite adds country, browser and device from the request. */
export function visited(isFromLink: boolean): void {
  send("pageview", {
    opened: isFromLink ? "shared design" : matchMedia("(display-mode: standalone)").matches ? "home screen" : "website",
    inside: appAround(navigator.userAgent), language: navigator.language, pointer: matchMedia("(pointer: coarse)").matches ? "finger" : "mouse",
  });
  followSteps();
  seenSince = document.hidden ? undefined : performance.now();
  document.addEventListener("visibilitychange", () => {
    const seconds = secondsInSight();
    seenSince = document.hidden ? undefined : performance.now();
    seenSeconds += seconds;
    if (document.hidden && seconds > 0) send("engagement_time", {}, { engagementTime: seconds, interactive: false });
  });
}
/** Links that are opened inside another app often don't say where they were. */
export const appAround = (userAgent: string) => ([["Instagram", /Instagram/], ["Facebook", /FBAN|FBAV|FB_IAB/], ["WhatsApp", /WhatsApp/], ["LinkedIn", /LinkedInApp/], ["Pinterest", /Pinterest\//], ["Snapchat", /Snapchat/], ["TikTok", /musical_ly|BytedanceWebview|TikTok/], ["X", /Twitter/], ["Telegram", /Telegram/]] as const)
  .find(([, sign]) => sign.test(userAgent))?.[0];
export function exported(finished: FinishedExport, choices: CollageChoices): void {
  hasTakenSomething = true;
  send("export_completed", detailsOfExport(finished, choices));
}
export function exportFailed(format: string, problem: string): void {
  reached = "export failed";
  send("export_failed", { format, problem });
}
export function linkCopied(choices: CollageChoices): void {
  hasTakenSomething = true;
  send("design_link_copied", styleOf(choices));
}

/** How far a visit has come. Two of the steps are sent, each once, so that what people do between them stays theirs. */
let reached: "nothing" | "kept collage" | "photos" | "export opened" | "export failed" = "nothing";
let hasAddedPhotos = false;
let hasTakenSomething = false;
let photoCount = 0;
/** Until it was hidden last. */
let seenSeconds = 0;
let seenSince: number | undefined;
/** Since it was shown last. */
const secondsInSight = () => (seenSince === undefined ? 0 : Math.round((performance.now() - seenSince) / 1000));

export function gotPhotos(count: number, isComingBack: boolean): void {
  photoCount += count;
  // On a slow device this can come after Export was opened.
  if (reached === "nothing" || reached === "kept collage") reached = isComingBack ? "kept collage" : "photos";
  if (isComingBack || hasAddedPhotos) return;
  hasAddedPhotos = true;
  send("photos_added", { photos: roundCount(count) });
}

/** Where people can be busy, by what the page calls it. The first that fits counts. */
const areas: Readonly<Record<string, string>> = {
  "#presets": "presets", "#export-dialog, #export": "export", "#share-dialog, #share": "share", "#photo-toolbar, #crop-toolbar": "a photo", "#undo": "undo", "#redo": "redo", "#stage": "the collage",
  "#carousel-section": "carousel", "#layout-section": "layout", "#pages-section": "pages", "#size-section": "size", "#adjust-section": "adjust", "#frames-section": "frames",
  "#light-section": "light", "#photo-colors-section": "filters", "#text-section": "text", "#sticker-section": "stickers", "aside > details": "background",
};
/** Messages about something that went wrong. */
const troubles: Readonly<Record<string, string>> = {
  "too-old": "browser too old", "no-graphics": "no graphics", "graphics-stopped": "graphics stopped", "not-loaded": "page not loaded", "part-missing": "a part not loaded",
  "skipped": "photos not added", "without-room": "no room on the device", "mosaic-failed": "photomosaic failed",
};
/** The last ones, without going back and forth between two. */
let lastUsed: readonly string[] = [];
let undoCount = 0;
const seenTroubles = new Set<string>();

function noteTroubles(): void {
  for (const [id, trouble] of Object.entries(troubles)) if (document.getElementById(id)?.hidden === false) seenTroubles.add(trouble);
}
/** Kept here until the page goes, and only sent if nothing was exported. What was typed, or which photo it was, is not in it. */
function noteUse(target: Element): void {
  noteTroubles();
  const area = Object.entries(areas).find(([places]) => target.closest?.(places))?.[1];
  if (area === "undo") undoCount++;
  else if (area && area !== lastUsed.at(-1)) lastUsed = [...lastUsed, area].slice(-3);
}

/** What can be told about why somebody left without an export. */
function hintsWhy(): Details {
  noteTroubles();
  const [visit] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return {
    "last used": lastUsed.join(" > ") || "nothing", trouble: [...seenTroubles].join(", ") || "none",
    undone: undoCount === 0 ? "never" : undoCount < 4 ? "1 to 3 times" : "4 times or more",
    loading: visit && visit.loadEventStart > 0 ? visit.loadEventStart < 2000 ? "under 2 s" : visit.loadEventStart < 5000 ? "2 to 5 s" : visit.loadEventStart < 10_000 ? "5 to 10 s" : "over 10 s" : "not finished",
  };
}

function followSteps(): void {
  addEventListener("click", ({ target }) => noteUse(target as Element), { passive: true });
  addEventListener("error", () => seenTroubles.add("error in the page"));
  addEventListener("click", ({ target }) => {
    if (reached === "export opened" || reached === "export failed" || !(target as Element).closest?.("#export")) return;
    reached = "export opened";
    whenRested(() => send("export_opened", { photos: roundCount(photoCount) }));
  });
  // Only when the page really goes, not when somebody looks at another tab for a while.
  addEventListener("pagehide", () => {
    if (hasTakenSomething) return;
    hasTakenSomething = true; // The browser can bring the page back, and hide it again.
    send("left_without_export", { reached, photos: roundCount(photoCount), stayed: roundTime(seenSeconds + secondsInSight()), ...hintsWhy() });
  });
}
const whenRested = (work: () => void) => void (typeof requestIdleCallback === "function" ? requestIdleCallback(work, { timeout: 4000 }) : setTimeout(work, 1000));
const roundTime = (seconds: number) => (seconds < 10 ? "under 10 s" : seconds < 60 ? "10 to 59 s" : seconds < 300 ? "1 to 5 min" : seconds < 900 ? "5 to 15 min" : "over 15 min");

export function detailsOfExport({ format, way, pages, video }: FinishedExport, choices: CollageChoices): Details {
  return {
    format, way, pages, photos: roundCount(photoIdsOfAllPages(choices).length),
    video: video && `${video.look}, ${Math.round(video.seconds)} s`,
    ...styleOf(choices),
  };
}

/** What the collage looks like. `combination` is what goes together most, in one, so that whole looks can be compared. */
export function styleOf(choices: CollageChoices): Details {
  const { size, isFreeform, layout, presetId, pages, areThingsAcross, patternOnTop, photoStyle, collageFrame, lightAndShadow, captions } = choices;
  const all = [...(pages ? [...pages.before, ...pages.after] : []), choices];
  const [texts, stickers] = [all.flatMap((page) => page.texts), all.flatMap((page) => page.stickers)];
  const carousel = areThingsAcross && pages ? [...stickers, ...texts].map(designOfThing).find((id) => id !== undefined) ?? "another" : undefined;
  const preset = presetId === null ? "own mix" : collagePresets.some(({ id }) => id === presetId) ? presetId : "own look";
  const background = backgroundName(choices.background), frame = photoStyle.frame?.kind ?? "none";
  const extras = [texts.length > 0 && "texts", stickers.length > 0 && "stickers", Object.keys(captions).length > 0 && "captions"].filter(Boolean).join(", ");
  return {
    size: typeof size === "string" ? sizeName(size) : "own size",
    layout: isFreeform ? "freeform" : layout.kind === "shape" ? `shape: ${layout.form}` : layout.kind,
    ...(carousel ? { carousel } : { preset }), background, frame,
    pattern: patternOnTop?.pattern ?? "none",
    "collage frame": collageFrame?.kind ?? "none",
    light: lightAndShadow?.kind ?? "none",
    filter: filterName(choices.adjustments),
    extras: extras || "none",
    combination: [carousel ? `carousel ${carousel}` : preset, background, frame === "none" ? "no frame" : frame].join(" + "),
  };
}

function backgroundName(background: Background): string {
  if (background.kind === "surface") return background.surface;
  if (background.kind === "pattern") return `pattern: ${background.shape}`;
  return background.kind === "image" ? "own picture" : background.kind;
}

function filterName({ effect, effectColors: _, ...rest }: PhotoAdjustments): string {
  const colors = { ...rest, effect: noAdjustments.effect, effectStrength: noAdjustments.effectStrength };
  const filter = photoFilters.find(({ adjustments }) => isSame(adjustments, { ...colors, strength: 100 }))?.name ?? (isSame({ ...noAdjustments, strength: 100 }, { ...colors, strength: 100 }) ? undefined : "own colors");
  return [filter, photoEffects.find(({ id }) => id === effect)?.name].filter(Boolean).join(" + ") || "none";
}

/** Whole collages are easier to compare in a few groups. */
const roundCount = (count: number) => (count < 5 ? `${count}` : count < 10 ? "5 to 9" : count < 25 ? "10 to 24" : count < 50 ? "25 to 49" : count < 100 ? "50 to 99" : count < 300 ? "100 to 299" : "300 or more");

/** The address without the design that a link can have, and of the rest only where a campaign says it is from. */
export function addressToCount({ origin, pathname, search }: Pick<Location, "origin" | "pathname" | "search">): string {
  const from = new URLSearchParams([...new URLSearchParams(search)].filter(([name]) => name.startsWith("utm_")));
  return `${origin}${pathname}${from.size > 0 ? `?${from}` : ""}`;
}

const isUnwanted = () => navigator.webdriver || navigator.doNotTrack === "1" || (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true;

function send(name: string, details: Details, more: { readonly engagementTime?: number; readonly interactive?: boolean } = {}): void {
  if (location.hostname !== HOST || isUnwanted() || !navigator.onLine) return;
  const props = Object.entries(details).filter(([, value]) => value !== undefined).slice(0, MOST_DETAILS).flatMap(([key, value]) => [key, `${value}`.slice(0, 255)]);
  void fetch(EVENTS, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Appwrite-Project": PROJECT },
    body: JSON.stringify({
      name, url: addressToCount(location), domain: HOST, screenWidth: innerWidth, ...more,
      ...(document.referrer && { referrer: document.referrer.replace(/[?#].*/s, "") }), ...(props.length > 0 && { props }),
    }),
    // It also arrives when the page is closed right after, takes nothing from what else is loading, and gives up by itself.
    keepalive: true, priority: "low", credentials: "omit", signal: AbortSignal.timeout?.(GIVE_UP_MS) ?? null,
  }).catch(() => {});
}
