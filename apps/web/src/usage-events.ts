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
  let since = document.hidden ? undefined : performance.now();
  document.addEventListener("visibilitychange", () => {
    const seconds = since === undefined ? 0 : Math.round((performance.now() - since) / 1000);
    since = document.hidden ? undefined : performance.now();
    if (document.hidden && seconds > 0) send("engagement_time", {}, { engagementTime: seconds, interactive: false });
  });
}
/** Links that are opened inside another app often don't say where they were. */
export const appAround = (userAgent: string) => ([["Instagram", /Instagram/], ["Facebook", /FBAN|FBAV|FB_IAB/], ["WhatsApp", /WhatsApp/], ["LinkedIn", /LinkedInApp/], ["Pinterest", /Pinterest\//], ["Snapchat", /Snapchat/], ["TikTok", /musical_ly|BytedanceWebview|TikTok/], ["X", /Twitter/], ["Telegram", /Telegram/]] as const)
  .find(([, sign]) => sign.test(userAgent))?.[0];
export const exported = (finished: FinishedExport, choices: CollageChoices) => send("export_completed", detailsOfExport(finished, choices));
export const exportFailed = (format: string, problem: string) => send("export_failed", { format, problem });
export const linkCopied = (choices: CollageChoices) => send("design_link_copied", styleOf(choices));

export function detailsOfExport({ format, way, pages, video }: FinishedExport, choices: CollageChoices): Details {
  return {
    format, way, pages, photos: roundCount(photoIdsOfAllPages(choices).length),
    video: video && `${video.look}, ${Math.round(video.seconds)} s`,
    ...styleOf(choices),
  };
}

/** What the collage looks like. `combination` is what goes together most, in one, so that whole looks can be compared. */
export function styleOf(choices: CollageChoices): Details {
  const { size, isFreeform, layout, presetId, pages, areThingsAcross, patternOnTop, photoStyle, collageFrame, lightAndShadow, texts, stickers, captions } = choices;
  const things = [...(pages ? [...pages.before, ...pages.after] : []), choices].flatMap((page) => [...page.stickers, ...page.texts]);
  const carousel = areThingsAcross && pages ? things.map(designOfThing).find((id) => id !== undefined) ?? "another" : undefined;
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
