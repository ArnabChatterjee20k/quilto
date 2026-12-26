import "@ui-sdk/web/dialog";
import "@ui-sdk/web/progress";
import "@ui-sdk/web/segmented-control";
import { wholeCanvas } from "@quilto/engine";
import type { CanvasSize, CollageText, Placements } from "@quilto/engine";
import { writeOnButton } from "./button-words.ts";
import { sheetOf } from "./collage-choices.ts";
import type { ChosenSize } from "./collage-choices.ts";
import { COLLAGE_ENDING, sizeText } from "./collage-file.ts";
import { noteSaving, takeCutOffSaves } from "./cut-off-saves.ts";
import type { SavedKind } from "./cut-off-saves.ts";
import { missingText } from "./everybody-note.ts";
import { watchLeaving } from "./file-reading.ts";
import { isStandIn } from "./missing-originals.ts";
import { hasNewVersion, tellNewVersion } from "./new-version.ts";
import { removeOldPictures } from "./picture-file.ts";
import { isOffered, paperScaleOf, pictureDpi, pictureScales, pictureSize } from "./picture.ts";
import type { Picture, PictureFormat, PictureSize } from "./picture.ts";
import { withoutNames } from "./picture-problem.ts";
import type { PictureProblem } from "./picture-problem.ts";
import { collageFileName, pictureName, videoName } from "./picture-name.ts";
import type { PageOfPicture } from "./picture-name.ts";
import { captionNote, textNote, printNote, purposeOf, zoomNote } from "./print-note.ts";
import { copiesFirst, hasRoomToCopy, saveCollageFile } from "./save-collage-file.ts";
import type { PackedCollageFile } from "./collage-keeping.ts";
import type { EmptiedChosenFile, SavedCollageFile } from "./save-collage-file.ts";
import { pictureFile, savePicture, saveToFolder, saveWithLeastMemory } from "./save-picture.ts";
import type { FinishedPicture, PictureSaving } from "./save-picture.ts";
import { canMakeVideo, saveVideo, timeText, videoFile, videoKinds } from "./save-video.ts";
import type { VideoChoices, VideoProgress } from "./save-video.ts";
import { blurForSoftBackground, softPhotos } from "./soft-photos.ts";
import { isWordCutOff, wordFrames } from "./text-drawing.ts";
import { isLostOnBackground, isLostWhereItIs } from "./unreadable-texts.ts";
import { captionsAsText, placeCaptions } from "./captions.ts";
import { frameAsText } from "./collage-frame.ts";
import { wordsOnStickers } from "./sticker-drawing.ts";
import { setText } from "./set-text.ts";
import { isShown } from "./shown.ts";
import { hasTextFonts } from "./text-fonts.ts";
import { createVideoPreview } from "./video-preview.ts";
import { createVideoLookTiles } from "./video-look-tiles.ts";
import type { VideoLook, VideoStill } from "./video-looks.ts";
import { sizeToZoomIn } from "./zoom-size.ts";

/** What the export dialog needs to know about the collage. */
/** The longer side, in pixels, of the picture in which the light behind texts is looked at. */
const BEHIND_TEXTS_SIZE = 512;

export interface ExportedCollage {
  /** The picture as it is now, or nothing while photos are still being added or a photomosaic is being made. */
  picture(): Picture | undefined;
  /** The person wants to export, and there is no picture. */
  showWhyNot(): void;
  /** Whether the photos are still being measured to match each other. `picture` doesn't have it yet then. */
  readonly isMatchingDue: boolean;
  readonly isPhotomosaic: boolean;
  /** Once they match. */
  allMatched(): Promise<void>;
  readonly size: ChosenSize;
  /** Of all pages, those of the first page first. */
  readonly textsForName: readonly CollageText[];
  /** The page that is saved. Undefined when there is only one. */
  readonly page: PageOfPicture | undefined;
  /** The whole collage as it is on the screen, at once and with what is loaded, so that it fills the canvas. */
  drawFromScreen(context: CanvasRenderingContext2D): void;
  /** The first photos of the collage at these places, without the background, for small pictures. */
  drawSamples(canvas: CanvasSize, placements: Placements, scale: number): Promise<ImageData | undefined>;
  /** The photos and the background at a moment of a video, without its zoom, from the copies on the screen. Without a moment, only the background. */
  drawSmall(size: PictureSize, still: VideoStill | undefined): Promise<ImageData | undefined>;
  /** The collage as it is, but without what lies over its photos. */
  drawBehindTexts(size: PictureSize): Promise<ImageData | undefined>;
  /** The collage itself as a file, with its photos, and the names of those that aren't in it in full. */
  asFile(): Promise<PackedCollageFile | undefined>;
  /** What the last collage file has: nothing when there is none, the collage as it is now, or an earlier state of it. */
  readonly inFile: "nothing" | "this" | "earlier";
  /** About how many bytes that file has. */
  readonly fileSize: number;
  /** How many photos a collage file would only have as small copies. */
  readonly smallCopyCount: number;
  /** Whether the next visit has all of it. */
  readonly isKept: boolean;
  /** Photos that never arrived. Only their places are in the file. */
  readonly absentCount: number;
  /** How often the device's graphics have stopped since the start. */
  readonly graphicsStops: number;
  /** One undo step. Only for a picture as the background. */
  blurBackground(blur: number): void;
  /** Tries again to load the fonts of the texts that are missing. */
  loadFonts(): void;
  /** How many photos don't show everybody. */
  countCutPhotos(): number;
  /** Picks the first of them, and leads to the others. */
  showCutPhotos(): void;
  /** Picks the first photo that is too small for this choice, and leads to the others. */
  showSoftPhotos(choice: PictureScale): void;
  /** Picks the text with this id. */
  pickText(id: string): void;
}

export interface Exporting {
  /**
   * The photos in the collage now, and whether it can be exported, or what it waits for. Once none of the saved photos are left, as after Start
   * over, a save goes on, but its messages say that they are about the earlier collage and don't stay. Undo ends that.
   */
  follow(photoIds: readonly string[], isPossible: boolean, waitsFor?: string): void;
  /** The collage looks different now, so no picture made before can be shared. A save to Downloads goes on. */
  noteChange(): void;
  readonly isSaving: boolean;
  /** Says so when an earlier page was closed in the middle of a save. `backIds` are the photos of the collage that came back. */
  tellCutOff(backIds: readonly string[]): Promise<void>;
  /** One is being made, or it is ready and its message is there. */
  readonly hasPicture: boolean;
}

type Outcome = CutOff | PictureReady | PictureOutdated | CollageFileSaved | EmptiedChosenFile | PictureProblem | { readonly kind: "only small copies"; readonly names: readonly string[] };

interface CutOff {
  readonly kind: "cut off";
  readonly saved: SavedKind;
}

/** `failed`: the device didn't take it. `unanswered`: it never said how it went, and the person pressed Share again. */
type SharingSoFar = "none" | "failed" | "unanswered";

interface SaveChoices {
  readonly forSharing: boolean;
  readonly isCollageFile: boolean;
  /** Only for a video. */
  readonly video: VideoChoices | undefined;
  readonly format: PictureFormat;
  readonly scale: PictureScale;
}

interface PictureReady {
  readonly kind: "ready";
  readonly picture: FinishedPicture;
  /** There is no choice with fewer pixels. */
  readonly isSmallest: boolean;
  /** Where it was saved, if it was. */
  readonly folder: string | undefined;
  readonly sharing: SharingSoFar;
  /** Otherwise a text is in the device's font, because ours could not be loaded. */
  readonly hasFonts: boolean;
  /** Its size, when that is a smaller one than the person chose, or than videos usually have. */
  readonly smallerSize: string | undefined;
  readonly isVideo: boolean;
  /** The one that was saved, whichever is open now. */
  readonly page: PageOfPicture | undefined;
}

/** It could be shared, but the collage changed since. */
interface PictureOutdated {
  readonly kind: "outdated";
  readonly folder: string | undefined;
  readonly smallerSize?: string | undefined;
  readonly isVideo: boolean;
}

/** The collage itself, to open it again. `names` are of photos that aren't in it in full, first the `absentCount` that aren't in it at all. */
interface CollageFileSaved extends Pick<SavedCollageFile, "where" | "copy"> {
  readonly kind: "collage file";
  readonly sharing: SharingSoFar;
  readonly names: readonly string[];
  readonly absentCount: number;
  readonly areStillComing: boolean;
}

export type PictureScale = keyof typeof pictureScales;

/** For a size in cm or inches, printing comes first. */
const scaleOrder: Readonly<Record<"print" | "other", readonly PictureScale[]>> = {
  print: ["full-quality", "large-print", "smaller-print", "quick-share"],
  other: ["quick-share", "smaller-print", "full-quality", "large-print"],
};

/** A file isn’t written again by itself. */
export const LATER_CHANGES = "Later changes stay on this device until you save the file again.";

/** A PNG with more is slow to send, and hard to open for some apps. */
const MOST_PIXELS_AS_PNG = 15_000_000;

/** How long the message that a picture was saved stays. */
const SAVED_MESSAGE_MS = 6000;
/** The same with Share in it, which takes a moment to decide, or with more to read. */
const SHAREABLE_MESSAGE_MS = 12_000;
/** Longer, because it is bad news, but it can't stay with the next collage. */
const EARLIER_PROBLEM_MS = 12_000;

/** During a longer save, people look away. Then the message at its end stays until they do something. */
const LONG_SAVE_MS = 10_000;

/** Presses that follow this soon are one by accident. A phone can take a second to show where to share to. */
const SHARE_OPENS_MS = 2000;
/** The same once the message asks, because its button is in the same place. */
const SHARE_ASKS_MS = 1000;

/** With more to wait, a shorter video is offered. */
const SHORTEST_VIDEO_SECONDS = 5;
const LONG_WAIT_SECONDS = 180;

/** What the device can share, while its message is there. */
const shareableOf = (outcome: Outcome | undefined) => (outcome?.kind === "ready" ? outcome.picture : outcome?.kind === "collage file" ? outcome.copy : undefined);
/** Phones and some computers can hand a file to other apps. */
const canShare = (file: File) => navigator.canShare?.({ files: [file] }) ?? false;

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;

/** The export dialog, and the messages while a picture is being saved and after it. The collage can be edited meanwhile. `onPicture` runs when `isSaving` or `hasPicture` can have changed. */
export function createExporting(collage: ExportedCollage, announce: (text: string) => void, onPicture: () => void): Exporting {
  const button = element<HTMLButtonElement>("export");
  const dialog = document.querySelector("ui-dialog")!;
  const content = dialog.querySelector("ui-dialog-content")!;
  const format = element<HTMLElementTagNameMap["ui-segmented-control"]>("export-format");
  const scale = element<HTMLElementTagNameMap["ui-segmented-control"]>("export-scale");
  const kind = element<HTMLElementTagNameMap["ui-segmented-control"]>("export-kind");
  const length = element<HTMLElementTagNameMap["ui-segmented-control"]>("video-length");
  const look = element<HTMLElementTagNameMap["ui-segmented-control"]>("video-look");
  const looks = createVideoLookTiles(collage.drawSamples);
  const preview = createVideoPreview(document.querySelector("#video-preview canvas")!, collage.drawFromScreen, collage.drawSmall);
  const isForVideo = () => !kind.hidden && kind.value === "video";
  const scaleItems = Object.fromEntries((Object.keys(pictureScales) as PictureScale[]).map((name) => [name, scale.querySelector<HTMLElement>(`[value=${name}]`)!])) as Record<PictureScale, HTMLElement>;
  /** What the person picked for a print and for other sizes. It comes back when it makes sense again. */
  const chosenScales: { print: PictureScale; other: PictureScale } = { print: "full-quality", other: "full-quality" };
  /** The file type that the person picked last, for all sizes. Until then a picture for messages, or with many pixels and not for paper, is a JPEG. */
  let chosenFormat: PictureFormat | undefined;
  const zoomOf = (picture: Picture) => sizeOfZoom(picture, collage.size);
  const scaleOf = (picture: Picture, name: PictureScale) => pictureScales[name](wholeCanvas(picture.collage), zoomOf(picture).scale);
  const isForMessages = () => scale.value === "quick-share";
  const kindOfSize = () => (sheetOf(collage.size) ? "print" : "other");
  const saving = element("saving");
  const progress = saving.querySelector("ui-progress")!;
  const shorterButton = element<HTMLButtonElement>("shorter-video");
  const cancelButton = element<HTMLButtonElement>("cancel-saving");
  const result = element("saving-result");
  const names = element<HTMLDetailsElement>("unreadable-names");
  const shareButton = element("share-saved");
  const saveInsteadButton = element("save-instead");
  const remakeButton = element<HTMLButtonElement>("remake-picture");
  const copyReasonButton = element<HTMLButtonElement>("copy-reason");
  const showSoftButton = element<HTMLButtonElement>("show-soft-photo");
  const blurButton = element<HTMLButtonElement>("blur-background");
  let blurThatHides: number | undefined;
  const showTextButton = element<HTMLButtonElement>("show-text");
  let firstTextToMend: string | undefined;
  let isPossible = false;
  let current: Pick<PictureSaving, "cancel"> | undefined;
  let photoIds: readonly string[] = [];
  /** The ones in the last save. */
  let savedIds: ReadonlySet<string> = new Set();
  let isOfEarlierCollage = false;
  /** What the last save was asked for. */
  let choices: SaveChoices = { forSharing: false, isCollageFile: false, video: undefined, format: format.value as PictureFormat, scale: scale.value as PictureScale };
  /** Of the video that is being made, in words. */
  let timeLeft: string | undefined;
  /** The collage looks different than when the last save began. */
  let hasChanged = false;
  /** Of the files in it. */
  let savedNames: readonly string[] = [];
  /** The first try to save it ended for an unknown reason. */
  let isTryingAgain = false;
  /** What the device was asked to share, until it says how that went. Some never do. Presses before `ignoredUntil` don't count. With `isDoubted`, the person pressed Share again since. */
  let unanswered: { readonly file: File; ignoredUntil: number; isDoubted?: true } | undefined;
  /** On their way to a place that the person picks, after their message offered it. Their files stay until then, also without the message. */
  const beingSaved = new Set<FinishedPicture>();
  /** The last picture, until the collage changes, so that it needn't be made again. `madeFor` is what was chosen. */
  let finished: { readonly outcome: PictureReady; readonly madeFor: string; readonly forSharing: boolean } | undefined;
  /** Nothing is drawn yet, so nothing can be outdated. */
  let isWaitingForMatch = false;
  let begunAt = 0;
  let wasLong = false;
  /** While the end of a long save waits for the person to do something. */
  let waiting: AbortController | undefined;
  /** Of the last save, while its message is there. */
  let shownOutcome: Outcome | undefined;
  /** The person picks where the collage file goes. */
  let isChoosingPlace = false;
  let resultTimer: ReturnType<typeof setTimeout> | undefined;

  const showButtons = () => {
    button.disabled = !isPossible || current !== undefined;
    remakeButton.disabled = !isPossible;
  };
  const setCurrent = (saving: typeof current) => {
    current = saving;
    noteSaving(saving && (choices.isCollageFile ? "collage file" : choices.video !== undefined ? "video" : "picture"));
    onPicture();
  };
  const isSeeThrough = () => {
    const background = collage.picture()?.collage.background;
    return background !== undefined && "kind" in background && background.kind === "transparent";
  };
  const useFormatForScale = () => {
    const picture = kindOfSize() === "print" ? undefined : collage.picture();
    const pixels = picture ? pixelsIn(pictureSize(picture.collage, scaleOf(picture, scale.value as PictureScale))) : 0;
    format.value = chosenFormat ?? ((isForMessages() || pixels > MOST_PIXELS_AS_PNG) && !isSeeThrough() ? "jpeg" : "png");
    showForFormat();
  };
  const showForFormat = () => {
    element("jpeg-note").textContent = format.value === "jpeg" && isSeeThrough() ? "A JPEG can’t be see-through, so the background turns white." : "";
    element("jpeg-credit").hidden = format.value !== "jpeg";
    showSizes();
    showShare();
  };
  const showShare = () => (element("share-picture").hidden = !canShare(isForVideo() ? videoFile("collage", ["x"]) : pictureFile("collage", format.value as PictureFormat, ["x"])));
  let areLooksShown = false;
  const showKind = () => {
    content.toggleAttribute("data-video", isForVideo());
    const { page } = collage;
    writeOnButton(element<HTMLButtonElement>("save-picture"), page ? `Save page ${page.number}` : isForVideo() ? "Save video" : "Save image");
    writeOnButton(element<HTMLButtonElement>("share-picture"), page ? `Share page ${page.number}` : "Share");
    showShare();
    const picture = collage.picture();
    if (!picture || !isForVideo() || !dialog.open) {
      looks.rest();
      areLooksShown = false;
      return preview.stop();
    }
    if (!areLooksShown) looks.show(picture, collage.isPhotomosaic);
    areLooksShown = true;
    preview.play(picture, looks.chosen, Number(length.value));
    const [{ width, height, bitsPerSecond }] = videoKinds(wholeCanvas(picture.collage));
    element("video-note").textContent = `${width} × ${height} pixels, about ${sizeText((Number(length.value) * bitsPerSecond) / 8)}, without sound.${isSeeThrough() ? " A video can’t be see-through, so the background turns white." : ""}`;
  };
  /** Videos are only there where this browser can make them. */
  const showWhetherVideo = async (canvas: CanvasSize) => {
    const canMake = await canMakeVideo(canvas);
    const picture = collage.picture();
    if (!picture || wholeCanvas(picture.collage).width !== canvas.width) return;
    kind.hidden = !canMake;
    showKind();
  };

  const showSizes = () => {
    const picture = collage.picture();
    if (!picture) return;
    for (const [name, item] of Object.entries(scaleItems)) {
      const size = pictureSize(picture.collage, scaleOf(picture, name as PictureScale));
      item.lastElementChild!.textContent = `${size.width} × ${size.height}, about ${sizeText(roughSize(pixelsIn(size), format.value as PictureFormat))}`;
    }
  };

  const showFileSize = async () => {
    const bytes = collage.fileSize;
    const count = collage.smallCopyCount;
    const absent = collage.absentCount;
    const size = `The file has about ${sizeText(bytes)}.${absent > 0 ? ` ${absent === 1 ? "1 photo" : `${absent} photos`} won’t be in it, because ${absent === 1 ? "it hasn’t" : "they haven’t"} arrived yet.` : ""}${count > 0 ? ` Of ${count === 1 ? "1 photo" : `${count} photos`} it has only a small copy.` : ""}`; // So that it isn't saved over a better one.
    element("collage-file-size").textContent = size;
    if (copiesFirst() && !(await hasRoomToCopy(bytes))) element("collage-file-size").textContent = `${size} This device hasn’t enough room for it now.`;
  };

  let isPrintSoft = false;
  const showPrintNote = () => {
    const picture = collage.picture();
    if (!picture) return;
    const zoom = zoomOf(picture);
    const isToZoomIn = scale.value === "full-quality" && zoom.scale > 1;
    const factor = isToZoomIn ? 1 : scaleOf(picture, scale.value as PictureScale); // How it prints is told as always.
    const paperScale = paperScaleOf(scale.value as PictureScale, factor);
    const dpi = pictureDpi(picture.collage, factor, sheetOf(collage.size), paperScale);
    const soft = softPhotos(picture, factor, dpi);
    blurThatHides = blurForSoftBackground(picture, factor, dpi);
    const hasSoftBackground = blurThatHides !== undefined;
    const softCount = new Set(soft.map((index) => picture.photos[index]!.file)).size; // A photomosaic has them more than once.
    element("print-note").textContent = printNote(picture.collage, factor, collage.size, softCount, hasSoftBackground, paperScale) || (isToZoomIn ? zoomNote(zoom.pixelsAcross) : "");
    isPrintSoft = soft.length > 0 || hasSoftBackground;
    blurButton.hidden = !hasSoftBackground;
    showSoftButton.hidden = soft.length === 0;
    writeOnButton(showSoftButton, softCount === 1 ? "Show the photo" : "Show the first");
    showNoteButton(); // The new text can take the same room.
  };
  /** The one that was asked for last. */
  let shownTextNote = {};
  const showTextNote = async () => {
    const picture = collage.picture();
    if (!picture) return;
    const own = shownTextNote = {};
    const seen = picture.texts.map((text) => ({ text, words: wordFrames(text, picture.collage.canvas) }));
    const cut = seen.filter(({ text, words }) => words.some((word) => isWordCutOff(text, word, picture.collage.canvas)));
    const lost = seen.filter(({ text, words }) => isLostOnBackground(text, words, picture));
    const show = (lostOnPhotos: typeof seen) => {
      const found = new Set([...cut, ...lost, ...lostOnPhotos].map(({ text }) => text.id));
      [firstTextToMend] = found;
      const [cutWords, lostWords, lostOnPhotosWords] = [cut, lost, lostOnPhotos].map((some) => some.map(({ text }) => text.words)) as [string[], string[], string[]];
      element("text-note").textContent = [textNote(cutWords, lostWords, lostOnPhotosWords), captionNote(placeCaptions(picture), picture.collage)].filter(Boolean).join(" ");
      showTextButton.hidden = found.size === 0;
      writeOnButton(showTextButton, found.size === 1 ? "Show the text" : "Show the first text");
    };
    show([]);
    const others = seen.filter((one) => one.text.backing.kind === "none" && !lost.includes(one));
    if (others.length === 0) return;
    const whole = wholeCanvas(picture.collage), scale = BEHIND_TEXTS_SIZE / Math.max(whole.width, whole.height);
    const behind = await collage.drawBehindTexts({ width: Math.max(1, Math.round(whole.width * scale)), height: Math.max(1, Math.round(whole.height * scale)) });
    if (!behind || own !== shownTextNote) return;
    const lostOnPhotos = others.filter(({ text, words }) => isLostWhereItIs(text, words, picture, behind));
    if (lostOnPhotos.length > 0) show(lostOnPhotos);
  };
  const showFacesNote = () => {
    const count = collage.countCutPhotos();
    element("faces-note").textContent = missingText(count);
    element("show-cut-faces").hidden = count === 0;
  };
  const notes = [element("print-note"), element("faces-note"), element("text-note")];
  const goToNoteButton = element<HTMLButtonElement>("go-to-note");
  const warnings = () => notes.filter((note) => note.textContent !== "" && isShown(note) && (isPrintSoft || note !== element("print-note")));
  /** The first one that is too far down to be seen. */
  const noteBelow = () => {
    const { top } = goToNoteButton.parentElement!.getBoundingClientRect();
    return warnings().find((note) => note.getBoundingClientRect().top + 16 > top); // Less than its first line shows.
  };
  const showNoteButton = () => {
    // Reaching it with the keyboard scrolls already, and it must not go then.
    goToNoteButton.hidden = noteBelow() === undefined && document.activeElement !== goToNoteButton;
  };
  const sizes = new ResizeObserver(showNoteButton);
  for (const part of [content, scale, ...notes]) sizes.observe(part);
  content.addEventListener("scroll", showNoteButton);
  goToNoteButton.addEventListener("blur", () => queueMicrotask(showNoteButton));
  goToNoteButton.addEventListener("click", () => {
    const note = noteBelow() ?? warnings()[0];
    note?.scrollIntoView({ block: "center" });
    note?.focus({ preventScroll: true }); // The button goes.
  });
  // From the last button, the focus goes back to the top without scrolling there. A press must not move what it is on, and the buttons below are always in sight.
  content.addEventListener("focusin", ({ target }) => {
    const focused = target as HTMLElement;
    if (focused !== content && focused.matches(":focus-visible") && !goToNoteButton.parentElement!.contains(focused)) focused.scrollIntoView({ block: "nearest" });
  });
  const goBackTo = (pick: () => void) => {
    content.setAttribute("final-focus", "#collage");
    dialog.open = false;
    pick();
  };
  showSoftButton.addEventListener("click", () => goBackTo(() => collage.showSoftPhotos(scale.value as PictureScale)));
  blurButton.addEventListener("click", () => {
    collage.blurBackground(blurThatHides!);
    showPrintNote();
    element("save-picture").focus({ preventScroll: true }); // The button is gone.
  });
  element("show-cut-faces").addEventListener("click", () => goBackTo(() => collage.showCutPhotos()));
  showTextButton.addEventListener("click", () => goBackTo(() => collage.pickText(firstTextToMend!)));

  const sayWhatItWaitsFor = () => {
    collage.showWhyNot();
    announce(button.title || "Photos are still being added");
  };
  // Before the trigger opens the dialog. Until the next frame after a change, the button can still be pressed.
  button.addEventListener("click", (event) => {
    if (collage.picture()) return;
    event.stopImmediatePropagation();
    sayWhatItWaitsFor();
  }, { capture: true });
  dialog.addEventListener("openchange", ({ detail }) => {
    const picture = detail.value ? collage.picture() : undefined;
    areLooksShown = false;
    if (!picture) {
      looks.rest();
      return preview.stop();
    }
    content.removeAttribute("final-focus");
    requestAnimationFrame(() => (content.scrollTop = 0)); // It keeps where it was the last time.
    collage.loadFonts();
    const kind = kindOfSize();
    for (const name of scaleOrder[kind]) {
      const item = scaleItems[name];
      item.firstElementChild!.textContent = purposeOf(collage.size, name, scaleOf(picture, name));
      item.hidden = !isOffered(name, wholeCanvas(picture.collage), zoomOf(picture).scale);
      item.toggleAttribute("disabled", item.hidden); // So the arrow keys skip it.
    }
    if (scale.firstElementChild !== scaleItems[scaleOrder[kind][0]!]) scale.append(...scaleOrder[kind].map((name) => scaleItems[name]));
    scale.value = scaleItems[chosenScales[kind]].hidden ? "full-quality" : chosenScales[kind];
    useFormatForScale();
    void showWhetherVideo(wholeCanvas(picture.collage));
    void showFileSize();
    const hasEarlier = collage.inFile === "earlier";
    element("collage-file-is-earlier").hidden = !hasEarlier;
    element("save-collage-file").textContent = hasEarlier ? "Save the changes to a file…" : "Save as a file…";
    showPrintNote();
    showFacesNote();
    void showTextNote();
  });
  scale.addEventListener("valuechange", ({ detail }) => { // Not for a value set above.
    chosenScales[kindOfSize()] = detail.value as PictureScale;
    queueMicrotask(() => {
      showPrintNote();
      useFormatForScale();
    });
  });
  format.addEventListener("valuechange", ({ detail }) => {
    chosenFormat = detail.value as PictureFormat;
    queueMicrotask(showForFormat);
  });
  for (const control of [kind, look, length]) control.addEventListener("valuechange", () => queueMicrotask(showKind));
  shorterButton.addEventListener("click", () => {
    cancelButton.focus(); // This button goes.
    current?.cancel();
    setCurrent(undefined);
    choices = { ...choices, video: { ...choices.video!, seconds: SHORTEST_VIDEO_SECONDS } };
    void save();
  });
  element("save-picture").addEventListener("click", () => saveAsChosen(false));
  // Making the picture takes longer than the browser lets a click open the sheet for sharing. So that needs one more click.
  element("save-collage-file").addEventListener("click", () => void saveAsFile());
  element("share-picture").addEventListener("click", () => saveAsChosen(true));
  shareButton.addEventListener("click", () => {
    if (shownOutcome?.kind !== "ready" && shownOutcome?.kind !== "collage file") return;
    const file = shareableOf(shownOutcome)?.file;
    if (!file) return;
    if (unanswered?.file === file) {
      if (performance.now() < unanswered.ignoredUntil) return;
      if (shownOutcome.sharing !== "unanswered") {
        unanswered.ignoredUntil = performance.now() + SHARE_ASKS_MS;
        unanswered.isDoubted = true;
        return showResult({ ...shownOutcome, sharing: "unanswered" }); // It can be shared already, so the person decides.
      }
    }
    void share(file);
  });
  saveInsteadButton.addEventListener("click", () => {
    if (shownOutcome?.kind === "ready") void saveInstead(shownOutcome);
  });
  remakeButton.addEventListener("click", () => {
    void save();
    if (current) cancelButton.focus(); // This button is hidden now.
  });
  copyReasonButton.addEventListener("click", async () => {
    const reason = shownOutcome && reasonIn(shownOutcome);
    if (!reason) return;
    const isCopied = await navigator.clipboard.writeText(withoutNames(`${reason}\n${navigator.userAgent}`, savedNames)).then(() => true, () => false);
    copyReasonButton.textContent = isCopied ? "Copied" : "Not copied";
    announce(copyReasonButton.textContent);
  });
  cancelButton.addEventListener("click", () => {
    current?.cancel();
    stop();
    announce("Export canceled");
  });
  element("dismiss-saving-result").addEventListener("click", () => {
    dismissResult();
    focusNext();
  });
  void removeOldPictures();

  function saveAsChosen(forSharing: boolean): void {
    choices = { forSharing, isCollageFile: false, video: isForVideo() ? { look: looks.chosen, seconds: Number(length.value) } : undefined, format: format.value as PictureFormat, scale: scale.value as PictureScale };
    void save();
  }

  /** A save that waits is like one that has just begun, and has everything that changes until then. */
  async function waitUntilMatched(): Promise<"canceled" | undefined> {
    let isCanceled = false;
    begin(() => {
      isCanceled = true;
      isWaitingForMatch = false;
    });
    isWaitingForMatch = true;
    await collage.allMatched();
    if (isCanceled) return "canceled"; // Another one can have begun.
    isWaitingForMatch = false;
    stop();
    return undefined;
  }

  async function save(): Promise<void> {
    const { forSharing } = choices;
    if (collage.isMatchingDue && collage.picture() && (await waitUntilMatched()) === "canceled") return;
    const picture = collage.picture();
    if (!picture) return sayWhatItWaitsFor();
    const canvas = wholeCanvas(picture.collage);
    const { page } = collage; // Another one can be opened meanwhile.
    const { format, video } = choices;
    const isVideo = video !== undefined;
    const fileFor = (scale: PictureScale) => {
      const factor = scaleOf(picture, scale);
      return { factor, dpi: pictureDpi(picture.collage, factor, sheetOf(collage.size), paperScaleOf(scale, factor)), name: pictureName(collage.size, scale, factor, collage.textsForName, new Date(), page) };
    };
    const madeFor = JSON.stringify(isVideo ? ["video", video] : [format, fileFor(choices.scale)]);
    // A smaller one than chosen is only used to share what was saved, or the other way round. The same press again can be meant as another try.
    if (finished?.madeFor === madeFor && (isVideo || finished.outcome.smallerSize === undefined || finished.forSharing !== forSharing)) return useFinished(finished.outcome);
    forgetFinished();
    const originals = [...picture.photos, ...(picture.backgroundPhoto ? [picture.backgroundPhoto] : [])];
    savedNames = originals.map(({ file }) => file.name);
    const incomplete = originals.filter(({ file }) => isStandIn(file));
    if (incomplete.length > 0) {
      dialog.open = false;
      savedIds = new Set(photoIds);
      showWhichCollage();
      showResult({ kind: "only small copies", names: [...new Set(incomplete.map(({ file }) => file.name))] });
      return;
    }
    const hasFonts = hasTextFonts([...picture.texts, ...captionsAsText(picture), ...frameAsText(picture.frame), ...wordsOnStickers(picture.stickers)]);
    const stopsBefore = collage.graphicsStops;
    let videoKind: VideoProgress["kind"];
    const saveAt = (scale: PictureScale) => {
      if (isVideo) return saveVideo(picture, video, videoName(collage.textsForName, new Date(), page), (progress) => {
        videoKind = progress.kind ?? videoKind;
        showVideoProgress(progress);
      });
      const { factor, dpi, name } = fileFor(scale);
      return savePicture(picture, { format, scale: factor }, dpi, name, showPart, noteTryingAgain);
    };
    let drawnScale = choices.scale;
    let thisSaving = saveAt(drawnScale);
    const writing = new AbortController();
    begin(() => {
      writing.abort();
      thisSaving.cancel();
    });
    const leaving = watchLeaving();
    writing.signal.addEventListener("abort", leaving.end);
    /** One that failed only because the page was about to go begins again when the person stays. If the page goes, the next visit tells of it. */
    const result = async () => {
      let drawn = await thisSaving.result; // Never settles when it is canceled.
      while (drawn.kind !== "finished" && await leaving.hasStayed() && !writing.signal.aborted) {
        noteTryingAgain();
        thisSaving = saveAt(drawnScale);
        drawn = await thisSaving.result;
      }
      return drawn;
    };
    let drawn = await result();
    const reasons: string[] = [];
    while (!isVideo && drawn.kind === "unknown" && drawn.hasStarted && !writing.signal.aborted && collage.graphicsStops === stopsBefore) {
      reasons.push(drawn.reason);
      const smaller = nextSmaller(drawnScale, canvas, zoomOf(picture).scale);
      if (!smaller) break;
      drawnScale = smaller;
      noteTryingAgain();
      thisSaving = saveAt(smaller);
      drawn = await result();
    }
    leaving.end();
    if (drawn.kind !== "finished") {
      const isOutdated = await needsNewVersion(drawn);
      if (writing.signal.aborted) return;
      stop();
      if (isOutdated) return tellNewVersion(whatFailed());
      if (drawn.kind === "unknown" && reasons.length > 0) drawn = { ...drawn, reason: reasons.join("\n") };
      showResult(drawn.kind === "unknown" && collage.graphicsStops > stopsBefore ? { kind: "graphics stopped" } : drawn);
      return;
    }
    const { width, height } = videoKind ?? pictureSize(picture.collage, scaleOf(picture, drawnScale));
    const isUsualSize = isVideo ? width === videoKinds(canvas)[0].width : drawnScale === choices.scale;
    const smallerSize = isUsualSize ? undefined : `${width} × ${height}`;
    const place = forSharing ? undefined : await saveToFolder(drawn.file, writing.signal);
    if (writing.signal.aborted) return drawn.release();
    const problem = place === "canceled" || (place && place.kind !== "saved") ? place : undefined;
    const folder = place !== "canceled" && place?.kind === "saved" ? place.folder : undefined;
    const isShareable = !problem && canShare(drawn.file);
    const isRefused = forSharing && !isShareable; // Such as for its size. Before, it was asked about a tiny one.
    const outcome: PictureReady = { kind: "ready", picture: drawn, isVideo, isSmallest: isVideo || scaleOf(picture, drawnScale) <= pictureScales["quick-share"](canvas), folder, sharing: isRefused ? "failed" : "none", hasFonts, smallerSize, page };
    if (!hasChanged && hasFonts && !isRefused && (!problem || problem === "canceled")) finished = { outcome, madeFor, forSharing };
    stop();
    if (problem === "canceled") announce("Export canceled");
    else if (problem) showResult(problem);
    else if (hasChanged && isShareable) showResult({ kind: "outdated", folder, smallerSize, isVideo });
    else showResult(outcome);
    releaseUnused(drawn);
  }

  /** The press is still fresh, so the device lets it be shared right away. */
  async function useFinished(outcome: PictureReady): Promise<void> {
    dialog.open = false;
    dismissResult();
    element("new-version").hidden = true; // Nothing has to be loaded for this.
    savedIds = new Set(photoIds);
    showWhichCollage();
    if (!choices.forSharing) {
      if ((await saveInstead(outcome)) === "canceled") announce("Export canceled");
      return;
    }
    showResult({ ...outcome, sharing: "none" });
    if (!shareButton.hidden) shareButton.click();
  }

  function forgetFinished(): void {
    const before = finished?.outcome.picture;
    finished = undefined;
    releaseUnused(before);
  }

  /** Once nobody can share or save it any more. */
  function releaseUnused(picture: ReturnType<typeof shareableOf>): void {
    const canBeTaken = picture === shareableOf(shownOutcome) && !(shareButton.hidden && saveInsteadButton.hidden);
    if (picture && picture !== finished?.outcome.picture && !canBeTaken && ![...beingSaved].some((other) => other === picture)) picture.release();
  }

  function begin(cancel: () => void): void {
    setCurrent({ cancel });
    isWaitingForMatch = false;
    hasChanged = isTryingAgain = wasLong = false;
    timeLeft = undefined;
    shorterButton.hidden = true;
    saving.toggleAttribute("data-video", choices.video !== undefined);
    element("saving-hint").textContent = choices.video !== undefined ? "Keep Quilto open." : "You can keep editing.";
    begunAt = performance.now();
    showPart(0);
    dismissResult();
    element("new-version").hidden = true; // It comes again if this fails too.
    savedIds = new Set(photoIds);
    showWhichCollage();
    saving.hidden = false;
    content.setAttribute("final-focus", "#cancel-saving"); // The Export button is about to be off.
    dialog.open = false;
    showButtons();
    announce(choices.video !== undefined ? "Making your video" : `${verb()} your collage`);
  }

  /** The bar starts again, and this says why. */
  function noteTryingAgain(): void {
    isTryingAgain = true;
    showPart(0);
    showWhichCollage();
    announce(element("saving-text").textContent!);
  }

  function showPart(part: number): void {
    progress.value = part;
    element("saving-percent").textContent = `${Math.floor(part * 100)}%`;
  }

  function showVideoProgress({ part, secondsLeft }: VideoProgress): void {
    showPart(part);
    if (secondsLeft === undefined) return;
    const before = timeLeft;
    timeLeft = timeText(secondsLeft);
    if (timeLeft === before) return;
    showWhichCollage();
    if (before === undefined) announce(element("saving-text").textContent!);
    // Once there it stays, also when the rest gets faster: somebody can be about to press it.
    shorterButton.hidden = (secondsLeft <= LONG_WAIT_SECONDS && shorterButton.hidden) || choices.video!.seconds <= SHORTEST_VIDEO_SECONDS || isOfEarlierCollage;
  }

  async function saveAsFile(): Promise<void> {
    const picture = collage.picture();
    if (!picture) return sayWhatItWaitsFor();
    if (isChoosingPlace) return;
    isChoosingPlace = true;
    const name = collageFileName(collage.textsForName, new Date()) + COLLAGE_ENDING;
    const writing = new AbortController();
    let hasBegun = false;
    let packed: Awaited<ReturnType<ExportedCollage["asFile"]>>;
    /** Once the person picked the place. */
    const make = async () => {
      isChoosingPlace = false;
      if (current) return undefined;
      hasBegun = true;
      choices = { ...choices, forSharing: false, isCollageFile: true, video: undefined };
      begin(() => writing.abort());
      packed = await collage.asFile();
      return packed && new File([packed.file], name, { type: "application/octet-stream" });
    };
    const leaving = watchLeaving();
    const saved = await saveCollageFile(name, make, writing.signal, (part) => !writing.signal.aborted && showPart(part));
    if (saved !== "canceled" && saved.kind !== "saved") await leaving.hasStayed(); // If the page goes, the next visit tells of it.
    leaving.end();
    isChoosingPlace = false;
    const isSaved = saved !== "canceled" && saved.kind === "saved";
    const isOutdated = saved !== "canceled" && await needsNewVersion(saved);
    if (writing.signal.aborted) {
      if (isSaved) saved.copy?.release();
      else if (saved !== "canceled" && saved.kind === "emptied chosen file" && !current) showResult(saved);
      return;
    }
    if (hasBegun) stop();
    else if (saved === "canceled") return; // The dialog is as it was.
    else dialog.open = false;
    if (saved === "canceled") announce("Export canceled");
    else if (isOutdated) tellNewVersion(whatFailed());
    else if (!isSaved) showResult(saved);
    else {
      packed!.noteSaved();
      const isShareable = saved.copy !== undefined && canShare(saved.copy.file);
      if (!isShareable) saved.copy?.release();
      showResult({ kind: "collage file", where: saved.where, copy: isShareable ? saved.copy : undefined, sharing: "none", names: [...packed!.absent, ...packed!.incomplete], absentCount: packed!.absent.length, areStillComing: packed!.areStillComing });
    }
  }

  async function share(file: File): Promise<void> {
    const before = unanswered;
    const asked = unanswered = { file, ignoredUntil: performance.now() + SHARE_OPENS_MS };
    const error: unknown = await navigator.share({ files: [file] }).then(() => undefined, (error: unknown) => error ?? "unknown");
    const wasLast = unanswered === asked;
    // The browser refuses a second one while the first is open, and that can still answer.
    if (wasLast) unanswered = error instanceof DOMException && error.name === "InvalidStateError" ? before : undefined;
    if (shownOutcome?.kind !== "ready" && shownOutcome?.kind !== "collage file" || shareableOf(shownOutcome)?.file !== file) return;
    if (!error) {
      const hadFocus = result.contains(document.activeElement);
      dismissResult();
      if (hadFocus) focusNext();
      return announce("Shared");
    }
    if (!wasLast && unanswered) return; // Another one is open.
    if (!(error instanceof DOMException && error.name === "AbortError")) return showResult({ ...shownOutcome, sharing: "failed" });
    // The person changed their mind, and can again.
    if (shownOutcome.sharing === "none") dismissLater(shownOutcome);
    else showResult({ ...shownOutcome, sharing: "none" });
  }

  /** What happened to the message meanwhile doesn't matter: the person is told where the picture is. */
  async function saveInstead(outcome: PictureReady): Promise<"canceled" | undefined> {
    const { picture } = outcome;
    if (beingSaved.has(picture)) return undefined;
    beingSaved.add(picture);
    const place = await saveToFolder(picture.file, new AbortController().signal);
    beingSaved.delete(picture);
    const isInMessage = shareableOf(shownOutcome) === picture;
    if (place !== "canceled") {
      if (isInMessage && unanswered) unanswered.ignoredUntil = 0; // The next press on Share is no second one.
      const saved = { ...outcome, folder: place.kind === "saved" ? place.folder : undefined, sharing: "none" } as const;
      if (current || (shownOutcome && !isInMessage && shownOutcome.kind !== "outdated")) announce(place.kind === "saved" ? newsOf(saved) : failureOf(place)); // Another message is there.
      else if (place.kind !== "saved") showResult(place);
      else showResult(hasChanged ? { kind: "outdated", folder: place.folder, smallerSize: outcome.smallerSize, isVideo: outcome.isVideo } : saved);
      if (place.kind === "saved" && finished?.outcome.picture === picture) finished = { ...finished, outcome: saved };
    }
    releaseUnused(picture);
    return place === "canceled" ? place : undefined;
  }

  const verb = () => (isTryingAgain ? "Retrying" : choices.forSharing ? "Preparing" : "Saving");

  function showWhichCollage(): void {
    isOfEarlierCollage = !photoIds.some((id) => savedIds.has(id));
    const text = choices.video === undefined ? `${verb()} ${isOfEarlierCollage ? "the earlier" : "your"} collage`
      : `${isTryingAgain ? "Retrying" : "Making"} ${isOfEarlierCollage ? "the video of the earlier collage" : "your video"}`;
    setText(element("saving-text"), `${text}${timeLeft === undefined ? "" : `, ${timeLeft} left`}.`);
    progress.ariaLabel = text;
  }

  function stop(): void {
    const hadFocus = saving.contains(document.activeElement);
    setCurrent(undefined);
    wasLong = performance.now() - begunAt > LONG_SAVE_MS;
    saving.hidden = true;
    showButtons();
    if (hadFocus) focusNext();
  }

  /** The start screen has no Export button. */
  function focusNext(): void {
    (isShown(button) ? button : document.querySelector<HTMLElement>("#empty button")!).focus();
  }

  function showResult(outcome: Outcome): void {
    setShown(outcome);
    const text = outcome.kind === "ready" ? newsOf(outcome)
      : outcome.kind === "outdated" ? changeOf(outcome)
      : outcome.kind === "collage file" ? fileNewsOf(outcome)
      : outcome.kind === "cut off" ? `Your ${outcome.saved} was not saved, because Quilto was closed before it was ready. Export again${outcome.saved === "picture" ? ", and pick a smaller size if that happens once more" : outcome.saved === "video" ? ", and keep Quilto open until it is ready" : ""}.`
      : outcome.kind === "emptied chosen file" ? `${outcome.problem === "canceled" ? "Nothing was saved." : failureOf(outcome.problem)} If you chose an existing file, it is gone${outcome.problem !== "canceled" || isOfEarlierCollage ? "" : ", so save again"}.`
      : failureOf(outcome);
    element("saving-result-text").textContent = text;
    const focused = document.activeElement;
    const sharing = "sharing" in outcome ? outcome.sharing : undefined;
    const file = shareableOf(outcome)?.file;
    shareButton.hidden = !sharing || sharing === "failed" || !file || !canShare(file);
    writeOnButton(shareButton, sharing === "unanswered" ? "Share again" : "Share");
    saveInsteadButton.hidden = !sharing || sharing === "none" || outcome.kind !== "ready" || outcome.folder !== undefined;
    element("remade-kind").textContent = choices.video !== undefined ? "the video" : "the picture";
    remakeButton.ariaLabel = `Make ${element("remade-kind").textContent} again`;
    remakeButton.hidden = !["outdated", "graphics stopped"].includes(outcome.kind) || isOfEarlierCollage;
    const unreadable = !isOfEarlierCollage && "names" in outcome ? outcome.names : [];
    copyReasonButton.hidden = !reasonIn(outcome) || !navigator.clipboard;
    copyReasonButton.textContent = "Copy details";
    names.hidden = unreadable.length < 2;
    names.open = false;
    names.querySelector("ul")!.replaceChildren(...unreadable.map((name) => {
      const item = document.createElement("li");
      item.textContent = name;
      return item;
    }));
    result.toggleAttribute("data-asks", sharing === "unanswered" || outcome.kind === "cut off" || !names.hidden || !copyReasonButton.hidden || ("smallerSize" in outcome && outcome.smallerSize !== undefined)); // More words and buttons than the others.
    result.hidden = false;
    if ((focused === shareButton || focused === saveInsteadButton) && !isShown(focused as HTMLElement)) [shareButton, saveInsteadButton, element("dismiss-saving-result")].find(isShown)!.focus();
    announce(text);
    dismissLater(outcome);
  }

  /** The website has other files now, and saving needs one that this page hadn't read yet. */
  const whatFailed = () => (isOfEarlierCollage ? "The earlier collage was not saved." : "Nothing was saved.");

  function failureOf(problem: Parameters<typeof explanationOf>[0]): string {
    if (isOfEarlierCollage) return `${whatFailed()} To try again, bring it back with Undo or Redo.`;
    return `${whatFailed()} ${explanationOf(problem, choices.isCollageFile ? collage.fileSize : undefined, collage.isKept, choices.video !== undefined)}`;
  }

  function newsOf({ isSmallest, folder, sharing, hasFonts, smallerSize, isVideo, page }: PictureReady): string {
    if (sharing === "unanswered") return folder !== undefined ? `It is in ${folder}. If it wasn’t shared, share it again.` : "If it wasn’t shared, share it again or save it.";
    if (sharing === "failed") return folder !== undefined ? `Sharing didn’t work, but it is in ${folder}.` : `Sharing didn’t work. Save it${isSmallest ? " instead" : ", or try a smaller size"}.`;
    if (!hasFonts && !isOfEarlierCollage) return `${folder !== undefined ? `Now in ${folder}` : "Ready to share"}, as you see it here: the font of a text couldn’t be loaded. Check your connection, then export again.${smallerSize === undefined ? "" : ` It is also smaller than ${isVideo ? "usual" : "you chose"}: ${smallerSize} pixels.`}`;
    const smaller = smallerThanChosen(smallerSize, isVideo);
    const what = isVideo ? "video" : "picture";
    return `${isOfEarlierCollage ? `The ${what} of the earlier collage` : page ? `The ${what} of page ${page.number} of ${page.count}` : `Your ${what}`} is ${folder !== undefined ? `now in ${folder}` : "ready to share"}${smaller}`;
  }

  function fileNewsOf({ where, sharing, names, absentCount, areStillComing }: CollageFileSaved): string {
    if (sharing === "unanswered") return `It is ${where}. If it wasn’t shared, share it again.`;
    if (sharing === "failed") return `Sharing didn’t work, but it is ${where}.`;
    const text = `${isOfEarlierCollage ? "The file of the earlier collage" : "Your collage file"} is ${where}`;
    if (names.length === 0) return isOfEarlierCollage ? text : `${text}. ${LATER_CHANGES}`;
    const [absent, small] = [names.slice(0, absentCount), names.slice(absentCount)];
    const photos = (some: readonly string[]) => (some.length === 1 ? some[0]! : `${some.length} photos`);
    const reason = !areStillComing ? `the ${small.length === 1 ? "file" : "files"} can’t be read now` : small.length === 1 ? "the file hasn’t arrived yet" : "not all files have arrived yet";
    return [
      text,
      ...(absent.length > 0 ? [`${photos(absent)} ${absent.length === 1 ? "is" : "are"} not in this file, because ${absent.length === 1 ? "it hasn’t" : "they haven’t"} arrived yet`] : []),
      ...(small.length > 0 ? [`Of ${photos(small)} it has only a small copy, because ${reason}`] : []),
    ].join(". ") + ".";
  }

  function changeOf({ folder, smallerSize, isVideo }: PictureOutdated): string {
    if (isOfEarlierCollage) return `The ${isVideo ? "video" : "picture"} of the earlier collage is now in ${folder}${smallerThanChosen(smallerSize, isVideo)}`;
    if (folder !== undefined && smallerSize !== undefined) return `Saved${smallerThanChosen(smallerSize, isVideo)} Your collage has changed since.`;
    return folder !== undefined ? "Saved, but your collage has changed since" : "Your collage has changed";
  }

  /** A problem stays, and so does a picture that is nowhere else yet. */
  function dismissLater(outcome: Outcome): void {
    clearTimeout(resultTimer);
    waiting?.abort();
    const isDone = outcome.kind === "collage file" ? isOfEarlierCollage || outcome.names.length === 0
      : "folder" in outcome && outcome.folder !== undefined && (isOfEarlierCollage || (outcome.smallerSize === undefined && (outcome.kind === "outdated" || outcome.hasFonts)));
    if (!isDone && !isOfEarlierCollage) return;
    const ms = !isDone ? EARLIER_PROBLEM_MS : shareButton.hidden && outcome.kind !== "collage file" ? SAVED_MESSAGE_MS : SHAREABLE_MESSAGE_MS;
    const begin = () => void (resultTimer = setTimeout(dismissWhenLeftAlone, ms));
    if (!wasLong) return begin();
    waiting = new AbortController();
    for (const type of ["pointermove", "pointerdown", "keydown"]) addEventListener(type, () => {
      waiting?.abort();
      wasLong = false; // The person is here.
      begin();
    }, { capture: true, signal: waiting.signal });
  }

  /** The file of a picture stays for as long as its message can share it. */
  function setShown(outcome: Outcome | undefined): void {
    const before = shareableOf(shownOutcome);
    shownOutcome = outcome;
    releaseUnused(before);
    onPicture();
  }

  function dismissWhenLeftAlone(): void {
    const isSharing = unanswered !== undefined && unanswered.file === shareableOf(shownOutcome)?.file && !(unanswered.isDoubted && "sharing" in shownOutcome! && shownOutcome.sharing === "unanswered");
    if (isSharing || result.matches(":hover, :focus-within")) resultTimer = setTimeout(dismissWhenLeftAlone, 1000);
    else dismissResult();
  }

  function dismissResult(): void {
    clearTimeout(resultTimer);
    waiting?.abort();
    setShown(undefined);
    result.hidden = true;
  }

  return {
    follow(nowIds, nowPossible, waitsFor = "") {
      photoIds = nowIds;
      isPossible = nowPossible;
      button.title = waitsFor;
      showButtons();
      const wasOfEarlier = isOfEarlierCollage;
      showWhichCollage();
      if (isOfEarlierCollage === wasOfEarlier || !shownOutcome) return;
      if (isOfEarlierCollage) dismissResult();
      else showResult(shownOutcome); // Its advice to use Undo would now take back another step.
    },
    noteChange() {
      hasChanged = true;
      forgetFinished();
      if (isWaitingForMatch) return;
      if (current && choices.forSharing) {
        current.cancel();
        stop();
        showResult({ kind: "outdated", folder: undefined, isVideo: choices.video !== undefined });
      } else if (shownOutcome?.kind === "ready" && !(shareButton.hidden && saveInsteadButton.hidden)) showResult({ kind: "outdated", folder: shownOutcome.folder, smallerSize: shownOutcome.smallerSize, isVideo: shownOutcome.isVideo });
    },
    async tellCutOff(backIds) {
      const saves = await takeCutOffSaves();
      if (saves.some(({ kind, hasDied }) => kind === "picture" && hasDied)) saveWithLeastMemory();
      if (saves.length === 0 || backIds.length === 0 || current || shownOutcome) return;
      savedIds = new Set(backIds);
      isOfEarlierCollage = false;
      showResult({ kind: "cut off", saved: saves.at(-1)!.kind });
    },
    get hasPicture() {
      return current !== undefined || shownOutcome?.kind === "ready";
    },
    get isSaving() {
      return current !== undefined;
    },
  };
}

const smallerThanChosen = (size: string | undefined, isVideo: boolean) => (size === undefined ? ""
  : isVideo ? `. It has ${size} pixels, because a larger one takes too long on this device.` : `, but smaller than you chose: ${size} pixels. This device couldn’t make the larger one.`);

/** Only for a size in pixels: on paper, more of them would show nothing. */
const sizeOfZoom = (picture: Picture, size: ChosenSize) => (sheetOf(size) ? { scale: 1, pixelsAcross: 0 } : sizeToZoomIn(picture));

const pixelsIn = ({ width, height }: PictureSize) => width * height;

/** From collages of photos from cameras. Drawings and plain photos need less, and very detailed ones more. */
const roughSize = (pixels: number, format: PictureFormat) => pixels * (format === "jpeg" ? 0.5 : 1.9);

/** The largest of the other sizes in the dialog that has fewer pixels. */
function nextSmaller(than: PictureScale, canvas: CanvasSize, zoomScale: number): PictureScale | undefined {
  const factorOf = (scale: PictureScale) => pictureScales[scale](canvas, zoomScale);
  return (Object.keys(pictureScales) as PictureScale[]).filter((scale) => isOffered(scale, canvas, zoomScale) && factorOf(scale) < factorOf(than)).sort((a, b) => factorOf(b) - factorOf(a))[0];
}

/** For a report. */
function reasonIn(outcome: Outcome): string | undefined {
  const problem = outcome.kind === "emptied chosen file" ? outcome.problem : outcome;
  return problem !== "canceled" && problem.kind === "unknown" ? problem.reason : undefined;
}

/** Asks the website, so only after a problem that can come from a missing file. */
const needsNewVersion = async ({ kind }: { readonly kind: string }) => ["unknown", "no font", "no sticker", "missing part"].includes(kind) && await hasNewVersion();

function explanationOf(problem: Exclude<Outcome, CutOff | PictureReady | PictureOutdated | CollageFileSaved | EmptiedChosenFile>, fileSize: number | undefined, isKept: boolean, isVideo: boolean): string {
  const isCollageFile = fileSize !== undefined;
  switch (problem.kind) {
    case "unreadable photos": {
      const { names } = problem;
      return names.length === 1
        ? `The file ${names[0]} can’t be read now. It may have been moved, deleted or changed. Put it back or remove the photo, then export again.`
        : `The files of ${names.length} photos can’t be read now. They may have been moved, deleted or changed. Put them back or remove the photos, then export again.`;
    }
    case "held up photos": {
      const { names } = problem;
      return `${names.length === 1 ? `The file ${names[0]} doesn’t` : `The files of ${names.length} photos don’t`} answer. Quilto may not be able to read ${names.length === 1 ? "it" : "them"} before the photos that haven’t arrived yet are here. If those don’t come, close ${window.saveFile ? "Quilto" : "the browser"}, open Quilto again, then export.${isKept ? ` Your collage is kept on this device${window.saveFile ? "" : ", unless this is a private window"}.` : ""}`;
    }
    case "only small copies": return `Only a small copy of ${problem.names.length === 1 ? problem.names[0] : `${problem.names.length} photos`} was kept. Add the same ${problem.names.length === 1 ? "file" : "files"} again, then export.`;
    case "no room": return `There isn’t enough free space on this device${isCollageFile ? `: the file needs ${sizeText(fileSize)}` : ""}. Free some space${isCollageFile ? ", then try again" : " or pick a smaller size"}.`;
    case "folder not writable": return "Files can’t be saved in that folder. Export again and pick another one.";
    case "no font": return "The font of a text couldn’t be loaded. Check your connection, then export again.";
    case "no sticker": return "A sticker couldn’t be loaded. Check your connection, then export again.";
    case "missing part": return "A part of Quilto couldn’t be loaded. Check your connection, then try again.";
    case "graphics stopped": return "The graphics of this device stopped. Trying again usually helps.";
    case "unknown":
      if (problem.undecoded !== undefined) return `The photo ${problem.undecoded} couldn’t be opened. Close other tabs and apps, then export again. If that doesn’t help, remove the photo.`;
      return problem.hasStarted ? `This device couldn’t make the ${isVideo ? "video" : "picture"}. Close other tabs and apps, then try again.` : `Something went wrong. Try again${isCollageFile || isVideo ? "" : ", or pick a smaller size"}.`;
  }
}
