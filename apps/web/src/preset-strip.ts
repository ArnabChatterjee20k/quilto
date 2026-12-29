import { areToolsReady, toolsReady } from "./later-tools.ts";
import "@ui-sdk/web/checkbox";
import "@ui-sdk/web/segmented-control";
import { addSticker, collagePresets, figuresOf, isSame, lookOf, outlineOf, photoShadow, photosKeptApart, placeLayout, placeTiles, presetGroups, presetsIn, presetsInAll, presetsInOrder, shuffledLook, shuffledPhotos, stickerDrawings, SUGGESTED_AT_ONCE, tileCornerRadiusOf, wholeCanvas } from "@quilto/engine";
import type { Collage, CollageLook, CollagePreset, CollageSticker, Idea, Layout, Photo, PhotoColor, PhotoCrop, PhotoMatch, PhotosToSuit, PresetGroup, SuggestedPreset, Thumbnail, TilePlacements } from "@quilto/engine";
import type { Renderer } from "@quilto/renderer";
import type { AlikePhotos } from "./alike-photos.ts";
import type { BackgroundPictures } from "./background-pictures.ts";
import { hasHadNone, noteForYou, wasForYouOpen } from "./first-collage.ts";
import { clipToCollage, drawFrameAround, frameAsText, isFrameDrawable, viewIn } from "./collage-frame.ts";
import { edgesOf, photoIdsOnPage, withComing, withoutEdges } from "./page-edges.ts";
import { canvasOf, collageFrom, DATE_ORDER_OFF, frameIn, gapFor, isByDate, largeInFront, photomosaicIn, photosInPlaces, shapeIn, withoutFormerLook, withoutThings } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import type { ShowEverybody, ShowingEverybody } from "./everybody.ts";
import { finishedWith, finishesFor, hasFinish } from "./finished-looks.ts";
import type { Finish } from "./finished-looks.ts";
import type { Freeform } from "./freeform.ts";
import { createKeepChoices } from "./keep-choices.ts";
import { createIdeaTiles } from "./idea-tiles.ts";
import { loadSmallShade, shadeSheet } from "./later-shades.ts";
import type { LayoutPlaces } from "./layout-places.ts";
import { drawnLight, shadeCanvas } from "./light-and-shadow.ts";
import { createMyLooks } from "./my-looks.ts";
import { outlinePath } from "./outline-path.ts";
import type { PhotoLibrary } from "./photo-library.ts";
import { changesFrom } from "./saved-looks.ts";
import type { SavedLook } from "./saved-looks.ts";
import { setText } from "./set-text.ts";
import { cutToShape } from "./shape-cutting.ts";
import { noteForFew, withOwnLetters } from "./shape-panel.ts";
import { isTyping } from "./text-panel.ts";
import { loadedFileCount, loadTextFonts } from "./text-fonts.ts";
import { ignoreSecondTap } from "./second-tap.ts";
import { createSuggestions } from "./suggestions.ts";
import { linesFor } from "./suggestion-words.ts";
import type { JoinDrags } from "./settings.ts";
import { colorOf } from "./background-choices.ts";
import { hasLaterStickers, loadStickers } from "./later-stickers.ts";
import { askForLying, hasPrints, lying as lyingCode } from "./lying-code.ts";
import { drawStickers } from "./sticker-drawing.ts";
import { isShown } from "./shown.ts";
import { drawTexts } from "./text-drawing.ts";
import { textsOnPage } from "./things-across.ts";
import { createTitleOffer } from "./title-offer.ts";
import type { TitleCommands } from "./title-offer.ts";
import { withTitlesFollowing } from "./title-strip.ts";
import { looksDifferent } from "./visible-change.ts";
import type { PlacedCollage } from "./visible-change.ts";
import { turnWheelSideways } from "./wheel-sideways.ts";

/** In CSS pixels. */
const PREVIEW_HEIGHT = 84;
/** Enough to show what a preset does. More would be too small to see. */
const PHOTOS_IN_PREVIEW = 12;
/** Keeps a canvas off the graphics card. Firefox stands still with so many small ones there. */
const IN_MEMORY: CanvasRenderingContext2DSettings = { willReadFrequently: true };

export interface PresetStrip {
  /** Adds the look in this file to the person's own. */
  openLook(file: File): Promise<void>;
  /** What fits the photos, unless the person has opened a group. */
  openForYou(): void;
  /** It is open, or opens once the photos are there. It suggests several pages itself. */
  isForYouComing(isNewCollage: boolean): boolean;
  /** For the first photos after a look was opened on the start page. */
  useWaitingLook(): void;
  /** Marks the preset in use, and looks whether the previews still show what choosing one does. Call it after every change. */
  show(choices: CollageChoices): void;
  /** The picture of the current background has arrived or got sharper. */
  noteBackgroundPicture(): void;
  /** The graphics stopped, and the browser can have emptied them. */
  drawAllAgain(): void;
  /** Photos have moved in their frames, to show faces. */
  noteFaces(): void;
  /** Says once that the size has no room for all texts, which lie on each other now. */
  sayNoRoom(): void;
  /** Somebody has looked whether people are cut off. What there is to say about the chosen look comes after that, or once the note about them is gone. */
  notePeopleFound(): void;
  /** These choices with the photos where choosing a preset would put them now. */
  placedWell(choices: CollageChoices): CollageChoices;
  /** Draws one outdated preview, with the thumbnails already on the GPU, and asks for a frame for the next one. */
  drawNext(): void;
  /** Draws those out of sight. Call it when nobody does anything. */
  goOnDrawing(): void;
  /** Whether some of the previews that can be seen or scrolled to are still to come. */
  readonly isDrawing: boolean;
  /** Goes on finding out which presets fit the photos. Call it when nobody does anything, and when something was found in a photo. */
  goOnSuggesting(): void;
  /** Leaves the graphics card alone for a moment. Call it while something moves. */
  wait(): void;
  /** The main colors of the photos, also for texts. The same list until they change. */
  readonly photoColors: readonly PhotoColor[];
}

/** Previews this far beside those in sight are drawn as soon as they, so that a little scrolling finds them there. In CSS pixels. */
const NEAR = 240;
/** How long one frame looks for the places of small things. It has more to do than this. */
const PLACE_FOR_MS = 5;
/** Width over height from which a canvas is clearly wide. */
const WIDE = 1.2;
/** So much time without a change, and previews are drawn again. They would slow down changes that follow each other quickly. */
const PAUSE_MS = 300;
/** How long it is said that nothing changed. */
const NOTE_MS = 6000;
/** So long after somebody last scrolled the row, they may still be at it. */
const STILL_SCROLLING_MS = 400;
/** So soon after a preset was chosen, clicking it again was not meant to do more. */
const JUST_CHOSEN_MS = 1000;

/** How long Shuffle makes its order better, all in all. */
const MOST_BETTERING_MS = 40;
/** A preset swaps photos for about so long, when everybody is wanted and the layout isn't kept. With 1,000 photos, one more look comes on top of it. */
const MOST_SWAPPING_MS = 20;
/** Looking which pictures are still right goes on in the next frame after this long. */
const MOST_CHECKING_MS = 10;
const DISABLED_AT_ONCE = 6;
/** How much of that goes into keeping alike photos apart. Many photos take long to arrange anyway, and there one look is nearly always enough. */
const MOST_APART_MS = { withFew: 25, withMany: 12 };
const MANY_PHOTOS = 100;
const ALL = "All";
const FOR_YOU = "For you";
/** The looks that the person saved. */
const MINE = "Mine";

/** What else can be made of the photos, by a tap in For you. */
export interface IdeaCommands {
  startPhotomosaic(): void;
  /** All photos, on as many pages as usual. */
  spreadOverPages(): void;
  /** Whether this browser can make one. */
  canMakeVideo(choices: CollageChoices): Promise<boolean>;
  /** The line below the collage offers that already, or will again. */
  isSpreadingOffered(): boolean;
  openVideo(): void;
}

const isForLetters = (layout: Layout | undefined) => layout?.kind === "shape" && layout.form === "letters";

interface Preview {
  /** Of the preset, or of the person's own look. The one of a look that is about to be saved has none. */
  readonly id: string;
  readonly name: string;
  readonly group: string;
  readonly item: HTMLElement & { value?: string | null; disabled?: boolean };
  readonly picture: HTMLCanvasElement;
  drawnFor: string;
  /** Whether it was ever drawn, and whether that was on a surface. */
  hasPicture?: boolean;
  isOnSurface?: boolean;
  /** The small things that come with it. Undefined where all stickers stay. */
  readonly things?: NonNullable<CollagePreset["things"]>;
  /** What its wide places were found for, and the layout with them. */
  wideFor: string;
  wideLayout: Layout | undefined;
  /** Its photos form letters, and pressing it once more is for writing others. */
  readonly isForLetters?: boolean;
  /** What choosing it changes, with these photos. */
  changes(photos: readonly Photo[]): Partial<CollageChoices>;
}
/** Of 255. */
const SEE_THROUGH = 240;

/** Presets with the person's own photos in them, Shuffle, and what both of them leave alone. `onLook` runs when one of them chose a look, `onBackground` when that has a background. */
export function createPresetStrip(
  canvas: HTMLCanvasElement, renderer: Renderer, editing: Editing, places: LayoutPlaces, freeform: Freeform, joinDrags: JoinDrags, library: PhotoLibrary, backgrounds: BackgroundPictures,
  cropOf: (photoId: string, chosen: CollageChoices["crops"]) => PhotoCrop | undefined, matchOf: (photoId: string) => PhotoMatch | undefined, alikeTo: AlikePhotos["to"], showEverybody: ShowEverybody, { fitted, fittedForEverybody, inWidePlaces }: Pick<ShowingEverybody, "fitted" | "fittedForEverybody" | "inWidePlaces">, isEverybodyWanted: () => boolean, announce: (text: string) => void,
  /** `requestFrame` is for the next preview. The collage isn't drawn for it. */
  requestFrame: () => void,
  /** Another number when a photomosaic was made. */
  mosaicsMade: () => number, onLook: (by: "preset" | "shuffle") => void, onBackground: () => void,
  /** The colors of other photos were found. */
  onColors: () => void,
  titles: TitleCommands,
  writeLetters: () => void,
  ideaCommands: IdeaCommands,
  isInUse: () => boolean,
): PresetStrip {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const strip = element<HTMLElementTagNameMap["ui-segmented-control"]>("preset-strip");
  const [keepLayout, keepBackground] = ["keep-layout", "keep-background"].map((id) => element<HTMLElementTagNameMap["ui-checkbox"]>(id)) as [Checkbox, Checkbox];
  function createPreview(id: string, name: string, group: string, changes: Preview["changes"]): Preview {
    const item = document.createElement("ui-segmented-control-item");
    item.value = id;
    const picture = document.createElement("canvas");
    const label = document.createElement("span");
    label.textContent = item.ariaLabel = name;
    item.append(picture, label);
    return { id, name, group, item, picture, drawnFor: "", wideFor: "", wideLayout: undefined, changes };
  }
  const presetPreviews = presetsInOrder.map((preset) => {
    const preview = createPreview(preset.id, preset.name, preset.group, (photos) => {
      const changes = chosenPart(lookOf(preset, photosToSuit(photos)));
      return { ...changes, ...finishOf(preset.id, changes) };
    });
    /** Why it fits these photos, below its name in For you. */
    const reason = document.createElement("small");
    preview.item.append(reason);
    return { ...preview, things: preset.things ?? [], isForLetters: isForLetters(preset.layout), reason };
  });
  strip.append(...presetPreviews.map(({ item }) => item));
  let ownPreviews: readonly (Preview & { readonly look: SavedLook })[] = [];
  let previews: readonly Preview[] = presetPreviews;

  const groups = element<HTMLElementTagNameMap["ui-segmented-control"]>("preset-groups");
  groups.append(...[FOR_YOU, ALL, MINE, ...presetGroups].map((group) => {
    const item = document.createElement("ui-segmented-control-item");
    item.value = item.textContent = group;
    return item;
  }));
  /** The same choice where a phone held sideways has no room for all groups. */
  /** Nobody has pressed one yet. */
  let isGroupOpen = false;
  let disablingFrame = 0;
  const keepChoices = createKeepChoices();
  const groupList = element<HTMLSelectElement>("preset-group");
  groupList.append(...[FOR_YOU, ALL, MINE, ...presetGroups].map((group) => new Option(group)));
  groupList.value = ALL;
  groupList.addEventListener("change", () => {
    isGroupOpen = true;
    noteForYou(groupList.value === FOR_YOU);
    groups.value = groupList.value;
    showGroup(groupList.value);
  });
  groups.addEventListener("valuechange", (event) => {
    isGroupOpen = true;
    groupList.value = String(event.detail.value);
    noteForYou(groupList.value === FOR_YOU);
    showGroup(groupList.value);
  });
  const bringIntoSight = (presetId: string | null) => previews.find(({ id, item }) => id === presetId && !item.hidden)?.item.scrollIntoView({ inline: "nearest", block: "nearest" });
  // A phone that is turned has another row, in another place.
  matchMedia("(height <= 520px)").addEventListener("change", () => requestAnimationFrame(() => bringIntoSight(strip.value)));
  const suggestions = createSuggestions(library, () => {
    const samples = samplesOf(library.photosOf(shown.photoIds));
    if (samples.size === colorsOf.size && [...samples.keys()].every((id) => colorsOf.has(id))) return isFindingColors ? undefined : colors;
    findColorsForTexts();
    return undefined;
  }, () => shown.presetId, isInUse, () => {
    if (groups.value !== FOR_YOU) return;
    if (rowShown) {
      // Behind those that are there, which stay where they are.
      showOnlyGroup(FOR_YOU);
      mark();
      isMarkNew = false; // It stays where it is, at the first ones as a rule.
      noteOutdated();
      requestFrame();
      return announce("More presets for your photos");
    }
    ignoreSecondTap(); // They come where nothing was.
    showGroup(FOR_YOU);
    announce("Presets for your photos");
  });
  /** Which six come after the first ones. Others begin with the first of them. */
  let round = 0;
  let finishedLooks: ReadonlyMap<string, Finish> = new Map();
  let finishedFor: unknown;
  /** What For you showed the last time: the first six, all, or nothing yet. */
  let rowShown: readonly SuggestedPreset[] | undefined;
  let canMakeVideo = false;
  /** Only full rounds, so that the row stays as long as it is. */
  const roundCount = () => Math.max(1, Math.floor((suggestions.suggested?.length ?? 0) / SUGGESTED_AT_ONCE) - 1);
  function inRound(all: readonly SuggestedPreset[]): readonly SuggestedPreset[] {
    const from = SUGGESTED_AT_ONCE * (round + 1);
    return [...all.slice(0, SUGGESTED_AT_ONCE), ...all.slice(from, from + SUGGESTED_AT_ONCE)];
  }
  /** What a preset brings besides its own look, while For you shows it so. */
  function finishOf(presetId: string, changes: Partial<CollageChoices>): Partial<CollageChoices> | undefined {
    const finish = groups.value === FOR_YOU ? finishedLooks.get(presetId) : undefined;
    return finish && finishedWith(finish, editing.choices, changes);
  }
  const ideaTiles = createIdeaTiles((idea: Idea) => {
    if (idea.kind === "photomosaic") ideaCommands.startPhotomosaic();
    else if (idea.kind === "video") ideaCommands.openVideo();
    else if (idea.kind === "pages") ideaCommands.spreadOverPages();
    else if (idea.kind === "year") chooseYear(idea.year);
  }, () => {
    round = (round + 1) % roundCount();
    showOnlyGroup(FOR_YOU);
    mark();
    isMarkNew = false; // The new ones are what somebody wants to see.
    const first = presetPreviews.find(({ id }) => id === inRound(suggestions.suggested!)[SUGGESTED_AT_ONCE]!.presetId)!.item;
    first.scrollIntoView({ inline: "start", block: "nearest" });
    if (round === 0) sayBeside("Those were all ideas. These are the first ones again.");
    else announce("Six more ideas");
    noteOutdated();
    requestFrame();
  });
  /** For each set of photos once, so they never change under a finger. The first six are there at once, and until the others follow it says that it looks at the photos. */
  function showSuggested(group: string): readonly string[] {
    const isChosen = group === FOR_YOU;
    const all = isChosen ? suggestions.suggested ?? suggestions.first : undefined;
    if (isChosen) rowShown = all;
    const isLooking = isChosen && !suggestions.suggested;
    if (all && all !== finishedFor) [finishedFor, finishedLooks, round] = [all, finishesFor(all), 0];
    const suggested = all && inRound(all);
    if (suggestions.ideas.some(({ kind }) => kind === "video")) void ideaCommands.canMakeVideo(shown).then((can) => {
      if (can === canMakeVideo) return;
      canMakeVideo = can;
      showIdeas();
    });
    showIdeas(isChosen);
    suggestions.noteWaiting(isLooking);
    strip.toggleAttribute("data-for-you", isChosen);
    strip.toggleAttribute("data-looking", isLooking);
    const lines = new Map<string, string>();
    for (const { presetId } of suggested ?? []) {
      const finish = finishedLooks.get(presetId);
      if (finish && finishedWith(finish, shown, {})) lines.set(presetId, finish.words);
    }
    const others = suggested?.filter(({ presetId }) => !lines.has(presetId)) ?? [];
    linesFor(others, shown).forEach((line, i) => lines.set(others[i]!.presetId, line));
    for (const { id, name, item, reason } of presetPreviews) {
      const words = lines.get(id) ?? "";
      if (reason.textContent !== words) reason.textContent = words;
      item.ariaLabel = words ? `${name}, ${words}` : name;
    }
    const ids = suggested?.map(({ presetId }) => presetId) ?? [];
    // Keys go through them as they are seen.
    const itemOf = new Map(presetPreviews.map(({ id, item }) => [id, item]));
    const first = isChosen ? ids : group === ALL || group === MINE ? [] : presetsIn(group as PresetGroup).map(({ id }) => id);
    const inFront = [...first, ...presetsInOrder.map(({ id }) => id).filter((id) => !first.includes(id))].map((id) => itemOf.get(id)!);
    const items = new Set<Element>(inFront);
    const moved = [...strip.children].filter((item) => items.has(item)).findIndex((item, i) => item !== inFront[i]);
    if (moved >= 0) myLooks.open.before(...inFront.slice(moved)); // The others keep the focus.
    return ids;
  }
  const idsInAll: ReadonlySet<string> = new Set(presetsInAll.map(({ id }) => id));
  const onlyInGroup = presetPreviews.filter(({ id }) => !idsInAll.has(id));
  /** One of those that is in use, or was when All was opened. It stays while somebody looks at the row. */
  let alsoInAll: string | undefined;
  /** At the end of All. It leads to Calm, where some of the others are. */
  const moreInGroups = Object.assign(document.createElement("button"), { type: "button", id: "more-in-groups" });
  moreInGroups.addEventListener("click", () => {
    const isLeft = ({ id }: { readonly id: string }) => !idsInAll.has(id) && id !== alsoInAll;
    const group = "Calm";
    const first = presetsIn(group).find(isLeft)!; // At most one of them is in use.
    groups.value = groupList.value = group;
    showGroup(group);
    const item = presetPreviews.find(({ id }) => id === first.id)?.item;
    item?.scrollIntoView({ inline: "nearest", block: "nearest" });
    item?.focus({ preventScroll: true });
  });
  const noteAlsoInAll = () => (alsoInAll = onlyInGroup.find(({ id }) => id === shown.presetId)?.id);
  function showIdeas(isChosen = groups.value === FOR_YOU): void {
    const isReady = isChosen && suggestions.suggested !== undefined;
    ideaTiles.show(isReady ? suggestions.ideas.filter(({ kind }) => ({ video: canMakeVideo, photomosaic: !photomosaicIn(shown), pages: !shown.pages && !ideaCommands.isSpreadingOffered(), year: true })[kind]) : [], isReady && roundCount() > 1, areToolsReady);
  }
  void toolsReady.then(() => showIdeas());
  function showOnlyGroup(group: string): void {
    const suggested = showSuggested(group);
    for (const { id, group: own, item } of [...presetPreviews, ...ownPreviews]) {
      item.hidden = !(group === FOR_YOU ? suggested.includes(id) : group === ALL ? own === MINE || idsInAll.has(id) || id === alsoInAll : own === group);
      if (!item.hidden && item.disabled) item.disabled = false; // It can be pressed at once.
    }
    letKeysGoPastHidden();
    const left = onlyInGroup.filter(({ id }) => id !== alsoInAll);
    moreInGroups.hidden = group !== ALL;
    moreInGroups.textContent = `${left.length} more in the groups`;
    moreInGroups.ariaLabel = `${left.length} more in the groups ${new Intl.ListFormat("en").format(presetGroups.filter((name) => left.some(({ group }) => group === name)))}`;
    myLooks.save.hidden = myLooks.open.hidden = group !== MINE;
    myLooks.hint.hidden = group !== MINE || ownPreviews.length > 0;
  }
  /** Keys go past a disabled one. Each takes the row a moment, and there are more than a hundred, so it is a few in each frame, or all as soon as somebody presses a key. */
  function letKeysGoPastHidden(most = DISABLED_AT_ONCE): void {
    cancelAnimationFrame(disablingFrame);
    const hidden = [...presetPreviews, ...ownPreviews].filter(({ item }) => item.hidden && !item.disabled);
    for (const { item } of hidden.slice(0, most)) item.disabled = true;
    if (hidden.length > most) disablingFrame = requestAnimationFrame(() => letKeysGoPastHidden());
  }
  addEventListener("keydown", () => letKeysGoPastHidden(Infinity), { capture: true });
  function showGroup(group: string): void {
    if (group === ALL) noteAlsoInAll();
    showOnlyGroup(group);
    mark();
    strip.scrollLeft = 0;
    // On a phone held sideways, all around the strip scrolls with it.
    [...strip.children].find((item) => !(item as HTMLElement).hidden)?.scrollIntoView({ inline: "nearest", block: "nearest" });
    [...groups.children].find((item) => item.textContent === group)?.scrollIntoView({ inline: "center", block: "nearest" }); // So the ones beside it are in sight.
    if (group === FOR_YOU) isMarkNew = false; // It begins with what fits best, also when the preset in use is further along.
    else bringIntoSight(strip.value);
    noteOutdated();
    requestFrame();
  }
  // The end fades only while more of them follow.
  const noteMore = () => groups.toggleAttribute("data-more", groups.scrollLeft + groups.clientWidth < groups.scrollWidth - 1);
  groups.addEventListener("scroll", noteMore, { passive: true });
  new ResizeObserver(noteMore).observe(groups);
  let [hasNewWidths, scrolledAt, broughtTo] = [false, -Infinity, -1];
  let stillTimer: ReturnType<typeof setTimeout> | undefined;
  strip.addEventListener("scroll", () => {
    if (strip.scrollLeft !== broughtTo) scrolledAt = performance.now(); // Else it was `keepInSight`.
  }, { passive: true });
  new ResizeObserver(keepInSight).observe(strip);
  /** Those in sight first, then the ones beside them. The others of a group follow while nobody does anything, so they are there when somebody scrolls. */
  function previewsInTurn(): { readonly preview: Preview; readonly isNear: boolean }[] {
    const shown = previews.filter((preview) => (preview === unsaved ? myLooks.isSaving : !preview.item.hidden));
    if (strip.hasAttribute("data-for-you")) shown.sort((one, other) => [...strip.children].indexOf(one.item) - [...strip.children].indexOf(other.item));
    const box = strip.getBoundingClientRect(), left = Math.max(0, box.left), right = Math.min(innerWidth, box.right); // On a phone held sideways the strip goes past the screen.
    const turns = shown.map((preview) => {
      if (preview === unsaved) return { preview, isNear: true, turn: 0 }; // Beside the name, and not in the row.
      const { left: start, right: end } = preview.item.getBoundingClientRect();
      const away = end > start ? Math.max(left - end, start - right) : Infinity; // Nothing of the row shows while a look gets its name on a phone held sideways.
      return { preview, isNear: away < NEAR, turn: away < 0 ? 0 : away < NEAR ? 1 : 2 };
    });
    // Without a graphics card, a surface takes seconds. At first its preview has only the color, and the others beside it don't wait for more.
    const waits = ({ hasPicture = false, isOnSurface = false }: Preview) => hasPicture && isOnSurface;
    return turns.sort((one, other) => one.turn - other.turn || Number(waits(one.preview)) - Number(waits(other.preview)));
  }

  const myLooks = createMyLooks(editing, announce, showOwn, showInMine, (id) => previews.find((preview) => preview.id === id)?.picture);
  function showInMine(id: string): void {
    if (groups.value !== MINE) {
      groups.value = groupList.value = MINE;
      showGroup(MINE);
    }
    show(editing.choices);
    previews.find((preview) => preview.id === id)?.item.scrollIntoView({ inline: "nearest", block: "nearest" });
  }
  /** The collage as it is, beside the name that it gets. In Freeform, the look is that of the layout it started from. */
  const unsaved: Preview = { id: "", name: "", group: MINE, item: myLooks.picture, picture: myLooks.picture, drawnFor: "", wideFor: "", wideLayout: undefined, changes: () => ({ isFreeform: false }) };
  strip.prepend(myLooks.save, myLooks.hint);
  strip.append(myLooks.open, moreInGroups, ...ideaTiles.all);

  /** Those that stay keep their picture. */
  function showOwn(): void {
    const before = new Map(ownPreviews.map((preview) => [preview.id, preview]));
    ownPreviews = myLooks.looks.map((look) => {
      const last = before.get(look.id);
      return last?.look.stored === look.stored ? last : { ...createPreview(look.id, look.name, MINE, () => changesFrom(look, editing.choices, editing.choices.photoIds.length)), look, things: [] };
    });
    for (const { id, item } of before.values()) if (!ownPreviews.some((preview) => preview.item === item && preview.id === id)) item.remove();
    for (const { item } of ownPreviews.toReversed()) if (myLooks.hint.nextElementSibling !== item) myLooks.hint.after(item);
    if (myLooks.isSaving) unsaved.drawnFor = "";
    previews = [unsaved, ...ownPreviews, ...presetPreviews];
    void loadTextFonts(myLooks.looks.flatMap(({ choices }) => (choices.texts ?? []).map(({ font }) => ({ font, words: editing.choices.texts.map(({ words }) => words).join("") })))).catch(() => undefined); // Or their letters would come after the look.
    showOnlyGroup(String(groups.value ?? ALL));
    if (editing.choices.photoIds.length > 0) show(editing.choices);
  }
  const noteMoved = () => {
    if (!isOutdated && [...upToDate.values()].includes("color")) isOutdated = true;
    if (isOutdated) requestFrame();
  };
  element("presets").addEventListener("scroll", noteMoved, { capture: true, passive: true });
  new ResizeObserver(noteMoved).observe(strip);

  const titleOffer = createTitleOffer(library, titles, () => bringIntoSight(strip.value));
  const note = element("nothing-new-note");
  let noteTimer: number | undefined;
  let shown = editing.choices;
  /** The photos in the previews: the first ones, in the collage's order. With this few photos, the big one here is the big one there. */
  let sample: readonly Photo[] = [];
  let colors: readonly PhotoColor[] = [];
  let colorsOf: ReadonlySet<string> = new Set();
  let isFindingColors = false;
  let colorsFoundFor: readonly string[] | undefined;
  let isOutdated = false;
  /** Whether that is so for one in sight or beside those. */
  let isNearOutdated = false;
  /** Those found up to date since the last change, so that each of the others doesn't look at them again. A surface out of sight has only its color. */
  const upToDate = new Map<Preview, "whole" | "color">();
  let upToDateFor = "";
  /** Runs while changes follow each other. */
  let pause: number | undefined;
  /** Previews in sight on their way from the graphics card, and colors from the worker. */
  let underway = 0;
  let underwayFar = 0;
  let isReading = false;
  /** The mark went elsewhere without a press on the row, such as when a collage opens again or by Undo. Its place may not be known yet, so the next frame brings it into sight. */
  let isMarkNew = false;

  const photosToSuit = (photos: readonly Photo[]): PhotosToSuit => {
    const { width, height } = canvasOf(editing.choices.size);
    return { ids: photos.map(({ id }) => id), count: editing.choices.photoIds.length, colors, isWide: width > height * WIDE };
  };

  /** The look without what stays as it is. */
  function chosenPart({ layout, gap, margin, spacesFrom, corners, cornersFrom, photoStyle, background, patternOnTop }: CollageLook): Partial<CollageChoices> {
    return { ...withoutFormerLook(editing.choices), corners, cornersFrom, photoStyle, ...(editing.choices.keepLayout ? {} : { layout, gap, margin, spacesFrom, isFreeform: false, arrangement: freeform.kept }), ...(editing.choices.keepBackground ? {} : { background, patternOnTop: patternOnTop ?? null }) };
  }

  /** The stickers with this preset: its own small things instead of those of the one before. They lie on what it lies on, so they only come with its layout and background. */
  function stickersWith(things: Preview["things"], idOf: (i: number) => string): readonly CollageSticker[] {
    const { stickers, keepLayout, keepBackground } = editing.choices;
    if (!things || (keepLayout && keepBackground)) return stickers;
    const others = withoutThings(stickers);
    if (keepLayout || keepBackground) return others;
    return things.reduce((all, { drawing, color }, i) => addSticker(all, { id: idOf(i), drawing, x: 0, y: 0, size: 0.1, angle: 0, color: color ?? colorOf(stickerDrawings[drawing].color), findsPlace: true, fromPreset: true }), others);
  }
  /** Beside the photos. Off faces and texts they go once the collage is shown. */
  const withPlaces = (stickers: readonly CollageSticker[], { collage, tiles }: PlacedCollage) => {
    const things = stickers.filter(({ fromPreset }) => fromPreset);
    return things.length === 0 ? stickers : [...withoutThings(stickers), ...lyingCode()!.placeThings(things, around({ collage, tiles }))];
  };
  const around = ({ collage, tiles }: PlacedCollage) => ({ canvas: collage.canvas, ...tiles, taken: [] });
  /** The small things of the preview that is drawn next. Finding their places takes several frames, so that the page doesn't stop. */
  let lying: { readonly drawnFor: string; readonly steps: ReturnType<NonNullable<ReturnType<typeof lyingCode>>["placeThingsInSteps"]> } | undefined;

  /** The same, with room left around few photos where that keeps faces and hair whole. */
  const fittedPart = (chosen: Partial<CollageChoices>): Partial<CollageChoices> => (chosen.layout ? { ...chosen, layout: fitted({ ...editing.choices, ...chosen }) } : chosen);

  /** Looked for again only when something changed that counts, because each preview asks at every drawing. */
  function widePreview(preview: Preview, chosen: Partial<CollageChoices>, sample: readonly Photo[], sampleNow: string): Partial<CollageChoices> {
    if (chosen.layout?.kind !== "grid") return chosen;
    const { size, texts } = editing.choices;
    const wideFor = JSON.stringify([sampleNow, chosen.layout, chosen.gap, chosen.margin, chosen.photoStyle, size, texts]);
    if (preview.wideFor !== wideFor) [preview.wideFor, preview.wideLayout] = [wideFor, widePart({ ...chosen, photoIds: sample.map(({ id }) => id) }).layout];
    return { ...chosen, layout: preview.wideLayout! };
  }

  /** What changes so that everybody is shown, if anything. */
  function changesFor(choices: CollageChoices): Partial<CollageChoices> {
    const { layout, photoIds, placesTaken, largePhotoIds } = fittedForEverybody(choices, MOST_SWAPPING_MS);
    return { ...(layout !== choices.layout && { layout }), photoIds, placesTaken, largePhotoIds };
  }

  /** The same, with wide places for groups in a grid. */
  const widePart = (chosen: Partial<CollageChoices>): Partial<CollageChoices> => (chosen.layout ? { ...chosen, layout: inWidePlaces({ ...editing.choices, ...chosen }).layout } : chosen);

  function placedWell(choices: CollageChoices): CollageChoices {
    if (choices.keepLayout) return choices;
    const inWide = inWidePlaces(choices);
    return isEverybodyWanted() ? { ...inWide, ...changesFor(inWide) } : { ...inWide, layout: fitted(inWide) };
  }

  let lastChosen = { presetId: "", at: 0 };
  const isJustChosen = (presetId: string) => lastChosen.presetId === presetId && performance.now() - lastChosen.at < JUST_CHOSEN_MS;
  let lastPressed = "";
  /** The previews on a surface are drawn once they can be. */
  let asksForLying = false;
  /** The preset that is chosen once it can be placed. */
  let waitsFor = "";

  /** Whether the collage has the preset now. It is refused when all that it chooses is chosen already, and nobody would see why nothing happens. */
  function choose(presetId: string, event: Event | undefined): boolean {
    const preview = previews.find(({ id }) => id === presetId)!;
    const { choices } = editing;
    const isPressedAgain = lastPressed === presetId;
    lastPressed = presetId;
    const look = widePart(preview.changes(library.photosOf(choices.photoIds))), chosen = fittedPart(look);
    if (choices.keepLayout && choices.keepBackground && isSame({ ...choices, ...chosen, cornersFrom: choices.cornersFrom, fromLook: choices.fromLook }, choices)) {
      // The browser also counts two quick taps on two presets as one double tap, when the row moved in between.
      const isDoubleClick = isPressedAgain && event instanceof MouseEvent && event.detail > 1;
      if (!isJustChosen(presetId) && !isDoubleClick) sayBeside("With Keep layout and Keep background on, this preset changes nothing.");
      return false;
    }
    const isOnSurface = hasPrints({ ...choices, ...look }) || (preview.things?.length ?? 0) > 0;
    waitsFor = isOnSurface && !lyingCode() ? presetId : "";
    if (waitsFor) {
      void askForLying().then(() => waitsFor === presetId && editing.choices.presetId === choices.presetId && choose(presetId, undefined));
      return false;
    }
    const next: Partial<CollageChoices> = { ...(!choices.keepLayout && isEverybodyWanted() ? { ...look, ...changesFor(withOwnLetters({ ...choices, ...look })) } : chosen), presetId };
    const stickers = stickersWith(preview.things, () => crypto.randomUUID());
    editing.change("Preset", { ...next, stickers: stickers.some(({ fromPreset }) => fromPreset) ? withPlaces(stickers, placed({ ...choices, ...next })) : stickers });
    lastChosen = { presetId, at: performance.now() };
    onLook("preset");
    if (!editing.choices.keepBackground) onBackground();
    show(editing.choices);
    isMarkNew = false;
    // Under a pointer it stays where it is, so that a double click is one on the same preset.
    if (!(event instanceof MouseEvent && event.detail > 0)) bringIntoSight(presetId);
    crowded = undefined;
    hint = !choices.keepLayout && hintNow() ? "due" : undefined;
    isHintReady = false;
    return true;
  }
  /** Big number with these digits, as if somebody had written them. */
  function chooseYear(year: number): void {
    const { choices } = editing;
    const preset = collagePresets.find(({ id }) => id === "big-number")!;
    const chosen = chosenPart(lookOf(preset, photosToSuit(library.photosOf(choices.photoIds))));
    const { example: _, ...layout } = preset.layout as Extract<Layout, { kind: "shape" }>;
    const look = { ...chosen, gap: preset.gap, margin: preset.margin, isFreeform: false, layout: { ...layout, words: `${year}` } };
    editing.change("Preset", { ...(isEverybodyWanted() ? { ...look, ...changesFor({ ...choices, ...look }) } : fittedPart(look)), presetId: preset.id, stickers: withoutThings(choices.stickers) }); // Those of the preset before. Big number has none.
    onLook("preset");
    if (!editing.choices.keepBackground) onBackground();
    show(editing.choices);
    isMarkNew = false;
    announce(`Your photos form ${year}`);
  }
  joinDrags(strip, "Preset");
  strip.addEventListener("valuechange", (event) => {
    if (!choose(String(event.detail.value), event.detail.event)) event.preventDefault(); // So the mark stays where it is.
  });
  // The marked preset can give something else by now: other photos have come, or it was chosen with a Keep box on.
  const chooseAgain = (event: Event) => {
    const item = (event.target as HTMLElement).closest("ui-segmented-control-item");
    if (!item || item.value !== markedBefore) return;
    const preview = previews.find((preview) => preview.item === item)!;
    const now = editing.choices, next = { ...now, ...preview.changes(library.photosOf(now.photoIds)) }; // The background can have been kept until now.
    // Letters from an older Quilto stand as they did then, but the preview shows them as they would be today.
    const isAsShown = isSame(next.background, now.background) && isSame(waysOf(next), waysOf(now));
    if (!preview.isForLetters || !isForLetters(shapeIn(now)) || !isAsShown) choose(item.value, event);
    else if (!isJustChosen(item.value)) {
      event.preventDefault(); // Or a space would be written.
      writeLetters();
    }
  };
  // The strip marks another preset during the same click, and that one is chosen already.
  let markedBefore = strip.value;
  for (const press of ["click", "keydown"] as const) strip.addEventListener(press, () => (markedBefore = strip.value), { capture: true });
  strip.addEventListener("click", chooseAgain);
  strip.addEventListener("keydown", (event) => {
    if (event.key === " " || event.key === "Enter") chooseAgain(event);
  });
  element("shuffle").addEventListener("click", () => {
    const end = performance.now() + MOST_BETTERING_MS;
    const { choices } = editing;
    const photos = library.photosOf(choices.photoIds);
    const large = largeInFront(choices.photoIds, choices.largePhotoIds);
    const keep = { layout: choices.keepLayout, background: choices.keepBackground, large: large.length > 0 };
    const keepsPlaces = choices.isFreeform && choices.keepLayout; // The person put each photo where it is.
    // The space between photos means nothing then, so it mustn't keep them from getting round corners.
    const mosaic = choices.keepLayout ? photomosaicIn(choices) : undefined;
    const gap = keepsPlaces ? Math.max(1, gapFor(choices, photos.length)) : gapFor(choices, photos.length);
    const staying = [...choices.lockedPhotoIds, ...large];
    waitsFor = "";
    const look = (): ReturnType<typeof shuffledLook> => {
      const found = shuffledLook({ ...choices, gap }, photosToSuit(photos), keep, Math.random);
      return hasPrints(found) && !lyingCode() ? look() : found; // Another one can be shown at once.
    };
    // The order of the photos doesn't count in a photomosaic, and it has no shadows, frames or corners from a preset.
    const shuffled = (): Partial<CollageChoices> => mosaic ? { ...withoutFormerLook(choices), layout: { ...mosaic, seed: Math.floor(Math.random() * 1_000_000) }, ...(!keep.background && { background: look().background, patternOnTop: null }) } : ({
      ...chosenPart(look()),
      ...(keepsPlaces ? {} : { photoIds: shuffledPhotos(choices.photoIds, staying, Math.random), placesTaken: {}, replacedShapes: {} }),
    });
    const before = placed(choices);
    const isSeen = (changed: Partial<CollageChoices>) => looksDifferent(before, placed({ ...choices, ...changed }), isSeeThrough);
    let next = shuffled();
    // A look can differ in what nobody sees, like the corners of hexagons.
    let isNew = mosaic !== undefined || isSeen(next);
    for (let i = 0; i < 50 && !isNew; i++) isNew = isSeen((next = shuffled()));
    if (!isNew) return sayBeside(keep.background ? "With these boxes on, Shuffle finds nothing new." : "With Keep layout on, Shuffle finds nothing new that would show.");
    if (!keepsPlaces && !mosaic) {
      next = withAlikeApart(next, staying, isSeen, end);
      // It has the last word: a person who is cut off is worse than two photos that look alike.
      const { photoIds, placesTaken, largePhotoIds } = showEverybody({ ...choices, ...next, arrangement: null }, end - performance.now());
      const withEverybody = { ...next, photoIds, placesTaken, largePhotoIds };
      if (photoIds !== next.photoIds && isSeen(withEverybody)) next = withEverybody;
    }
    editing.change("Shuffle", keep.layout && keep.background ? next : { ...next, stickers: withoutThings(choices.stickers) });
    const isDateOrderOff = isByDate(choices) && choices.keepLayout && !isByDate(editing.choices);
    onLook("shuffle");
    if (!keep.background) onBackground();
    if (isDateOrderOff) sayBeside(DATE_ORDER_OFF);
    else announce("Shuffled");
  });

  /** Photos that look alike get others between them. Without any, or before they are known, it stays as it is. */
  function withAlikeApart(shuffled: Partial<CollageChoices>, staying: readonly string[], isSeen: (changed: Partial<CollageChoices>) => boolean, latestEnd: number): Partial<CollageChoices> {
    const { photoIds } = editing.choices;
    if (!photoIds.some((id) => alikeTo(id))) return shuffled;
    const end = Math.min(latestEnd, performance.now() + (photoIds.length < MANY_PHOTOS ? MOST_APART_MS.withFew : MOST_APART_MS.withMany));
    const hasTime = () => performance.now() < end;
    const placedAs = (photoIds: readonly string[]) => placed({ ...editing.choices, ...shuffled, photoIds }).tiles;
    let [best, fewest] = [shuffled, Infinity];
    let order = shuffled.photoIds!;
    // With few photos, some orders leave no way to get them apart, or only the one that is there already.
    do {
      const { photoIds: apart, pairsBeside } = photosKeptApart(order, placedAs, alikeTo, new Set(staying), hasTime);
      const next = { ...shuffled, photoIds: apart };
      if (pairsBeside < fewest && isSeen(next)) [best, fewest] = [next, pairsBeside];
      order = shuffledPhotos(photoIds, staying, Math.random);
    } while (fewest > 0 && hasTime());
    return best;
  }

  function placed(choices: CollageChoices): PlacedCollage {
    const photos = photosInPlaces(library.photosOf(choices.photoIds), choices);
    const collage = drawnCollage(choices, photos.length, choices.isFreeform);
    // Which photo goes where in a photomosaic takes time to find out. Here only that it is one counts.
    if (photomosaicIn(choices)) return { collage, tiles: placeLayout(photos, collage) };
    return { collage, tiles: choices.isFreeform ? placeTiles(freeform.arrangement, collage.canvas) : places.place(photos, choices) };
  }

  /** An arrangement can have started from another layout than the one that is chosen now. */
  function drawnCollage(choices: CollageChoices, photoCount: number, isArranged: boolean): Collage {
    const collage = collageFrom(choices, photoCount);
    return isArranged ? { ...collage, outline: freeform.arrangement.outline ?? "rectangle" } : collage;
  }

  /** By the sample. Shuffle asks for each of its tries. */
  const seeThrough = new WeakMap<Thumbnail, boolean>();
  /** So the background shows behind it. As long as that isn't known, it counts as if. */
  function isSeeThrough(photoId: string): boolean {
    const sample = library.pictureOf(photoId)?.sample;
    if (!sample) return true;
    if (!seeThrough.has(sample)) seeThrough.set(sample, sample.pixels.some((value, i) => i % 4 === 3 && value < SEE_THROUGH));
    return seeThrough.get(sample)!;
  }

  function sayBeside(text: string): void {
    note.textContent = text;
    note.hidden = false;
    clearTimeout(noteTimer);
    noteTimer = window.setTimeout(hideNote, NOTE_MS);
    announce(text);
  }
  function hideNote(): void {
    note.hidden = true;
    if (hint === "shown") hint = undefined;
  }

  /** How many photos the chosen look is best with, or that a size has no room for all texts. It is due until it can be said, and waits while a note with buttons is in its place. */
  let hint: "due" | "shown" | undefined;
  /** It is known by now whether the new look needs a note about people. */
  let isHintReady = false;
  /** The choices in which there is no room, as long as size and texts stay. */
  let crowded: Pick<CollageChoices, "size" | "texts"> | undefined;
  const hintNow = () => (crowded?.size === editing.choices.size && crowded.texts === editing.choices.texts ? "Not enough room for all texts in this size" : noteForFew(editing.choices, editing.choices.photoIds.length));
  const notesWithButtons = [...note.parentElement!.querySelectorAll<HTMLElement>(":scope > .message:not([role=toolbar])")];
  function sayHint(): void {
    const says = hintNow();
    if (hint !== "due" || notesWithButtons.some(isShown)) return;
    hint = undefined;
    if (!says) return; // There are more photos by now, or they form something else.
    sayBeside(says);
    hint = "shown";
  }
  const notesComeAndGo = new MutationObserver(() => {
    if (hint === "shown" && notesWithButtons.some(isShown)) {
      hideNote();
      hint = "due";
    } else if (isHintReady) sayHint();
  });
  for (const other of notesWithButtons) notesComeAndGo.observe(other, { attributeFilter: ["hidden"] });

  keepLayout.addEventListener("checkedchange", (event) => editing.change("Keep layout", { keepLayout: event.detail.value === true }));
  keepBackground.addEventListener("checkedchange", (event) => editing.change("Keep background", { keepBackground: event.detail.value === true }));
  turnWheelSideways(strip);
  turnWheelSideways(groups);

  function show(choices: CollageChoices): void {
    if (choices !== shown && !isOnlyLaid(choices, shown) && !(hint === "shown" && hintNow() === note.textContent)) hideNote(); // Found faces can move photos while it is there.
    const hasOtherFinish = shown.adjustments !== choices.adjustments || shown.lightAndShadow !== choices.lightAndShadow || shown.collageFrame !== choices.collageFrame;
    const keepsOthers = shown.keepLayout !== choices.keepLayout || shown.keepBackground !== choices.keepBackground;
    shown = choices;
    if (groups.value === FOR_YOU && suggestions.suggested && (keepsOthers || hasOtherFinish)) showSuggested(FOR_YOU); // They stay, but not all reasons.
    else showIdeas();
    goOnSuggesting();
    keepChoices.show(choices);
    if (keepLayout.checked !== choices.keepLayout) keepLayout.checked = choices.keepLayout;
    if (keepBackground.checked !== choices.keepBackground) keepBackground.checked = choices.keepBackground;
    mark();
    setText(element("preset-name"), [...previews, ...collagePresets].find(({ id }) => id === choices.presetId)?.name ?? "Your own mix"); // Also of one that isn't offered any more.
    myLooks.showChosen(choices.presetId);
    if (titleOffer.show(choices)) bringIntoSight(choices.presetId); // The row is shorter now.
    keepRoom(choices);
    noteOutdated();
    wait();
  }

  /** For you shows it with a light, a filter or a frame that the collage doesn't have. Not where the person chose another. */
  function isUnfinished(presetId: string): boolean {
    const finish = groupList.value === FOR_YOU ? finishedLooks.get(presetId) : undefined;
    return finish !== undefined && finishedWith(finish, shown, {}) !== undefined && !hasFinish(finish, shown);
  }

  /** The row can't mark a preset of another group, and would leave the mark where it was. */
  function mark(): void {
    // Undo or a kept collage can bring one that isn't in the row.
    if ((groups.value ?? ALL) === ALL && shown.presetId !== alsoInAll && onlyInGroup.some(({ id }) => id === shown.presetId)) {
      noteAlsoInAll();
      showOnlyGroup(ALL);
    }
    const id = previews.find(({ id, item }) => id === shown.presetId && !item.hidden && !isUnfinished(id))?.id ?? null;
    if (strip.value === id) return;
    strip.value = id;
    isMarkNew = true;
  }

  /** The chosen one, once the others beside it are wider or narrower. On a phone, the row is hidden behind the sizes until then. It never moves under a finger, but once that is done. */
  function keepInSight(): void {
    clearTimeout(stillTimer);
    if (!hasNewWidths || strip.clientWidth === 0) return;
    const wait = scrolledAt + STILL_SCROLLING_MS - performance.now();
    if (wait > 0) {
      stillTimer = setTimeout(keepInSight, wait);
      return;
    }
    hasNewWidths = false;
    bringIntoSight(strip.value);
    broughtTo = strip.scrollLeft;
  }

  /** All previews have the shape of the collage at once, and their pictures follow one by one. So the row never moves under somebody who is about to press one. */
  function keepRoom({ size }: CollageChoices): void {
    const canvas = canvasOf(size);
    const height = Math.round(PREVIEW_HEIGHT * devicePixelRatio);
    const row = strip.parentElement!; // The picture beside the name of a look has that shape, too.
    const [before, ratio] = [row.style.getPropertyValue("--preview-ratio"), `${Math.max(1, Math.round((height * canvas.width) / canvas.height))} / ${height}`];
    if (ratio === before) return;
    row.style.setProperty("--preview-ratio", ratio);
    hasNewWidths = before !== "";
    keepInSight();
  }

  function goOnSuggesting(): void {
    suggestions.goOn(shown.photoIds);
    if (groups.value !== FOR_YOU || suggestions.suggested || suggestions.first === rowShown) return;
    if (!rowShown) ignoreSecondTap();
    showGroup(FOR_YOU); // Other photos.
  }

  function drawAllAgain(): void {
    for (const preview of previews) preview.drawnFor = "";
    show(editing.choices);
  }

  function wait(): void {
    if (!isOutdated) return;
    clearTimeout(pause);
    pause = window.setTimeout(() => {
      pause = undefined;
      requestFrame();
    }, PAUSE_MS);
  }

  /** On a phone held sideways, the name of a look takes the place of the row. */
  const isInSight = () => isShown(strip) || myLooks.isSaving;

  function drawNext(): void {
    // With Keep layout on, previews follow the sliders, but only once they are let go.
    const { gesture } = editing.history;
    if (!isOutdated || (gesture && !isTyping(gesture.label))) return; // Typing can take minutes, so there a pause is enough.
    // On a narrow screen the settings can be in its place. The frame after it comes back draws them.
    if (!isInSight()) {
      findColorsForTexts();
      return;
    }
    if (isMarkNew) previews.find(({ item }) => item.value === strip.value)?.item.scrollIntoView({ inline: "center", block: "nearest" });
    isMarkNew = false;
    // Nothing can be drawn now. The frame after that changes comes back here.
    if (library.isBringingBack || canvas.width === 0 || canvas.height === 0 || canvas.getContext("webgl2")?.isContextLost()) return;
    const photos = photosInPlaces(library.photosOf(photoIdsOnPage(shown)), shown);
    const isImporting = library.progress.total > 0;
    if (photos.length === 0) return;
    const isArranged = shown.isFreeform && shown.keepLayout;
    const keepsMosaic = shown.keepLayout && photomosaicIn(shown) !== undefined;
    const keepsPlaces = isArranged || keepsMosaic; // Then a preview has all photos.
    // While photos are still arriving, some land between the first ones. Previews wait with those until the import is done.
    if (keepsPlaces) sample = photos;
    else if (!isImporting || sample.length < PHOTOS_IN_PREVIEW || !isInOrder(sample, photos)) {
      const others = withoutEdges(photos, shown);
      sample = [...others.slice(0, PHOTOS_IN_PREVIEW), ...(others === photos ? [] : photos.filter((photo) => !others.includes(photo)))];
    }
    if (isImporting && !sample.every(({ id }) => library.hasThumbnail(id))) return;
    const samples = samplesOf(photos);
    // While photos are still arriving, the first ones have to do.
    const hasColors = isImporting ? [...samples.keys()].some((id) => colorsOf.has(id)) : samples.size === colorsOf.size && [...samples.keys()].every((id) => colorsOf.has(id));
    if (!hasColors) {
      void findColors(samples);
      return;
    }
    // Only the drawing waits. A preset that is clicked meanwhile needs the colors.
    if (pause !== undefined) return;
    if (isReading) return; // One at a time, because in Firefox reading one waits for all that are drawn.
    const sampleNow = JSON.stringify([isArranged ? freeform.arrangement : keepsMosaic ? mosaicsMade() : sample, sample.map(({ id }) => [cropOf(id, shown.crops), shown.ownAdjustments[id], matchOf(id)])]);
    const allNow = JSON.stringify([sampleNow, devicePixelRatio, loadedFileCount(), hasLaterStickers()]);
    if (upToDateFor !== allNow) upToDate.clear();
    upToDateFor = allNow;
    const startedAt = performance.now();
    for (const { preview, isNear } of previewsInTurn()) {
      const has = upToDate.get(preview);
      if (has === "whole" || (has && !isNear)) continue;
      if (performance.now() - startedAt > MOST_CHECKING_MS) return requestFrame();
      if (isNearOutdated !== isNear) {
        isNearOutdated = isNear;
        showBusy();
      }
      if (!isNear && (isImporting || isInUse() || underway > 0)) return; // Scrolling to it, the next pause, or the last one in sight comes back here.
      const chosen = withOwnLetters(withTitlesFollowing({ ...shown, ...fittedPart(widePreview(preview, preview.changes(sample), sample, sampleNow)) }, shown));
      // As wide next to the photos as in the collage, where they are smaller. So as much of the background shows.
      const choices = { ...chosen, gap: Math.round(gapFor(chosen, shown.photoIds.length) * Math.sqrt(shown.photoIds.length / sample.length)) };
      const { background } = choices, hasColorOnly = background.kind === "surface" && !(isNear && preview.hasPicture);
      const inColor = hasColorOnly ? drawnCollage({ ...choices, background: { kind: "solid", color: background.color, grain: 0 } }, sample.length, isArranged) : undefined;
      const finished = drawnCollage(choices, sample.length, isArranged), collage = inColor ?? finished;
      if (!lyingCode() && (hasPrints(choices) || preview.things?.length)) {
        if (!asksForLying) void askForLying().then(() => {
          noteOutdated();
          requestFrame();
        });
        asksForLying = true;
        continue;
      }
      const texts = textsOnPage(choices);
      const { lightAndShadow: light } = choices;
      const shade = light && shadeSheet(light.kind);
      if (light && !shade) void loadSmallShade(light.kind).then(() => {
        noteOutdated();
        requestFrame();
      }, () => undefined); // Without it, the picture is there without the light.
      let stickers = stickersWith(preview.things, (i) => `${i}`);
      void loadStickers(stickers).catch(() => {}); // They are asked for again with the next change.
      const frame = frameIn(choices), whole = wholeCanvas(collage);
      const finishedFor = JSON.stringify([finished, frame, texts, stickers, light, light && !shade, devicePixelRatio, (texts.length > 0 || frameAsText(frame).length > 0 || stickers.some(({ words }) => words)) && loadedFileCount(), stickers.length > 0 && hasLaterStickers(), frame && isFrameDrawable(frame)]) + sampleNow;
      const drawnFor = hasColorOnly ? `color ${finishedFor}` : finishedFor;
      if (preview.drawnFor === drawnFor || preview.drawnFor === finishedFor) {
        upToDate.set(preview, preview.drawnFor === finishedFor ? "whole" : "color");
        continue;
      }
      const drawn = edgesOf(shown).left && !edgesOf(choices).left ? sample.filter(({ id }) => shown.photoIds.includes(id)) : sample; // The one that comes over isn't in other layouts.
      if (!isArranged && !places.prepare(drawn, choices)) return requestFrame();
      if (stickers.some(({ fromPreset }) => fromPreset)) {
        if (lying?.drawnFor !== drawnFor) lying = { drawnFor, steps: lyingCode()!.placeThingsInSteps(stickers.filter(({ fromPreset }) => fromPreset), around({ collage, tiles: isArranged ? placeTiles(freeform.arrangement, collage.canvas) : places.place(drawn, choices) })) };
        const until = performance.now() + PLACE_FOR_MS;
        let step = lying.steps.next();
        while (!step.done && performance.now() < until) step = lying.steps.next();
        if (!step.done) return requestFrame();
        lying = undefined;
        stickers = [...withoutThings(stickers), ...step.value];
      }
      preview.drawnFor = drawnFor;
      preview.hasPicture = true;
      preview.isOnSurface = background.kind === "surface";
      const height = Math.round(PREVIEW_HEIGHT * devicePixelRatio);
      const placed = isArranged ? withComing(placeTiles(freeform.arrangement, collage.canvas), shown, sample) : places.place(drawn, choices);
      drawAndRead(isNear, collage, placed, Math.round((height * whole.width) / whole.height), height, async (image) => {
        if (preview.drawnFor !== drawnFor) return; // A newer one is on its way.
        if (!image) {
          preview.drawnFor = "";
          noteOutdated();
          return;
        }
        // The renderer holds one background picture, and that is the collage's own. So another photo comes from the worker.
        const { scale } = viewIn(collage, image);
        const behind = choices.background.kind === "photo" && !choices.keepBackground
          ? await backgrounds.drawWhole(choices.background, collage.canvas, { width: Math.ceil(collage.canvas.width * scale), height: Math.ceil(collage.canvas.height * scale) }, collage.patternOnTop, collage.pageAmong) : null;
        if (preview.drawnFor !== drawnFor) return behind?.close();
        preview.picture.width = image.width;
        preview.picture.height = image.height;
        preview.picture.getContext("2d", IN_MEMORY)!.putImageData(image, 0, 0);
        if (behind) drawBehind(preview.picture, behind, placed, collage);
        behind?.close();
        drawOver(preview.picture.getContext("2d", IN_MEMORY)!, image);
        if (light && shade) shadeCanvas(preview.picture.getContext("2d", IN_MEMORY)!, drawnLight(light, shade));
      });
      return;

      function drawOver(context: CanvasRenderingContext2D, image: ImageData): void {
        if (!frame && stickers.length === 0 && texts.length === 0) return;
        const view = viewIn(collage, image);
        context.save();
        clipToCollage(context, collage, view);
        drawStickers(context, stickers, collage.canvas, view);
        drawTexts(context, texts, collage.canvas, view);
        context.restore();
        if (frame) drawFrameAround(context, frame, collage, view);
      }
    }
    isOutdated = isNearOutdated = false;
    showBusy();
  }

  /** With the renderer of the collage, so it takes no decoding and no thumbnails of its own. */
  function drawAndRead(isNear: boolean, collage: Collage, { photoIds, placements, angles, tints }: TilePlacements, width: number, height: number, onRead: (image: ImageData | undefined) => Promise<void>): void {
    if (isNear) underway++;
    else underwayFar++;
    isReading = true;
    void renderer.drawApart(Math.max(1, width), Math.max(1, height), collage, photoIds, placements, angles, photoIds.map((id) => cropOf(id, shown.crops)), photoIds.map((id) => shown.ownAdjustments[id]), tints, photoIds.map(matchOf)).finally(() => {
      isReading = false;
      requestFrame(); // For the next one.
    }).then(onRead).finally(() => {
      if (isNear) underway--;
      else underwayFar--;
      showBusy();
      if (isOutdated) requestFrame();
    });
  }

  function samplesOf(photos: readonly Photo[]): Map<string, Thumbnail> {
    return new Map(photos.flatMap(({ id }) => {
      const picture = library.pictureOf(id);
      return picture ? [[id, picture.sample]] : [];
    }));
  }

  /** Texts offer them also while the previews don't show. Once for each list of photos, after an import. */
  function findColorsForTexts(): void {
    if (library.progress.total > 0 || shown.photoIds === colorsFoundFor || shown.photoIds.length === 0) return;
    colorsFoundFor = shown.photoIds;
    const samples = samplesOf(library.photosOf(shown.photoIds));
    if (samples.size !== colorsOf.size || [...samples.keys()].some((id) => !colorsOf.has(id))) void findColors(samples);
  }

  async function findColors(samples: ReadonlyMap<string, Thumbnail>): Promise<void> {
    const from = (colorsOf = new Set(samples.keys()));
    if (samples.size > 0) {
      underway++;
      isFindingColors = true;
      await new Promise((resolve) => setTimeout(resolve)); // Handing over a thousand of them takes a while, and the frame of the last photo has enough to do.
      const found = await backgrounds.findColors([...samples.values()]);
      underway--;
      if (colorsOf !== from) return;
      colors = found;
    }
    isFindingColors = false;
    onColors();
    goOnSuggesting();
    // A frame may have drawn the previews with the old colors meanwhile.
    noteOutdated();
    requestFrame();
  }

  function noteOutdated(): void {
    isOutdated = isNearOutdated = true;
    upToDate.clear();
    showBusy();
  }

  /** Busy until those in sight and beside them are drawn. */
  function showBusy(): void {
    const isBusy = `${isNearOutdated || underway > 0}`;
    if (strip.ariaBusy !== isBusy) strip.ariaBusy = isBusy;
    strip.toggleAttribute("data-drawing", isDrawing());
  }
  const isDrawing = () => isOutdated || underway > 0 || underwayFar > 0;

  showOwn();
  return {
    show,
    openLook: myLooks.openFile,
    openForYou() {
      if (isGroupOpen || groups.value !== ALL) return;
      groups.value = groupList.value = FOR_YOU;
      noteForYou(true);
      showGroup(FOR_YOU);
    },
    isForYouComing: (isNewCollage) => groups.value === FOR_YOU || (!isGroupOpen && groups.value === ALL && (hasHadNone() || (isNewCollage && wasForYouOpen()))),
    useWaitingLook() {
      const id = myLooks.takeWaiting();
      if (!id) return;
      showInMine(id);
      choose(id, undefined);
    },
    noteFaces: () => show(editing.choices),
    sayNoRoom() {
      crowded = editing.choices;
      hint = "due";
      sayHint();
    },
    notePeopleFound() {
      isHintReady = true;
      sayHint();
    },
    placedWell,
    drawAllAgain,
    noteBackgroundPicture() {
      if (editing.choices.keepBackground) drawAllAgain();
    },
    drawNext,
    goOnDrawing() {
      if (isOutdated) requestFrame();
    },
    get isDrawing() {
      return isDrawing() && isInSight();
    },
    goOnSuggesting,
    wait,
    get photoColors() {
      return colors;
    },
  };
}

/** How a shape is drawn and filled, which differs between versions of Quilto. */
const waysOf = ({ layout }: Pick<CollageChoices, "layout">) => (layout.kind === "shape" ? [layout.isTall ?? false, layout.isNeat ?? false] : []);

/** The photos have found their places in the shape that was chosen before, which is no change by the person. */
const isOnlyLaid = (after: CollageChoices, before: CollageChoices) => after.layout.kind === "shape" && before.layout.kind === "shape" && isSame({ ...after.layout, order: undefined }, { ...before.layout, order: undefined })
  && Object.keys(after).every((part) => part === "layout" || after[part as keyof CollageChoices] === before[part as keyof CollageChoices]);

type Checkbox = HTMLElementTagNameMap["ui-checkbox"];

/** Puts the background behind the photos in the picture, and their shadows on it. */
function drawBehind(picture: HTMLCanvasElement, background: ImageBitmap, { placements, angles }: TilePlacements, collage: Collage): void {
  const { photoStyle } = collage;
  const { width, height } = picture;
  const context = picture.getContext("2d")!;
  const front = new OffscreenCanvas(width, height);
  front.getContext("2d", IN_MEMORY)!.drawImage(picture, 0, 0);
  const view = viewIn(collage, picture), { scale, offsetX, offsetY } = view;
  context.save();
  clipToCollage(context, collage, view); // A frame around it stays as it is.
  context.drawImage(background, offsetX, offsetY);
  const photos = new Path2D();
  const figures = figuresOf(collage);
  if (figures) cutToShape(front.getContext("2d", IN_MEMORY)!, offsetX, offsetY, { figures, scale, inset: 0 });
  const [outline, cornerRadius] = [outlineOf(collage), tileCornerRadiusOf(collage)];
  for (let i = 0; i < placements.length; i += 4) {
    const [x, y, photoWidth, photoHeight] = placements.subarray(i, i + 4) as unknown as [number, number, number, number];
    const photo = outlinePath(outline, photoWidth, photoHeight, cornerRadius);
    const turned = new Path2D();
    turned.addPath(photo, new DOMMatrix().translate(offsetX, offsetY).scale(scale).translate(x + photoWidth / 2, y + photoHeight / 2).rotate(angles[i / 4]!));
    photos.addPath(turned);
    if (photoStyle?.shadow) {
      const { deviation, distance } = photoShadow(photoWidth, photoHeight, photoStyle.shadow);
      context.shadowColor = `rgb(0 0 0 / ${photoStyle.shadow.strength})`;
      context.shadowBlur = deviation * 2 * scale;
      // Cast from outside the picture, or the shape itself would show as a dark line around the photo.
      context.shadowOffsetX = width * 3;
      context.shadowOffsetY = distance * scale;
      const outside = new Path2D();
      outside.addPath(turned, new DOMMatrix().translate(-width * 3, 0));
      context.fill(outside);
    }
  }
  context.shadowColor = "transparent";
  context.clip(photos);
  context.drawImage(front, 0, 0);
  context.restore();
}

/** Whether all of `some` are among `photos`, in the same order. */
function isInOrder(some: readonly Photo[], photos: readonly Photo[]): boolean {
  let found = 0;
  for (const { id } of photos) if (id === some[found]?.id) found++;
  return found === some.length;
}
