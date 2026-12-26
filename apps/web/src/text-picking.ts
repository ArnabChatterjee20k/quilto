import { addSticker, addText, changeSticker, changeText, isSame, stickerDrawings, stickerLimits, stickerSides, textLimits } from "@quilto/engine";
import type { Arrangement, Background, CanvasSize, Collage, CollageSticker, CollageText, Point, SnapGuide, StickerDrawingId, TitleRoom, View } from "@quilto/engine";
import { colorOf } from "./background-choices.ts";
import { writeOnButton } from "./button-words.ts";
import type { StickersOnFaces } from "./covering-note.ts";
import type { Editing } from "./editing.ts";
import { DIRECTIONS, HANDLE_REACH, reachOf } from "./photo-picking.ts";
import type { PhotoPicking, ScreenBox } from "./photo-picking.ts";
import { hasLaterStickers, loadStickers } from "./later-stickers.ts";
import { hasNewVersion } from "./new-version.ts";
import { clipToCollage } from "./collage-frame.ts";
import { drawStickers, drawStickerWords, isDrawnNear, stickerFrame, wordsOnStickers } from "./sticker-drawing.ts";
import { EDGE_MARGIN, movedText, resizedSticker, resizedText, SMALLEST_TEXT, turnedText } from "./text-dragging.ts";
import type { Place } from "./text-dragging.ts";
import { isUnderText } from "./covered-sticker.ts";
import { drawTexts, textFit, textFrame } from "./text-drawing.ts";
import type { TextFrame } from "./text-drawing.ts";
import { insideOf, textsOf, titlesIn } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { onCanvas, snug, WIDEST } from "./text-fitting.ts";
import { areaOf, around, belowEachOther, coversFace, coversNothing, isApart, liesOn, nearestFree, placeForSticker, placeForText } from "./text-place.ts";
import type { Area, TakenAreas } from "./text-place.ts";
import { loadedFileCount, loadTextFonts, noteComeBack } from "./text-fonts.ts";
import { changingLookOf, hasChosenColor, isBareByChoice, isLeftBare, lookNameOf, lookOn } from "./text-looks.ts";
import type { OfferedTitle } from "./preset-titles.ts";
import { asTitle, coloredText, coveredByApps, heightOfStrip, leftForPhotos, withoutStrip } from "./title-strip.ts";
import { cursorFor, directionFrom, fromMiddle, handleAt, middleOf, showGuides, showHandles } from "./tile-frame.ts";
import type { FrameHandle } from "./tile-frame.ts";
import { asUnmovedAs, noteUnmoved, unmovedText } from "./unmoved-texts.ts";
import { lookWhereItLands, readableOnPhotos } from "./unreadable-texts.ts";
import type { OtherCanvas } from "./other-canvas.ts";
import type { PhotoCommands } from "./view-input.ts";

/** CSS pixels within which a text jumps to the middle of the collage. */
const SNAP_DISTANCE = 7;
/** Of a new sticker, as a part of the canvas's side if that were square. */
const STICKER_SIZE = 0.22;
/** A new sticker takes at most this part of what the person sees of the collage. */
const STICKER_IN_VIEW = 0.4;
/** A sticker that covers faces gets smaller in these steps, down to this part of its size. */
const [SMALLER_STEP, SMALLEST_PART] = [0.9, 0.3];
/** Half the height and width that a small text can at least be picked by, in CSS pixels. */
const SMALLEST_REACH = 16;
/** Part of the canvas, or of the window when zoomed in, that an arrow key moves a text by. */
const KEY_STEP = 0.01;
const KEY_SCALE = 1.05;
/** Shown where a new text goes until something is typed. It is never in the picture. */
const PLACEHOLDER = "Your text";
// The same ones, so that nothing is drawn again for them.
const [noTexts, noStickers]: [readonly CollageText[], readonly CollageSticker[]] = [[], []];
const TITLE_PLACEHOLDER = "Your title";
/** On a picked sticker with room for words. */
const wordsPlaceholder = { words: "Your words", font: "montserrat" } as const;

const startingText: Omit<CollageText, "id"> = {
  words: "", x: 0.5, y: 0.5, width: 0.5, size: 0.09, angle: 0, font: "montserrat", color: [0.106, 0.106, 0.11, 1], align: "center",
  backing: { kind: "box", color: [1, 1, 1, 1] }, // The only one that is readable on every photo.
};

/** On the background instead of photos, so it needs no box. */
const startingTitle: Omit<CollageText, "id"> = { ...startingText, size: 0.07, backing: { kind: "none" }, titleAt: "top", followsBackground: true, withShadow: true, clearOfApps: true };

/** A title in Freeform when there are other texts. */
const NEXT_TITLE_SIZE = 0.06;
/** The first text is mostly a title, and later ones say more in several lines, such as when, where and what to bring. On the photos it is a part of the shorter side, so that they cover little of a wide canvas, too. */
const DETAILS_SIZE = 0.045;
/** What photos keep of the canvas's height when details go to the edge where the title isn't. */
const ABOUT_HALF = 0.48;
/** With less, the details lie on the photos. */
const LEAST_FOR_PHOTOS = 0.3;
/** On such a wide canvas, below a title they would be too small to read. */
const WIDEST_FOR_BOTH = 2;

/** CSS pixels around what is drawn of a sticker, that still count as the sticker. */
const STICKER_REACH = 12;
/** Lines that a text gets room for where it goes, so that it doesn't have to move again for each of them. */
const LINES_TO_COME = 2;
/** After the file of the later stickers could not be read. */
const ASK_AGAIN_MS = 8000;

/** The collage as it is on screen. */
export interface ShownCollage {
  readonly canvas: CanvasSize;
  readonly collage: Collage;
  readonly view: View;
  readonly windowWidth: number;
  readonly windowHeight: number;
  /** In canvas pixels. */
  readonly margin: number;
  /** Where the photos are now. */
  readonly arrangement: Arrangement;
  /** What a new text or sticker should stay off. */
  readonly takenAreas: Omit<TakenAreas, "texts">;
  /** See `OtherCanvas`. */
  readonly inOtherSizes: Pick<OtherCanvas, "isBack" | "noteFound">;
  /** Nothing in the frame has a photo behind it. */
  isBesidePhotos(frame: TextFrame): boolean;
  /** For the words on the collage's frame that are here: opens their field. */
  typingOnFrame(at: Point): (() => void) | undefined;
}

type Thing = CollageText | CollageSticker;
type OwnLook = Pick<CollageText, "color" | "backing" | "hasUsualColor"> & { readonly followsBackground: boolean | undefined; readonly withShadow: true | undefined };
const ownLook = ({ color, backing, followsBackground, withShadow, hasUsualColor }: CollageText): OwnLook => ({ color, backing, followsBackground, withShadow, ...(hasUsualColor && { hasUsualColor }) });
const isSticker = (thing: Thing): thing is CollageSticker => "drawing" in thing;

/** Picking, moving, resizing and turning texts and stickers on the collage. What isn't for one of them goes on to the photos. */
export interface TextPicking extends PhotoCommands {
  /** Also a new one without words, which is not in the collage yet. */
  readonly picked: CollageText | undefined;
  /** In the size that was chosen for it. Beside the photos it can be drawn smaller, and is larger again once there is room. */
  asChosen(text: CollageText): CollageText;
  /** `text` is what a text in the collage becomes, and `before` what it was made from. If nobody has moved it and it would cover another text, it goes where it covers none, if there is such a place. It gets a box when that is on photos, unless the person chose its look. */
  apart(text: CollageText, before: CollageText): CollageText;
  /** What is behind this text of the collage as it is drawn, or undefined when that can be a photo. */
  backgroundBehind(text: CollageText): Background | undefined;
  /** Removes the other texts. What went out of their way comes back if that was in the same step. */
  keepOnly(label: string, stays: (text: CollageText) => boolean): void;
  readonly pickedSticker: CollageSticker | undefined;
  /** A text covers a part of the picked sticker. */
  readonly isStickerUnderText: boolean;
  /** A new title or text beside the photos without words, as it is shown. The photos make room for it already. */
  readonly waitingTitle: CollageText | undefined;
  readonly isCarrying: boolean;
  /** Where the picked text or sticker would be in this view. */
  boxIn(view: View): ScreenBox | undefined;
  /** Picks a new text without words. Without any, it is gone when something else is picked. The first one after a title goes to the strip at the bottom, if photos keep enough room. */
  add(): void;
  /** The same for the title, in a strip at the top. In Freeform photos make no room, so there it is a text at the top. An offered one is there at once, as one undo step. */
  addTitle(offered?: OfferedTitle): void;
  /** Gives a title these words instead, and picks it. In a look that the person chose, it keeps its font. */
  changeTitle(textId: string, offered: Partial<OfferedTitle>): void;
  /** Adds a sticker and picks it. Does nothing when there are as many as fit. */
  addSticker(drawing: StickerDrawingId): void;
  /** Changes the picked sticker. One undo step with this label, or part of the open drag with the same one. */
  changeSticker(label: string, changes: Partial<Omit<CollageSticker, "id">>): void;
  /** After a step that moves all photos. Once they are in their places, `finishStep` moves the stickers that nobody has put somewhere, if they cover something then, and texts that were beside the photos can be read where they are on them. */
  letStickersFollow(): void;
  /** Faces can be found long after that. Until another step comes, the stickers follow then as well. */
  noteFaces(): void;
  readonly isStepUnfinished: boolean;
  /** Call it when the photos are in their new places. Returns what it was about. */
  finishStep(): "stickers" | "text" | undefined;
  /** One step. Returns false when there is no place without a face. */
  moveOffFaces(stickerIds: readonly string[]): boolean;
  /** Makes them so small that there is a place without a face, as one step. Returns false when there is none for any of them. */
  shrinkOffFaces(stickerIds: readonly string[]): boolean;
  stickersOnFaces(): StickersOnFaces;
  /** Puts the picked text in the strip at the top or bottom, or on the photos. */
  moveTitle(to: TitleRoom["side"] | undefined): void;
  /** A text or a sticker. */
  pick(id: string | undefined): void;
  /** Changes the picked text, or the one with this id. One undo step with this label, or part of the open drag with the same one. */
  change(label: string, changes: Partial<Omit<CollageText, "id">>, textId?: string): void;
  remove(): void;
  /** Tries again to load the fonts that the texts need. */
  loadFonts(): void;
  /** Ends a drag before undo or redo. */
  settle(): void;
  /** Lets go of the picked text or sticker. Returns false if there is none. */
  stepBack(): boolean;
  /** Draws the stickers and texts, and the frame around the picked one. */
  show(view: View): void;
  /** With the next `show`, because the graphics stopped and the browser can have emptied them. */
  drawAgain(): void;
}

/** `startTyping` opens the field for the picked text's words, to go on with them or for others `instead`, `showStickers` what can be changed about a sticker, and `startWriting` the field for the words on one. */
export function createTextPicking(
  canvas: HTMLCanvasElement, editing: Editing, photos: PhotoPicking, shown: ShownCollage, startTyping: (instead: boolean) => void, showStickers: () => void, startWriting: () => void, announce: (text: string) => void, requestFrame: () => void,
): TextPicking {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const drawing = element<HTMLCanvasElement>("texts");
  const ring = element("text-ring");
  const toolbar = element("text-toolbar");
  const editButton = toolbar.querySelector("[data-text=edit]")!;
  const guideLines = [...document.querySelectorAll<HTMLElement>(".guide")];
  let pickedId: string | undefined;
  /** A new text until it has words. */
  let draft: CollageText | undefined;
  /** The font files that were there when its frame was made. */
  let draftFitsFiles = 0;
  let drag: { readonly label: string; readonly thing: Thing; readonly handle: FrameHandle | undefined; readonly draft: CollageText | undefined; to(at: Point): void } | undefined;
  let guides: readonly SnapGuide[] = [];
  /** A step whose photos aren't in their places yet: about this text, or about all stickers. */
  let unfinished: { readonly step: string; readonly stickers: readonly CollageSticker[]; readonly textId?: string; readonly besideIds?: ReadonlySet<string>; readonly isAdded?: true; readonly forTexts?: "photos moved" | "photos stay" } | undefined;
  /** By their id, how texts looked before photos came under them, and what they got then. Back beside the photos they look as before, unless somebody has changed that. */
  const gotUnderneath = new Map<string, { readonly was: OwnLook; readonly given: OwnLook }>();
  /** The last step that `letStickersFollow` was about, or that added a sticker. */
  let followedIn: string | undefined;
  /** Stickers as they were before "Move it". Undo brings back the same objects, and then they are wanted there. */
  const movedFrom = new Map<string, CollageSticker>();
  /** Texts as somebody had put them on the photos before they went to a strip. */
  const putOnPhotos = new Map<string, CollageText>();
  /** Picks again what was picked before the last `pickUp`. */
  let pickAgain = () => {};
  let heldKey: string | undefined;
  /** What was picked when the key went down. */
  let heldFrom: Thing | undefined;
  /** A press beside a text that was being typed only ends the typing. */
  let wasTyping = false;
  /** A press on the picked text starts typing on the click that follows, because a tap first moves the focus to the canvas. */
  let typesOnClick = false;
  /** The same for the words on the frame. */
  let typeOnFrame: (() => void) | undefined;
  let drawnFor: readonly unknown[] = [];
  let fontsFor: readonly unknown[] = [];
  let askingAgain: ReturnType<typeof setTimeout> | undefined;

  const pickedText = () => (draft ? wordless(draft) : drawnTexts().find(({ id }) => id === pickedId));
  const pickedSticker = () => (draft ? undefined : editing.choices.stickers.find(({ id }) => id === pickedId));
  const hasRoom = (sticker: CollageSticker | undefined) => sticker !== undefined && stickerDrawings[sticker.drawing].room !== undefined;
  const picked = (): Thing | undefined => pickedText() ?? pickedSticker();
  const seen = (text: CollageText): CollageText => (text.id === draft?.id ? seenDraft(text) : text);

  const withoutWords = new WeakMap<CollageText, CollageText>();
  function wordless(text: CollageText): CollageText {
    if (!text.titleAt) return text;
    const placed = seenDraft(text);
    if (!withoutWords.has(placed)) withoutWords.set(placed, { ...placed, words: text.words });
    return withoutWords.get(placed)!;
  }

  const withPlaceholders = new WeakMap<CollageText, CollageText>();
  /** The new text with words to see. The same one until something changes. Beside the photos it has its place among the others there before it is in the collage, too. */
  function seenDraft(text: CollageText): CollageText {
    return text.titleAt ? textsOf(choicesWith(text)).at(-1)! : withPlaceholder(text);
  }

  function withPlaceholder(text: CollageText): CollageText {
    if (!withPlaceholders.has(text)) withPlaceholders.set(text, { ...text, words: text.titleAt === "top" ? TITLE_PLACEHOLDER : PLACEHOLDER });
    return withPlaceholders.get(text)!;
  }

  let lastWith: { readonly texts: readonly CollageText[]; readonly draft: CollageText; readonly all: readonly CollageText[] } | undefined;
  function choicesWith(draft: CollageText): CollageChoices {
    const { texts } = editing.choices;
    if (lastWith?.texts !== texts || lastWith.draft !== draft) lastWith = { texts, draft, all: [...texts, withPlaceholder(draft)] };
    return { ...editing.choices, texts: lastWith.all };
  }

  let withoutDraft: { readonly all: readonly CollageText[]; readonly texts: readonly CollageText[] } | undefined;
  /** Without a new one that has no words yet. Others in its strip make room for it. */
  function drawnTexts(): readonly CollageText[] {
    if (!draft?.titleAt) return textsOf(editing.choices);
    const all = textsOf(choicesWith(draft));
    if (withoutDraft?.all !== all) withoutDraft = { all, texts: all.slice(0, -1) };
    return withoutDraft.texts;
  }

  const frameOf = (thing: Thing) => (isSticker(thing) ? stickerFrame(thing, shown.canvas) : textFrame(seen(thing), shown.canvas));

  function boxOf(thing: Thing, { scale, offsetX, offsetY } = shown.view): ScreenBox {
    const { x, y, width, height, angle } = frameOf(thing);
    return { x: (x - width / 2) * scale + offsetX, y: (y - height / 2) * scale + offsetY, width: width * scale, height: height * scale, angle };
  }

  /** The empty parts of a sticker are for what is below it, but not where one can write on it. */
  function idAt(at: Point): string | undefined {
    const { scale, offsetX, offsetY } = shown.view;
    const things = [...editing.choices.stickers, ...drawnTexts(), ...(draft ? [draft] : [])];
    return things.findLast((thing) => {
      const box = boxOf(thing);
      const { x, y } = fromMiddle(box, at);
      const isLarge = Math.min(box.width, box.height) > STICKER_REACH * 4; // A finger needs all of a small one.
      if (isLarge && isSticker(thing) && !isDrawnNear(thing === withoutWordsYet() ? { ...thing, words: { text: wordsPlaceholder.words, font: wordsPlaceholder.font } } : thing, { x: (at.x - offsetX) / scale, y: (at.y - offsetY) / scale }, shown.canvas, STICKER_REACH / scale)) return false;
      return Math.abs(x) <= Math.max(SMALLEST_REACH, box.width / 2) && Math.abs(y) <= Math.max(SMALLEST_REACH, box.height / 2);
    })?.id;
  }

  function handleOfPicked(at: Point, reach: number): FrameHandle | undefined {
    const thing = picked();
    if (!thing) return undefined;
    const handle = handleAt(boxOf(thing), at, reach, canvas, isSticker(thing) ? "sticker" : "text");
    // Its strip decides how wide and how straight a text is.
    return !isSticker(thing) && thing.titleAt && handle && ["e", "w", "turn"].includes(handle) ? undefined : handle;
  }

  function pick(id: string | undefined): void {
    if (id === pickedId) return;
    justOffered = undefined;
    endKeyDrag();
    draft = undefined;
    pickedId = id;
    const thing = picked();
    if (thing) {
      photos.unpick();
      announce(isSticker(thing) ? `Sticker: ${stickerDrawings[thing.drawing].name}${thing.words ? `, “${thing.words.text}”` : ""}` : `Text: ${thing.words}`);
    } else canvas.style.cursor = "";
    requestFrame();
  }

  function change(label: string, changes: Partial<Omit<CollageText, "id">>, textId = pickedId): void {
    const { texts } = editing.choices;
    if (!draft || textId !== draft.id) {
      if (textId !== undefined) changeTexts(label, changeText(texts, textId, { ...drawnShape(textId), ...withLook(textOf(textId), changes) }));
    } else if (changes.words?.trim()) {
      const text = { ...draft, ...changes };
      draft = undefined;
      changeTexts(label, addText(texts, text));
    } else draft = changeText([draft], draft.id, withLook(seen(draft), changes))[0];
    requestFrame();
  }

  const textOf = (textId: string) => textsOf(editing.choices).find(({ id }) => id === textId);
  const backgroundBehind = (text: CollageText) => (text.titleAt || shown.isBesidePhotos(textFrame(seen(text), shown.canvas)) ? editing.choices.background : undefined);
  /** The changes with all of the look that the text has or gets, for the place where it is then. `text` is as it is drawn. */
  function withLook(text: CollageText | undefined, changes: Partial<CollageText>): Partial<CollageText> {
    if (!text) return changes;
    const { hasUsualColor: _, ...unmarked } = text;
    const next = { ...("followsBackground" in changes ? unmarked : text), ...changes } as CollageText;
    if (changes.color && hasChosenColor(next)) return changes;
    if (next.hasUsualColor) return { ...changes, followsBackground: isLeftBare(next) && !(text.titleAt && !next.titleAt) && backgroundBehind(next) !== undefined, hasUsualColor: true };
    const isAsChosen = !isSame(next.backing, text.backing) || (next.backing.kind === "none" && isBareByChoice(text, backgroundBehind(text)));
    const look = isAsChosen ? undefined : changingLookOf(next);
    // A title gets its look anew for each background, so it only keeps the color that suits that one.
    if (isAsChosen && next.titleAt && text.followsBackground !== true && !hasChosenColor(text) && isBareByChoice(next, backgroundBehind(next))) return { ...changes, followsBackground: true, hasUsualColor: true };
    // Elsewhere nothing may bring it back with another background.
    if (isAsChosen && !next.titleAt && next.followsBackground === undefined && isBareByChoice(next, backgroundBehind(next))) return { ...changes, followsBackground: false, hasUsualColor: true };
    const isLeavingStrip = text.titleAt && !next.titleAt; // The photos get that room only in the next frame.
    return { ...(lookNameOf(text) && { color: text.color, backing: text.backing }), ...changes, ...(look && lookOn(look, isLeavingStrip ? undefined : backgroundBehind(next))) };
  }

  /** The text whose words a button has just put in, so what is typed first comes instead of them. */
  let justOffered: string | undefined;
  const storedText = (textId: string | undefined) => (draft && draft.id === textId ? draft : editing.choices.texts.find(({ id }) => id === textId));

  /** From the panel, where nothing is about the place. */
  function changeInPlace(label: string, changes: Partial<Omit<CollageText, "id">>, textId = pickedId): void {
    const before = storedText(textId);
    change(label, changes, textId);
    const after = storedText(textId);
    if (!before || !after || before === after) return;
    asUnmovedAs(before, after);
    // From then on its look is the person's. Typing and a new size or font say all about the text.
    if (("color" in changes || "backing" in changes) && !("words" in changes) && unmovedText(after)) noteUnmoved(after, undefined);
  }

  function changePickedSticker(label: string, changes: Partial<Omit<CollageSticker, "id">>): void {
    const { stickers } = editing.choices;
    if (pickedId !== undefined) editing.change(label, { stickers: changeSticker(stickers, pickedId, changes) });
    requestFrame();
  }

  /** What a drag or a key does. */
  function changePlace(thing: Thing, label: string, place: Place): void {
    if (isSticker(thing)) changePickedSticker(label, "x" in place ? { ...place, findsPlace: undefined } : place);
    else change(label, place);
  }

  /** A kept text can be drawn with more room for its words. A change starts from what is seen, or the rest of it would jump. */
  function drawnShape(textId: string): Partial<CollageText> {
    const text = textOf(textId);
    return !text || text.titleAt ? {} : { x: text.x, y: text.y, width: text.width, size: text.size };
  }

  /** A title's height decides where the layout puts photos, but in Freeform they stay where they are. */
  function changeTexts(label: string, texts: readonly CollageText[]): void {
    const { isFreeform, arrangement, texts: before } = editing.choices;
    const movesPhotos = isFreeform && !arrangement && texts !== before && [...texts, ...before].some(({ titleAt }) => titleAt);
    editing.change(label, { texts: offStrips(texts), ...(movesPhotos && { arrangement: shown.arrangement }) });
    if (!drag && heldKey === undefined) letStickersGiveWay(before);
  }

  /** The stickers that nobody has put somewhere go out of the way of texts, in the same step. `before` are the texts from before it. */
  function letStickersGiveWay(before: readonly CollageText[]): void {
    const { texts, stickers } = editing.choices;
    const isSamePlace = (one: CollageText, other: CollageText | undefined) => other !== undefined && (["words", "font", "size", "width", "x", "y", "angle", "titleAt"] as const).every((name) => one[name] === other[name]);
    const changed = texts.filter((text) => !isSamePlace(text, before.find(({ id }) => id === text.id)));
    if (!stickers.some(({ findsPlace }) => findsPlace) || (changed.length === 0 && texts.length === before.length)) return;
    const done = whenDone();
    if (unfinished && !unfinished.forTexts && unfinished.step === done.step) return; // That looks after them as well.
    const movesPhotos = [...changed, ...before.filter(({ id }) => changed.some((text) => text.id === id) || !texts.some((text) => text.id === id))].some(({ titleAt }) => titleAt);
    unfinished = { ...done, forTexts: movesPhotos || unfinished?.forTexts === "photos moved" ? "photos moved" : "photos stay" };
    requestFrame();
  }

  /** Texts that went out of the way of a strip, as they were before, and the drag in which they did. */
  const movedAway = new WeakMap<CollageText, { readonly from: CollageText; readonly during: CollageChoices | undefined }>();

  /** Texts that nobody has moved go out of the way of those beside the photos. While something is typed or dragged, each step starts from where they were, so they come back when there is room again. */
  function offStrips(texts: readonly CollageText[]): readonly CollageText[] {
    if (!texts.some(({ titleAt }) => titleAt) && !texts.some((text) => movedAway.has(text))) return texts;
    const during = editing.history.gesture?.state;
    let all = texts;
    for (const text of texts) {
      if (text.titleAt || text.id === pickedId || text.angle !== 0 || !unmovedText(text)) continue;
      const moved = movedAway.get(text);
      const from = moved && during && moved.during === during ? moved.from : text;
      all = all.map((one) => (one === text ? from : one));
      const drawn = textsOf({ ...editing.choices, texts: all });
      if (isApart(areaIn(frameOf(drawn.find(({ id }) => id === from.id)!)), drawn.filter(({ titleAt }) => titleAt).map(frameOf).map(areaIn))) continue;
      const y = clearPlace(from.id, all);
      if (y === undefined) continue;
      const known = unmovedText(from)!;
      // It can have been beside the photos, where it needs no box.
      const look = known.lookFrom && from.backing.kind === "none" && !from.hasUsualColor ? lookWhereItLands(known.lookFrom, false, editing.choices.background) : {};
      const next = y === text.y ? text : asUnmovedAs(from, changeText([from], from.id, { y, ...look })[0]!);
      movedAway.set(next, { from, during });
      all = all.map((one) => (one === from ? next : one));
    }
    return all;
  }

  /**
   * How far down the text with this id covers no other one and is not in a strip, as near as possible to where it is. Undefined if there is no such place.
   * Photos and their faces don't count: they are about to move.
   */
  function clearPlace(textId: string, texts: readonly CollageText[]): number | undefined {
    const { canvas, margin } = shown;
    const choices = { ...editing.choices, texts };
    const drawn = textsOf(choices);
    const text = drawn.find(({ id }) => id === textId)!;
    const others = drawn.filter((other) => other !== text).map(frameOf).map(areaIn);
    const room = titlesIn(choices)?.room;
    const [top, bottom] = (["top", "bottom"] as const).map((side) => (room && drawn.some(({ titleAt }) => titleAt === side) ? heightOfStrip(room, side) + margin : 0)) as [number, number];
    const strips = [{ left: 0, right: canvas.width, top: 0, bottom: top }, { left: 0, right: canvas.width, top: canvas.height - bottom, bottom: canvas.height }];
    const faces = editing.choices.stickers.map(frameOf).map(areaIn);
    const { width } = frameOf(text);
    for (const [taken, moreLines] of [[[...others, ...strips], LINES_TO_COME], [[...others, ...strips], 0], [others, 0]] as const) {
      const height = heightWith(text, moreLines);
      const y = placeForText(width, height, canvas, { texts: taken, faces, largePhoto: undefined }, EDGE_MARGIN * canvas.width, text.y);
      if (isApart(areaOf(text.x * canvas.width, y * canvas.height, width, height, 0), taken)) return y;
    }
    return undefined;
  }

  function moveTitle(to: TitleRoom["side"] | undefined): void {
    const text = pickedText();
    if (!text || text.titleAt === to) return;
    if (to) {
      if (!text.titleAt) unmovedText(storedText(text.id)!) ? putOnPhotos.delete(text.id) : putOnPhotos.set(text.id, text);
      return change("Move text", asTitle(text, to, editing.choices.background));
    }
    const place = onPhotos(text);
    const put = putOnPhotos.get(text.id);
    if (put) return change("Move text", { ...place, angle: put.angle, ...placeOf(onCanvas(seen(put), { ...seen(text), ...place, ...placeOf(put), angle: put.angle } as CollageText, shown.canvas)) });
    const placed = changeText([seen(text)], text.id, place)[0]!;
    const texts = draft ? [...editing.choices.texts, placed] : editing.choices.texts.map((one) => (one.id === text.id ? placed : one));
    const others = textsOf({ ...editing.choices, texts }).filter(({ id }) => id !== text.id);
    const y = isApart(areaIn(textFrame(placed, shown.canvas)), others.map(frameOf).map(areaIn)) ? undefined : clearPlace(text.id, texts);
    change("Move text", { ...place, ...(y !== undefined && { y }) });
    noteUnmoved(storedText(text.id)!, undefined);
    unfinished = { ...whenDone(), textId: text.id }; // The photos get the room of the strip back first.
    requestFrame();
  }

  /** What changes when a text leaves its strip. */
  function onPhotos(title: CollageText): Partial<CollageText> {
    const placed = withoutStrip(isLeftBare(title) ? { ...title, color: storedText(title.id)!.color } : title);
    return { ...placed, titleAt: undefined, followsBackground: placed.followsBackground, clearOfApps: undefined };
  }

  /** Undo can take it away, and only the next frame lets go of it. */
  function letGoIfGone(): boolean {
    if (pickedId === undefined || picked()) return false;
    pick(undefined);
    return true;
  }

  function remove(): void {
    if (letGoIfGone()) return;
    const id = pickedId;
    const [wasDraft, wasSticker] = [draft !== undefined, pickedSticker() !== undefined];
    pick(undefined);
    if (wasSticker) editing.change("Remove sticker", { stickers: editing.choices.stickers.filter((sticker) => sticker.id !== id) });
    else if (!wasDraft) changeTexts("Remove text", editing.choices.texts.filter((text) => text.id !== id));
    announce(wasSticker ? "Sticker removed" : "Text removed");
    canvas.focus({ preventScroll: true });
  }

  function startDrag(at: Point, handle: FrameHandle | undefined): void {
    endKeyDrag();
    const thing = picked()!;
    const title = !isSticker(thing) && thing.titleAt ? thing : undefined;
    const stored = title && (editing.choices.texts.find(({ id }) => id === title.id) ?? draft!);
    const strip = title && stripOf(title);
    const frame = frameOf(thing);
    const narrowest = isSticker(thing) ? 0 : textFit(seen(thing)).widthForWords;
    const fromWindow = ({ x, y }: Point) => ({ x: (x - shown.view.offsetX) / shown.view.scale, y: (y - shown.view.offsetY) / shown.view.scale });
    const from = fromWindow(at);
    const startDirection = directionFrom(frame, from);
    const label = `${handle === undefined ? "Move" : handle === "turn" ? "Turn" : "Resize"} ${isSticker(thing) ? "sticker" : "text"}`;
    drag = {
      label, thing, handle, draft,
      to(at) {
        const { x, y } = fromWindow(at);
        if (handle === "turn") return changePlace(thing, label, turnedText(thing, directionFrom(frame, { x, y }) - startDirection));
        if (handle && handle !== "n" && handle !== "s")
          return changePlace(thing, label, isSticker(thing) ? resizedSticker(thing, frame, shown.canvas, handle, x - from.x, y - from.y) : resizedText(thing, frame, shown.canvas, handle, x - from.x, y - from.y, narrowest));
        // A text stays in its strip until the pointer leaves that.
        if (strip && y >= strip.top && y <= strip.bottom) {
          guides = [];
          return change(label, stored!);
        }
        const step = movedText(thing, frame, shown.canvas, x - from.x, y - from.y, SNAP_DISTANCE / shown.view.scale);
        guides = step.guides;
        if (title) change(label, { ...onPhotos(title), ...step.place });
        else changePlace(thing, label, step.place);
      },
    };
    if (!draft) editing.startDrag(label);
  }

  /** From the canvas's edge to the photos. */
  function stripOf(title: CollageText): { readonly top: number; readonly bottom: number } {
    const { height } = shown.canvas;
    const high = heightOfStrip(titlesIn(draft ? choicesWith(draft) : editing.choices)!.room, title.titleAt!) + shown.margin;
    return title.titleAt === "top" ? { top: 0, bottom: high } : { top: height - high, bottom: height };
  }

  function endDrag(): void {
    if (!drag) return;
    const text = pickedText();
    // More lines need more room. A corner is where the person put it.
    if (text && !text.titleAt && !isSticker(drag.thing) && (drag.handle === "e" || drag.handle === "w")) change(drag.label, placeOf(onCanvas(seen(drag.thing), seen(text), shown.canvas)));
    const { thing } = drag;
    drag = undefined;
    guides = [];
    editing.endDrag();
    if (!isSticker(thing)) letStickersGiveWay(editing.choices.texts.map((one) => (one.id === thing.id ? thing : one)));
    requestFrame();
  }

  const snugPlace = (text: CollageText) => {
    const { x, y, width } = snug(seen(text), shown.canvas);
    return { x, y, width };
  };

  const placeOf = ({ x, y }: CollageText) => ({ x, y });

  function fitDraft(): void {
    draft = asUnmovedAs(draft!, { ...draft!, ...snugPlace({ ...draft!, width: startingText.width }) });
    draftFitsFiles = loadedFileCount();
  }

  /** Everything while a key is down is one undo step. */
  function nudge(key: string, { x, y }: Point, resizes: boolean): void {
    const thing = picked()!;
    if (!isSticker(thing) && thing.titleAt && !resizes) return y === 0 ? undefined : moveTitle(y < 0 ? "top" : "bottom");
    if (!isSticker(thing) && thing.titleAt && x !== 0) return;
    const label = `${resizes ? "Resize" : "Move"} ${isSticker(thing) ? "sticker" : "text"}`;
    if (heldKey !== undefined && editing.history.gesture?.label !== label) endKeyDrag();
    if (heldKey === undefined) {
      heldKey = key;
      heldFrom = thing;
      if (!draft) editing.startDrag(label);
    }
    const { canvas } = shown;
    const step = KEY_STEP * Math.min(canvas.width, shown.windowWidth / shown.view.scale);
    if (!resizes) return changePlace(thing, label, movedText(thing, frameOf(thing), canvas, x * step, y * step, 0).place);
    if (isSticker(thing)) return changePickedSticker(label, { size: thing.size * KEY_SCALE ** (x - y) });
    const text = thing;
    if (y !== 0) {
      const size = Math.max(SMALLEST_TEXT, Math.min(textLimits.maxSize, text.size * KEY_SCALE ** -y));
      const width = (text.width * size) / text.size;
      return change(label, { size, width, ...placeOf(onCanvas(seen(text), { ...seen(text), size, width }, canvas)) });
    }
    const { widthForWords, widthForLines } = textFit(seen(text));
    const width = Math.max(widthForWords, Math.min(widthForLines, text.width + (x * step * 2) / canvas.width));
    change(label, { width, ...placeOf(onCanvas(seen(text), { ...seen(text), width }, canvas)) });
  }

  function changeTitle(textId: string, { font, ...words }: Partial<OfferedTitle>): void {
    pick(textId);
    const title = storedText(textId);
    const hasOwnLook = title && !title.followsBackground && lookNameOf(title);
    change("Change title", { ...words, ...(font && !hasOwnLook && { font }) });
    justOffered = textId;
  }

  function startWith(kind: "text" | "title" | "text at the top", offered?: OfferedTitle): void {
    const { texts } = editing.choices;
    pick(undefined);
    photos.unpick();
    const id = crypto.randomUUID();
    const details = kind === "text" ? detailsUnderPhotos(id) : undefined;
    if (kind === "title") draft = { ...startingTitle, id, font: offered?.font ?? texts.at(-1)?.font ?? startingTitle.font };
    else if (details) draft = details;
    else {
      const last = textsOf(editing.choices).at(-1);
      draft = { ...startingText, id, ...(last && { font: last.font, color: last.color, backing: last.backing }), ...(offered && { font: offered.font }), size: texts.length === 0 ? startingText.size : kind === "text" ? detailsSize() : NEXT_TITLE_SIZE };
      fitDraft();
      draft = { ...draft, y: kind === "text" ? freePlace(draft) : topPlace(draft) };
      if (last) draft = changeText([draft], id, lookAt(seen(draft), last))[0]!;
      if (kind === "text") noteUnmoved(draft, last);
    }
    pickedId = id;
    if (offered) change("Add title", { words: offered.words });
    justOffered = offered && id;
    requestFrame();
  }

  function detailsSize(): number {
    const { width, height } = shown.canvas;
    return Math.max(SMALLEST_TEXT, DETAILS_SIZE * Math.min(1, height / width));
  }

  /** What the first text after a title starts as, so that an invitation has its title and its details beside the photos: at the other edge, or next to the title where that takes too much from them. */
  function detailsUnderPhotos(id: string): CollageText | undefined {
    const [title, ...others] = textsOf(editing.choices);
    if (!title?.titleAt || others.length > 0 || editing.choices.isFreeform) return undefined;
    const { font, color, backing, followsBackground, withShadow, hasUsualColor } = title;
    const { followsBackground: _, withShadow: __, ...start } = startingTitle;
    const details: CollageText = {
      ...start, id, titleAt: "bottom", size: DETAILS_SIZE, font, color,
      ...(followsBackground !== undefined && { followsBackground, ...(hasUsualColor && { hasUsualColor }) }), ...(withShadow ? { withShadow } : { backing }),
    };
    // As high as in the usual font, so a title in a taller one, as presets offer them, leads to the same place.
    const leftWith = (details: CollageText) => leftForPhotos([title, withPlaceholder(details)].map((text) => ({ ...text, font: startingTitle.font })), shown.canvas, shown.margin);
    if (leftWith(details) >= ABOUT_HALF) return details;
    if (title.size < details.size) return undefined; // A title of many lines has no room for more beside it.
    const besideTitle = { ...details, titleAt: title.titleAt };
    return shown.canvas.width < shown.canvas.height * WIDEST_FOR_BOTH && leftWith(besideTitle) >= LEAST_FOR_PHOTOS ? besideTitle : undefined;
  }

  function startWithSticker(drawing: StickerDrawingId): void {
    const { stickers } = editing.choices;
    if (stickers.length >= stickerLimits.stickers) return;
    pick(undefined);
    const { canvas, view, takenAreas } = shown;
    const inWindow = (length: number, offset: number, size: number) => [Math.max(0, -offset / view.scale), Math.min(size, (length - offset) / view.scale)] as const;
    const [[left, right], [top, bottom]] = [inWindow(shown.windowWidth, view.offsetX, canvas.width), inWindow(shown.windowHeight, view.offsetY, canvas.height)];
    const isInView = right > left && bottom > top; // The collage can be moved out of the window.
    const seenArea = isInView ? { left, right, top, bottom } : { left: 0, right: canvas.width, top: 0, bottom: canvas.height };
    const [wide, high] = stickerSides({ drawing, size: 1 });
    // A ribbon looks as large as a ball when it takes as much room.
    const side = (STICKER_SIZE * Math.sqrt(canvas.width * canvas.height)) / Math.max(Math.sqrt(wide * high), 0.6);
    const size = Math.min(side, STICKER_IN_VIEW * Math.min((seenArea.right - seenArea.left) / wide, (seenArea.bottom - seenArea.top) / high)) / canvas.width;
    const place = placeForSticker(wide * size * canvas.width, high * size * canvas.width, seenArea, { ...takenAreas, texts: takenByThings() }, EDGE_MARGIN * canvas.width);
    const id = crypto.randomUUID();
    const color = colorOf(stickerDrawings[drawing].color);
    editing.change("Add sticker", { stickers: addSticker(stickers, { id, drawing, x: place.x / canvas.width, y: place.y / canvas.height, size, angle: 0, color, hasEdge: true, findsPlace: true }) });
    followedIn = lastStep();
    pick(id);
    unfinished = { ...whenDone(), isAdded: true };
    requestFrame();
  }

  const whenDone = () => ({ step: lastStep(), stickers: editing.choices.stickers });

  /** Which one it is. Not by its choices: those can be corrected, as when an added photo can't be opened. */
  function lastStep(): string {
    const { gesture, undoSteps, redoSteps, current } = editing.history;
    const isOpen = gesture !== null && gesture.state !== current;
    return [undoSteps.length + (isOpen ? 1 : 0), redoSteps.length, isOpen ? gesture.label : undoSteps.at(-1)?.label].join(" ");
  }

  function letStickersFollow(): void {
    const besideIds = textsBesidePhotos();
    unfinished = editing.choices.stickers.length > 0 || besideIds.size > 0 || gotUnderneath.size > 0 || editing.choices.texts.some(isLeftBare) || needsRoomInSize() ? { ...whenDone(), besideIds } : undefined;
    if (!unfinished) return;
    followedIn = lastStep();
    requestFrame();
  }

  function finishStep(): "stickers" | "text" | undefined {
    const step = unfinished;
    unfinished = undefined;
    if (!step || step.step !== lastStep() || step.stickers !== editing.choices.stickers) return undefined; // Undone, or something else came after it.
    if (step.textId !== undefined) {
      const text = storedText(step.textId);
      if (!text || text.titleAt) return undefined;
      const placed = bareWhereItIs(changeText([text], text.id, { y: freePlace(text) })[0]!);
      noteUnmoved(placed, undefined); // Nobody has said where on the photos.
      if (text === draft) draft = placed;
      else if (placed !== text) editing.finishStep({ texts: editing.choices.texts.map((one) => (one === text ? placed : one)) });
      const stickers = stickersInPlace(editing.choices.stickers);
      if (stickers !== editing.choices.stickers) editing.finishStep({ stickers });
      return "text";
    }
    if (step.forTexts) {
      // While somebody types, each step starts from where they were, so they come back when there is room again.
      const stickers = stickersInPlace(editing.history.gesture?.state.stickers ?? step.stickers, step.forTexts === "photos stay");
      if (stickers !== step.stickers) editing.finishStep({ stickers });
      return "text";
    }
    const texts = apartInSize(textsToRead(step.besideIds ?? new Set()));
    if (texts !== editing.choices.texts) editing.finishStep({ texts });
    if (step.stickers.length === 0) return undefined;
    const stickers = step.isAdded ? step.stickers : stickersInPlace(step.stickers); // An added one is in the best place that can be seen.
    if (stickers !== editing.choices.stickers) editing.finishStep({ stickers });
    return "stickers";
  }

  function beforeStep(): CollageChoices {
    const { gesture, undoSteps, current } = editing.history;
    return gesture?.state ?? undoSteps.at(-1)?.state ?? current;
  }

  /** Texts that went out of the way in another size, and where they were before that. They go back once there is room. */
  const movedInSize = new WeakMap<CollageText, Point>();
  /** Texts that cover another one because the canvas had no room for all. */
  const withoutRoom = new WeakSet<CollageText>();

  function needsRoomInSize(): boolean {
    const { texts } = editing.choices;
    return texts.length > 1 && texts.some(({ titleAt }) => !titleAt) && !isSame(insideOf(beforeStep()), insideOf(editing.choices));
  }

  /**
   * On another canvas, texts can come to lie on each other. The ones that nobody has moved make room first, and then those that a
   * person has put somewhere, but not where the person has put one on another. The same list when all can stay.
   */
  function apartInSize(texts: readonly CollageText[]): readonly CollageText[] {
    if (!needsRoomInSize()) return texts;
    const before = beforeStep();
    const [canvas, canvasBefore] = [shown.canvas, insideOf(before)];
    const storedBefore = new Map(before.texts.map((text) => [text.id, text]));
    const areasBefore = new Map(textsOf(before).map((text) => [text.id, areaIn(textFrame(text, canvasBefore))]));
    // An other look can have been given to it just now, so it isn't the same object any more.
    const homes = new Map(editing.choices.texts.flatMap((text) => (movedInSize.has(text) ? [[text.id, movedInSize.get(text)!] as const] : [])));
    const atHome = texts.map((text) => (homes.has(text.id) ? asUnmovedAs(text, changeText([text], text.id, homes.get(text.id)!)[0]!) : text));
    const things = textsOf({ ...editing.choices, texts: atHome }).map((drawn, i) => ({ stored: atHome[i]!, drawn, area: areaIn(textFrame(drawn, canvas)), isFree: unmovedText(atHome[i]!) !== undefined && drawn.angle === 0 }));
    type One = (typeof things)[number];
    const isPutThere = (one: One, other: One) => {
      const [a, b] = [areasBefore.get(one.stored.id), areasBefore.get(other.stored.id)];
      return !(one.isFree && other.isFree) && a !== undefined && b !== undefined && !isApart(a, [b]) && ![one, other].some(({ stored }) => withoutRoom.has(storedBefore.get(stored.id)!));
    };
    const titles = things.filter(({ drawn }) => drawn.titleAt);
    const [put, free] = [false, true].map((isFree) => things.filter((one) => !one.drawn.titleAt && one.isFree === isFree)) as [One[], One[]];
    const { takenAreas } = shown;
    const faces = [...takenAreas.faces, ...editing.choices.stickers.filter(({ findsPlace }) => !findsPlace).map((sticker) => areaIn(stickerFrame(sticker, canvas)))];
    const edge = EDGE_MARGIN * canvas.width;

    const inTurn = (gap: number): ReadonlyMap<One, Area> | undefined => {
      const areas = new Map(titles.map((title) => [title, title.area]));
      for (const one of [...put, ...free]) {
        const others = [...areas].filter(([other]) => !isPutThere(one, other)).map(([, area]) => area);
        let { area } = one;
        if (!isApart(area, others)) {
          const [width, height] = [area.right - area.left, area.bottom - area.top];
          const middle = { x: (area.left + area.right) / 2, y: (area.top + area.bottom) / 2 };
          const withGaps = others.map(({ left, right, top, bottom }) => ({ left: left - gap, right: right + gap, top: top - gap, bottom: bottom + gap }));
          const there = one.isFree && areaOf(middle.x, placeForText(width, height, canvas, { ...takenAreas, texts: withGaps, faces }, edge, middle.y / canvas.height) * canvas.height, width, height, 0);
          if (there && isApart(there, others)) area = there;
          else {
            const place = nearestFree(area, others, canvas, gap);
            if (!place) return undefined;
            area = areaOf(place.x, place.y, width, height, 0);
          }
        }
        areas.set(one, area);
      }
      return areas;
    };
    const stacked = (gap: number): ReadonlyMap<One, Area> | undefined => {
      const all = [...put, ...free];
      if (all.some((one, i) => all.slice(i + 1).some((other) => isPutThere(one, other)))) return undefined;
      const top = Math.max(0, ...titles.filter(({ drawn }) => drawn.titleAt === "top").map(({ area }) => area.bottom));
      const bottom = Math.min(canvas.height, ...titles.filter(({ drawn }) => drawn.titleAt === "bottom").map(({ area }) => area.top));
      const middles = belowEachOther(all.map(({ area }) => area), top, bottom, gap);
      return middles && new Map(all.map((one, i) => {
        const { left, right, top, bottom } = one.area;
        return [one, areaOf((left + right) / 2, middles[i]!, right - left, bottom - top, 0)];
      }));
    };
    const gap = edge / 4;
    const areas = inTurn(gap) ?? stacked(gap) ?? inTurn(0) ?? stacked(0);
    const done = things.map((one): CollageText => {
      const { stored, drawn, area } = one;
      if (drawn.titleAt) return stored;
      const there = areas?.get(one) ?? area;
      const home = { x: stored.x, y: stored.y };
      const [x, y] = [home.x + (there.left - area.left) / canvas.width, home.y + (there.top - area.top) / canvas.height];
      const hasMoved = there !== area;
      const known = unmovedText(stored);
      let next = hasMoved ? asUnmovedAs(stored, changeText([stored], stored.id, { x, y })[0]!) : stored;
      // It can come to lie on photos.
      if ((hasMoved || homes.has(stored.id)) && known?.lookFrom && !stored.hasUsualColor) next = asUnmovedAs(next, changeText([next], next.id, lookAt(next, known.lookFrom))[0]!);
      if (hasMoved) movedInSize.set(next, home);
      if (!areas) withoutRoom.add(next);
      return next;
    });
    console.log("APART " + JSON.stringify({ canvas, hadAreas: !!areas, t: things.map((one, i) => [one.stored.words, one.isFree, one.stored.titleAt, +one.stored.y.toFixed(4), +one.drawn.y.toFixed(4), +done[i]!.y.toFixed(4), homes.has(one.stored.id), one.area.top, one.area.bottom]) }));
    return isSame(done, editing.choices.texts) ? editing.choices.texts : done;
  }

  /** In another size the texts are in other places already, while the photos are still in their old ones. */
  function textsBesidePhotos(): ReadonlySet<string> {
    if (!isSame(beforeStep().size, editing.choices.size)) return new Set();
    return new Set(editing.choices.texts.filter((text) => !text.titleAt && isBeside(text)).map(({ id }) => id));
  }

  const isBeside = (text: CollageText) => shown.isBesidePhotos(textFrame(seen(text), shown.canvas));

  /** With nothing behind it by choice, it shows another color beside the photos if nobody could read its own there. */
  function bareWhereItIs(text: CollageText): CollageText {
    if (text.titleAt || !isLeftBare(text) || text.followsBackground === isBeside(text)) return text;
    return asUnmovedAs(text, { ...text, followsBackground: !text.followsBackground });
  }

  /** The texts, with something behind each that was beside the photos and now is on them. The same list when all can stay. One that somebody left bare on the photos stays so. */
  function textsToRead(besideIds: ReadonlySet<string>): readonly CollageText[] {
    let { texts } = editing.choices;
    for (const text of texts) {
      if (isLeftBare(text)) {
        const next = bareWhereItIs(text);
        if (next !== text) texts = texts.map((one) => (one === text ? next : one));
        continue;
      }
      const now = ownLook(text);
      const got = gotUnderneath.get(text.id);
      const isAsGiven = got !== undefined && isSame(got.given, now);
      if (text.titleAt || !(isAsGiven || besideIds.has(text.id))) continue;
      const was = isAsGiven ? got.was : now;
      const before = coloredText({ ...text, ...was } as CollageText, editing.choices.background);
      const isBesideNow = isBeside(before);
      const { background } = editing.choices;
      const stays = isBesideNow ? was.followsBackground !== undefined || !lookNameOf(before) : was.followsBackground === false && isBareByChoice(before, background);
      const given: OwnLook = stays ? was : was.followsBackground === false ? { ...was, ...readableOnPhotos(was) } : lookWhereItLands(before, isBesideNow, background);
      if (isBesideNow) gotUnderneath.delete(text.id);
      else gotUnderneath.set(text.id, { was, given });
      if (!isSame(given, now)) texts = texts.map((one) => (one === text ? asUnmovedAs(text, changeText([text], text.id, given)[0]!) : one));
    }
    return texts;
  }

  /** With each goes what lies on it, or below it. */
  function moveOffFaces(stickerIds: readonly string[]): boolean {
    const { canvas, takenAreas } = shown;
    let { stickers, texts } = editing.choices;
    const moved = new Set<string>();
    for (const id of stickerIds) {
      if (moved.has(id)) continue;
      const things = [...stickers, ...textsOf({ ...editing.choices, texts })].map((thing) => ({ thing, area: areaIn(frameOf(thing)) }));
      const together = things.filter((one) => one.thing.id === id);
      for (const one of together) together.push(...things.filter((other) => !together.includes(other) && !isInStrip(other.thing) && liesOn(one.area, other.area)));
      const own = around(together.map(({ area }) => area));
      const middle = { x: (own.left + own.right) / 2, y: (own.top + own.bottom) / 2 };
      const taken = { ...takenAreas, texts: things.filter((one) => !together.includes(one)).map(({ area }) => area) };
      const place = placeForSticker(own.right - own.left, own.bottom - own.top, wholeCanvas(), taken, EDGE_MARGIN * canvas.width, middle);
      for (const { thing } of together) {
        moved.add(thing.id);
        const to = { x: thing.x + (place.x - middle.x) / canvas.width, y: thing.y + (place.y - middle.y) / canvas.height };
        if (isSticker(thing)) stickers = changeSticker(stickers, thing.id, { ...to, findsPlace: true }); // Off faces in the next looks, too.
        else texts = changeText(texts, thing.id, to);
      }
    }
    if (stickers.some((sticker) => moved.has(sticker.id) && coversFace(areaIn(frameOf(sticker)), takenAreas.faces))) return false;
    for (const sticker of editing.choices.stickers) if (moved.has(sticker.id)) movedFrom.set(sticker.id, sticker);
    editing.change(stickerIds.length === 1 ? "Move sticker" : "Move stickers", { stickers, texts });
    return true;
  }

  function shrinkOffFaces(stickerIds: readonly string[]): boolean {
    const { canvas, takenAreas } = shown;
    const before = editing.choices.stickers;
    let stickers = before;
    for (const id of stickerIds) {
      const sticker = stickers.find((one) => one.id === id)!;
      const taken = { ...takenAreas, texts: [...stickers.filter((one) => one !== sticker), ...textsOf(editing.choices)].map(frameOf).map(areaIn) };
      const near = { x: sticker.x * canvas.width, y: sticker.y * canvas.height };
      for (let part = SMALLER_STEP; part > SMALLEST_PART; part *= SMALLER_STEP) {
        const smaller = { ...sticker, size: sticker.size * part };
        const { left, right, top, bottom } = areaIn(frameOf(smaller));
        const { x, y } = placeForSticker(right - left, bottom - top, wholeCanvas(), taken, EDGE_MARGIN * canvas.width, near);
        const placed = { size: smaller.size, x: x / canvas.width, y: y / canvas.height };
        if (coversFace(areaIn(frameOf({ ...smaller, ...placed })), takenAreas.faces)) continue;
        stickers = changeSticker(stickers, id, placed);
        break;
      }
    }
    if (stickers === before) return false;
    editing.change(stickerIds.length === 1 ? "Make sticker smaller" : "Make stickers smaller", { stickers });
    return true;
  }

  const wholeCanvas = (): Area => ({ left: 0, right: shown.canvas.width, top: 0, bottom: shown.canvas.height });
  const isInStrip = (thing: Thing) => !isSticker(thing) && thing.titleAt !== undefined;

  /** Those that somebody put somewhere, and those that something else was put on: Quilto itself never puts one onto the other. */
  function stickersPutByPerson(): ReadonlySet<string> {
    const { stickers } = editing.choices;
    const isPut = (thing: Thing) => (isSticker(thing) ? !thing.findsPlace : !isInStrip(thing) && !unmovedText(storedText(thing.id)!));
    const put = [...stickers, ...textsOf(editing.choices)].filter(isPut).map((thing) => areaIn(frameOf(thing)));
    return new Set(stickers.filter((sticker) => isPut(sticker) || put.some((area) => liesOn(area, areaIn(frameOf(sticker))))).map(({ id }) => id));
  }

  /** The stickers, each that nobody has put somewhere where it covers nothing, or `onlyOffTexts`, if photos and faces are where they were. The same list when all can stay. */
  function stickersInPlace(before: readonly CollageSticker[], onlyOffTexts = false): readonly CollageSticker[] {
    const { canvas, takenAreas } = shown;
    const texts = textsOf(editing.choices).map(frameOf).map(areaIn);
    const put = stickersPutByPerson();
    let stickers = before;
    const areas = new Map(stickers.map((sticker) => [sticker.id, areaIn(frameOf(sticker))]));
    for (const sticker of stickers) {
      if (put.has(sticker.id) || shown.inOtherSizes.isBack(sticker, editing.choices)) continue;
      const own = areas.get(sticker.id)!;
      areas.delete(sticker.id);
      const taken = { ...takenAreas, texts: [...texts, ...areas.values()] };
      if (onlyOffTexts ? !isApart(own, texts) : !coversNothing(own, taken)) {
        const near = { x: sticker.x * canvas.width, y: sticker.y * canvas.height };
        const { x, y } = placeForSticker(own.right - own.left, own.bottom - own.top, wholeCanvas(), taken, EDGE_MARGIN * canvas.width, near);
        stickers = changeSticker(stickers, sticker.id, { x: x / canvas.width, y: y / canvas.height, findsPlace: true });
        shown.inOtherSizes.noteFound(sticker, stickers.find(({ id }) => id === sticker.id)!, canvas);
      }
      areas.set(sticker.id, areaIn(frameOf(stickers.find(({ id }) => id === sticker.id)!)));
    }
    return stickers;
  }

  function stickersOnFaces(): StickersOnFaces {
    const { faces } = shown.takenAreas;
    if (faces.length === 0) return { put: [], withoutPlace: [] };
    const putIds = stickersPutByPerson();
    const ids = editing.choices.stickers.filter((sticker) => movedFrom.get(sticker.id) !== sticker && coversFace(areaIn(frameOf(sticker)), faces)).map(({ id }) => id);
    return { put: ids.filter((id) => putIds.has(id)), withoutPlace: ids.filter((id) => !putIds.has(id)) };
  }

  const areaIn = ({ x, y, width, height, angle }: TextFrame): Area => areaOf(x, y, width, height, angle);
  const takenByThings = (exceptId?: string) => [...editing.choices.stickers, ...textsOf(editing.choices)].filter(({ id }) => id !== exceptId).map(frameOf).map(areaIn);

  /** In a story below what apps cover, also with a second line. */
  function topPlace(text: CollageText): number {
    const { canvas } = shown;
    const atEdge = onCanvas({ ...seen(text), size: textLimits.minSize }, { ...seen(text), y: 0 }, canvas).y;
    const covered = coveredByApps(canvas);
    return covered ? (covered + textFrame(seen(text), canvas).height) / canvas.height : atEdge;
  }

  /** Of a text like `last` where `text` is. Words that are typed can make it as wide as a text gets. */
  function lookAt(text: CollageText, last: Parameters<typeof lookWhereItLands>[0]) {
    return lookWhereItLands(last, shown.isBesidePhotos(textFrame({ ...text, width: WIDEST }, shown.canvas)), editing.choices.background);
  }

  function heightWith(text: CollageText, moreLines: number): number {
    return textFrame({ ...text, words: text.words + "\n".repeat(moreLines) }, shown.canvas).height;
  }

  /** With room for more lines, if nothing at all is in the way of them. */
  function freePlace(text: CollageText): number {
    const { canvas, takenAreas } = shown;
    const [width, edge, taken] = [WIDEST * canvas.width, EDGE_MARGIN * canvas.width, { ...takenAreas, texts: takenByThings(text.id) }];
    const roomy = heightWith(seen(text), LINES_TO_COME);
    const y = placeForText(width, roomy, canvas, taken, edge);
    const isFree = taken.texts.length > 0 && isApart(areaOf(canvas.width / 2, y * canvas.height, width, roomy, 0), [...taken.texts, ...taken.faces, ...(taken.largePhoto ? [taken.largePhoto] : [])]);
    return isFree ? y : placeForText(width, textFrame(seen(text), canvas).height, canvas, taken, edge);
  }

  function apart(text: CollageText, before: CollageText): CollageText {
    const stored = storedText(text.id);
    const known = stored && unmovedText(stored);
    // All the way back, it is where it was.
    if (!known || text.titleAt || text.angle !== 0 || (text.words === before.words && text.size === before.size && text.font === before.font)) return text;
    const { canvas, takenAreas } = shown;
    const others = drawnTexts().filter(({ id }) => id !== text.id).map((other) => areaIn(textFrame(other, canvas)));
    const isFree = (one: CollageText) => isApart(areaIn(textFrame(one, canvas)), others);
    const { x, y, color, backing } = stored;
    const here = onCanvas(before, { ...text, x, y, color, backing }, canvas); // It can have moved since `before`.
    const { lookFrom } = known;
    const withLook = (one: CollageText) => (lookFrom && !one.hasUsualColor ? changeText([one], one.id, lookAt(one, lookFrom))[0]! : one); // It can have grown onto the photos.
    if (isFree(here)) return withLook(here);
    const taken = { ...takenAreas, texts: others, faces: [...takenAreas.faces, ...editing.choices.stickers.map((sticker) => areaIn(stickerFrame(sticker, canvas)))] };
    const narrow = textFrame(here, canvas).width;
    for (const [width, moreLines] of [[WIDEST * canvas.width, LINES_TO_COME], [WIDEST * canvas.width, 0], [narrow, LINES_TO_COME], [narrow, 0]] as const) {
      const height = heightWith(here, moreLines);
      const there = { ...here, y: placeForText(width, height, canvas, taken, EDGE_MARGIN * canvas.width, here.y) };
      if (isApart(areaOf(there.x * canvas.width, there.y * canvas.height, narrow, height, 0), others)) return withLook(there);
    }
    return withLook(here);
  }

  function endKeyDrag(): void {
    if (heldKey === undefined) return;
    heldKey = undefined;
    editing.endDrag();
    const thing = picked();
    if (!thing || thing === heldFrom) return;
    if (!isSticker(thing)) letStickersGiveWay(editing.choices.texts.map((one) => (one.id === thing.id ? (heldFrom as CollageText) : one)));
    const { x, y, width, height } = frameOf(thing);
    const isAsLarge = thing.size === heldFrom!.size && (isSticker(thing) || thing.width === (heldFrom as CollageText).width);
    const share = (length: number, side: "width" | "height") => `${Math.round((length / shown.canvas[side]) * 100)}%`;
    announce(isAsLarge
      ? `Moved to ${share(x, "width")} across, ${share(y, "height")} down`
      : `Now ${share(width, "width")} wide, ${share(height, "height")} high`);
  }
  addEventListener("keyup", ({ key }) => {
    if (key === heldKey) endKeyDrag();
  });
  addEventListener("blur", endKeyDrag);

  // Before the photos' own keys and the view's.
  canvas.addEventListener("keydown", (event) => {
    if (pickedId === undefined || event.ctrlKey || event.metaKey || event.altKey) return;
    const direction = DIRECTIONS[event.key];
    if (event.key === "Escape" || event.key === "Tab" || event.key === "Shift") return;
    if (pickedSticker() && !direction && !["Delete", "Backspace", "Enter"].includes(event.key)) return; // For the view, like + and -.
    event.stopImmediatePropagation();
    if (letGoIfGone()) return;
    if (drag) return event.preventDefault();
    if (direction) nudge(event.key, direction, event.shiftKey);
    else if (event.key === "Delete" || event.key === "Backspace") remove();
    else if (event.key === "Enter") edit();
    else {
      if (event.key.length !== 1) return;
      startTyping(justOffered !== undefined && justOffered === pickedId); // The letter goes on to the field.
      justOffered = undefined;
      return;
    }
    event.preventDefault();
  }, { capture: true });
  canvas.addEventListener("pointerdown", () => {
    wasTyping = ["text-words", "sticker-words"].includes(document.activeElement?.id ?? "");
    typesOnClick = false;
    typeOnFrame = undefined;
  }, { capture: true });
  canvas.addEventListener("click", () => {
    if (typesOnClick && pickedText()) startTyping(false);
    else if (typesOnClick && hasRoom(pickedSticker())) startWriting();
    else typeOnFrame?.();
    typesOnClick = false;
    typeOnFrame = undefined;
  });
  canvas.addEventListener("pointermove", (event) => {
    if (event.buttons !== 0 || photos.needsPress) return;
    const { left, top } = canvas.getBoundingClientRect();
    const at = { x: event.clientX - left, y: event.clientY - top };
    const handle = handleOfPicked(at, HANDLE_REACH);
    if (handle) canvas.style.cursor = cursorFor(handle, boxOf(picked()!).angle);
    else if (idAt(at)) canvas.style.cursor = "move";
    else if (photos.pickedId === undefined) canvas.style.cursor = shown.typingOnFrame(at) ? "text" : "";
  });
  toolbar.addEventListener("click", (event) => {
    if (!letGoIfGone()) return;
    event.stopPropagation();
    canvas.focus({ preventScroll: true });
  }, { capture: true });
  editButton.addEventListener("click", edit);
  toolbar.querySelector("[data-text=remove]")!.addEventListener("click", remove);
  toolbar.querySelector("[data-text=done]")!.addEventListener("click", () => {
    pick(undefined);
    canvas.focus({ preventScroll: true });
  });

  function edit(): void {
    if (hasRoom(pickedSticker())) startWriting();
    else if (pickedSticker()) showStickers();
    else startTyping(false);
  }

  /** The picked sticker, while one can see that it has room for words. */
  function withoutWordsYet(): CollageSticker | undefined {
    const sticker = photos.isCropping ? undefined : pickedSticker();
    return hasRoom(sticker) && !sticker!.words ? sticker : undefined;
  }

  /** While their file can't be read, it asks again, because the connection can come back without a word. */
  function loadLaterStickers(): void {
    clearTimeout(askingAgain);
    loadStickers(editing.choices.stickers).catch(async () => {
      if (await hasNewVersion()) return; // The file is gone for good, and a message says what helps.
      clearTimeout(askingAgain);
      askingAgain = setTimeout(loadLaterStickers, ASK_AGAIN_MS);
    });
  }

  function loadFonts(retries = false): void {
    const { stickers } = editing.choices;
    const texts = [...textsOf(editing.choices), ...wordsOnStickers(stickers)];
    const writable = withoutWordsYet();
    fontsFor = [textsOf(editing.choices), stickers, draft, writable];
    loadLaterStickers();
    const all = [...texts, ...(draft ? [seen(draft)] : []), ...(writable ? [wordsPlaceholder] : [])];
    if (all.length === 0) return;
    void loadTextFonts(all, retries).catch(() => undefined);
  }

  function comeBack(): void {
    noteComeBack(); // Also for a font that was chosen and is on its way: no text has it yet.
    loadFonts(true);
  }

  addEventListener("online", comeBack);

  function putBack(): void {
    if (!drag) return photos.putBack();
    draft &&= drag.draft;
    drag = undefined;
    guides = [];
    editing.cancelDrag();
    editing.endDrag();
    requestFrame();
  }

  function draw(view: View): void {
    // A photo that is being cropped is over everything.
    const texts = photos.isCropping ? noTexts : drawnTexts();
    const stickers = photos.isCropping ? noStickers : editing.choices.stickers;
    drawing.hidden = texts.length === 0 && stickers.length === 0 && !draft;
    if (drawing.hidden) {
      drawnFor = [];
      return;
    }
    // Only after a change, and not for every step of a drag.
    const writable = withoutWordsYet();
    if ([texts, stickers, draft, writable].some((value, i) => value !== fontsFor[i]) && !drag && heldKey === undefined) loadFonts();
    const { width, height } = canvas;
    const needed = [texts, stickers, writable, draft && seenDraft(draft), view.scale, view.offsetX, view.offsetY, shown.collage, width, height, loadedFileCount(), hasLaterStickers()];
    if (needed.every((value, i) => value === drawnFor[i])) return;
    drawnFor = needed;
    if (drawing.width !== width) drawing.width = width;
    if (drawing.height !== height) drawing.height = height;
    const context = drawing.getContext("2d")!;
    context.clearRect(0, 0, width, height);
    const inPixels = { scale: view.scale * devicePixelRatio, offsetX: view.offsetX * devicePixelRatio, offsetY: view.offsetY * devicePixelRatio };
    context.save();
    clipToCollage(context, shown.collage, inPixels);
    drawStickers(context, stickers, shown.canvas, inPixels);
    if (writable) {
      context.globalAlpha = 0.6;
      drawStickerWords(context, writable, { text: wordsPlaceholder.words, font: wordsPlaceholder.font }, shown.canvas, inPixels);
      context.globalAlpha = 1;
    }
    drawTexts(context, texts, shown.canvas, inPixels);
    context.globalAlpha = 0.6;
    if (draft) drawTexts(context, [seen(draft)], shown.canvas, inPixels);
    context.restore();
  }

  return {
    get waitingTitle() {
      return draft?.titleAt && withPlaceholder(draft);
    },
    get picked() {
      return pickedText();
    },
    asChosen(text) {
      const chosen = text.titleAt && (draft?.id === text.id ? draft : editing.choices.texts.find(({ id }) => id === text.id));
      return chosen ? { ...text, size: chosen.size } : text;
    },
    backgroundBehind,
    get pickedSticker() {
      return pickedSticker();
    },
    get isStickerUnderText() {
      const sticker = pickedSticker();
      return sticker !== undefined && isUnderText(sticker, textsOf(editing.choices), shown.canvas);
    },
    get isCarrying() {
      return drag !== undefined;
    },
    get isCropping() {
      return photos.isCropping;
    },
    boxIn(view) {
      const thing = picked();
      return thing && boxOf(thing, view);
    },
    add: () => startWith("text"),
    addTitle: (offered) => startWith(editing.choices.isFreeform ? "text at the top" : "title", offered),
    changeTitle,
    addSticker: startWithSticker,
    changeSticker: changePickedSticker,
    letStickersFollow,
    noteFaces() {
      if (!unfinished && followedIn === lastStep()) letStickersFollow();
    },
    get isStepUnfinished() {
      return unfinished !== undefined;
    },
    finishStep,
    moveOffFaces,
    shrinkOffFaces,
    stickersOnFaces,
    moveTitle,
    pick,
    keepOnly(label, stays) {
      changeTexts(label, editing.choices.texts.filter(stays));
      const from = editing.history.gesture?.state;
      const { texts } = editing.choices;
      // Nothing is left of this step, so the next frame would come too late.
      if (from && texts.length === from.texts.length && texts.every((text, i) => text === from.texts[i])) editing.finishStep({ stickers: from.stickers });
    },
    change: changeInPlace,
    apart,
    remove,
    loadFonts: comeBack,
    settle() {
      endKeyDrag();
      endDrag();
    },
    stepBack() {
      if (pickedId === undefined) return false;
      pick(undefined);
      return true;
    },
    press(at) {
      const id = photos.needsPress ? undefined : idAt(at);
      if (id === undefined && handleOfPicked(at, HANDLE_REACH)) return;
      if (id !== undefined && id === pickedId) typesOnClick = true;
      else if (id !== undefined) pick(id);
      else {
        const endsTyping = wasTyping && pickedId !== undefined;
        pick(undefined);
        if (endsTyping) return;
        typeOnFrame = photos.needsPress ? undefined : shown.typingOnFrame(at);
        if (typeOnFrame) photos.unpick();
        else photos.press(at);
      }
    },
    pickUp(at, source) {
      const [idBefore, draftBefore, pickPhotoAgain] = [pickedId, draft, photos.rememberPick()];
      pickAgain = () => {
        pickPhotoAgain();
        [pickedId, draft] = [idBefore, draftBefore];
        requestFrame();
      };
      const under = photos.needsPress ? undefined : idAt(at);
      // Around a handle there is room for a finger, but not where another sticker or text is.
      const handle = handleOfPicked(at, under === undefined || under === pickedId ? reachOf(source) : HANDLE_REACH);
      const id = handle ? pickedId : photos.hasHandleAt(at, source) ? undefined : under;
      // Like a tap, a rest elsewhere can only end typing. That is known when the finger is lifted.
      if (source === "rested finger" && wasTyping && pickedId !== undefined && id !== pickedId) return "moves view";
      if (id === undefined) {
        const use = photos.pickUp(at, source);
        if (use !== "moves view") pick(undefined);
        return use;
      }
      pick(id);
      startDrag(at, handle);
      requestFrame();
      return "carries photo";
    },
    carry(at) {
      if (drag) drag.to(at);
      else photos.carry(at);
    },
    drop() {
      if (drag) endDrag();
      else photos.drop();
    },
    putBack,
    takeBackPickUp() {
      putBack();
      pickAgain();
    },
    startPinch: photos.startPinch,
    pinch: photos.pinch,
    wheel: photos.wheel,
    drawAgain() {
      drawnFor = [];
    },
    show(view) {
      if (pickedId !== undefined && !picked()) pickedId = undefined; // Undo took it away.
      if (draft && !draft.titleAt && draftFitsFiles !== loadedFileCount()) fitDraft();
      draw(view);
      const thing = picked();
      const isStickerPicked = thing !== undefined && isSticker(thing);
      ring.hidden = thing === undefined;
      ring.toggleAttribute("data-title", thing !== undefined && !isSticker(thing) && thing.titleAt !== undefined);
      ring.toggleAttribute("data-sticker", isStickerPicked);
      toolbar.ariaLabel = isStickerPicked ? "Selected sticker" : "Selected text";
      writeOnButton(editButton, !isStickerPicked ? "Edit text" : !hasRoom(thing) ? "Edit sticker" : thing.words ? "Edit words" : "Write on it");
      toolbar.hidden = thing === undefined || drag !== undefined || draft !== undefined;
      if (!thing) return;
      const box = boxOf(thing);
      ring.style.transform = `translate(${box.x}px, ${box.y}px) rotate(${box.angle}deg)`;
      ring.style.width = `${box.width}px`;
      ring.style.height = `${box.height}px`;
      showHandles(ring, box, canvas);
      if (drag) showGuides(guideLines, guides, view);
    },
  };
}
