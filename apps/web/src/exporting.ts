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
import { LATER_CHANGES } from "./keeping-notes.ts";
import { isPaintedName, isStandIn } from "./missing-originals.ts";
import { hasNewVersion, tellNewVersion } from "./new-version.ts";
import { removeOldPictures } from "./picture-file.ts";
import { isOffered, paperScaleOf, pictureDpi, pictureScales, pictureSize } from "./picture.ts";
import type { Picture, PictureFormat, PictureSize } from "./picture.ts";
import { withoutNames } from "./picture-problem.ts";
import type { PictureProblem } from "./picture-problem.ts";
import { problemOf } from "./picture-problem.ts";
import { collageFileName, pictureName, videoName } from "./picture-name.ts";
import type { PageOfPicture } from "./picture-name.ts";
import { drawAhead } from "./pages-ahead.ts";
import type { PagesAhead } from "./pages-ahead.ts";
import { pdfFile } from "./pdf-file.ts";
import { keepExportChoices, readExportChoices } from "./export-choices.ts";
import { captionNote, textNote, printNote, purposeOf, shortPurposeOf, zoomNote } from "./print-note.ts";
import { copiesFirst, hasRoomToCopy, saveCollageFile } from "./save-collage-file.ts";
import { joined } from "./joined-file.ts";
import type { JoinedFile } from "./joined-file.ts";
import type { PackedCollageFile } from "./collage-keeping.ts";
import type { EmptiedChosenFile, SavedCollageFile } from "./save-collage-file.ts";
import { canChooseFolder, chooseFolder, saveFiles } from "./save-files.ts";
import type { FinishedExport } from "./counting.ts";
import type { ChosenFolder, PartlySaved } from "./save-files.ts";
import { pictureFile, savePicture, saveToFolder, saveWithLeastMemory } from "./save-picture.ts";
import type { FinishedPicture, PictureSaving } from "./save-picture.ts";
import { canMakeVideo, saveVideo, timeText, videoFile, videoKinds } from "./save-video.ts";
import type { VideoChoices, VideoProgress } from "./save-video.ts";
import { blurForSoftBackground, softPhotos } from "./soft-photos.ts";
import { isWordCutOff, wordFrames } from "./text-drawing.ts";
import { isLostOnBackground, isLostWhereItIs, sizeBehindTexts } from "./unreadable-texts.ts";
import { captionsAsText, placeCaptions } from "./captions.ts";
import { frameAsText } from "./collage-frame.ts";
import { wordsOnStickers } from "./sticker-drawing.ts";
import { setText } from "./set-text.ts";
import { isShown } from "./shown.ts";
import { hasTextFonts } from "./text-fonts.ts";
import { createVideoPreview } from "./video-preview.ts";
import { createVideoLookTiles } from "./video-look-tiles.ts";
import type { VideoLook, VideoStill } from "./video-looks.ts";
import { zipOf } from "./zip-file.ts";
import { sizeToZoomIn } from "./zoom-size.ts";

/** A page of the collage, as it is when it was asked for. */
export interface PageToExport {
  /** Counted from 1. */
  readonly number: number;
  readonly isOpen: boolean;
  /** It has no photos that can be shown. */
  readonly isEmpty: boolean;
  readonly textsForName: readonly CollageText[];
  readonly id: string;
  /** Its original files at once, and the picture when its turn comes. */
  prepare(): { readonly files: readonly File[]; readonly picture: () => Promise<Picture> };
}

/** For faces that are still to be found. */
const LOOK_AGAIN_MS = 500;

/** For the website's own numbers. */
export interface UseOfExport {
  finished(finished: FinishedExport): void;
  failed(format: FinishedExport["format"], problem: string): void;
}

/** What the export dialog needs to know about the collage. */
export interface ExportedCollage {
  /** The picture as it is now, or nothing while photos are still being added or a photomosaic is being made. */
  picture(): Picture | undefined;
  /** The person wants to export, and there is no picture. */
  showWhyNot(): void;
  /** Whether the photos are still being measured to match each other. `picture` doesn't have it yet then. */
  readonly isMatchingDue: boolean;
  readonly isPhotomosaic: boolean;
  /** Of the collage as it is now. Only the first of its files' ways is counted: who saves and then shares has made one export. */
  watchUse(): UseOfExport;
  /** Once they match. */
  allMatched(): Promise<void>;
  readonly size: ChosenSize;
  /** Of all pages, those of the first page first. */
  readonly textsForName: readonly CollageText[];
  /** The page that is saved. Undefined when there is only one. */
  readonly page: PageOfPicture | undefined;
  /** All of them in their order. Only the one when there are no others. */
  pages(): readonly PageToExport[];
  /** Counted from 1. */
  openPage(number: number): void;
  /** One at whose edge a face is cut, with what the page says about it. */
  openCutPage(number: number): void;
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
  /** The pages after which an edge cuts a face, from 1. Not complete while faces of photos that go over an edge are still to be found, which it asks for. */
  lookAtEdges(): { readonly cutAfter: readonly number[]; readonly isComplete: boolean };
  /** Picks the first of them, and leads to the others. */
  showCutPhotos(): void;
  /** Picks the first photo that is too small for this choice, and leads to the others. */
  showSoftPhotos(choice: PictureScale): void;
  /** Opens the sizes that are for printing. */
  showPrintSizes(): void;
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
  /** The whole collage with its photos, as its button in the dialog does it. The message about it has Share, where the device can take such a file. */
  saveAsFile(): Promise<void>;
  /** The same file for another app, and nowhere else. Only when `canShareCollageFile`. */
  sendFile(): Promise<void>;
  /** Says so when an earlier page was closed in the middle of a save. `backIds` are the photos of the collage that came back. */
  tellCutOff(backIds: readonly string[]): Promise<void>;
  /** One is being made, or it is ready and its message is there. */
  readonly hasPicture: boolean;
  /** Opens Export at the choices for a video. */
  openVideo(): void;
  /** Opens Export with all pages chosen. */
  openAllPages(): void;
}

type PageProblem = PictureProblem | { readonly kind: "only small copies"; readonly names: readonly string[] };
type Outcome = CutOff | StoppedInFolder | PictureReady | PictureOutdated | CollageFileSaved | EmptiedChosenFile | PageProblem;

/** Files that can be shared or saved, until they are released. */
interface MadeFiles {
  readonly files: readonly File[];
  /** Counted from 1, one for each file. A PDF has all pages. */
  readonly numbers: readonly number[];
  /** All of them in one file. Made only once. */
  asZip(signal: AbortSignal, onProgress: (part: number) => void): Promise<File>;
  release(): void;
}

type ShareableFiles = Pick<MadeFiles, "files" | "release">;

/** The person canceled while the pictures were put into a folder, and `count` of them are there. */
interface StoppedInFolder {
  readonly kind: "stopped in folder";
  readonly folder: string;
  readonly count: number;
  readonly of: number;
}

interface CutOff {
  readonly kind: "cut off";
  readonly saved: Exclude<SavedKind, "pages ahead">;
}

/** `failed`: the device didn't take it. `unanswered`: it never said how it went, and the person pressed Share again. */
type SharingSoFar = "none" | "failed" | "unanswered";

/** A PDF has the pictures as JPEGs in it. */
type FileFormat = PictureFormat | "pdf";
type ChosenPages = "all" | "this";
/** Where the pictures of several pages go: to what the device shares with, such as its photos, into one file, or into a folder. */
type PagesWay = "share" | "zip" | "folder";
const pagesWays: Readonly<Record<PagesWay, { readonly note: string; readonly otherwise: string }>> = {
  share: { note: "You pick where all pictures go, such as your photos.", otherwise: "Pick where…" },
  zip: { note: "All pictures go to Downloads in one ZIP file.", otherwise: "As one ZIP file" },
  folder: { note: "You pick a folder for the pictures.", otherwise: "Into a folder…" },
};

interface SaveChoices {
  readonly forSharing: boolean;
  /** A video only has the open one. */
  readonly pages: ChosenPages;
  /** Only for several pictures. */
  readonly way: PagesWay | undefined;
  readonly isCollageFile: boolean;
  /** Only for a video. */
  readonly video: VideoChoices | undefined;
  readonly format: FileFormat;
  readonly scale: PictureScale;
}

/** What a save made, for the words in its message. */
interface Made {
  readonly isVideo: boolean;
  readonly isPdf: boolean;
  /** Of pages. */
  readonly count: number;
  /** When only one of several pages was saved, whichever is open now. */
  readonly page: PageOfPicture | undefined;
  /** The file of the page next to it has to be as large, because they go on in each other. */
  readonly hasToFit: boolean;
  /** Pages that go on with others, and could not be made as small as those. */
  readonly tooLarge: readonly number[];
  /** Several pictures were saved as one file. */
  readonly isZip: boolean;
  /** These pages failed, and the others are there. */
  readonly missing: readonly { readonly number: number; readonly problem: PageProblem }[];
}

interface PictureReady extends Made {
  readonly kind: "ready";
  readonly picture: MadeFiles;
  /** There is no choice with fewer pixels. */
  readonly isSmallest: boolean;
  /** Where it was saved, if it was. */
  readonly folder: string | undefined;
  readonly sharing: SharingSoFar;
  /** Otherwise a text is in the device's font, because ours could not be loaded. */
  readonly hasFonts: boolean;
  /** Its size, when that is a smaller one than the person chose, or than videos usually have. */
  readonly smallerSize: string | undefined;
}

/** It could be shared, but the collage changed since. */
interface PictureOutdated extends Made {
  readonly kind: "outdated";
  readonly folder: string | undefined;
  readonly smallerSize?: string | undefined;
}

/** The collage itself, to open it again. `names` are of photos that aren't in it in full, first the `absentCount` that aren't in it at all. */
interface CollageFileSaved extends Pick<SavedCollageFile, "where"> {
  readonly kind: "collage file";
  readonly copy: Pick<MadeFiles, "files" | "release"> | undefined;
  readonly sharing: SharingSoFar;
  readonly names: readonly string[];
  readonly absentCount: number;
  readonly areStillComing: boolean;
  /** It is in no folder, only made for another app. */
  readonly isToSend: boolean;
}

export type PictureScale = keyof typeof pictureScales;

/** For a size in cm or inches, printing comes first. */
const scaleOrder: Readonly<Record<"print" | "other", readonly PictureScale[]>> = {
  print: ["full-quality", "large-print", "smaller-print", "quick-share"],
  other: ["quick-share", "smaller-print", "full-quality", "large-print"],
};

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

/** Pages are drawn before the press on Save where the device only shares right after it. Not at once, because Export can be opened just to look. */
const AHEAD_AFTER_MS = 700;
const MOST_AHEAD = 10;

/** With more to wait, a shorter video is offered. */
const SHORTEST_VIDEO_SECONDS = 5;
const LONG_WAIT_SECONDS = 180;

/** What the device can share, while its message is there. */
const shareableOf = (outcome: Outcome | undefined) => (outcome?.kind === "ready" ? outcome.picture : outcome?.kind === "collage file" ? outcome.copy : undefined);
/** Phones and some computers can hand files to other apps. */
const canShare = (files: readonly File[]) => navigator.canShare?.({ files: [...files] }) ?? false;
/** Whether what `saveAsFile` makes can be given to another app. */
export const canShareCollageFile = () => copiesFirst() && canShare([new File(["x"], `collage${COLLAGE_ENDING}`, { type: "application/octet-stream" })]);
/** There, sharing is how a picture gets to the others, or to the other apps. */
const isTouched = matchMedia("(pointer: coarse)");
/** Phones, where what is right for most stands in one row each. The same as in the styles for `.folded`. */
const isFolded = matchMedia("(width < 480px), (height <= 520px)");
/** How much of the bar is for the pictures, when several files are written after that. */
const DRAWING_PART = 0.9;

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;

/** The export dialog, and the messages while a picture is being saved and after it. The collage can be edited meanwhile. `onPicture` runs when `isSaving` or `hasPicture` can have changed. */
export function createExporting(collage: ExportedCollage, announce: (text: string) => void, onPicture: () => void): Exporting {
  const button = element<HTMLButtonElement>("export");
  const dialog = element<HTMLElementTagNameMap["ui-dialog"]>("export-dialog");
  const content = dialog.querySelector("ui-dialog-content")!;
  const format = element<HTMLElementTagNameMap["ui-segmented-control"]>("export-format");
  const scale = element<HTMLElementTagNameMap["ui-segmented-control"]>("export-scale");
  const kind = element<HTMLElementTagNameMap["ui-segmented-control"]>("export-kind");
  const length = element<HTMLElementTagNameMap["ui-segmented-control"]>("video-length");
  const look = element<HTMLElementTagNameMap["ui-segmented-control"]>("video-look");
  const pagesChoice = element<HTMLElementTagNameMap["ui-segmented-control"]>("export-pages");
  const savePictureButton = element<HTMLButtonElement>("save-picture");
  const sharePictureButton = element<HTMLButtonElement>("share-picture");
  const looks = createVideoLookTiles(collage.drawSamples);
  const preview = createVideoPreview(document.querySelector("#video-preview canvas")!, collage.drawFromScreen, collage.drawSmall);
  const isForVideo = () => !kind.hidden && kind.value === "video";
  const scaleItems = Object.fromEntries((Object.keys(pictureScales) as PictureScale[]).map((name) => [name, scale.querySelector<HTMLElement>(`[value=${name}]`)!])) as Record<PictureScale, HTMLElement>;
  /**
   * What the person picked for a print and for other sizes, which comes back when it makes sense again, and the file type for all sizes. Until
   * one is picked, a picture for messages, or with many pixels and not for paper, is a JPEG. Kept for the next visit too.
   */
  const chosen: { print: PictureScale; other: PictureScale; format: FileFormat | undefined; way: PagesWay | undefined; ahead: "died" | undefined } = { print: "full-quality", other: "full-quality", format: undefined, way: undefined, ahead: undefined };
  readExportChoices(chosen, { print: scaleOrder.print, other: scaleOrder.other, format: ["png", "jpeg", "pdf"], way: ["share", "zip", "folder"], ahead: ["died"] });
  const drawnFormat = (): PictureFormat => (format.value === "png" ? "png" : "jpeg");
  const chosenPages = (): ChosenPages => (pagesChoice.hidden || pagesChoice.value === "this" ? "this" : "all");
  const pagesFor = (which: ChosenPages) => collage.pages().filter(({ isOpen, isEmpty }) => (which === "all" ? !isEmpty : isOpen));
  /** How many files a press on Save would make now. */
  let pictureCount = 1;
  /** Where several go when Save is pressed, and with the button beside it. Undefined for one. */
  let ways: readonly PagesWay[] = [];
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
  const choosePaperButton = element<HTMLButtonElement>("choose-paper");
  const blurButton = element<HTMLButtonElement>("blur-background");
  let blurThatHides: number | undefined;
  const showTextButton = element<HTMLButtonElement>("show-text");
  let firstTextToMend: string | undefined;
  const [fileRow, collageFileRow] = [element<HTMLDetailsElement>("export-file"), element<HTMLDetailsElement>("collage-file")];
  const [jpegNote, videoWhiteNote, collageFileNote] = [element("jpeg-note"), element("video-white-note"), element("collage-file-note")];
  let isPossible = false;
  let current: Pick<PictureSaving, "cancel"> | undefined;
  let photoIds: readonly string[] = [];
  /** The ones in the last save. */
  let savedIds: ReadonlySet<string> = new Set();
  let isOfEarlierCollage = false;
  /** The page that was open then. */
  let savedPageId = "";
  /** What the last save was asked for. */
  let choices: SaveChoices = { forSharing: false, pages: "this", way: undefined, isCollageFile: false, video: undefined, format: format.value as FileFormat, scale: scale.value as PictureScale };
  /** Of the video that is being made, in words. */
  let timeLeft: string | undefined;
  /** Such as "page 2 of 4", while there are several. */
  let pageUnderway: string | undefined;
  /** The collage looks different than when the last save began. */
  let hasChanged = false;
  /** Of the files in it. */
  let savedNames: readonly string[] = [];
  /** The first try to save it ended for an unknown reason. */
  let isTryingAgain = false;
  /** What the device was asked to share, until it says how that went. Some never do. Presses before `ignoredUntil` don't count. With `isDoubted`, the person pressed Share again since. */
  let unanswered: { readonly files: readonly File[]; ignoredUntil: number; isDoubted?: true } | undefined;
  /** On their way to a place that the person picks, after their message offered it. Their files stay until then, also without the message. */
  const beingSaved = new Set<ShareableFiles>();
  /** What to tell once these have left Quilto, for the first time. */
  const uncounted = new WeakMap<ShareableFiles, (way: FinishedExport["way"]) => void>();
  function countOnce(files: ShareableFiles | undefined, way: FinishedExport["way"]): void {
    if (files) uncounted.get(files)?.(way);
    if (files) uncounted.delete(files);
  }
  /** The last picture, until the collage changes, so that it needn't be made again. `madeFor` is what was chosen. */
  let finished: { readonly outcome: PictureReady; readonly madeFor: string; readonly planned: string; readonly forSharing: boolean } | undefined;
  /** Nothing is drawn yet, so nothing can be outdated. */
  let isWaitingForMatch = false;
  /** Pages that are drawn already while Export is open. */
  let ahead: PagesAhead | undefined;
  /** What they are drawn for. */
  let planned = "";
  let aheadTimer: ReturnType<typeof setTimeout> | undefined;
  let begunAt = 0;
  let wasLong = false;
  /** While the end of a long save waits for the person to do something. */
  let waiting: AbortController | undefined;
  /** Of the last save, while its message is there. */
  let shownOutcome: Outcome | undefined;
  /** The person picks where the collage file goes. */
  let isChoosingPlace = false;
  let resultTimer: ReturnType<typeof setTimeout> | undefined;

  isFolded.addEventListener("change", () => {
    if (!isFolded.matches) fileRow.open = collageFileRow.open = true;
  });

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
    format.value = chosen.format ?? ((isForMessages() || pixels > MOST_PIXELS_AS_PNG) && !isSeeThrough() ? "jpeg" : "png");
    showForFormat();
  };
  const showForFormat = () => {
    jpegNote.textContent = format.value !== "png" && isSeeThrough() ? `A ${format.value === "pdf" ? "PDF" : "JPEG"} can’t be see-through, so the background turns white.` : "";
    if (jpegNote.textContent) fileRow.open = true;
    element("jpeg-credit").hidden = format.value === "png";
    showPages();
    showSizes();
  };
  const openPage = () => collage.pages().find(({ isOpen }) => isOpen)!;
  const emptyText = () => `Page ${openPage().number} is open and has no photos, so there is nothing to save.`;
  /** What is saved, on the buttons too. */
  const showPages = () => {
    const pages = collage.pages();
    const isPdf = format.value === "pdf";
    pagesChoice.hidden = pages.length === 1;
    pagesChoice.querySelector("[value=all]")!.textContent = `All ${pages.length} pages`;
    const isAll = chosenPages() === "all";
    pictureCount = isPdf || isForVideo() || !isAll ? 1 : pagesFor("all").length;
    const files = isForVideo() ? [videoFile("collage", ["x"])] : isPdf ? [new File(["x"], "collage.pdf", { type: "application/pdf" })]
      : Array.from({ length: pictureCount }, (_, i) => pictureFile(`collage ${i}`, drawnFormat(), ["x"]));
    const isShareable = canShare(files), isShared = isShareable && isTouched.matches;
    ways = pictureCount === 1 ? [] : ([...(isShared ? ["share"] : []), "zip", ...(canChooseFolder() && !isShared ? ["folder"] : [])] as PagesWay[]);
    const first = chosen.way ?? (window.chooseFolder ? "folder" : undefined); // That program asks for a place for every file, so for one with all of them too.
    if (first && ways.includes(first)) ways = [first, ...ways.filter((way) => way !== first)];
    const [isOpenEmpty, isOnlyOpen] = [openPage().isEmpty, isForVideo() || !isAll];
    for (const button of [savePictureButton, sharePictureButton]) button.disabled = isOpenEmpty && isOnlyOpen;
    const empty = isAll ? pages.filter(({ isEmpty }) => isEmpty).map(({ number }) => number) : [];
    element("export-pages-note").textContent = isOpenEmpty && !isAll ? emptyText() : [
      ...(empty.length > 0 ? [`${pagesText(empty)} ${empty.length === 1 ? "has no photos and is" : "have no photos and are"} left out.`] : []),
      ...(ways[0] ? [pagesWays[ways[0]].note] : []),
    ].join(" ");
    const otherWay = element<HTMLButtonElement>("save-another-way");
    otherWay.hidden = ways.length < 2;
    if (ways[1]) writeOnButton(otherWay, pagesWays[ways[1]].otherwise);
    if (isAll !== areNotesLast) (isAll ? collageFileRow : fileRow).after(...notesOfPage);
    areNotesLast = isAll;
    element("notes-page").textContent = isAll && !isOpenEmpty ? `About page ${openPage().number}, which is open:` : "";
    sharePictureButton.hidden = !isShareable || ways.includes("share");
    planAhead();
    const onlyPage = isOnlyOpen ? collage.page : undefined;
    writeOnButton(sharePictureButton, onlyPage ? `Share page ${onlyPage.number}` : "Share");
    writeOnButton(savePictureButton, isForVideo() ? `Save video${onlyPage ? ` of page ${onlyPage.number}` : ""}` : onlyPage ? `Save page ${onlyPage.number}` : isPdf ? "Save PDF" : pictureCount === 1 ? "Save image" : `Save ${empty.length > 0 ? "" : "all "}${pictureCount} pages${ways[0] === "folder" ? "…" : ""}`);
  };
  /** About the open page. With all pages chosen, they come after what is about all of them. */
  const notesOfPage = ["notes-page", "print-line", "show-soft-photo", "blur-background", "faces-note", "show-cut-faces", "text-note", "show-text"].map((id) => element(id));
  let areNotesLast = false;
  const stopAhead = () => {
    clearTimeout(aheadTimer);
    ahead?.release();
    ahead = undefined;
    planned = "";
  };
  /** The parts of a save that say how one page is drawn. `now` is for its name. */
  const drawingOf = (picture: Picture, format: FileFormat, scale: PictureScale, texts: readonly CollageText[], now: Date, page: PageOfPicture | undefined) => {
    const factor = pictureScales[scale](wholeCanvas(picture.collage), zoomOf(picture).scale);
    const dpi = pictureDpi(picture.collage, factor, sheetOf(collage.size), paperScaleOf(scale, factor));
    return { choices: { format: format === "pdf" ? "jpeg" : format, scale: factor }, dpi, name: pictureName(collage.size, scale, factor, texts, now, page) } as const;
  };
  /** Begins again when something else is chosen. */
  const planAhead = () => {
    const isPlanned = dialog.open && !current && ways[0] === "share" && pictureCount <= MOST_AHEAD && chosen.ahead !== "died";
    const [asked, askedScale] = [format.value as FileFormat, scale.value as PictureScale];
    const plan = isPlanned ? JSON.stringify([asked, askedScale]) : "";
    if (plan === planned) return;
    stopAhead();
    if (!plan || finished?.planned === plan) return;
    planned = plan;
    aheadTimer = setTimeout(() => {
      const [open, now] = [collage.picture(), new Date()];
      if (!open || collage.isMatchingDue) return;
      noteSaving("pages ahead");
      ahead = drawAhead(pagesFor("all").map((page) => async () => {
        const { files, picture } = page.isOpen ? { files: originalsOf(open), picture: async () => open } : page.prepare();
        if (files.some(isStandIn)) return undefined;
        const drawn = await picture();
        const { choices, dpi, name } = drawingOf(drawn, asked, askedScale, page.textsForName, now, { ...collage.page!, number: page.number });
        return { key: JSON.stringify([page.number, choices, dpi, name]), draw: (onProgress, onTryAgain) => savePicture(drawn, choices, dpi, name, onProgress, onTryAgain) };
      }), () => current || noteSaving(undefined));
    }, AHEAD_AFTER_MS);
  };
  let areLooksShown = false;
  const showKind = () => {
    content.toggleAttribute("data-video", isForVideo());
    showPages();
    const picture = collage.picture();
    if (!picture || !isForVideo() || !dialog.open) {
      looks.rest();
      areLooksShown = false;
      return preview.stop();
    }
    if (openPage().isEmpty) {
      looks.rest();
      areLooksShown = false;
      element("video-note").textContent = emptyText();
      return preview.stop();
    }
    if (!areLooksShown) looks.show(picture, collage.isPhotomosaic);
    areLooksShown = true;
    preview.play(picture, looks.chosen, Number(length.value));
    const [{ width, height, bitsPerSecond }] = videoKinds(wholeCanvas(picture.collage));
    videoWhiteNote.textContent = isSeeThrough() ? " A video can’t be see-through, so the background turns white." : "";
    element("video-note").replaceChildren(`${width} × ${height} pixels, about ${sizeText((Number(length.value) * bitsPerSecond) / 8)}, without sound.`, videoWhiteNote, pagesChoice.hidden ? "" : " It has only the page that is open.");
    showNoteButton();
  };
  let isVideoAsked = false;
  let isAnswerKnown = false;
  /** Videos are only there where this browser can make them. */
  const showWhetherVideo = async (canvas: CanvasSize) => {
    const video = kind.querySelector("[value=video]")!;
    if (!isAnswerKnown && "VideoEncoder" in window) { // It is there before the answer, so that nothing moves then.
      kind.hidden = false;
      video.toggleAttribute("disabled", true);
    }
    const canMake = await canMakeVideo(canvas);
    const picture = collage.picture();
    if (!picture || wholeCanvas(picture.collage).width !== canvas.width) return;
    kind.hidden = !canMake;
    video.toggleAttribute("disabled", false);
    isAnswerKnown = true;
    if (canMake && isVideoAsked) kind.value = "video";
    isVideoAsked = false;
    showKind();
  };

  /** With several pages, how many of them there are. `sizeText` is about the page that is open. */
  const whatIsSaved = (sizeText: string) => {
    const count = pagesFor(chosenPages()).length;
    if (chosenPages() === "this" || count < 2) return sizeText.replace("This page ", "");
    const what = format.value === "pdf" ? `One file with ${count} pages` : `${count} pictures`;
    if (sizeText.startsWith("This page ")) return `${what}, page ${openPage().number} has ${sizeText.slice("This page ".length).split(",")[0]}`;
    return sizeText.endsWith(" each") ? `${what}, each ${sizeText.slice(0, -" each".length)}` : `${what}, ${sizeText.split(",")[0]}`;
  };
  const showSizes = () => {
    const picture = collage.picture();
    if (!picture) return;
    for (const [name, item] of Object.entries(scaleItems)) {
      const size = pictureSize(picture.collage, scaleOf(picture, name as PictureScale));
      const isPerPage = chosenPages() === "all" && name === "full-quality" && !sheetOf(collage.size); // Smaller photos need more of it.
      const text = `${size.width} × ${size.height}`, bytes = sizeText(roughSize(pixelsIn(size), drawnFormat()));
      item.lastElementChild!.textContent = isPerPage && openPage().isEmpty ? `${text} or larger, from about ${bytes}` : `${isPerPage ? "This page " : ""}${text}, about ${bytes}${chosenPages() === "all" && !isPerPage ? " each" : ""}`;
    }
    const shown = scale.value as PictureScale;
    element("export-file-name").textContent = `${{ png: "PNG", jpeg: "JPEG", pdf: "PDF" }[format.value as FileFormat]}, ${shortPurposeOf(collage.size, shown, scaleOf(picture, shown))}`;
    element("export-file-size").textContent = whatIsSaved(scaleItems[shown].lastElementChild!.textContent!).replace(/(?<=\d) (?=×|[kKM]B)|(?<=×) /g, "\u00a0"); // Broken only between its parts.
  };

  const showFileSize = async () => {
    const bytes = collage.fileSize;
    const count = collage.smallCopyCount;
    const absent = collage.absentCount;
    const say = (warning: string) => {
      collageFileNote.textContent = warning;
      element("collage-file-size").replaceChildren(`The file has about ${sizeText(bytes)}.`, collageFileNote);
      if (warning) collageFileRow.open = true;
      showNoteButton();
    };
    const lacking = `${absent > 0 ? ` ${absent === 1 ? "1 photo" : `${absent} photos`} won’t be in it, because ${absent === 1 ? "it hasn’t" : "they haven’t"} arrived yet.` : ""}${count > 0 ? ` Of ${count === 1 ? "1 photo" : `${count} photos`} it has only a small copy.` : ""}`; // So that it isn't saved over a better one.
    say(lacking);
    if (copiesFirst() && !(await hasRoomToCopy(bytes))) say(`${lacking} This device hasn’t enough room for it now.`);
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
    isPrintSoft = soft.length > 0 || hasSoftBackground;
    element("print-note").textContent = isToZoomIn && !isPrintSoft ? zoomNote(zoom.pixelsAcross) : printNote(picture.collage, factor, collage.size, softCount, hasSoftBackground, paperScale);
    choosePaperButton.hidden = sheetOf(collage.size) !== undefined || isForMessages();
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
    const behind = await collage.drawBehindTexts(sizeBehindTexts(picture.collage));
    if (!behind || own !== shownTextNote) return;
    const lostOnPhotos = others.filter(({ text, words }) => isLostWhereItIs(text, words, picture, behind));
    if (lostOnPhotos.length > 0) show(lostOnPhotos);
  };
  const showFacesNote = () => {
    const count = collage.countCutPhotos();
    element("faces-note").textContent = missingText(count);
    element("show-cut-faces").hidden = count === 0;
  };
  let edgesTimer: ReturnType<typeof setTimeout> | undefined;
  let firstPageToMend = 1;
  /** Only for all pages: of the open one, the page says it. */
  const showEdgesNote = () => {
    clearTimeout(edgesTimer);
    const { cutAfter, isComplete } = chosenPages() === "all" ? collage.lookAtEdges() : { cutAfter: [], isComplete: true };
    const [between, showButton] = [cutAfter.map((page) => `between pages ${page} and ${page + 1}`), element("open-cut-page")];
    const text = between.length === 0 ? "" : between.length === 1 ? `The edge ${between[0]} cuts a face.` : `The edges ${between.slice(0, -1).join(", ")} and ${between.at(-1)} cut faces.`;
    if (element("edges-note").textContent !== text) element("edges-note").textContent = text;
    showButton.hidden = !text;
    if (text) writeOnButton(showButton, `Open page ${(firstPageToMend = cutAfter[0]!)}`);
    if (!isComplete && dialog.open) edgesTimer = setTimeout(showEdgesNote, LOOK_AGAIN_MS);
  };
  element("open-cut-page").addEventListener("click", () => goBackTo(() => collage.openCutPage(firstPageToMend)));
  /** What has to be known before saving, in the order in which it stands there. */
  const notes = [element("edges-note"), videoWhiteNote, jpegNote, element("print-note"), element("faces-note"), element("text-note"), collageFileNote];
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
  /** Scrolls down until the end of it is above the buttons, or its beginning is at the top. */
  const bringInSight = (part: HTMLElement) => {
    const { top, bottom } = part.getBoundingClientRect();
    const hiddenPart = bottom + 8 - goToNoteButton.parentElement!.getBoundingClientRect().top;
    content.scrollTop += Math.max(0, Math.min(hiddenPart, top - 8 - content.getBoundingClientRect().top));
  };
  for (const row of [fileRow, collageFileRow])
    row.firstElementChild!.addEventListener("click", () => requestAnimationFrame(() => row.open && bringInSight(row))); // By then it is open.
  const sizes = new ResizeObserver(showNoteButton);
  for (const part of [content, scale, fileRow, collageFileRow, ...notes]) sizes.observe(part);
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
  choosePaperButton.addEventListener("click", () => goBackTo(() => collage.showPrintSizes()));
  blurButton.addEventListener("click", () => {
    collage.blurBackground(blurThatHides!);
    showPrintNote();
    savePictureButton.focus({ preventScroll: true }); // The button is gone.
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
      stopAhead();
      looks.rest();
      return preview.stop();
    }
    content.removeAttribute("final-focus");
    requestAnimationFrame(() => {
      content.scrollTop = 0; // It keeps where it was the last time.
      if (!isFolded.matches || !jpegNote.textContent || !isShown(jpegNote)) return;
      bringInSight(jpegNote); // Its row opened for this sentence.
    });
    collage.loadFonts();
    for (const row of [fileRow, collageFileRow]) row.open = !isFolded.matches; // What asks for attention opens it below.
    const kind = kindOfSize();
    for (const name of scaleOrder[kind]) {
      const item = scaleItems[name];
      item.firstElementChild!.textContent = purposeOf(collage.size, name, scaleOf(picture, name));
      item.hidden = !isOffered(name, wholeCanvas(picture.collage), zoomOf(picture).scale);
      item.toggleAttribute("disabled", item.hidden); // So the arrow keys skip it.
    }
    if (scale.firstElementChild !== scaleItems[scaleOrder[kind][0]!]) scale.append(...scaleOrder[kind].map((name) => scaleItems[name]));
    scale.value = scaleItems[chosen[kind]].hidden ? "full-quality" : chosen[kind];
    useFormatForScale();
    void showWhetherVideo(wholeCanvas(picture.collage));
    void showFileSize();
    const hasEarlier = collage.inFile === "earlier";
    element("collage-file-is-earlier").hidden = !hasEarlier;
    element("collage-file-row").textContent = hasEarlier ? "Your last file has an earlier state" : "To go on later or on another device";
    element("save-collage-file").textContent = hasEarlier ? "Save the changes to a file…" : "Save as a file…";
    showPrintNote();
    showFacesNote();
    showEdgesNote();
    void showTextNote();
  });
  scale.addEventListener("valuechange", ({ detail }) => { // Not for a value set above.
    chosen[kindOfSize()] = detail.value as PictureScale;
    keepExportChoices(chosen);
    queueMicrotask(() => {
      showPrintNote();
      useFormatForScale();
    });
  });
  format.addEventListener("valuechange", ({ detail }) => {
    chosen.format = detail.value as FileFormat;
    keepExportChoices(chosen);
    queueMicrotask(showForFormat);
  });
  pagesChoice.addEventListener("valuechange", () => queueMicrotask(() => {
    showForFormat();
    showEdgesNote();
  }));
  for (const control of [kind, look, length]) control.addEventListener("valuechange", () => queueMicrotask(showKind));
  shorterButton.addEventListener("click", () => {
    cancelButton.focus(); // This button goes.
    current?.cancel();
    setCurrent(undefined);
    choices = { ...choices, video: { ...choices.video!, seconds: SHORTEST_VIDEO_SECONDS } };
    void save();
  });
  savePictureButton.addEventListener("click", () => saveAsChosen(false));
  // Making the picture takes longer than the browser lets a click open the sheet for sharing. So that needs one more click.
  element("save-collage-file").addEventListener("click", () => void saveAsFile());
  element("save-another-way").addEventListener("click", () => saveAsChosen(false, ways[1]));
  sharePictureButton.addEventListener("click", () => saveAsChosen(true));
  shareButton.addEventListener("click", () => {
    if (shownOutcome?.kind !== "ready" && shownOutcome?.kind !== "collage file") return;
    const files = shareableOf(shownOutcome)?.files;
    if (!files) return;
    if (unanswered?.files === files) {
      if (performance.now() < unanswered.ignoredUntil) return;
      if (shownOutcome.sharing !== "unanswered") {
        unanswered.ignoredUntil = performance.now() + SHARE_ASKS_MS;
        unanswered.isDoubted = true;
        return showResult({ ...shownOutcome, sharing: "unanswered" }); // It can be shared already, so the person decides.
      }
    }
    void share(files);
  });
  saveInsteadButton.addEventListener("click", () => {
    if (shownOutcome?.kind === "ready") void saveInstead(shownOutcome);
  });
  remakeButton.addEventListener("click", () => {
    if (choices.pages === "this") collage.openPage(savedPage()!);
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

  function saveAsChosen(forSharing: boolean, way = ways[0]): void {
    if (way && way !== ways[0]) {
      chosen.way = way;
      keepExportChoices(chosen);
    }
    choices = { forSharing: forSharing || way === "share", pages: isForVideo() ? "this" : chosenPages(), way: forSharing ? undefined : way, isCollageFile: false, video: isForVideo() ? { look: looks.chosen, seconds: Number(length.value) } : undefined, format: format.value as FileFormat, scale: scale.value as PictureScale };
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

  /** For several pictures. While the person picks, nothing else can begin. */
  async function askForFolder(): Promise<ChosenFolder | "canceled" | undefined> {
    if (isChoosingPlace) return "canceled";
    isChoosingPlace = true;
    const folder = await chooseFolder();
    isChoosingPlace = false;
    return folder;
  }

  async function save(): Promise<void> {
    const { forSharing, format, video } = choices;
    const [isVideo, isPdf] = [video !== undefined, video === undefined && format === "pdf"];
    if (!collage.picture()) return sayWhatItWaitsFor();
    // First of all, because the browser only asks right after a press.
    const folder = choices.way === "folder" ? await askForFolder() : undefined;
    if (folder === "canceled") return; // The dialog is as it was.
    if (collage.isMatchingDue && collage.picture() && (await waitUntilMatched()) === "canceled") return;
    const open = collage.picture();
    if (!open) return sayWhatItWaitsFor();
    const canvas = wholeCanvas(open.collage);
    const works = pagesFor(choices.pages).map((page) => ({ number: page.number, texts: page.textsForName, ...(page.isOpen ? { files: originalsOf(open), picture: async () => open } : page.prepare()) }));
    if (works.length === 0) { // The page became empty since.
      collage.showWhyNot();
      return announce(emptyText());
    }
    const [size, texts, now, pageNow] = [collage.size, collage.textsForName, new Date(), collage.page]; // Later, another page can be open, or another collage.
    savedPageId = openPage().id;
    const isOfSeveralPages = works.length > 1;
    const pageOf = (number: number) => pageNow && { ...pageNow, number };
    const nameOf = (scale: PictureScale, factor: number, page: PageOfPicture | undefined, own = texts) => pictureName(size, scale, factor, own, now, page);
    const factorOf = (picture: Picture, scale: PictureScale) => pictureScales[scale](canvas, sizeOfZoom(picture, size).scale);
    // The same whichever page is open. How far it can be zoomed in is up to each page.
    const wholeFactor = isOfSeveralPages ? pictureScales[choices.scale](canvas, 1) : factorOf(open, choices.scale);
    const wholeName = nameOf(choices.scale, wholeFactor, isOfSeveralPages ? undefined : pageOf(works[0]!.number), isOfSeveralPages ? texts : works[0]!.texts);
    const madeFor = JSON.stringify(isVideo ? ["video", video, pageNow?.number] : [format, works.map(({ number }) => number), wholeFactor, wholeName]);
    // A smaller one than chosen is only used to share what was saved, or the other way round. The same press again can be meant as another try.
    if (finished?.madeFor === madeFor && (isVideo || finished.outcome.smallerSize === undefined || finished.forSharing !== forSharing)) return useFinished(finished.outcome, folder);
    forgetFinished();
    savedNames = works.flatMap(({ files }) => files.map(({ name }) => name));
    const incomplete = works.map(({ files }) => [...new Set(files.filter(isStandIn).map(({ name }) => name))]);
    if (incomplete.every((names) => names.length > 0)) {
      dialog.open = false;
      savedIds = new Set(photoIds);
      showWhichCollage();
      showResult({ kind: "only small copies", names: [...new Set(incomplete.flat())] });
      return;
    }

    const use = collage.watchUse(), usedFormat = isVideo ? "video" : format;
    const writing = new AbortController();
    const [drawnAhead, plannedNow] = [ahead, choices.pages === "all" ? JSON.stringify([format, choices.scale]) : ""];
    ahead = undefined; // Closing Export doesn't take them now.
    drawnAhead?.hold();
    let thisSaving: PictureSaving | undefined;
    const done: { readonly drawn: FinishedPicture; readonly size: PictureSize; readonly dpi: number; readonly hasFonts: boolean; readonly isUsualSize: boolean; readonly isSmallest: boolean; readonly scale: PictureScale; readonly isJoined: boolean }[] = [];
    begin(() => {
      writing.abort();
      thisSaving?.cancel();
      drawnAhead?.release();
      for (const { drawn } of done) drawn.release();
    });
    const leaving = watchLeaving();
    writing.signal.addEventListener("abort", leaving.end);
    const drawingPart = isPdf || (!forSharing && isOfSeveralPages) ? DRAWING_PART : 1;
    const showPartOfWriting = (part: number) => showPart(drawingPart + (1 - drawingPart) * part);

    /** One page, smaller than chosen if this device can't make more. Never settles when it is canceled. */
    async function draw(picture: Picture, number: number, ownTexts: typeof texts, scale: PictureScale, showPartOfPage: (part: number) => void): Promise<(typeof done)[number] | PictureProblem> {
      const stopsBefore = collage.graphicsStops;
      let videoKind: VideoProgress["kind"];
      let drawnScale = scale;
      const dpiAt = (scale: PictureScale) => pictureDpi(picture.collage, factorOf(picture, scale), sheetOf(size), paperScaleOf(scale, factorOf(picture, scale)));
      const saveAt = (scale: PictureScale) => {
        if (isVideo) return saveVideo(picture, video!, videoName(ownTexts, now, pageOf(number)), (progress) => {
          videoKind = progress.kind ?? videoKind;
          showVideoProgress(progress);
        });
        const [asked, dpi, name] = [{ format: isPdf ? "jpeg" : format as PictureFormat, scale: factorOf(picture, scale) }, dpiAt(scale), nameOf(scale, factorOf(picture, scale), pageOf(number), ownTexts)] as const;
        return drawnAhead?.take(JSON.stringify([number, asked, dpi, name]), showPartOfPage, tryAgain) ?? savePicture(picture, asked, dpi, name, showPartOfPage, tryAgain);
      };
      const tryAgain = () => noteTryingAgain(() => showPartOfPage(0));
      /** One that failed only because the page was about to go begins again when the person stays. If the page goes, the next visit tells of it. */
      const result = async () => {
        thisSaving = saveAt(drawnScale);
        let drawn = await thisSaving.result;
        while (drawn.kind !== "finished" && await leaving.hasStayed() && !writing.signal.aborted) {
          tryAgain();
          thisSaving = saveAt(drawnScale);
          drawn = await thisSaving.result;
        }
        return drawn;
      };
      let drawn = await result();
      const reasons: string[] = [];
      while (!isVideo && drawn.kind === "unknown" && drawn.hasStarted && !writing.signal.aborted && collage.graphicsStops === stopsBefore) {
        reasons.push(drawn.reason);
        const smaller = nextSmaller(drawnScale, canvas, sizeOfZoom(picture, size).scale);
        if (!smaller) break;
        drawnScale = smaller;
        tryAgain();
        drawn = await result();
      }
      if (drawn.kind === "unknown") return collage.graphicsStops > stopsBefore ? { kind: "graphics stopped" } : { ...drawn, ...(reasons.length > 0 && { reason: reasons.join("\n") }) };
      if (drawn.kind !== "finished") return drawn;
      const { width, height } = videoKind ?? pictureSize(picture.collage, factorOf(picture, drawnScale));
      return {
        drawn, scale: drawnScale, isJoined: picture.isJoined === true, size: { width, height }, dpi: dpiAt(drawnScale),
        hasFonts: hasTextFonts([...picture.texts, ...captionsAsText(picture), ...frameAsText(picture.frame), ...wordsOnStickers(picture.stickers)]),
        isUsualSize: isVideo ? width === videoKinds(canvas)[0].width : drawnScale === choices.scale,
        isSmallest: isVideo || factorOf(picture, drawnScale) <= pictureScales["quick-share"](canvas),
      };
    }

    const missing: Made["missing"][number][] = [];
    const numbers: number[] = [];
    const smallestJoined = () => (isVideo ? undefined : done.filter(({ isJoined }) => isJoined).sort((a, b) => a.size.width - b.size.width)[0]);
    // One after the other, so that several take no more memory than one.
    for (const [i, { number, texts, picture }] of works.entries()) {
      const showPartOfPage = (part: number) => showPart(((i + part) / works.length) * drawingPart);
      if (works.length > 1) {
        pageUnderway = `page ${number} of ${pageNow!.count}`;
        isTryingAgain = false;
        showPartOfPage(0);
        showWhichCollage();
      }
      const isDiskFull = missing.at(-1)?.problem.kind === "no room"; // The others wouldn't fit either.
      const page = isDiskFull ? { kind: "no room" } as const
        : incomplete[i]!.length > 0 ? { kind: "only small copies", names: incomplete[i]! } as const
        : await picture().then((picture) => writing.signal.aborted ? { kind: "unknown", reason: "canceled" } as const : draw(picture, number, texts, (picture.isJoined && smallestJoined()?.scale) || choices.scale, showPartOfPage), problemOf);
      if (writing.signal.aborted) {
        if ("drawn" in page) page.drawn.release();
        return;
      }
      if ("drawn" in page) {
        done.push(page);
        numbers.push(number);
      } else missing.push({ number, problem: page });
    }
    // Pages with a photo over their cut have to fit there, so all of them are as large as the smallest. One that fails now stays as it is: larger than the others is better than not at all.
    const staysLarge = new Set<number>();
    for (let i = 0; i < done.length;) {
      const { isJoined, size: { width }, drawn } = done[i]!;
      const { scale, size: least } = smallestJoined() ?? { scale: choices.scale, size: { width } };
      if (!isJoined || width <= least.width || staysLarge.has(numbers[i]!)) {
        i++;
        continue;
      }
      const { number, texts, picture } = works.find(({ number }) => number === numbers[i])!;
      pageUnderway = `page ${number} of ${pageNow!.count}`;
      noteTryingAgain(() => {});
      const page = await picture().then((picture) => writing.signal.aborted ? { kind: "unknown", reason: "canceled" } as const : draw(picture, number, texts, scale, () => {}), problemOf);
      if (writing.signal.aborted) {
        if ("drawn" in page) page.drawn.release();
        return;
      }
      if ("drawn" in page) {
        done[i] = page;
        drawn.release();
        if (page.size.width < least.width) i = 0;
      } else staysLarge.add(number);
    }
    drawnAhead?.release();
    leaving.end();
    if (done.length === 0) {
      const { problem } = byProblem(missing)[0]!;
      const isOutdated = await needsNewVersion(problem);
      if (writing.signal.aborted) return;
      stop();
      use.failed(usedFormat, problem.kind);
      if (isOutdated) return tellNewVersion(whatFailed());
      showResult(problem);
      return;
    }
    const pdf = !isPdf ? undefined : await joined(pdfFile(done.map(({ drawn, size: { width, height }, dpi }) => ({ jpeg: drawn.file, width, height, points: sheetOf(size) ? (width / dpi) * POINTS_PER_INCH : (canvas.width / Math.max(canvas.width, canvas.height)) * LONGER_SIDE_POINTS })), `${wholeName}.pdf`, wholeName), writing.signal, showPartOfWriting).catch(() => undefined);
    if (writing.signal.aborted) return pdf?.release();
    const files = pdf ? [pdf.file] : done.map(({ drawn }) => drawn.file);
    let zip: JoinedFile | undefined;
    const made: MadeFiles = {
      files, numbers,
      async asZip(signal, onProgress) {
        zip ??= await joined(await zipOf(files, `${wholeName}.zip`, signal, (part) => onProgress(part / 2)), signal, (part) => onProgress((1 + part) / 2));
        return zip.file;
      },
      release() {
        for (const { drawn } of done) drawn.release();
        pdf?.release();
        zip?.release();
      },
    };
    const smaller = done.filter(({ isUsualSize }) => !isUsualSize).sort((a, b) => a.size.width - b.size.width)[0]?.size;
    const smallerSize = smaller && `${smaller.width} × ${smaller.height}`;
    const hasFonts = done.every(({ hasFonts }) => hasFonts);
    const place = forSharing ? undefined
      : folder || files.length > 1 ? await saveFiles(files, folder, made.asZip, writing.signal, showPartOfWriting)
      : await saveToFolder(files[0]!, writing.signal);
    if (writing.signal.aborted) {
      made.release();
      if (folder) tellStopped(place, files.length);
      return;
    }
    const partly = place !== "canceled" && place?.kind === "partly saved" ? place : undefined;
    const problem = place === "canceled" || (place && place.kind !== "saved" && place.kind !== "partly saved") ? place : undefined;
    const saved = place !== "canceled" && place?.kind === "saved" ? place : undefined;
    uncounted.set(made, (way) => use.finished({ format: usedFormat, way, pages: done.length, video: isVideo ? video : undefined }));
    if (saved || partly) countOnce(made, "saved");
    else if (problem && problem !== "canceled") use.failed(usedFormat, problem.kind);
    const isShareable = !problem && canShare(files);
    const isRefused = forSharing && !isShareable; // Such as for its size. Before, it was asked about a tiny one.
    const about: Made = { isVideo, isPdf, count: done.length, page: works.length === 1 ? pageOf(works[0]!.number) : undefined, hasToFit: works.length === 1 && done[0]!.isJoined, tooLarge: [...staysLarge], isZip: saved !== undefined && isZipped(saved), missing };
    const outcome: PictureReady = { kind: "ready", picture: made, ...about, isSmallest: done.every(({ isSmallest }) => isSmallest), folder: saved?.folder, sharing: isRefused ? "failed" : "none", hasFonts, smallerSize };
    if (!hasChanged && hasFonts && missing.length === 0 && !isRefused && canBeWrittenAgain(partly?.problem ?? problem, files)) finished = { outcome, madeFor, planned: plannedNow, forSharing };
    stop();
    if (problem === "canceled") announce("Export canceled");
    else if (problem) showResult(problem);
    else {
      const shown = partly ? partlyIn(outcome, partly) : outcome;
      showResult(hasChanged && isShareable ? { ...shown, kind: "outdated" } : shown);
    }
    releaseUnused(made);
    const isAllAsAsked = missing.length === 0 && hasFonts && smallerSize === undefined; // Else the message has to be read first. The device's sheet would cover it.
    if (choices.way === "share" && isAllAsAsked && isShareable && !hasChanged && navigator.userActivation?.isActive) void share(files, true);
  }

  /** After Cancel, about the files that are in the folder already. */
  function tellStopped(place: PictureProblem | PartlySaved | { readonly kind: "saved"; readonly folder: string } | "canceled" | undefined, of: number): void {
    if (!place || place === "canceled" || current || shownOutcome) return;
    if (place.kind === "partly saved") showResult({ kind: "stopped in folder", folder: place.folder, count: place.count, of });
    else if (place.kind === "saved") showResult({ kind: "stopped in folder", folder: place.folder, count: of, of });
  }

  /** The press is still fresh, so the device lets it be shared right away. */
  async function useFinished(outcome: PictureReady, folder: ChosenFolder | undefined): Promise<void> {
    dialog.open = false;
    dismissResult();
    element("new-version").hidden = true; // Nothing has to be loaded for this.
    savedIds = new Set(photoIds);
    showWhichCollage();
    if (!choices.forSharing) {
      if ((await saveInstead(outcome, folder)) === "canceled") announce("Export canceled");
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
  function releaseUnused(picture: ShareableFiles | undefined): void {
    const canBeTaken = picture === shareableOf(shownOutcome) && !(shareButton.hidden && saveInsteadButton.hidden);
    if (picture && picture !== finished?.outcome.picture && !canBeTaken && !beingSaved.has(picture)) picture.release();
  }

  function begin(cancel: () => void): void {
    setCurrent({ cancel });
    isWaitingForMatch = false;
    hasChanged = isTryingAgain = wasLong = false;
    timeLeft = pageUnderway = undefined;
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
  function noteTryingAgain(startAgain: () => void): void {
    isTryingAgain = true;
    startAgain();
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

  /** What is being made is only for another app. */
  let isSending = false;
  async function saveAsFile(isToSend = false): Promise<void> {
    const picture = collage.picture();
    if (!picture) return sayWhatItWaitsFor();
    if (isChoosingPlace) return;
    isChoosingPlace = true;
    const name = collageFileName(collage.textsForName, new Date()) + COLLAGE_ENDING;
    const use = collage.watchUse();
    const writing = new AbortController();
    let hasBegun = false;
    let packed: Awaited<ReturnType<ExportedCollage["asFile"]>>;
    /** Once the person picked the place. */
    const make = async () => {
      isChoosingPlace = false;
      if (current) return undefined;
      hasBegun = true;
      choices = { ...choices, forSharing: false, isCollageFile: true, video: undefined };
      isSending = isToSend;
      begin(() => writing.abort());
      packed = await collage.asFile();
      return packed && new File([packed.file], name, { type: "application/octet-stream" });
    };
    const leaving = watchLeaving();
    const saved = await saveCollageFile(name, make, writing.signal, (part) => !writing.signal.aborted && showPart(part), isToSend);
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
    else if (!isSaved) {
      use.failed("collage file", saved.kind);
      showResult(saved);
    } else {
      if (!isToSend) packed!.noteSaved();
      const { copy } = saved;
      const isShareable = copy !== undefined && canShare([copy.file]);
      if (!isShareable) copy?.release();
      const files = isShareable ? { files: [copy.file], release: copy.release } : undefined;
      const count = (way: FinishedExport["way"]) => use.finished({ format: "collage file", way, pages: collage.pages().length });
      if (isToSend && files) uncounted.set(files, count);
      else count("saved");
      showResult({ kind: "collage file", where: saved.where, copy: files, sharing: "none", names: [...packed!.absent, ...packed!.incomplete], absentCount: packed!.absent.length, areStillComing: packed!.areStillComing, isToSend });
      if (isToSend && !shareButton.hidden && navigator.userActivation?.isActive !== false) shareButton.click(); // After a longer while, the browser wants one more press.
    }
  }

  /** Without a press of its own when the one on Save is fresh enough. */
  async function share(files: readonly File[], isByItself = false): Promise<void> {
    const before = unanswered;
    const asked = unanswered = { files, ignoredUntil: performance.now() + SHARE_OPENS_MS };
    const error: unknown = await navigator.share({ files: [...files] }).then(() => undefined, (error: unknown) => error ?? "unknown");
    const wasLast = unanswered === asked;
    // The browser refuses a second one while the first is open, and that can still answer.
    if (wasLast) unanswered = error instanceof DOMException && error.name === "InvalidStateError" ? before : undefined;
    if (shownOutcome?.kind !== "ready" && shownOutcome?.kind !== "collage file" || shareableOf(shownOutcome)?.files !== files) return;
    if (!error) {
      countOnce(shareableOf(shownOutcome), "shared");
      const hadFocus = result.contains(document.activeElement);
      dismissResult();
      if (hadFocus) focusNext();
      return announce("Shared");
    }
    if (!wasLast && unanswered) return; // Another one is open.
    const isTooLate = isByItself && error instanceof DOMException && error.name === "NotAllowedError"; // The button in the message is there for that.
    if (!isTooLate && !(error instanceof DOMException && error.name === "AbortError")) return showResult({ ...shownOutcome, sharing: "failed" });
    // The person changed their mind, and can again.
    if (shownOutcome.sharing === "none") dismissLater(shownOutcome);
    else showResult({ ...shownOutcome, sharing: "none" });
  }

  /** What happened to the message meanwhile doesn't matter: the person is told where the picture is. */
  async function saveInstead(outcome: PictureReady, given?: ChosenFolder): Promise<"canceled" | undefined> {
    const { picture } = outcome;
    if (beingSaved.has(picture)) return undefined;
    beingSaved.add(picture);
    const isSeveral = picture.files.length > 1;
    const folder = given ?? (isSeveral && (choices.way ?? ways[0]) === "folder" ? await askForFolder() : undefined);
    const writing = new AbortController();
    const wasInMessage = shareableOf(shownOutcome) === picture;
    const hasSign = isSeveral && folder !== "canceled" && !current;
    if (hasSign) {
      const [had, ids, hadFocus] = [hasChanged, savedIds, result.contains(document.activeElement)];
      choices = { ...choices, forSharing: false };
      begin(() => writing.abort());
      [hasChanged, savedIds] = [had, ids];
      showWhichCollage();
      if (hadFocus) cancelButton.focus(); // Its message is gone.
    }
    const place = folder === "canceled" ? folder : isSeveral ? await saveFiles(picture.files, folder, picture.asZip, writing.signal, (part) => hasSign && !writing.signal.aborted && showPart(part)) : await saveToFolder(picture.files[0]!, writing.signal);
    beingSaved.delete(picture);
    if (writing.signal.aborted) {
      if (folder) tellStopped(place, picture.files.length);
      releaseUnused(picture);
      return undefined;
    }
    if (hasSign) stop();
    const isInMessage = hasSign ? wasInMessage : shareableOf(shownOutcome) === picture;
    if (place !== "canceled") {
      if (isInMessage && unanswered) unanswered.ignoredUntil = 0; // The next press on Share is no second one.
      const saved: PictureReady = place.kind === "partly saved" ? partlyIn(outcome, place) : { ...outcome, folder: place.kind === "saved" ? place.folder : undefined, isZip: isZipped(place), sharing: "none" };
      const isThere = place.kind === "saved" || place.kind === "partly saved";
      if (isThere) countOnce(picture, "saved");
      if (current || (shownOutcome && !isInMessage && shownOutcome.kind !== "outdated")) announce(isThere ? newsOf(saved) : failureOf(place)); // Another message is there.
      else if (!isThere) showResult(place);
      else showResult(hasChanged ? { ...saved, kind: "outdated" } : saved);
      if (place.kind === "saved" && finished?.outcome.picture === picture) finished = { ...finished, outcome: saved };
    }
    releaseUnused(picture);
    return place === "canceled" ? place : undefined;
  }

  const verb = () => (isTryingAgain ? "Retrying" : choices.forSharing || (choices.isCollageFile && isSending) ? "Preparing" : "Saving");

  function showWhichCollage(): void {
    isOfEarlierCollage = !photoIds.some((id) => savedIds.has(id));
    const text = choices.video === undefined ? `${verb()} ${isOfEarlierCollage ? "the earlier" : "your"} collage`
      : `${isTryingAgain ? "Retrying" : "Making"} ${isOfEarlierCollage ? "the video of the earlier collage" : "your video"}`;
    setText(element("saving-text"), `${text}${pageUnderway === undefined ? "" : `, ${pageUnderway}`}${timeLeft === undefined ? "" : `, ${timeLeft} left`}.`);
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
    (isShown(button) ? button : document.querySelector<HTMLElement>("#empty .choices button")!).focus();
  }

  function showResult(outcome: Outcome): void {
    setShown(outcome);
    const text = outcome.kind === "ready" ? newsOf(outcome)
      : outcome.kind === "outdated" ? changeOf(outcome)
      : outcome.kind === "collage file" ? fileNewsOf(outcome)
      : outcome.kind === "cut off" ? `Your ${outcome.saved} was not saved, because Quilto was closed before it was ready. Export again${outcome.saved === "picture" ? ", and pick a smaller size if that happens once more" : outcome.saved === "video" ? ", and keep Quilto open until it is ready" : ""}.`
      : outcome.kind === "emptied chosen file" ? `${outcome.problem === "canceled" ? "Nothing was saved." : failureOf(outcome.problem)} If you chose an existing file, it is gone${outcome.problem !== "canceled" || isOfEarlierCollage ? "" : ", so save again"}.`
      : outcome.kind === "stopped in folder" ? `Export canceled. ${outcome.count} of ${outcome.of} pictures ${outcome.count === 1 ? "is" : "are"} in ${outcome.folder} already.`
      : failureOf(outcome);
    element("saving-result-text").textContent = text;
    const focused = document.activeElement;
    const sharing = "sharing" in outcome ? outcome.sharing : undefined;
    const files = shareableOf(outcome)?.files;
    shareButton.hidden = !sharing || sharing === "failed" || !files || !canShare(files);
    writeOnButton(shareButton, sharing === "unanswered" ? "Share again" : choices.way === "share" ? "Save them" : "Share");
    saveInsteadButton.hidden = !sharing || sharing === "none" || outcome.kind !== "ready" || outcome.folder !== undefined;
    element("remade-kind").textContent = choices.video !== undefined ? "the video" : choices.format === "pdf" ? "the PDF" : "count" in outcome && outcome.count > 1 ? "the pictures" : "the picture";
    remakeButton.ariaLabel = `Make ${element("remade-kind").textContent} again`;
    showRemake(outcome);
    const unreadable = !isOfEarlierCollage && "names" in outcome ? outcome.names : !isOfEarlierCollage && "missing" in outcome ? [...new Set(outcome.missing.flatMap(({ problem }) => ("names" in problem ? problem.names : [])))] : [];
    copyReasonButton.hidden = !reasonIn(outcome) || !navigator.clipboard;
    copyReasonButton.textContent = "Copy details";
    names.hidden = unreadable.length < 2;
    names.open = false;
    names.querySelector("ul")!.replaceChildren(...unreadable.map((name) => {
      const item = document.createElement("li");
      item.textContent = name;
      return item;
    }));
    result.toggleAttribute("data-asks", sharing === "unanswered" || outcome.kind === "cut off" || !names.hidden || !copyReasonButton.hidden || ("smallerSize" in outcome && outcome.smallerSize !== undefined) || ("missing" in outcome && outcome.missing.length > 0)); // More words and buttons than the others.
    result.hidden = false;
    if ((focused === shareButton || focused === saveInsteadButton) && !isShown(focused as HTMLElement)) [shareButton, saveInsteadButton, element("dismiss-saving-result")].find(isShown)!.focus();
    announce(text);
    dismissLater(outcome);
  }

  /** Its number now, unless it was removed. */
  const savedPage = () => collage.pages().find(({ id }) => id === savedPageId)?.number;

  function showRemake({ kind }: Outcome): void {
    remakeButton.hidden = !["outdated", "graphics stopped"].includes(kind) || isOfEarlierCollage || (choices.pages === "this" && savedPage() === undefined);
  }

  /** The website has other files now, and saving needs one that this page hadn't read yet. */
  const whatFailed = () => (isOfEarlierCollage ? "The earlier collage was not saved." : "Nothing was saved.");

  function failureOf(problem: Parameters<typeof explanationOf>[0]): string {
    if (isOfEarlierCollage) return `${whatFailed()} To try again, bring it back with Undo or Redo.`;
    return `${whatFailed()} ${explanationOf(problem, choices.isCollageFile ? collage.fileSize : undefined, collage.isKept, choices.video !== undefined)}`;
  }

  /** Such as "Page 3 is missing. The file lake.jpg can’t be read now." */
  function missingIn({ missing }: Made): string {
    if (missing.length === 0) return "";
    const text = (numbers: readonly number[]) => ` ${pagesText(numbers)} ${numbers.length === 1 ? "is" : "are"} missing.`;
    if (isOfEarlierCollage) return `.${text(missing.map(({ number }) => number))}`;
    return `.${byProblem(missing).map(({ numbers, problem }) => `${text(numbers)} ${explanationOf(problem, undefined, collage.isKept, false)}`).join("")}`;
  }

  function newsOf(outcome: PictureReady): string {
    const { isSmallest, folder, sharing, hasFonts, smallerSize, isVideo, isZip, page } = outcome;
    const isSeveral = isOfSeveral(outcome);
    const [they, them, are, were] = isSeveral ? ["they", "them", "are", "weren’t"] : ["it", "it", "is", "wasn’t"];
    if (sharing === "unanswered") return folder !== undefined ? `${isSeveral ? "They are" : "It is"} in ${folder}. If ${they} ${were} shared, share ${them} again.` : `If ${they} ${were} shared, share ${them} again or save ${them}.`;
    if (sharing === "failed") return folder !== undefined ? `Sharing didn’t work, but ${they} ${are} in ${folder}${missingIn(outcome) || "."}` : `Sharing didn’t work. Save ${them}${isSmallest ? " instead" : ", or try a smaller size"}.`;
    const missing = missingIn(outcome);
    if (choices.way === "share" && folder === undefined && hasFonts && !isOfEarlierCollage) return `Your ${outcome.count} pages are ready${smallerThanChosen(smallerSize, outcome)}${missing}`;
    if (!hasFonts && !isOfEarlierCollage) return `${folder !== undefined ? `Now in ${folder}` : "Ready to share"}, as you see it here: the font of a text couldn’t be loaded. Check your connection, then export again${missing || "."}${smallerSize === undefined ? "" : ` It is also smaller than ${isVideo ? "usual" : "you chose"}: ${smallerSize} pixels.`}`;
    const what = madeText(outcome);
    return `${isOfEarlierCollage ? `The ${what} of the earlier collage` : page ? `The ${what} of page ${page.number} of ${page.count}` : `Your ${what}`} ${are} ${folder !== undefined ? `now in ${folder}${isZip ? ", in one ZIP file" : ""}` : choices.way === "share" ? "ready to save" : "ready to share"}${smallerThanChosen(smallerSize, outcome)}${missing}`;
  }

  function fileNewsOf({ where, sharing, names, absentCount, areStillComing, isToSend }: CollageFileSaved): string {
    if (sharing === "unanswered") return `It is ${where}. If it wasn’t shared, share it again.`;
    if (sharing === "failed") return isToSend ? "Sharing didn’t work. Save the collage as a file in Export instead." : `Sharing didn’t work, but it is ${where}.`;
    const text = `${isOfEarlierCollage ? "The file of the earlier collage" : "Your collage file"} is ${where}`;
    if (names.length === 0) return isToSend ? `${text}.` : isOfEarlierCollage ? text : `${text}. ${LATER_CHANGES}`;
    const [absent, small] = [names.slice(0, absentCount), names.slice(absentCount)];
    const photos = (some: readonly string[]) => (some.length === 1 ? some[0]! : `${some.length} photos`);
    const reason = !areStillComing ? `the ${small.length === 1 ? "file" : "files"} can’t be read now` : small.length === 1 ? "the file hasn’t arrived yet" : "not all files have arrived yet";
    return [
      text,
      ...(absent.length > 0 ? [`${photos(absent)} ${absent.length === 1 ? "is" : "are"} not in this file, because ${absent.length === 1 ? "it hasn’t" : "they haven’t"} arrived yet`] : []),
      ...(small.length > 0 ? [`Of ${photos(small)} it has only a small copy, because ${reason}`] : []),
    ].join(". ") + ".";
  }

  function changeOf(outcome: PictureOutdated): string {
    const { folder, smallerSize } = outcome;
    const missing = missingIn(outcome);
    if (isOfEarlierCollage) return `The ${madeText(outcome)} of the earlier collage ${isOfSeveral(outcome) ? "are" : "is"} now in ${folder}${smallerThanChosen(smallerSize, outcome)}${missing}`;
    if (folder !== undefined && smallerSize !== undefined) return `Saved${smallerThanChosen(smallerSize, outcome)} Your collage has changed since${missing || "."}`;
    return folder !== undefined ? `Saved, but your collage has changed since${missing}` : "Your collage has changed";
  }

  /** A problem stays, and so does a picture that is nowhere else yet. */
  function dismissLater(outcome: Outcome): void {
    clearTimeout(resultTimer);
    waiting?.abort();
    const isDone = outcome.kind === "stopped in folder" ? true : outcome.kind === "collage file" ? isOfEarlierCollage || outcome.names.length === 0
      : "folder" in outcome && outcome.folder !== undefined && (isOfEarlierCollage || (outcome.smallerSize === undefined && outcome.missing.length === 0 && (outcome.kind === "outdated" || outcome.hasFonts)));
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
    const isSharing = unanswered !== undefined && unanswered.files === shareableOf(shownOutcome)?.files && !(unanswered.isDoubted && "sharing" in shownOutcome! && shownOutcome.sharing === "unanswered");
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
    saveAsFile: () => saveAsFile(),
    sendFile: () => saveAsFile(true),
    openVideo() {
      isVideoAsked = true;
      button.click();
      isVideoAsked = dialog.open;
    },
    openAllPages() {
      kind.value = "picture";
      pagesChoice.value = "all";
      button.click();
    },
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
      if (dialog.open) {
        stopAhead();
        planAhead();
      }
      if (shownOutcome) showRemake(shownOutcome);
      if (isWaitingForMatch) return;
      if (current && choices.forSharing) {
        current.cancel();
        stop();
        showResult({ kind: "outdated", folder: undefined, isVideo: choices.video !== undefined, isPdf: choices.format === "pdf", count: 1, page: undefined, hasToFit: false, tooLarge: [], isZip: false, missing: [] });
      } else if (shownOutcome?.kind === "ready" && !(shareButton.hidden && saveInsteadButton.hidden)) showResult({ ...shownOutcome, kind: "outdated" });
    },
    async tellCutOff(backIds) {
      const all = await takeCutOffSaves();
      if (all.some(({ kind, hasDied }) => (kind === "picture" || kind === "pages ahead") && hasDied)) saveWithLeastMemory();
      if (all.some(({ kind, hasDied }) => kind === "pages ahead" && hasDied)) {
        chosen.ahead = "died"; // Or it would happen each time that Export is opened.
        keepExportChoices(chosen);
      }
      const saves = all.flatMap(({ kind }) => (kind === "pages ahead" ? [] : [{ kind }]));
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

/** Points are the units in a PDF. */
const POINTS_PER_INCH = 72;
/** For a size in pixels: the longer side of an A4 page, so that it prints well as it is. */
const LONGER_SIDE_POINTS = 842;

const originalsOf = ({ photos, backgroundPhoto }: Picture): readonly File[] => [...photos, ...(backgroundPhoto ? [backgroundPhoto] : [])].map(({ file }) => file);

const isZipped = (place: object) => "isZip" in place && place.isZip === true;

/** Each kind of problem once, with all its pages and files. */
function byProblem(missing: Made["missing"]): { readonly numbers: readonly number[]; readonly problem: PageProblem }[] {
  const kinds = new Map<string, { readonly numbers: readonly number[]; readonly problem: PageProblem }>();
  for (const { number, problem } of missing) {
    const kind = "undecoded" in problem ? `${problem.kind} ${problem.undecoded}` : problem.kind;
    const before = kinds.get(kind);
    kinds.set(kind, {
      numbers: [...(before?.numbers ?? []), number],
      problem: before && "names" in before.problem && "names" in problem ? { ...before.problem, names: [...new Set([...before.problem.names, ...problem.names])] } : before?.problem ?? problem,
    });
  }
  return [...kinds.values()];
}

/** A save that put only the first files into the folder. */
const partlyIn = (outcome: PictureReady, { folder, count, problem }: PartlySaved): PictureReady => ({
  ...outcome, folder, count, isZip: false, sharing: "none",
  missing: [...outcome.missing, ...outcome.picture.numbers.slice(count).map((number) => ({ number, problem }))].sort((a, b) => a.number - b.number),
});

/** Nothing has to be drawn again after the folder of several was a wrong one. On a full disk their room is needed. */
const canBeWrittenAgain = (problem: PictureProblem | "canceled" | undefined, files: readonly File[]) => !problem || problem === "canceled" || (files.length > 1 && problem.kind !== "no room");

const isOfSeveral = ({ count, isPdf }: Made) => count > 1 && !isPdf;

/** Such as "video" or "4 pictures". */
const madeText = (made: Made) => (made.isVideo ? "video" : made.isPdf ? "PDF" : isOfSeveral(made) ? `${made.count} pictures` : "picture");

/** Such as "Page 2" or "Pages 2, 3 and 5". */
const pagesText = (numbers: readonly number[]) => (numbers.length === 1 ? `Page ${numbers[0]}` : `Pages ${numbers.slice(0, -1).join(", ")} and ${numbers.at(-1)}`);

function smallerThanChosen(size: string | undefined, { isVideo, count, hasToFit, tooLarge }: Made): string {
  if (size === undefined) return "";
  if (isVideo) return `. It has ${size} pixels, because a larger one takes too long on this device.`;
  if (count > 1) return `, but not all as large as you chose: the smallest has ${size} pixels. This device couldn’t make it larger.${tooLarge.length > 0 ? ` ${pagesText(tooLarge)} couldn’t be made as small, so ${tooLarge.length === 1 ? "its edges don’t" : "their edges don’t"} fit the other pages.` : ""}`;
  return `, but smaller than you chose: ${size} pixels. This device couldn’t make the larger one.${hasToFit ? " Save the page next to it in the same size, so that they fit together." : ""}`;
}

/** Only for a size in pixels: on paper, more of them would show nothing. And only for a page alone, because one that goes on with another has to fit it. */
const sizeOfZoom = (picture: Picture, size: ChosenSize) => (sheetOf(size) || picture.isJoined ? { scale: 1, pixelsAcross: 0 } : sizeToZoomIn(picture));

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

function explanationOf(problem: Exclude<Outcome, CutOff | StoppedInFolder | PictureReady | PictureOutdated | CollageFileSaved | EmptiedChosenFile>, fileSize: number | undefined, isKept: boolean, isVideo: boolean): string {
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
    case "only small copies":
      if (problem.names.every(isPaintedName)) return `Only a small copy of ${problem.names.length === 1 ? "1 anime photo" : `${problem.names.length} anime photos`} was kept. Add the ${problem.names.length === 1 ? "photo it was" : "photos they were"} made from, and ${problem.names.length === 1 ? "it goes back into its place" : "they go back into their places"}. Then choose the anime style again and export.`;
      return `Only a small copy of ${problem.names.length === 1 ? problem.names[0] : `${problem.names.length} photos`} was kept. Add the same ${problem.names.length === 1 ? "file" : "files"} again, then export.`;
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
