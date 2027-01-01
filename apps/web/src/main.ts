import "./own-start.ts";
import "./focus-of-clicks.ts";
// All controls at once would hold up the page for a while. Each of these modules gives it a turn.
import "./controls/segmented-controls.ts";
import "./controls/sliders.ts";
import "./controls/others.ts";
import "@ui-sdk/web/progress";
import { areaForPhotos, cornerRadiusOf, effectOf, figuresOf, fitView, FLOATS_PER_TINT, isSame, keepCanvasInView, largeSizesFor, noAdjustments, outlineOf, outsideFigures, panView, photoArea, photoIndexAt, photoInTile, placeTiles, stripUnder, textFonts, tileAt, tileCornerRadiusOf, wholeCanvas, wholePhotoPlacement, zoomViewAt } from "@quilto/engine";
import type { FaceBox, Background, CanvasSize, CaptionStrips, Collage, CollageSticker, Color, Layout, Outline, Photo, PhotoCrop, PhotomosaicLayout, Placements, Point, TilePlacements, TitleRoom, View } from "@quilto/engine";
import { createRenderer } from "@quilto/renderer";
import type { Renderer } from "@quilto/renderer";
import { createAlikePhotos } from "./alike-photos.ts";
import type { SortGroup } from "./sorting-out.ts";
import { smallPictureOf } from "./small-picture.ts";
import type { PeopleComparison } from "./people-comparison.ts";
import type { SortingNote } from "./sorting-note.ts";
import { createArrowDates } from "./arrow-dates.ts";
import { listenForBack } from "./back-button.ts";
import { blendsWithPage, colorOf } from "./background-choices.ts";
import { createBackgroundPanel } from "./background-panel.ts";
import type { BackgroundPanel } from "./background-panel.ts";
import { createBackgroundPictures } from "./background-pictures.ts";
import { isUnreadFolder, listenForFiles, mayBePhoto } from "./chosen-files.ts";
import type { DropTargets } from "./chosen-files.ts";
import { captionsGoUnder, collageFrom, frameIn, inLookOf, insideOf, isByDate, isOrderDue, paperUnder, photoIdsOfAllPages, photomosaicIn, photoReplaced, photosInPlaces, placesAllAnew, placesPhotosAnew, shapeIn, sheetOf, startingChoices, textsOf, titlesIn, shapeOrderInSteps, sizeForPhoto, withoutThings, withSpacesFor } from "./collage-choices.ts";
import { isClosing, switchPageOff } from "./closing.ts";
import { createCollageKeeping } from "./collage-keeping.ts";
import type { OpenedWithPictures, StartedWith } from "./collage-keeping.ts";
import { collagePicture, layOverPhotos } from "./collage-picture.ts";
import { createCollageList } from "./collage-list.ts";
import { USUAL_PICTURE_BYTES } from "./collage-file.ts";
import { createCollageFileChoosing, isCollageFile } from "./collage-file-choosing.ts";
import type { CollageOpening } from "./collage-opening.ts";
import type { CollageChoices, Page } from "./collage-choices.ts";
import { canRedo, canUndo, createEditing, differsOnlyInAdjustments, differsOnlyInBackground, differsOnlyInCrops, differsOnlyOverPhotos, looksTheSame, photosSwappedByHand, reachablePhotoIds, SHOW_EVERYBODY } from "./editing.ts";
import { photosCuttingFaces } from "./cut-faces.ts";
import { countExport, countFailedExport, countPhotos, countVisit } from "./counting.ts";
import type { CoveringNote } from "./covering-note.ts";
import type { TurnNote } from "./turn-note.ts";
import type { EdgeNote } from "./edge-note.ts";
import type { EverybodyNote } from "./everybody-note.ts";
import { arePlacedAlike, createShowEverybody } from "./everybody.ts";
import type { PictureScale } from "./exporting.ts";
import { isFirstCollage, wasForYouOpen } from "./first-collage.ts";
import { createFramePace } from "./frame-pace.ts";
import { createFreeformSettings } from "./freeform-settings.ts";
import { createFreeform } from "./freeform.ts";
import { createKeepingNotes, isAllKept, lossIn } from "./keeping-notes.ts";
import { noteContent, readFromKept } from "./kept-originals.ts";
import { drawingOf } from "./word-drawings.ts";
import { animeStylesIn, hasAnimeModels } from "./anime-styles.ts";
import type { AnimeStyleId } from "./anime-styles.ts";
import { createLaterDesign } from "./later-design.ts";
import { createLayoutPlaces } from "./layout-places.ts";
import { createShapeLaying } from "./shape-laying.ts";
import { createLeaving } from "./leaving.ts";
import { isStandIn } from "./missing-originals.ts";
import type { AllPhotos } from "./all-photos.ts";
import type { Exporting } from "./exporting.ts";
import { createLaterCode } from "./later-code.ts";
import { areToolsReady, askForTools, laterTool, tools, toolsReady, tryToolsNow } from "./later-tools.ts";
import { later, loadSections, sections, sectionsReady, trySectionsNow } from "./later-sections.ts";
import type { LaterState } from "./later-file.ts";
import { keepForLater, makeRoomForPhotos } from "./without-connection.ts";
import { hasNewVersion, listenForNewVersion, tellNewVersion } from "./new-version.ts";
import { makeRoomForKeyboard } from "./phone-keyboard.ts";
import { hasLittleMemory } from "./saving-memory.ts";
import { laterStickers, loadPartsAhead, noteConnection, patternDrawings } from "./parts.ts";
import { createPhotoColorsPanel } from "./photo-colors-panel.ts";
import { createPhotoCropping } from "./photo-cropping.ts";
import { createPhotomosaicPanel, PHOTOMOSAIC_FAILED, PHOTOMOSAIC_NOT_LOADED } from "./photomosaic-panel.ts";
import type { PhotomosaicPanel } from "./photomosaic-panel.ts";
import { createPhotomosaics, cutByShape, formedPhotoId, photoToForm, showsFaceWhole } from "./photomosaics.ts";
import { createPhotoDecoder } from "./photo-decoder.ts";
import type { CarouselPanel } from "./carousel-panel.ts";
import type { PageSpreading } from "./page-spreading.ts";
import type { PageStrip } from "./page-strip.ts";
import { choicesOfPage, openPageIndex, pageCount, pagesOf, pageWithPhoto, placesOfPage } from "./pages.ts";
import { createPhotoDates } from "./photo-dates.ts";
import { createPhotoLibrary } from "./photo-library.ts";
import { createMatchedPhotos } from "./photo-matching.ts";
import type { FinishedImport } from "./photo-library.ts";
import { photoCountText } from "./photo-list.ts";
import { createPhotoPicking } from "./photo-picking.ts";
import type { ScreenBox } from "./photo-picking.ts";
import { createOtherCanvas } from "./other-canvas.ts";
import type { PhotosAddedTwice } from "./photos-added-twice.ts";
import { lastGraphicsFailure, noteGraphicsFailure } from "./graphics-failures.ts";
import type { AnimeRequest } from "./anime-photos.ts";
import { createGraphicsPreparation } from "./graphics-preparation.ts";
import { listenForPress } from "./pointer-press.ts";
import { removeOwnPictures } from "./picture-file.ts";
import type { KnownPhotos } from "./over-cut.ts";
import { adjustmentsOnPage, captionOnPage, edgesOf, isJoined, photoIdsOnPage, withComing, withoutComing } from "./page-edges.ts";
import { stickerFrame } from "./sticker-drawing.ts";
import { textFrame } from "./text-drawing.ts";
import { stickersOnPage, textsOnPage, thingsFromBeside } from "./things-across.ts";
import type { PhotoAtEdge } from "./page-edges.ts";
import { paperScaleOf, pictureDpi, pictureScales } from "./picture.ts";
import type { PictureSize } from "./picture.ts";
import { createPresetStrip } from "./preset-strip.ts";
import { createQuietTime } from "./quiet-time.ts";
import { setText } from "./set-text.ts";
import { noteShape, withOwnLetters } from "./shape-panel.ts";
import { isLookFile } from "./saved-looks.ts";
import { createSettings, layoutNames, layoutWithLarge, noteLarge, showFromTop } from "./settings.ts";
import type { DrawnLayout } from "./settings.ts";
import { createSharperPhotos } from "./sharper-photos.ts";
import { phone } from "./size-settings.ts";
import { softPhotos } from "./soft-photos.ts";
import { createSmallCopiesNote, keepFacesWithCopy, keepSmallCopy, readSmallCopy } from "./small-copies.ts";
import { listenForPatterns, loadPattern } from "./later-patterns.ts";
import { listenForStickers, loadStickers } from "./later-stickers.ts";
import { findSamplesWith } from "./pattern-choices.ts";
import { wordsOnStickers } from "./sticker-drawing.ts";
import { createStickerPanel } from "./sticker-panel.ts";
import { drawSheet } from "./surface-sheets.ts";
import { createTextPanel, isTyping, loadFonts } from "./text-panel.ts";
import { createCaptionField } from "./caption-field.ts";
import { createCaptionPhoto } from "./caption-photo.ts";
import { createCaptionLookPanel } from "./caption-look-panel.ts";
import { createCaptionLayer } from "./caption-layer.ts";
import type { DraggedPhoto, ShownCaptions } from "./caption-layer.ts";
import { createCollageFrameLayer } from "./collage-frame-layer.ts";
import { createMarksBesideFaces, frameAsText, frameInWords, kindOf, listenForFrames } from "./collage-frame.ts";
import type { DrawnFrame } from "./collage-frame.ts";
import { listenForShades, shadeSheet } from "./later-shades.ts";
import { createLightAndShadowLayer } from "./light-and-shadow-layer.ts";
import { drawnLight } from "./light-and-shadow.ts";
import type { LightAndShadow } from "./light-and-shadow.ts";
import { tonesOf } from "./shade-place.ts";
import type { FaceInLight } from "./shade-place.ts";
import { captionFont, captionsAsText, captionsIn, captionStrips } from "./captions.ts";
import { sizeGroupsOf, stripsInDrag } from "./caption-strips.ts";
import { onOpenOrClose } from "./section-opening.ts";
import { isShown } from "./shown.ts";
import { listenForFontFiles, loadedFileCount, loadTextFonts } from "./text-fonts.ts";
import { createTextPicking } from "./text-picking.ts";
import { askForLying, canBelongToPhoto, listenForLying, lying, needsLying, tryLyingNow } from "./lying-code.ts";
import type { ThingsOnPhotos } from "./things-on-photos.ts";
import { textsApart } from "./texts-apart.ts";
import { clearlyLargest } from "./text-place.ts";
import { facesForCaption, facesIn, photoPlacementIn, tileAreaOf, wholePlacementIn } from "./faces-on-collage.ts";
import type { PlacedPhotos } from "./faces-on-collage.ts";
import { cropIn } from "./faces-on-collage.ts";
import type { PagePictures } from "./page-pictures.ts";
import type { Area } from "./text-place.ts";
import { coveredByApps } from "./title-strip.ts";
import { middleOf } from "./tile-frame.ts";
import { noteUnkeptBackground, takeLostBackground } from "./unkept-background.ts";
import { partBesidePhotos } from "./unreadable-texts.ts";
import { isMac, listenForViewInput } from "./view-input.ts";

const CLOSEST_SCALE = 8;
/** Pixels below the collage on a phone, enough for a message of one line or the buttons of a photo. */
const PHONE_MESSAGES_ROOM = 72;
/** Most devices bring their graphics back sooner, and then there is nothing to say. */
const GRAPHICS_COME_BACK_WITHIN_MS = 3000;
/** Opening the page again helps when they don’t. Chrome forgives one failure in five minutes, and after some more it gives no page any graphics until it is started anew. */
const OPEN_AGAIN_ONCE_IN_MS = 600_000;
const TRY_GRAPHICS_EVERY_MS = 15_000;
const BROUGHT_BACK_SHOWN_EVERY_MS = 1000;
/** After the page started. Opening the last collage in less time is not worth saying. */
const SAY_OPENING_AFTER_MS = 500;
const OPENING = "Opening your collage…";
/** The same for its photos, once the collage is there. */
const SAY_COMING_BACK_AFTER_MS = 1000;
const SAY_CLOSING_AFTER_MS = 1000;
/** So long after the page can be used. */
const PREPARE_AFTER_MS = 100;
/** After photos have arrived. */
const LOAD_PARTS_AFTER_MS = 1000;
/** The first visit must not be slower for it, so its photos come before. */
const KEEP_FILES_AFTER_MS = 5000;
/** So long after the collage was drawn, it is on the screen, and probably not drawn again soon. */
const STILL_FOR_MS = 300;
/** CSS pixels that a press may miss a photo by. */
const NEAR_PHOTO = 6;
/** Part of the canvas area's width and height that the collage always covers, so it can't get lost. */
const SMALLEST_VISIBLE_PART = 1 / 4;
/** Part of the free canvas area that a photo should fill while it is cropped. Smaller ones than half of that are shown larger. */
const CROPPED_PART = 0.6;

declare global {
  interface Window {
    /** For a program that shows the page and can wait before it closes, as the desktop app can. */
    prepareToClose(): Promise<void>;
  }
}

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
if (!element("too-old").hidden) throw new Error("This browser is too old");
const stage = element("stage");
const canvas = element<HTMLCanvasElement>("collage");
const progress = document.querySelector<HTMLElementTagNameMap["ui-progress"]>("#import-progress")!;
const skipped = element("skipped");
/** Several at once, or one in the list of all photos. */
const removed = element("removed");
/** What was picked when the message about skipped files came. */
let skippedDuring: string | undefined;
/** What was chosen besides photos. */
interface OtherFiles {
  readonly noPhotos: readonly string[];
  readonly unreadFolders: readonly string[];
  /** Whole sentences that are said first. */
  readonly reason: string;
}
const noOtherFiles: OtherFiles = { noPhotos: [], unreadFolders: [], reason: "" };
const hasOtherFiles = ({ noPhotos, unreadFolders, reason }: OtherFiles) => noPhotos.length + unreadFolders.length > 0 || reason !== "";
/** What the message says. */
let skippedNames: readonly string[] = [];
let skippedOthers: OtherFiles = noOtherFiles;
let skippedIsAboutSilent = false;
/** Ids of photos whose files don't answer, as they were told last. */
let silentNoted = "";
/** Silent ones when the message about them was dismissed. */
let dismissedSilent: ReadonlySet<string> = new Set();
/** Until the photos are open, all other files that were chosen since the first of them. */
let othersChosen: OtherFiles = noOtherFiles;
const withoutRoom = element("without-room");
/** From when the graphics came back until the thumbnails are. */
let isBringingBack = false;
let isTakingBroughtBack = false;
let drawnAt = 0;
/** Photos that the message was about last. */
let shownWithoutRoom = 0;
const undoButton = element<HTMLButtonElement>("undo");
const redoButton = element<HTMLButtonElement>("redo");
const pageColor = colorOf(getComputedStyle(document.documentElement).getPropertyValue("--stage").trim());
const numbers = new Intl.NumberFormat("en");

let view: View = { scale: 1, offsetX: 0, offsetY: 0 };
let drawnView = view;
let viewIsFitted = true;
/** Since the last frame, by the person. */
let viewMoved = false;
let captionsShown: (ShownCaptions & { readonly ids: readonly string[]; readonly madeFrom: readonly unknown[] }) | undefined;
let stripsMade: { readonly strips: CaptionStrips; readonly ids: readonly string[]; readonly staysInPlace: boolean; readonly madeFrom: readonly unknown[] } | undefined;
/** Those that the photos are drawn with. */
let sentStrips: CaptionStrips | undefined;
/** Captions stay off faces. */
let timesFacesCame = 0;
let layoutChanged = true;
/** Which part of the photos shows changed, but not where they are. */
let cropsChanged = false;
/** While the view is somewhere else so that what is typed is in sight. */
let viewBeforeTyping: View | undefined;
/** How far up the view is, only while a menu covers the picked photo. */
let raisedBy = 0;
/** During the typing. Then it is where the person wants it. */
let personMovedView = false;
/** Where the person was looking before a small photo was shown larger for cropping. */
let viewBeforeCropping: { view: View; isFitted: boolean } | undefined;
let stageResized = true;
/** Instead of the start page, and no frame has been drawn since. */
let editorOpened = false;
let savingRowHeight = 0;
/** How far the lowest message reaches up from the bottom. */
let otherMessagesTop = 0;
let roundNoteHeight = 0;
let savingRoomChanged = false;
let isPressed = false;
/** Its buttons have one more, which goes back there. */
let cameFromAllPhotos: string | undefined;
/** What the photos were last told to leave free. */
let titleRoom: TitleRoom | undefined;
/** Since the last frame, all photos got other places, so that they can show other parts too. */
let allPlacesAreNew = false;
/** The photomosaic is still being made. Until then the collage from before stays, or a mosaic that is like the last one. */
let isMosaicDue = false;
let sayMosaicDue: ReturnType<typeof setTimeout> | undefined;
/** Before that is said aloud, in milliseconds. Most are made sooner. */
const SAY_MOSAIC_DUE_AFTER = 1000;
/** What Undo or Redo said, or that photos were added, until something else is said or changed. */
let stepSaid: string | undefined;
/** The mosaic on the layout's button. */
let previewedMosaic: unknown;
/** Faces that were found can be used, as soon as nobody is disturbed by that. */
let facesAreDue = false;
/** The background colors that the edge line was last shown or hidden for. */
let edgeFoundFor = "";
/** Files that were chosen, but are not in the collage yet. Reading a large folder takes a while. */
let choicesBeingRead = 0;
let isLeaving = false;
/** Leaving now would lose something, so the browser asks. */
let wouldLose = false;
/** Photos that are on their way, and the ones they will replace. Those stay until then, so a file that can't be read costs nothing. */
const replacements = new Map<string, string>();
/** Those that did. They count as replaced, not as added. */
const replaced = new Set<string>();
/** Photos of an earlier visit are getting their thumbnails. */
let isComingBack = false;
/** Its photos take long enough to say so. */
let isComingBackSlowly = false;
let hasAnnouncedComingBack = false;

/**
 * What is drawn: `ids[i]` at `placements` index i, turned by `angles[i]` in Freeform. `indexes` has the place of each photo, and
 * in a photomosaic that of one of its copies: the one that was picked, or else the last.
 */
let drawn: DrawnLayout & { indexes: Map<string, number>; tints?: Float32Array | undefined; placements: Placements; angles: Float32Array; outline: Outline } = {
  ids: [], photoCount: 0, indexes: new Map(), placements: new Float32Array(), angles: new Float32Array(), outline: "rectangle", rowsOrColumns: 1, startsInCorner: true, *largeSizes() { return [0]; },
};

/** What the renderer was given last. */
let drawnCanvas: CanvasSize | undefined;

/** Whether the next frame draws the collage, and not only a preview. */
let isCollageDue = false;
const { soon: requestPreviewFrame, whenFree: startWhenFree } = createFramePace(drawFrame);
const requestFrame = (): void => {
  isCollageDue = true;
  requestPreviewFrame();
};
const requestQuietFrame = (): void => {
  isCollageDue = true;
  startWhenFree();
};
// This can ask first. After someone stayed, Firefox ignores every later `location.reload()`, but not this.
for (const button of document.querySelectorAll(".no-drawing button")) button.addEventListener("click", openAgain);
/** Once the graphics failed, they get only the work that is needed, and nothing ahead of time. */
let isCareful = lastGraphicsFailure() !== undefined;
const renderer = startRenderer();
watchGraphics();
const noteSmallCopy = createSmallCopiesNote(announce);
/** Others refuse to read a file that was changed after it was chosen. Firefox gives what is in it now, without a word. */
const READS_CHANGED_FILES = navigator.userAgent.includes("Firefox/");
const decoder = createPhotoDecoder(({ photoId, facePicture, wasKept, faces, small, ...size }) => {
  if (!library.has(photoId)) return;
  const file = library.fileOf(photoId);
  if (READS_CHANGED_FILES) noteContent(file);
  keeping.addPicture(photoId, { ...size, ...(small && { small }) }, file);
  if (small && !wasKept) keepSmallCopy(file, { ...size, small }, noteSmallCopy);
  const known = faces && library.knowFaces(photoId, faces);
  if (known) keeping.addFaces(photoId, faces);
  else library.findFacesIn(photoId, facePicture ?? file);
  if (known !== "now" || faces?.length === 0) return;
  timesFacesCame++;
  cropsChanged = true; // Its thumbnail comes right after this.
}, window.smallCopies && readSmallCopy, hasLittleMemory());
/** The first photos of a new collage are on their way. */
let isBeginning = false;
/** A new collage began with this photo alone, and nobody has chosen a size. */
let choosesSize: string | undefined;
/** It is only once, as soon as the photo's shape is known, and as if the collage had been so from the start. Until the import is finished, a square can be a guess. */
function chooseSizeForPhoto(isFinished: boolean): void {
  if (choosesSize === undefined) return;
  const [photo] = library.photosOf([choosesSize]);
  const isStill = allPhotoIds().join() === choosesSize && editing.choices.size === startingChoices.size;
  const size = photo && sizeForPhoto(photo);
  if (!isFinished && isStill && size === "Square") return;
  choosesSize = undefined;
  if (!photo || !size || !isStill || size === startingChoices.size) return;
  editing.correctTexts((text) => text, (choices) => (choices.photoIds.includes(photo.id) && choices.size === startingChoices.size ? { ...choices, size } : choices));
}
const library = createPhotoLibrary(renderer, decoder, requestFrameForArrivals, () => {
  chooseSizeForPhoto(false);
  layoutChanged = true;
  requestFrame();
}, (photoId, faces) => {
  keeping.addFaces(photoId, faces);
  keepFacesWithCopy(library.fileOf(photoId), faces);
  presetStrip.goOnSuggesting();
  noteFacesToSort();
}, () => {
  useFacesSoon();
  noteFacesToSort(); // The last ones can have failed.
}, () => isPressed || !searchPause.isQuiet, (ids) => keeping.askForThumbnails(ids), () => {
  loadPhotos();
  layoutChanged = true;
  keepFocus(showScreen);
  requestFrame();
});
const quietTime = createQuietTime(1000, useFacesSoon);
/** Looking for faces goes on sooner than they are used, because nobody sees it. */
const searchPause = createQuietTime(500, () => {
  library.goOnFindingFaces();
  alikePhotos.goOn();
  presetStrip.goOnSuggesting();
  presetStrip.goOnDrawing();
  loadPartsSoon();
});
/** Saving and the photomosaic should work without a connection, but the photos come first. */
function loadPartsSoon(): void {
  if (allPhotoIds().length === 0 || library.isImporting || library.isBringingBack) return;
  loadSharing();
  void loadPartsAhead().then(() => {
    const { texts } = editing.choices;
    if (hasAskedForFonts || texts.length === 0) return;
    hasAskedForFonts = true;
    loadFonts(textFonts, false, texts.map(({ words }) => words).join("")); // Who has a text may try another font later, without a connection.
  });
}
let hasAskedForFonts = false;
addEventListener("online", () => {
  noteConnection();
  hasAskedForFonts = false;
  loadPartsSoon();
});
/** For Shuffle. It takes long, so it stops when the person does something. */
const alikePhotos = createAlikePhotos(library, allPhotoIds, () => isPressed || !searchPause.isQuiet, () => {
  sortingNote.ask();
  allPhotos.noteCompared();
  requestFrame();
});
const sharperPhotos = createSharperPhotos(renderer, library, decoder, requestQuietFrame, () => isCollageDue);
const backgroundPictures = createBackgroundPictures(renderer, library, () => {
  presetStrip.noteBackgroundPicture();
  if (editing.choices.patternOnTop?.colors === "auto" && !allPhotos.isOpen) sendBackground();
  requestFrame();
}, (background) => backgroundPanel.sayUnreadable(background), (id, { file, ...picture }) => {
  if (READS_CHANGED_FILES) noteContent(file);
  keeping.addPicture(id, picture, file);
});
/**
 * Photos that arrive are drawn all the time, and would wait for whatever is built meanwhile. So it is built before, while
 * the page is empty, or once nothing happens any more.
 */
const preparation = createGraphicsPreparation([
  () => {
    void backgroundPictures.prepare("worker"); // It loads meanwhile, without the graphics.
    return renderer.prepareStyles();
  },
  () => renderer.prepareShapes(),
  () => renderer.prepareBackgrounds(),
  () => renderer.prepareGlow(),
  () => renderer.prepareSharperCopies(),
  () => backgroundPictures.prepare("backgrounds"),
  () => backgroundPictures.prepare("blur"),
  () => renderer.prepareBlur(), // For the collage itself. The first preset with a blurred background would take a second.
], () => !isCareful && !library.isImporting && !library.isBringingBack && !canvas.getContext("webgl2")!.isContextLost(),
() => drawn.ids.length === 0 || (sharperPhotos.isDone && !presetStrip.isDrawing && performance.now() - drawnAt > STILL_FOR_MS),
() => isPressed || !searchPause.isQuiet || choicesBeingRead > 0 || document.body.dataset.draggingFiles !== undefined); // Photos may come any moment.
/** Once photos have changed colors. */
const shapesPreparation = createGraphicsPreparation([() => renderer.prepareShapes()], () => !isCareful && !library.isImporting && !canvas.getContext("webgl2")!.isContextLost(),
() => sharperPhotos.isDone && !presetStrip.isDrawing && performance.now() - drawnAt > STILL_FOR_MS, () => isPressed || !searchPause.isQuiet);
/** For the photomosaic that is being made. It can hold up the page for seconds, so whoever chose it sees first that something happens. Once the mosaic is drawn, that has built it. */
const tintsPreparation = createGraphicsPreparation([() => renderer.prepareTints()], () => isMosaicDue, () => true, () => isPressed || !searchPause.isQuiet);
let isTurningPage = false;
/** Since the choices were given to be kept: every change was only another open page. */
let hasOnlyTurned = true;
const editing = createEditing(startingChoices, (before) => {
  stepSaid = undefined;
  noteLarge(editing.choices);
  noteShape(editing.choices);
  if (!looksTheSame(editing.choices, before)) {
    if (!isTurningPage) { // Each page is as it was.
      exporting.noteChange();
      keepingNotes.noteChange();
    }
  }
  showChange(before);
  hasOnlyTurned &&= isTurningPage;
  noteChange();
  arrowDates.sort();
  if (isWaitingForFaces(editing.choices)) facesAreDue = true; // Also after Undo.
}, (after, before) => {
  const written = freeform.withPlacesOnPaper(withOwnLetters(fitting.fittedToSpace(after, before)), before);
  // Whoever was laid without their faces is still placed once those are found, whatever else changes meanwhile.
  const isStillWaiting = isWaitingForFaces(before) && shapeIn(written) !== undefined && isWaitingForFaces({ ...written, layout: before.layout });
  const isPlaced = isStillWaiting && areFacesKnown(written.photoIds);
  const laid = shapeLaying.begin(written, laidAnew(written, before, isPlaced), isDragging(), before);
  const cropsThen = laidWithoutFaces.get(before.layout);
  const endsWaiting = !shapeLaying.isUnderway && cropsThen !== undefined && !isLeftToQuilto(laid, cropsThen);
  // Undo brings back the layout from before, for other photos or not arranged by the person.
  const next = laid.layout === before.layout && (endsWaiting || (isStillWaiting && laid.photoIds !== before.photoIds)) ? { ...laid, layout: { ...laid.layout } } : laid;
  if (isPlaced && next.layout === before.layout) laidWithoutFaces.delete(next.layout);
  if (shapeIn(next) && !areFacesKnown(next.photoIds) && (isStillWaiting || placesPhotosAnew(written, before))) laidWithoutFaces.set(next.layout, isStillWaiting ? laidWithoutFaces.get(before.layout)! : next.crops);
  // Writing the same letters again gives another layout, in which nobody has moved.
  if (isStillWaiting || next !== written || (shapeLaying.isUnderway && next.layout !== before.layout) || (isAsLaidInShape(before) && next.photoIds === before.photoIds && isSame(shapeIn(next)?.order, shapeIn(before)?.order))) {
    laidInShape = next;
    layAgain = areFacesKnown(next.photoIds) ? undefined : { steps: () => laidAnew(written, before, isStillWaiting), placesEverybody: isStillWaiting || placesPhotosAnew(written, before) };
  }
  return next;
}, (choices) => placesToKeep(choices), (changed) => shapeLaying.settle(editing.history, changed?.layout, isTyping));
function* laidAnew(after: CollageChoices, before: CollageChoices, placesEverybody = false): Generator<void, CollageChoices> {
  return yield* arrowDates.sorted(yield* shapeOrderInSteps(after, before, photosWithFaces, placesEverybody));
}
const shapeLaying = createShapeLaying(correctLaid);
function correctLaid(from: Layout, to: Layout): void {
  const isLast = laidInShape?.layout === from;
  if (isLast) laidInShape = { ...laidInShape!, layout: to };
  if (placedEarly?.layout === from) placedEarly = { ...placedEarly, layout: to };
  editing.finishLayout(from, to);
  const crops = laidWithoutFaces.get(from);
  if (crops && isLeftToQuilto(editing.choices, crops)) laidWithoutFaces.set(to, crops);
  if (crops || (isLast && layAgain)) useFacesSoon(); // They can have been found meanwhile.
  requestFrame();
}
/** Lays the photos of now by these steps, which is no step of its own for Undo. */
function layNow(steps: Iterator<void, CollageChoices>): void {
  if (shapeLaying.isUnderway) return; // This comes with it, or right after.
  const { layout } = editing.choices, laid = shapeLaying.begin(editing.choices, steps);
  if (laid.layout !== layout) correctLaid(layout, laid.layout);
}
// What a control does goes by the choices of now, so it needs the finished ones.
for (const type of ["pointerdown", "keydown", "click", "input", "drop", "paste"]) addEventListener(type, ({ target }) => (target as Partial<Element> | null)?.id === "shape-words" || shapeLaying.finish(), { capture: true });
/** The page can be gone after this, so what waits for its places is kept now. */
const keepNow = () => {
  shapeLaying.finish();
  if (isKeptLater) noteChange(true);
};
addEventListener("visibilitychange", keepNow, { capture: true });
addEventListener("pagehide", keepNow, { capture: true });
/** Whether the photos are still being laid in a shape. Until then, what was drawn before stays on screen as it was. */
function isShapeDue(): boolean {
  const { choices } = editing;
  if (shapeLaying.isUnderway) return true;
  // A slider would go on before anything of it could be seen.
  if (!layoutChanged || !shapeIn(choices) || isDragging() || layoutPlaces.prepare(photosNow(), shownChoices())) return false;
  requestFrame();
  return true;
}
/** Of all pages, those of the open one first. The same list as in the choices with one page. */
let allIds: { readonly choices: CollageChoices; readonly ids: readonly string[] } | undefined;
function allPhotoIds(): readonly string[] {
  const { choices } = editing;
  if (allIds?.choices !== choices) allIds = { choices, ids: choices.pages ? [...new Set([...choices.photoIds, ...photoIdsOfAllPages(choices)])] : choices.photoIds };
  return allIds.ids;
}
/** The last choices whose photos were laid in a shape by themselves. */
let laidInShape: CollageChoices | undefined;
/** Lays them as if their faces had been known then. Unset when they were. */
let layAgain: { readonly steps: () => Iterator<void, CollageChoices>; readonly placesEverybody: boolean } | undefined;
/** Layouts whose photos were laid without their faces, with the crops that there were then. Until the person arranges photos, they are due to be laid once more. */
const laidWithoutFaces = new WeakMap<Layout, CollageChoices["crops"]>();
/** Faces are still to be looked for in one of them, or their people to be compared. */
const areFacesToCome = (photoIds: readonly string[]) => photoIds.some((id) => library.foundFacesOf(id) === "to come") || people.isUnderway(photoIds);
const foundFacesOf = (id: string) => {
  const faces = library.foundFacesOf(id);
  return faces === "to come" ? undefined : faces;
};
const people = laterTool<PeopleComparison>(({ createPeopleComparison }) => createPeopleComparison((id) => foundFacesOf(id) ?? [] /* It can be gone by now. */, async (id) => {
  const [photo] = library.has(id) ? library.photosOf([id]) : []; // It can be on another page.
  return photo && library.hasThumbnail(id) ? smallPictureOf(renderer, photo, pageColor) : undefined;
}, noteFacesToSort), { showSame: () => "to come", isUnderway: () => false });
/** What sorting out waited for is known now. */
function noteFacesToSort(): void {
  sortingNote.noteFaces();
  allPhotos.noteFaces();
}
/** Faces have been looked for in all of these photos, and count. In some it isn't possible. */
const areFacesKnown = (photoIds: readonly string[]) => !library.isImporting && photoIds.every((id) => library.facesOf(id) !== undefined || library.foundFacesOf(id) === undefined);
const isAsLaidInShape = ({ layout, photoIds }: CollageChoices) => layout === laidInShape?.layout && photoIds === laidInShape.photoIds;
const isArrangedByHand = ({ lockedPhotoIds, placesTaken }: CollageChoices) => lockedPhotoIds.length > 0 || Object.keys(placesTaken).length > 0;
/** The person has arranged none of the photos since they were laid with these crops. */
const isLeftToQuilto = (choices: CollageChoices, crops: CollageChoices["crops"]) => !isArrangedByHand(choices) && Object.entries(choices.crops).every(([id, crop]) => isSame(crop, crops[id]));
/** Nobody in it was placed for their faces yet, nor by the person. */
function isWaitingForFaces(choices: CollageChoices): boolean {
  const crops = laidWithoutFaces.get(choices.layout);
  return crops !== undefined && shapeIn(choices) !== undefined && !isByDate(choices) && isLeftToQuilto(choices, crops);
}
const photosWithFaces = (choices: CollageChoices) => photosInPlaces(library.photosOf(choices.photoIds), choices).map((photo) => {
  const crop = cropOf(photo.id, choices.crops);
  return crop ? { ...photo, crop } : photo;
});
const arrowDates = createArrowDates(editing, library, photosWithFaces, layNow);
/** All faces are known now, and weren't when the photos were laid in the shape: they move once. After the person has locked or moved a photo, all stay, and so they do in a kept collage. */
function showFoundPeopleInShape(): void {
  const { choices } = editing;
  if (shapeLaying.isUnderway || isByDate(choices) || isArrangedByHand(choices) || !areFacesKnown(choices.photoIds)) return;
  const [isWaiting, isLast] = [isWaitingForFaces(choices), layAgain !== undefined && isAsLaidInShape(choices)];
  if (!isWaiting && !isLast) return;
  const steps = isLast && (!isWaiting || layAgain!.placesEverybody) ? layAgain!.steps() : laidAnew(choices, choices, true);
  if (isLast) layAgain = undefined;
  laidWithoutFaces.delete(choices.layout);
  layNow(steps);
}
/** What there was once photos began this collage or a preset was chosen, if their faces weren't known then, and what Undo brings back since. */
let placedEarly: { readonly layout: Layout; readonly photoIds: readonly string[]; readonly before: CollageChoices | undefined } | undefined;
function notePlaced(): void {
  const { choices: { layout, photoIds }, history: { gesture, undoSteps } } = editing;
  placedEarly = areFacesKnown(photoIds) ? undefined : { layout, photoIds, before: (gesture ?? undoSteps.at(-1))?.state };
}
/** The photos get the places that a tap on the marked preset would give them, once all their faces are known: they move once at most. Not after any change by the person. */
function placeWell(): void {
  if (!placedEarly || shapeLaying.isUnderway || editing.history.gesture) return;
  const { choices, history: { undoSteps, redoSteps } } = editing;
  const isUnchanged = choices.layout === placedEarly.layout && choices.photoIds === placedEarly.photoIds && undoSteps.at(-1)?.state === placedEarly.before && redoSteps.length === 0;
  if (isUnchanged && !areFacesKnown(choices.photoIds)) return;
  placedEarly = undefined;
  if (!isUnchanged) return;
  const placed = presetStrip.placedWell(choices);
  if (isSame(placed, choices)) return;
  editing.correct(() => placed);
  textPicking.letStickersFollow();
}

let isKeptLater = false;
function noteChange(isLast = false): void {
  // It is kept with the places of its photos. In a shape those can need a moment.
  isKeptLater = !isLast && (shapeLaying.isUnderway || (layoutChanged && shapeIn(editing.choices) !== undefined && !layoutPlaces.prepare(photosNow(), shownChoices())));
  if (isKeptLater) return;
  const { gesture, undoSteps, redoSteps } = editing.history;
  keeping.noteChange(editing.choices, gesture !== null && !isTyping(gesture.label), undoSteps.length + redoSteps.length > 0, hasOnlyTurned); // Typing can take minutes.
  hasOnlyTurned = true;
  askBeforeLosing();
}

function showChange(before: CollageChoices): void {
  photosAddedTwice.noteChange(before, picking.pickedId);
  const { choices } = editing;
  if (choices === before) {
    // A drag began or ended, or a change was refused and its control has to go back.
    settings.show(choices, { ...drawn, isOutdated: layoutChanged });
    photoColorsPanel.putBack();
    presetStrip.show(choices);
    keepFocus(showScreen); // After a drag, what had the focus can be gone.
    const mosaic = photomosaicIn(choices);
    if (mosaic && !isMosaicDue && !layoutChanged) showMosaicPreview(mosaic);
    if (replacements.size > 0 || captionsShown?.staysInPlace) requestFrame(); // These can have waited for the end of a drag.
    return;
  }
  hideRemoved();
  noteOtherPage(before);
  pageStrip.show(choices);
  pageSpreading.show(choices);
  carouselPanel?.show(choices);
  if (choices.background !== before.background) keepingNotes.noteBackground();
  if (choices.photoIds === before.photoIds) allPhotos.close(); // So that the change can be seen.
  else if (allPhotos.isOpen) allPhotos.place(); // Known at once, because the next key can come before the next frame.
  if (differsOnlyInBackground(choices, before) || differsOnlyOverPhotos(choices, before)) {
    if (choices.background !== before.background || choices.patternOnTop !== before.patternOnTop) showBackground();
    settings.show(choices, { ...drawn, isOutdated: layoutChanged });
    presetStrip.show(choices);
    showScreen();
    requestFrame();
    return;
  }
  if (differsOnlyInCrops(choices, before) || differsOnlyInAdjustments(choices, before)) {
    cropsChanged = true;
    settings.show(choices, { ...drawn, isOutdated: layoutChanged });
    presetStrip.show(choices);
    showScreen();
    requestFrame();
    return;
  }
  picking.stopCropping(); // Its frame is about to be somewhere else.
  if (choices.photoIds !== before.photoIds) {
    loadPhotos();
    if (choices.photoIds.length === 0) backgroundPanel.stopOpening(); // It would end up behind the next collage.
  }
  if (choices.size !== before.size) viewIsFitted = true;
  if (!choices.isFreeform && (before.isFreeform || choices.layout.kind !== before.layout.kind)) showNewLook();
  allPlacesAreNew ||= placesAllAnew(choices, before);
  layoutChanged = true;
  requestFrame();
}

/** When another page is open than before: also after Undo, and when pages came or went. */
function noteOtherPage(before: CollageChoices): void {
  const { choices } = editing;
  if (choices.photoIds === before.photoIds || (openPageIndex(choices) === openPageIndex(before) && pageCount(choices) === pageCount(before))) return;
  const places = [...(before.pages?.before ?? []), ...(before.pages?.after ?? []), ...(before.aside ?? [])].find(({ photoIds }) => photoIds === choices.photoIds)?.places;
  layoutPlaces.open(choices, places);
  textPanel.noteOpened(choices.texts);
  picking.unpick();
  textPicking.pick(undefined);
  viewIsFitted = allPlacesAreNew = true;
}

function openPage(index: number): void {
  if (index === openPageIndex(editing.choices) || index < 0 || index >= pageCount(editing.choices)) return;
  settlePicked();
  if (editing.choices.isFreeform) editing.notePlaces(freeform.kept);
  isTurningPage = true;
  editing.openPage(index);
  isTurningPage = false;
  keepFocus(showScreen);
  const { photoIds } = editing.choices;
  announce(`Page ${index + 1} of ${pageCount(editing.choices)}, ${photoIds.length === 0 ? "no photos yet" : photoCountText(photoIds.length)}`);
}

function addPage(): void {
  settlePicked();
  editing.change("Add page", tools().withPageAdded(choicesToLeave(), placesToKeep(editing.choices)));
  keepFocus(showScreen);
  announce(`Page ${openPageIndex(editing.choices) + 1} was added. It has no photos yet.`);
}

/** Makes sure that all photos of the collage have thumbnails, and those that will come into it. Those are first, because someone waits for that one photo. */
function loadPhotos(): void {
  const { background } = editing.choices;
  library.show([...replacements.keys(), ...allPhotoIds()], background.kind === "photo" ? background.photoId : undefined);
  noteSilent();
}

const photomosaics = createPhotomosaics(library, (photoId) => cropOf(photoId), (photoId) => alikePhotos.to(photoId), () => {
  keeping.notePlaces(); // What is kept says which photo is where.
  layoutChanged = true;
  requestFrame();
});
const layoutPlaces = createLayoutPlaces(photomosaics);
/** The same list as long as the same photos are on the page, because the library compares lists by what they are. */
let onPage: { readonly photoIds: readonly string[]; readonly coming: string | undefined; readonly ids: readonly string[] } | undefined;
function idsOnPage(choices: CollageChoices): readonly string[] {
  const coming = edgesOf(choices).left?.photoId;
  if (coming === undefined) return choices.photoIds;
  if (onPage?.photoIds !== choices.photoIds || onPage.coming !== coming) onPage = { photoIds: choices.photoIds, coming, ids: photoIdsOnPage(choices) };
  return onPage.ids;
}
/** Without the one that comes over from the page before. */
const photosOnPageItself = () => drawn.photoCount - (hasComingPhoto() ? 1 : 0);
/** It is the last one. When it can’t be read, it isn’t there. */
function hasComingPhoto(): boolean {
  const { left } = edgesOf(editing.choices);
  return left !== undefined && drawn.ids.at(-1) === left.photoId;
}
const placesToKeep = (choices: CollageChoices) => layoutPlaces.toKeep(photosInPlaces(library.photosOf(choices.photoIds), choices), choices);
let inPlaces: { choices: CollageChoices; readable: readonly Photo[]; photos: readonly Photo[] } | undefined;

/** The readable photos as the engine should arrange them. The same list until something changes. */
function photosNow(): readonly Photo[] {
  const { choices } = editing;
  const readable = library.photosOf(idsOnPage(choices));
  if (inPlaces?.readable !== readable || inPlaces.choices.placesTaken !== choices.placesTaken || inPlaces.choices.replacedShapes !== choices.replacedShapes)
    inPlaces = { choices, readable, photos: photosInPlaces(readable, choices) };
  return inPlaces.photos;
}

let withoutTheComing: { readonly all: readonly Photo[]; readonly own: readonly Photo[] } | undefined;
/** Without one that comes over from the page before in Freeform. The same list until something changes. */
function ownPhotosNow(): readonly Photo[] {
  const all = photosNow();
  if (!edgesOf(editing.choices).left?.from) return all;
  if (withoutTheComing?.all !== all) withoutTheComing = { all, own: withoutComing(all, editing.choices) };
  return withoutTheComing.own;
}

const freeform = createFreeform(editing, layoutPlaces, {
  get photos() {
    return ownPhotosNow();
  },
  photosOf: (choices) => photosInPlaces(library.photosOf(choices.photoIds), choices),
  missingIn: (choices, arrangement) => missingIn(choices, arrangement),
  get collage() {
    return collageNow();
  },
  get view() {
    return view;
  },
  get windowWidth() {
    return stageSize().width;
  },
});
/** Also of a collage that isn't shown yet. */
const photosPlacedIn = (choices: CollageChoices, before: CollageChoices) => {
  const photos = photosInPlaces(library.photosOf(choices.photoIds), choices);
  if (!choices.isFreeform || !choices.arrangement) return layoutPlaces.place(photos, fitting.fittedToSpace(choices, before)); // As they will be in the other size.
  return placeTiles(choices.arrangement === editing.choices.arrangement ? freeform.arrangement : choices.arrangement, insideOf(choices));
};
const otherCanvas = createOtherCanvas((choices) => photosPlacedIn(choices, editing.choices), freeform, (after, before) => {
  const page = fitting.fittedToSpace(after, before);
  if (page.texts.length < 2) return page;
  const { photoIds, placements, angles } = photosPlacedIn(page, page);
  const collage = collageFrom(page, photoIds.length);
  const outline = page.isFreeform && page.arrangement ? page.arrangement.outline ?? "rectangle" : outlineOf(collage);
  const placed: PlacedPhotos = { collage: { ...collage, outline }, placements, angles };
  const photos = new Map(photosWithFaces(page).map((photo) => [photo.id, photo]));
  const facesOf = (id: string, index: number) => {
    const [photo, faces] = [photos.get(id), library.facesOf(id)];
    return photo && faces ? facesIn(placed, photo, index, faces) : [];
  };
  const largest = clearlyLargest(placements);
  const texts = textsApart(page, before, {
    faces: photomosaicIn(page) ? [] : photoIds.flatMap(facesOf),
    largePhoto: largest === undefined ? undefined : tileAreaOf(placed, largest),
    isBesidePhotos: (frame) => partBesidePhotos(frame, placements, angles) === 1,
  }, otherCanvas);
  return { ...page, texts };
});
let backgroundPanel: BackgroundPanel;
let photomosaicPanel: PhotomosaicPanel;
const settings = createSettings(editing, freeform, otherCanvas, arrowDates, (joinDrags) => (backgroundPanel = createBackgroundPanel(editing, joinDrags, backgroundPictures, {
  get ids() {
    // In Freeform, the drawn ids are in the order of the pile, which changes when a photo goes forward.
    return editing.choices.photoIds.filter((id) => drawn.indexes.has(id));
  },
  get isImporting() {
    return library.isImporting;
  },
  get pickedId() {
    return picking.pickedId;
  },
  pictureOf: library.pictureOf,
  nameOf: (id) => library.fileOf(id).name,
}, askBeforeLosing, () => textPicking.letStickersFollow())), (changesInDrags) => (photomosaicPanel = createPhotomosaicPanel(editing, renderer, {
  get isImporting() {
    return library.isImporting || library.isBringingBack;
  },
  cropOf: (id) => cropOf(id),
  nameOf: (id) => library.fileOf(id).name,
  shapeOf: (id) => photosNow().find((photo) => photo.id === id),
  known(layout) {
    const photos = photosNow();
    return photos.length > 0 ? photomosaics.knownFor(photos, { ...shownChoices(), layout, isFreeform: false }) : 0;
  },
  propose: () => photoToForm(library.photosOf(editing.choices.photoIds).map(({ id }) => id), foundFacesOf, (id) => library.pictureOf(id)?.sample, (id) => isFormedWhole(id, editing.choices)),
}, changesInDrags)), () => textPicking.letStickersFollow(), {
  get canvas() {
    return wholeCanvas(collageNow());
  },
  get faces() {
    return facesInLight();
  },
  drawSmall: (width, height) => (drawn.ids.length === 0 ? Promise.resolve(undefined) : drawAsItIs({ width, height })),
});
const whatToMatch = () => ({ photoIds: allPhotoIds(), matching: editing.choices.matching });
const matchedPhotos = createMatchedPhotos(library, () => {
  pageStrip.noteLooks();
  cropsChanged = true;
  exporting.noteChange();
  requestFrame();
});
const { showEverybody, betterPlaces, missingIn, ...fitting } = createShowEverybody(layoutPlaces, freeform, library, cropOf);
const presetStrip = createPresetStrip(canvas, renderer, editing, layoutPlaces, freeform, settings.joinDrags, library, backgroundPictures, cropOf, matchedPhotos.matchOf, alikePhotos.to, showEverybody, fitting, () => everybodyNote.isWanted, announce, requestPreviewFrame, () => photomosaics.madeCount, onLook, () => backgroundPanel.stopOpening(), requestFrame, { add: (title) => textPicking.addTitle(title), change: (textId, title) => textPicking.changeTitle(textId, title) }, settings.writeLetters, {
    startPhotomosaic() {
      settings.startPhotomosaic();
      turnNote.ask();
    }, spreadOverPages: () => pageSpreading.spread(), isSpreadingOffered: () => pageSpreading.isOffering, openVideo: () => exporting.openVideo(),
    canMakeVideo: async (choices) => (await sectionsReady).canMakeVideo(wholeCanvas(collageFrom(choices, choices.photoIds.length))),
  }, () => isPressed || !searchPause.isQuiet);
/** With the places of photos that nobody has moved in Freeform yet, so that they stay when another page opens. */
const choicesToLeave = () => (editing.choices.isFreeform ? { ...editing.choices, arrangement: freeform.kept } : editing.choices);
const knownPhotos: KnownPhotos = { photoOf: (id) => library.photosOf([id])[0], facesOf: (id) => library.facesOf(id) };
const pageStrip = laterTool<PageStrip>(({ createPageStrip }) => createPageStrip(editing, choicesToLeave, {
  draw: pictureOfPage,
  isReady: ({ photoIds }) => !library.isBringingBack && library.photosOf(photoIds).every(({ id }) => library.hasThumbnail(id)),
  shareOf(photoId) {
    const { width, height } = photoOf(photoId)!;
    return tools().shareFor(width / height, editing.choices);
  },
  pageOfCutFace: (photoId) => tools().pageOfCutFace(photoId, editing.choices, knownPhotos),
  pagesBeforeCutFaces: () => tools().pagesBeforeCutFaces(editing.choices, knownPhotos),
  looksOf: ({ photoIds, matching }) => [...photoIds.map(library.facesOf), ...(matching.strength > 0 ? photoIds.map((id) => JSON.stringify(matchedPhotos.matchOf(id))) : [])],
  get shape() {
    const { width, height } = wholeCanvas(collageNow());
    return width / height;
  },
  get isInUse() {
    return isPressed || library.isImporting || layoutChanged || cropsChanged;
  },
}, openPage, addPage, (index) => pageSpreading.removePage(index), announce), { show() {}, noteLooks() {}, showPicked() {} }, ["show", "showPicked"]);
const spreadingDates = createPhotoDates((id) => library.fileOf(id), () => {
  pageSpreading.show(editing.choices);
  carouselPanel?.show(editing.choices);
});
const pageSpreading = laterTool<PageSpreading>(({ createPageSpreading }) => createPageSpreading(editing, choicesToLeave, spreadingDates, () => library.isImporting, keepFocus, () => onLook("shuffle"), () => placesToKeep(editing.choices), showRemoved, announce),
  { show() {}, offer() {}, spread() {}, removePage() {}, isOffering: false, offered: undefined }, ["show", "offer"]);
/** Only loaded when somebody opens its section. */
let carouselPanel: CarouselPanel | undefined;
const importCarousel = createLaterCode(() => import("./carousel-panel.ts"));
const carouselSection = element<HTMLDetailsElement>("carousel-section");
function loadCarousel(): void {
  if (!carouselSection.open || carouselPanel) return;
  importCarousel().then(({ createCarouselPanel }) => {
    carouselPanel ??= createCarouselPanel(editing, {
      photoOf: knownPhotos.photoOf, facesOf: library.facesOf, choicesNow: choicesToLeave, sampleOf: (id) => library.pictureOf(id)?.sample, noteNewPlaces: () => onLook("shuffle"),
      get isImporting() {
        return library.isImporting;
      },
    }, spreadingDates, backgroundPictures, announce);
    carouselPanel.show(editing.choices);
  }).catch(() => element("carousel-hint").textContent = "The designs couldn’t be loaded. Close and open this section to try again.");
}
onOpenOrClose(carouselSection, loadCarousel);
const photoColorsPanel = createPhotoColorsPanel(editing, settings.joinDrags, settings.changesInDrags, (id) => library.pictureOf(id)?.sample, library.fileOf, cropOf, () => showPanel("filters"),
  () => setTimeout(() => void renderer.prepareAdjustments().then(() => renderer.prepareEffects()), 300), // Once the opened section is on screen. Drawing it would wait for the graphics.
  () => {
    cropsChanged = true;
    requestFrame();
  });
let anime: ReturnType<(typeof import("./anime.ts"))["createAnime"]> | undefined;
const importAnime = createLaterCode(() => import("./anime.ts"));
/** These replace others all at once, as one step. */
let paintedIds: readonly string[] = [];
let arePaintedKept: boolean | "asked" = false;
let onPainted = () => {};
/** What is drawn now. `over` says which styles lie over all photos then. With `step`, it becomes a part of that one. */
let painting: { readonly over?: readonly AnimeStyleId[]; readonly step?: unknown; readonly label?: string } = {};
let isPainting = false;
/** Waits until the photos are open. Without `photoIds` it is for all of them. */
let animeDue: { readonly styles: readonly AnimeStyleId[]; readonly photoIds?: readonly string[]; readonly step?: unknown } | undefined;
if (!hasAnimeModels) for (const part of document.querySelectorAll<HTMLElement>("#anime-styles [data-ai], #anime-credit")) part.hidden = true;
element("anime-styles").addEventListener("click", ({ target }) => {
  const button = (target as Element).closest("button");
  if (!button || isPainting) return;
  const styles = [button.dataset.style as AnimeStyleId], one = photoColorsPanel.onePhotoId;
  void applyAnime(styles, one === undefined || allPhotoIds().every((id) => id === one) ? { over: [...editing.choices.animeStyles, ...styles] } : {});
});
/** Over all photos, unless they have exactly these on top already. `isNewStep` tells whether the design changed anything else: then it is a part of that step. */
function drawAnimeOfDesign(styles: readonly AnimeStyleId[], isNewStep: boolean): void {
  const now = editing.choices.animeStyles;
  if (styles.length === 0 || isSame(now.slice(-styles.length), styles)) return;
  animeDue = { styles, ...(isNewStep && { step: editing.history.undoSteps.at(-1) }) };
  requestFrame();
}
function drawDueAnime(): void {
  if (!animeDue || isPainting || library.isImporting || library.isBringingBack) return;
  const { styles, photoIds, step } = animeDue;
  animeDue = undefined;
  const there = photoIds?.filter((id) => allPhotoIds().includes(id) && !library.isAbsent(id));
  if (there?.length === 0) return;
  void applyAnime(styles, { step, ...(!there && { over: [...editing.choices.animeStyles, ...styles] }) }, there);
}
const applyAnime = (styles: readonly AnimeStyleId[], as: typeof painting, photoIds?: readonly string[]) => (isPainting = true, importAnime()).then(({ createAnime, withPhotosRenamed }) => {
  painting = as;
  anime ??= createAnime({ note: element("anime-note"), loader: element("anime-loader") }, {
    get photoIds() {
      const { background } = editing.choices, one = photoColorsPanel.onePhotoId;
      return (one !== undefined ? [one] : [...new Set([...allPhotoIds(), ...(background.kind === "photo" ? [background.photoId] : [])])]).filter((id) => library.has(id) && !library.isAbsent(id));
    },
    get hasOwnBackground() {
      return photoColorsPanel.onePhotoId === undefined && editing.choices.background.kind === "image";
    },
    fileOf: library.fileOf,
    put(painted) {
      renamePhotos = withPhotosRenamed;
      const placed = putInPlaces(new Map([...painted].map(([id, { file }]) => [id, file])));
      for (const [i, { faces }] of [...painted.values()].entries()) library.knowFaces(paintedIds[i]!, faces);
      return placed;
    },
  }, announce);
  return anime.apply(styles, photoIds);
}).catch(() => announce(element("anime-note").textContent = "This couldn’t be loaded. Check your connection, then try again.")).finally(() => {
  isPainting = false;
  requestFrame();
});
/** Each file in place of the photo with that id, all in one step. Ends when they are there. */
function putInPlaces(files: ReadonlyMap<string, File>): Promise<void> {
  const goneIds = [...files.keys()];
  paintedIds = library.add([...files.values()]);
  for (const [i, newId] of paintedIds.entries()) replacements.set(newId, goneIds[i]!);
  arePaintedKept = false;
  loadPhotos();
  requestFrame();
  return new Promise((resolve) => (onPainted = resolve));
}
/** The anime photos in their places were only small copies. */
async function bringSourcesBack(sources: ReadonlyMap<string, File>): Promise<void> {
  isPainting = true;
  try {
    renamePhotos = (await importAnime()).withPhotosRenamed;
    painting = { label: "Bring back the photos" };
    await putInPlaces(sources);
    const newIds = allPhotoIds().filter((id) => [...sources.values()].includes(library.fileOf(id))), { animeStyles } = editing.choices;
    if (animeStyles.length > 0 && newIds.length > 0) animeDue = { styles: animeStyles, photoIds: newIds, step: editing.history.undoSteps.at(-1) };
    announce(keepingNotes.showSourcesBack(newIds.length, photosKeptSmall().map((id) => library.fileOf(id).name), animeStyles.length > 0));
  } catch (error) {
    console.warn("The photos were not put into their places:", error);
    addPhotos([...sources.values()]);
  } finally {
    isPainting = false;
    requestFrame();
  }
}
let renamePhotos: (typeof import("./anime.ts"))["withPhotosRenamed"];
const freeformSettings = createFreeformSettings(editing, freeform, settings.changesInDrags, settings.joinDrags);
const cropping = createPhotoCropping(editing, {
  photoOf: photoWith,
  boxOf(id) {
    const index = drawn.indexes.get(id);
    if (index === undefined) return undefined;
    const { placement, cornerRadius } = photoPlacementOf(index);
    return { ...onScreen(placement, drawn.angles[index]!), cornerRadius: cornerRadius * view.scale };
  },
  get outline() {
    return drawn.outline;
  },
  wholeBoxOf(id) {
    const whole = wholePlacementOf(id);
    return whole && onScreen(whole, drawn.angles[drawn.indexes.get(id)!]!);
  },
  comeCloser,
  goBack,
  changed() {
    cropsChanged = true;
    requestFrame();
    noteOpened();
  },
}, settings.changesInDrags, announce);
const picking = createPhotoPicking(canvas, editing, freeform, cropping, {
  get ids() {
    return hasComingPhoto() ? drawn.ids.slice(0, -1) : drawn.ids; // The one that comes over is the last, and is picked on its own page.
  },
  get count() {
    return photosOnPageItself();
  },
  get windowSize() {
    return stageSize();
  },
  idAt,
  openPageOfPhoto(at) {
    if (openPageOfThing(at)) return true;
    const index = indexAt(at), id = edgesOf(editing.choices).left?.photoId;
    if (index === undefined || id === undefined || drawn.ids[index] !== id) return false;
    openPage(openPageIndex(editing.choices) - 1);
    showNewPlaces(); // What is said of the photo has the number of photos on its own page.
    picking.pick(id);
    return true;
  },
  boxOf,
  boxAt: tileOnScreen,
  pickCopy(at) {
    const index = typeof at === "number" ? at : indexAt(at);
    if (index !== undefined) drawn.indexes.set(drawn.ids[index]!, index);
  },
  lockedBoxOf(id) {
    if (!photomosaicIn(editing.choices)) return boxOf(id);
    const cell = isMosaicDue ? undefined : photomosaics.lockedCell(photosNow(), shownChoices(), id);
    return cell === undefined ? undefined : tileOnScreen(cell);
  },
  placeInMosaic(id) {
    const [area, tile] = [areaForPhotos(collageNow()), tileArea(drawn.indexes.get(id)!)];
    return { x: ((tile.left + tile.right) / 2 - area.x) / area.width, y: ((tile.top + tile.bottom) / 2 - area.y) / area.height };
  },
  get collage() {
    const { width, height } = collageNow().canvas;
    return { x: view.offsetX, y: view.offsetY, width: width * view.scale, height: height * view.scale, angle: 0 };
  },
  get outline() {
    return drawn.outline;
  },
  get isInShape() {
    const outside = outsideShape();
    return (at: Point) => outside(at) <= 0;
  },
  get isZoomedIn() {
    return isZoomedIn();
  },
  reveal,
  revealWhole,
  describe: (id) => `Photo ${library.photosOf(editing.choices.photoIds).findIndex((photo) => photo.id === id) + 1} of ${numbers.format(photosOnPageItself())}: ${library.fileOf(id).name}${editing.choices.captions[id] ? `, “${editing.choices.captions[id].words}”` : ""}${editing.choices.lockedPhotoIds.includes(id) ? ", locked" : ""}`,
  get formedPhoto() {
    const mosaic = photomosaicIn(editing.choices);
    const id = mosaic && formedPhotoId(photosNow().map(({ id }) => id), mosaic);
    return id === undefined ? undefined : { id, name: library.fileOf(id).name };
  },
  onRemoved(photoIds, formsAnother) {
    if (setAsideHidden("The other photos of this collage can’t be shown now.")) return;
    if (cameFromAllPhotos !== undefined && photoIds.includes(cameFromAllPhotos) && library.photosOf(editing.choices.photoIds).length > 0) allPhotos.open(undefined); // For the next one.
    if (formsAnother) showRemoved(formsAnother);
  },
  onReplace: replacePhoto,
}, layoutWithLarge, announce, requestFrame);
let thingsOnPhotos: ThingsOnPhotos | undefined;
/** Without its code, which a collage with a preset's things has from the start, they stay where they are. */
const followPhotos: ThingsOnPhotos["follow"] = (stickers, photoIds, photos) => {
  if (!thingsOnPhotos && lying()) thingsOnPhotos = lying()!.createThingsOnPhotos();
  if (!thingsOnPhotos && stickers.some(canBelongToPhoto)) void askForLying().then(requestFrame);
  return thingsOnPhotos?.follow(stickers, photoIds, photos) ?? stickers;
};
const withThingsOnPhotos = (stickers: readonly CollageSticker[]) =>
  followPhotos(stickers, photosNow().map(({ id }) => id), { ids: drawn.ids, placements: drawn.placements, angles: drawn.angles, canvas: collageNow().canvas });

/** The lists of stickers that were made here. Others were changed by somebody since the last step. */
const followedOnPages = new WeakSet<readonly CollageSticker[]>();

const textPicking = createTextPicking(canvas, editing, picking, {
  get canvas() {
    return collageNow().canvas;
  },
  get collage() {
    return collageNow();
  },
  get view() {
    return view;
  },
  get windowWidth() {
    return stageSize().width;
  },
  get windowHeight() {
    return stageSize().height;
  },
  get margin() {
    return collageNow().margin;
  },
  get arrangement() {
    return freeform.arrangement;
  },
  get takenAreas() {
    const largest = clearlyLargest(drawn.placements);
    return { faces: facesOnCollage(), largePhoto: largest === undefined ? undefined : tileArea(largest), captions: captionLayer.areas };
  },
  get tiles() {
    return drawn;
  },
  withPhotos: withThingsOnPhotos,
  isOnPhoto: (sticker) => thingsOnPhotos?.isOnPhoto(sticker) === true,
  sayNoRoom: () => presetStrip.sayNoRoom(),
  inOtherSizes: otherCanvas,
  drawBehindTexts: drawAsItIs,
  isBesidePhotos: (frame) => partBesidePhotos(frame, drawn.placements, drawn.angles) === 1,
  typingOnFrame(at) {
    const id = collageFrameLayer.wordsAt(at);
    return id && (() => {
      showPanel("settings");
      settings.typeOnFrame(id);
    });
  },
}, (instead) => textPanel.startTyping(instead), () => stickerPanel.goToControls(), () => stickerPanel.startTyping(), announce, requestFrame);
const textPanel = createTextPanel(editing, textPicking, settings.joinDrags, () => collageNow().canvas, () => presetStrip.photoColors, showPanel, freeform.withPlacesFrom, showScreen);
const stickerPanel = createStickerPanel(editing, textPicking, settings.joinDrags, () => presetStrip.photoColors, textPanel.stopTyping, showPanel);

const collageFrameLayer = createCollageFrameLayer(element("collage-frame"), () => canvas);
const lightAndShadowLayer = createLightAndShadowLayer(element("light-and-shadow"), [canvas, element("collage-frame"), element("texts")], requestFrame);
listenForShades(requestFrame);
const captionLayer = createCaptionLayer({ canvas: element("captions"), draggedCanvas: element("dragged-caption"), upperCanvas: element("upper-captions") }, stage, requestFrame);

listenForFontFiles((hasLettersIn) => {
  const { choices } = editing;
  const texts = textsOf(choices);
  const captions = captionsAsText({ captions: Object.values(choices.captions).map(({ words }) => words), captionFont: captionFontNow() });
  if (hasLettersIn([...texts, ...captions, ...frameAsText(frameIn(choices)), ...wordsOnStickers(choices.stickers)])) exporting.noteChange();
  requestFrame();
});

listenForFrames(() => {
  const { collageFrame } = editing.choices;
  if (collageFrame && kindOf(collageFrame).isLater) exporting.noteChange();
  requestFrame();
});

findSamplesWith((background) => backgroundPictures.sampleOf(background));
listenForPatterns(() => {
  if (editing.choices.patternOnTop) {
    exporting.noteChange();
    presetStrip.drawAllAgain();
  }
  renderer.redrawPattern();
  requestFrame();
}, () => patternDrawings.load());

listenForStickers(() => {
  if (editing.choices.stickers.length > 0) exporting.noteChange();
  stickerPanel.showLaterDrawings();
  areStickersMissing = false;
  showPartMissing();
  requestFrame();
}, findStickers);

const captionField = createCaptionField(editing, {
  get pickedId() {
    return textPicking.picked ? undefined : picking.pickedId;
  },
  get isTextPicked() {
    return textPicking.picked !== undefined;
  },
  get ids() {
    return library.photosOf(editing.choices.photoIds).map(({ id }) => id);
  },
  get isMosaic() {
    return photomosaicIn(editing.choices) !== undefined;
  },
  get isInShape() {
    return shapeIn(editing.choices) !== undefined;
  },
  isUnder: (photoId) => (captionStripsNow()?.sizes[drawn.indexes.get(photoId) ?? -1] ?? 0) > 0,
  canGoUnder: () => canHaveStrips() && !captionsGoUnder(editing.choices),
  problemOf: (photoId) => captionLayer.problemOf(captionsShown?.ids.indexOf(photoId) ?? -1),
  pick: (photoId) => picking.pick(photoId),
}, createCaptionPhoto(renderer, createPhotoDecoder(undefined, undefined, hasLittleMemory()), (photoId) => {
  const [photo, index] = [photoOf(photoId), drawn.indexes.get(photoId)];
  if (!photo || index === undefined) return undefined;
  const [, , frameWidth, frameHeight] = photoPlacementOf(index).placement;
  return { file: library.fileOf(photoId), width: photo.width, height: photo.height, crop: cropOf(photoId), frameWidth, frameHeight, adjustments: ownAdjustmentsOf(photoId) ?? collageNow().adjustments, match: matchedPhotos.matchOf(photoId), sample: library.pictureOf(photoId)?.sample };
}), textPanel.stopTyping, () => showPanel("text"));
const captionLookPanel = createCaptionLookPanel(editing, { font: captionFontNow, canGoUnder: canHaveStrips, pickedId: () => picking.pickedId, hasNoRoomForSize: () => captionLayer.hasNoRoomForSize });

const allPhotos = later<AllPhotos>(({ createAllPhotos }) => createAllPhotos(renderer, {
  get photos() {
    return library.photosOf(editing.choices.photoIds);
  },
  get ofAllPages() {
    return library.photosOf(photoIdsOfAllPages(editing.choices));
  },
  isChosen: isChosenPhoto,
  areFacesToCome,
  get isComparing() {
    return alikePhotos.isComparing;
  },
  get lockedIds() {
    return allChoicesOfPages().flatMap(({ lockedPhotoIds }) => lockedPhotoIds);
  },
  fileOf: library.fileOf,
  hasThumbnail: library.hasThumbnail,
  pageColor,
  get roomBelow() {
    return roomForMessages();
  },
  remove(photoIds) {
    const text = picking.remove(photoIds);
    showRemoved(text);
    return text;
  },
  hideRemoved,
  sortOut: sortedOut,
  noteSorting: () => sortingNote.answer(),
}, () => {
  textPanel.stopTyping();
  textPicking.pick(undefined);
  picking.stopCropping();
  picking.unpick();
  canvas.inert = true;
  showPicked();
}, (pickedId) => {
  canvas.inert = false;
  hideRemoved();
  cropsChanged = true; // Sends the collage again.
  sendBackground(); // Not only in the next frame, or a photo that is read before that is refused and stays blurred.
  backgroundPictures.showMissed();
  cameFromAllPhotos = pickedId;
  if (pickedId) picking.pick(pickedId);
  if (pickedId) canvas.focus({ preventScroll: true });
  else if (editing.choices.photoIds.length > 0) element("show-all-photos").focus({ preventScroll: true }); // Else the frame that shows the start screen moves it.
  requestFrame();
}, announce, requestFrame), { isOpen: false, isLooking: false, open() {}, openGroups() {}, noteCompared() {}, noteFaces() {}, close() {}, stepBack() {}, noteReplaced() {}, place() {}, tickAll() {}, prepare: () => false, drawNames() {} });
void sectionsReady.then(() => (element<HTMLButtonElement>("show-all-photos").disabled = false));
for (const id of ["show-all-photos", "back-to-all-photos"]) element(id).addEventListener("click", () => allPhotos.open(picking.pickedId));

/** The background and the photos, from the copies on the screen. */
async function drawAsItIs({ width, height }: PictureSize): Promise<ImageData | undefined> {
  await matchedPhotos.allMatched(whatToMatch);
  const { ids, placements, angles, tints } = drawn;
  return renderer.drawApart(width, height, collageNow(), ids, placements, angles, ids.map((id) => cropOf(id)), ids.map(ownAdjustmentsOf), tints, ids.map(matchedPhotos.matchOf));
}

const pagePictures = laterTool<PagePictures>(({ createPagePictures }) => createPagePictures({ photosOf: library.photosOf, fileOf: library.fileOf, pictureOf: library.pictureOf, facesOf: library.facesOf, findFacesFirst: library.findFacesFirst, matchOf: matchedPhotos.matchOf, alikeTo: (id) => alikePhotos.to(id) }), { prepare: () => { throw new Error("Export can’t be open yet"); } });
/** No photo on it can be shown. */
const isPageEmpty = ({ photoIds }: Pick<CollageChoices, "photoIds">) => library.photosOf(photoIds).length === 0;
/** An empty page is left out as long as another one has photos. */
const hasPageToExport = () => editing.choices.photoIds.length > 0 || !isPageEmpty({ photoIds: allPhotoIds() });
const exporting = later<Exporting>(({ createExporting }) => createExporting({
  picture() {
    if (library.isImporting || library.hasArrivals || !hasPageToExport()) return undefined;
    if (textPicking.waitingTitle) textPicking.pick(undefined); // Its strip would be empty in the picture.
    makeRoomForTitle();
    if (layoutChanged) placeAll();
    if (isMosaicDue && !isPageEmpty(editing.choices)) return undefined;
    const photos = library.photosOf(drawn.ids).map(({ id, width, height }) => ({ file: library.fileOf(id), width, height }));
    return {
      collage: collageNow(), isJoined: isJoined(editing.choices), frame: frameNow(), light: editing.choices.lightAndShadow, photos, photoIds: drawn.ids, focus: videoFocus(), stops: photomosaicIn(editing.choices) ? [] : sections().chooseStops(drawn.placements, (i) => editing.choices.lockedPhotoIds.includes(drawn.ids[i]!), (i) => facesAt(i)), placements: drawn.placements, angles: drawn.angles, crops: drawn.ids.map((id) => cropOf(id)), adjustments: drawn.ids.map(ownAdjustmentsOf), matches: drawn.ids.map(matchedPhotos.matchOf), tints: drawn.tints,
      effects: drawn.ids.map((id) => {
        const effect = effectOf(editing.choices.adjustments, ownAdjustmentsOf(id), id);
        return effect && { ...effect, ...(effect.kind === "glow" && { sample: library.pictureOf(id)?.sample }) };
      }),
      backgroundPhoto: backgroundPictures.originalOf(editing.choices.background), texts: textsOnPage(editing.choices), stickers: stickersOnPage(editing.choices), ...captionsNow(),
    };
  },
  drawBehindTexts: drawAsItIs,
  showWhyNot() {
    wantsToExport = true;
    showPageWithoutPhotos();
  },
  drawFromScreen(context) {
    if (allPhotos.isOpen || cropping.photoId !== undefined) return;
    const collage = collageNow(), whole = wholeCanvas(collage), fitted = fittedView();
    const { scale, offsetX, offsetY } = ofWhole(fitted), { width, height } = context.canvas;
    // Zoomed in, a part of it is on the screen.
    if (!viewIsFitted) renderer.setView(fitted);
    renderer.draw(true); // What the canvas shows can only be read right after.
    context.imageSmoothingQuality = "high";
    context.drawImage(canvas, offsetX * devicePixelRatio, offsetY * devicePixelRatio, whole.width * scale * devicePixelRatio, whole.height * scale * devicePixelRatio, 0, 0, width, height);
    if (!viewIsFitted) {
      renderer.setView(view);
      renderer.draw();
    }
    const { lightAndShadow: light, stickers } = editing.choices, sheet = light && shadeSheet(light.kind);
    layOverPhotos(context, { ...captionsNow(), collage, placements: drawn.placements, angles: drawn.angles }, frameNow(), light && sheet ? drawnLight(light, sheet) : undefined, stickers, textsOf(editing.choices));
  },
  async drawSmall({ width, height }, still) {
    if (!still) return renderer.drawApart(width, height, collageNow(), [], new Float32Array());
    await matchedPhotos.allMatched(whatToMatch);
    const { ids, tints } = drawn, { placements, angles } = still;
    const ordered = sections().inDrawingOrder(ids, still);
    return renderer.drawApart(
      width, height, sections().collageAt(collageNow(), still), ordered, sections().numbersInDrawingOrder(placements, still, 4), sections().numbersInDrawingOrder(angles, still, 1), ordered.map((id) => cropOf(id)), ordered.map(ownAdjustmentsOf),
      tints && sections().numbersInDrawingOrder(tints, still, FLOATS_PER_TINT), ordered.map(matchedPhotos.matchOf), still,
    );
  },
  async drawSamples(canvas, placements, scale) {
    const ids = Array.from({ length: placements.length / 4 }, (_, i) => drawn.ids[i % drawn.ids.length]!);
    const { adjustments } = collageNow();
    return renderer.drawApart(
      canvas.width * scale, canvas.height * scale, { canvas, layout: { kind: "grid", columns: "auto" }, margin: 0, gap: 0, cornerRadius: 1.5, background: pageColor, ...(adjustments && { adjustments }) },
      ids, placements, undefined, ids.map((id) => cropOf(id)), ids.map(ownAdjustmentsOf), undefined, ids.map(matchedPhotos.matchOf),
    );
  },
  get isPhotomosaic() {
    return photomosaicIn(editing.choices) !== undefined;
  },
  get isMatchingDue() {
    return matchedPhotos.isDue(allPhotoIds(), editing.choices.matching);
  },
  watchUse() {
    const { choices } = editing;
    return { finished: (finished) => countExport(finished, choices), failed: countFailedExport };
  },
  allMatched: () => matchedPhotos.allMatched(whatToMatch),
  get size() {
    return editing.choices.size;
  },
  openPage: (number) => openPage(number - 1),
  openCutPage(number) {
    openPage(number - 1);
    edgeNote.tellAgain();
  },
  get textsForName() {
    const { choices } = editing;
    return sections().textsForAll(Array.from({ length: pageCount(choices) }, (_, index) => textsOf(choicesOfPage(choices, index))));
  },
  get page() {
    const count = pageCount(editing.choices);
    return count > 1 ? { number: openPageIndex(editing.choices) + 1, count } : undefined;
  },
  pages() {
    const { choices } = editing;
    return Array.from({ length: pageCount(choices) }, (_, index) => {
      const page = choicesOfPage(choices, index);
      return { number: index + 1, isOpen: index === openPageIndex(choices), isEmpty: isPageEmpty(page), textsForName: textsOf(page), id: page.pageId, prepare: () => pagePictures.prepare(page, placesOfPage(choices, index), backgroundPictures.originalOf(page.background)) };
    });
  },
  asFile: () => keeping.packed(),
  get inFile() {
    return keeping.inFile;
  },
  get fileSize() {
    const { background } = editing.choices;
    const behind = background.kind === "image" ? backgroundPictures.originalOf(background)?.file.size : 0;
    return photoIdsOfAllPages(editing.choices).reduce((sum, id) => sum + (library.isAbsent(id) ? 0 : library.fileOf(id).size + USUAL_PICTURE_BYTES), behind ?? 0);
  },
  get isKept() {
    return isAllKept(keeping.state);
  },
  get absentCount() {
    return photoIdsOfAllPages(editing.choices).filter(library.isAbsent).length;
  },
  get smallCopyCount() {
    const { background } = editing.choices;
    const behind = background.kind === "photo" && photoIdsOfAllPages(editing.choices).includes(background.photoId) ? undefined : backgroundPictures.originalOf(background)?.file;
    return photosKeptSmall().length + (behind && isStandIn(behind) ? 1 : 0);
  },
  get graphicsStops() {
    return graphicsStops;
  },
  loadFonts() {
    textPicking.loadFonts();
    captionLayer.loadFont();
    collageFrameLayer.loadFont();
  },
  blurBackground(blur) {
    const { background } = editing.choices;
    if ("blur" in background) editing.change("Background blur", { background: { ...background, blur } });
  },
  countCutPhotos: () => findCutPhotos().length,
  lookAtEdges() {
    const { pages, goesOver } = editing.choices;
    const over = [...(pages?.before ?? []), { goesOver }, ...(pages?.after ?? [])].flatMap((page) => (page.goesOver ? [page.goesOver.photoId] : []));
    if (over.length === 0) return { cutAfter: [], isComplete: true };
    if (!areToolsReady) return { cutAfter: [], isComplete: false };
    const isComplete = !over.some((id) => library.foundFacesOf(id) === "to come");
    if (!isComplete) library.findFacesSooner(over);
    return { cutAfter: tools().pagesBeforeCutFaces(editing.choices, { ...knownPhotos, facesOf(id) {
      const faces = library.foundFacesOf(id);
      return faces === "to come" ? undefined : faces;
    } }), isComplete };
  },
  showCutPhotos() {
    everybodyNote.look();
    photoRounds.showCut();
  },
  showSoftPhotos(choice) {
    smallFor = choice;
    photoRounds.showSmall();
  },
  showPrintSizes() {
    showSizes();
    const heading = element("sizes-to-print");
    requestAnimationFrame(() => { // A section that opens is brought to its top first.
      heading.scrollIntoView({ block: "start" });
      (heading.nextElementSibling as HTMLElement).focus({ preventScroll: true });
    });
  },
  pickText(id) {
    picking.unpick();
    textPicking.pick(id);
  },
}, announce, () => {
  askBeforeLosing();
  if (facesAreDue) requestFrame();
}), { isSaving: false, hasPicture: false, follow() {}, noteChange() {}, openVideo() {}, openAllPages() {}, saveAsFile: async () => {}, sendFile: async () => {}, tellCutOff: async () => {} }, ["follow", "tellCutOff"]);

/** Somebody is missing from them. In the collage's order. */
function findCutPhotos(): readonly string[] {
  if (photomosaicIn(editing.choices)) return []; // Its photos are many and small, and together they show something else.
  const { ids, placements, angles } = drawn;
  const byId = new Map(library.photosOf(idsOnPage(editing.choices)).map((photo) => [photo.id, photo]));
  const cut = new Set(photosCuttingFaces({ collage: collageNow(), photos: ids.map((id) => byId.get(id)!), placements, angles, crops: ids.map((id) => cropOf(id)) }).map((index) => ids[index]!));
  return editing.choices.photoIds.filter((id) => cut.has(id));
}
const everybodyNote = later<EverybodyNote>(({ createEverybodyNote }) => createEverybodyNote({
  find: findCutPhotos,
  get choices() {
    return editing.choices;
  },
  arePlacedAsWith: (choices) => arePlacedAlike(choices as CollageChoices, editing.choices),
  get steps() {
    return editing.history.undoSteps;
  },
  get isChanging() {
    return isPressed || isDragging() || library.isImporting || layoutChanged;
  },
  get isWaiting() {
    // A hidden face is worse than one that is cut off, and photos that go change all places.
    return coveringNote.isShown || edgeNote.isShown || sortingNote.goesFirst;
  },
  async findBetter() {
    const { choices } = editing;
    const better = await betterPlaces(choices, () => arePlacedAlike(choices, editing.choices));
    if (!better) return undefined;
    const { changed, leftCount } = better, { layout } = changed;
    if (layout) {
      const name = layoutNames[layout.kind]!;
      return { layoutName: name, leftCount, use() {
        editing.change(`${name} layout`, { ...changed, isFreeform: false, arrangement: freeform.kept });
        textPicking.letStickersFollow();
      } };
    }
    return { layoutName: undefined, leftCount, use() {
      editing.change(SHOW_EVERYBODY, changed);
      textPicking.letStickersFollow();
      placeAll();
      finishStep(); // Already now, so that the note knows the choices as they stay.
      sharperPhotos.postpone(); // The next frame sees no change to the layout any more.
      requestFrame();
    } };
  },
  dismiss: () => editing.correctTexts((text) => text, (_, choices) => (choices.pageId === editing.choices.pageId ? { ...choices, isMissingFine: true } : choices)), // In every step, so that Undo doesn't ask again.
  isLocked: (id) => editing.choices.lockedPhotoIds.includes(id),
  lookAtThem: () => photoRounds.showCut(),
}, () => {
  photoRounds.follow();
  presetStrip.notePeopleFound();
  edgeNote.look();
}, keepFocus, announce), { photoIds: [], better: undefined, isWanted: false, noteNewLook() {}, follow() {}, letOtherGoFirst() {}, look() {}, useBetter() {} }, ["noteNewLook", "follow"]);
const coveringNote = laterTool<CoveringNote>(({ createCoveringNote }) => createCoveringNote({
  find: () => textPicking.stickersOnFaces(),
  get choices() {
    return editing.choices;
  },
  moveAway: (ids) => textPicking.moveOffFaces(ids),
  makeSmaller: (ids) => textPicking.shrinkOffFaces(ids),
}, () => everybodyNote.letOtherGoFirst(), keepFocus, announce), { ask() {}, follow() {}, isShown: false }, ["ask"]);
function isFormedWhole(id: string, choices: CollageChoices): boolean {
  const photo = photoWith(id);
  const faces = foundFacesOf(id); // The new layout uses them, too.
  return photo !== undefined && showsFaceWhole(photo, faces, cropIn(choices, id, faces), choices, choices.photoIds.length);
}
const turnNote = laterTool<TurnNote>(({ createTurnNote }) => createTurnNote(editing, (choices) => {
  const mosaic = photomosaicIn(choices), id = mosaic && formedPhotoId(choices.photoIds, mosaic), photo = id === undefined ? undefined : photoWith(id);
  return id !== undefined && photo && !isFormedWhole(id, choices) ? cutByShape(photo, cropOf(id), choices, choices.photoIds.length) : undefined;
}, keepFocus, announce), { ask() {}, follow() {} }, ["ask"]);
const edgeNote = laterTool<EdgeNote>(({ createEdgeNote }) => createEdgeNote({
  find() {
    const { choices } = editing;
    const { left, right } = edgesOf(choices);
    const open = openPageIndex(choices) + 1;
    /** `page` is where the photo begins. */
    const lookAt = (edge: PhotoAtEdge | undefined, page: number) => {
      if (!edge) return [];
      const [isFaceCut, isOpenPage] = [tools().isFaceCut(edge, choices, knownPhotos), page === open];
      const half = isFaceCut ? tools().halfWithCutFace(edge, choices, knownPhotos) : undefined;
      return [{ photoId: edge.photoId, page, isOpenPage, isFaceCut, ...(half && (half === "first") !== isOpenPage && { onlyOnPage: half === "first" ? page : page + 1 }) }];
    };
    return [...lookAt(right, open), ...lookAt(left, open - 1)];
  },
  keepOnItsPage({ page }) {
    editing.change(tools().KEEP_ON_PAGE, tools().withoutPhotoOver(editing.choices, page - 1));
    announce("The photo is on its page only");
  },
}, () => everybodyNote.letOtherGoFirst(), keepFocus, announce), { look() {}, tellAgain() {}, isShown: false }, ["look"]);
const sortingNote = later<SortingNote>(({ createSortingNote }) => createSortingNote({
  sortOut: sortedOut,
  get state() {
    return toSort().state;
  },
  look: (groups) => allPhotos.openGroups(groups),
  isChosen: isChosenPhoto,
  areFacesToCome,
  findFacesSooner: library.findFacesSooner,
  get isSaying() {
    return performance.now() - saidAt < TIME_TO_READ_MS || isMosaicDue || library.isImporting || [...document.querySelectorAll("#stage .message:not(#sorting-note)")].some(isShown);
  },
}, () => everybodyNote.letOtherGoFirst(), keepFocus, announce), { add() {}, ask() {}, noteFaces() {}, follow() {}, answer() {}, goesFirst: false }, ["ask"], ["add"]);
/** The choice in Export whose print the small photos are too small for. */
let smallFor: PictureScale = "full-quality";
const photoRounds = laterTool<{ showCut(): void; showSmall(): void; follow(): void }>(({ createPhotoRounds }) => {
  const rounds = createPhotoRounds((id) => {
    textPicking.pick(undefined);
    picking.pick(id);
  }, keepFocus);
  const cutPhotos = rounds.add({
    label: "Photos that don’t show everybody",
    next: "Next photo",
    find: () => everybodyNote.photoIds, // Looking at faces would take too long in each step of a drag.
    solve: {
      get text() {
        return everybodyNote.better ?? "";
      },
      get isPossible() {
        return everybodyNote.better !== undefined;
      },
      run() {
        picking.unpick(); // So that all can be seen, and what the note says.
        everybodyNote.useBetter();
      },
    },
  });
  const smallPhotos = rounds.add({
    label: "Photos too small for the print",
    next: "Next small photo",
    find() {
      const { choices } = editing;
      const collage = collageNow();
      const factor = pictureScales[smallFor](wholeCanvas(collage));
      const soft = softPhotos({ collage, photos: library.photosOf(drawn.ids), placements: drawn.placements, crops: drawn.ids.map((id) => cropOf(id)) }, factor, pictureDpi(collage, factor, sheetOf(choices.size), paperScaleOf(smallFor, factor)));
      const softIds = new Set(soft.map((index) => drawn.ids[index]!));
      return choices.photoIds.filter((id) => softIds.has(id)); // In Freeform the drawn ones are in another order.
    },
  });
  return { showCut: cutPhotos.start, showSmall: smallPhotos.start, follow: rounds.follow };
}, { showCut() {}, showSmall() {}, follow() {} }, ["showCut", "showSmall"]);

const dropTargets: DropTargets = {
  photoAt({ target, clientX, clientY }) {
    if (target !== canvas) return undefined;
    const { left, top } = canvas.getBoundingClientRect();
    return idAt({ x: clientX - left, y: clientY - top });
  },
  show: (photoId) => picking.showDropTarget(photoId),
};
const folderNote = element("folder-note");
let foldersBeingRead = 0;
listenForFiles(dropTargets, async (reading, { droppedOn, isFolder = false }) => {
  choicesBeingRead++;
  element("choose-again").hidden = false; // Only in sight when the storage's script doesn't arrive.
  const idsToComplete = () => {
    const { background } = editing.choices;
    const photoIds = allPhotoIds();
    return [...photoIds, ...(background.kind === "photo" && !photoIds.includes(background.photoId) ? [background.photoId] : [])];
  };
  askBeforeLosing();
  if (isFolder) {
    foldersBeingRead++;
    folderNote.hidden = false;
    announce(folderNote.textContent!);
  }
  const [chosen, marks] = await Promise.all([reading, comeBack])
    .then(async ([chosen]) => [chosen, await library.marksOfTwins(chosen.filter(mayBePhoto), idsToComplete())] as const)
    .finally(() => {
      choicesBeingRead--;
      askBeforeLosing();
    });
  if (isFolder && --foldersBeingRead === 0) folderNote.hidden = true;
  if (isClosing()) return; // Quilto is closing.
  if (chosen.length === 1 && isLookFile(chosen[0]!)) return void presetStrip.openLook(chosen[0]!);
  if (chosen.length === 1 && isCollageFile(chosen[0]!)) return void openCollageFile(chosen[0]!);
  const files = chosen.filter(mayBePhoto);
  // Folders are full of other files, and nobody meant those.
  const noPhotos = chosen.filter((file) => !mayBePhoto(file) && !isUnreadFolder(file)).map(({ name }) => name);
  const unreadFolders = chosen.filter(isUnreadFolder).map(({ name }) => name);
  const hasNone = isFolder && files.length + unreadFolders.length + foldersBeingRead === 0;
  const others: OtherFiles = {
    noPhotos: isFolder ? [] : noPhotos, unreadFolders,
    reason: hasNone ? `There are no photos in the folder${noPhotos.length === 0 ? "" : `, only ${numbers.format(noPhotos.length)} other ${noPhotos.length === 1 ? "file" : "files"}`}.` : "",
  };
  const noteOthers = () => {
    if (!hasOtherFiles(others)) return;
    if (library.isImporting) othersChosen = { noPhotos: [...othersChosen.noPhotos, ...others.noPhotos], unreadFolders: [...othersChosen.unreadFolders, ...unreadFolders], reason: others.reason || othersChosen.reason };
    if (files.length === 0 || !library.isImporting) announce(showSkipped([], library.isImporting ? othersChosen : others));
  };
  if (files.length === 0) return noteOthers();
  const { completedIds, others: left } = library.complete(files, idsToComplete(), marks);
  const sources = isPainting ? new Map<string, File>() : library.sourcesFor(left, idsToComplete()), areSources = new Set(sources.values());
  const photos = left.filter((file) => !areSources.has(file));
  if (photos.length === 1 && droppedOn && editing.choices.photoIds.includes(droppedOn)) replacePhoto(droppedOn, photos[0]!);
  else if (photos.length > 0) addPhotos(photos);
  if (completedIds.length > 0) finishPhotos(completedIds);
  if (sources.size > 0) void bringSourcesBack(sources);
  noteOthers();
});
/** The sections that are all there is in their panel on a narrow screen. The panel "settings" has the others. */
const panelsOfTheirOwn: Readonly<Record<string, string>> = { "photo-colors-section": "filters", "text-section": "text", "sticker-section": "stickers" };
element<HTMLElementTagNameMap["ui-segmented-control"]>("panel-choice").addEventListener("valuechange", ({ detail }) => showPanel(detail.value ?? "presets"));
// Only one is open at a time. When something opens another one than that of the panel, the panel would be empty.
for (const section of document.querySelectorAll<HTMLDetailsElement>("aside > details")) onOpenOrClose(section, () => {
  const { panel = "presets" } = document.body.dataset, itsPanel = panelsOfTheirOwn[section.id] ?? "settings";
  if (section.open && panel !== itsPanel && Object.values(panelsOfTheirOwn).includes(panel)) showPanel(itsPanel);
});
const dialogClosedBy = (id: string, button: string) => {
  const dialog = element<HTMLElementTagNameMap["ui-dialog"]>(id);
  return { get isOpen() { return dialog.open; }, close: () => dialog.querySelector<HTMLElement>(button)!.click() };
};
const noteOpened = listenForBack([
  { get isOpen() { return phone.matches && !document.body.hasAttribute("data-empty") && (document.body.dataset.panel ?? "presets") !== "presets"; }, close: () => showPanel("presets") },
  { get isOpen() { return allPhotos.isOpen; }, close: allPhotos.close },
  { get isOpen() { return allPhotos.isLooking; }, close: allPhotos.stepBack },
  { get isOpen() { return picking.isMoreOpen; }, close: () => void picking.stepBack() },
  { get isOpen() { return picking.isCropping; }, close: () => void picking.stepBack() },
  dialogClosedBy("export-dialog", "ui-dialog-close button"),
  dialogClosedBy("open-file-dialog", "#stop-opening-file"),
  dialogClosedBy("leave-dialog", "#stay"),
  dialogClosedBy("share-dialog", "ui-dialog-close button"),
  dialogClosedBy("design-dialog", "#leave-design"),
  dialogClosedBy("keys-dialog", "ui-dialog-close button"),
], [document.body, element("photo-look"), element("more-for-photo"), ...document.querySelectorAll("ui-dialog-content")], () => isLeaving);
const isTyped = (part: Element | null) => part?.matches("textarea, input:not([type=range], [type=checkbox], [type=color])") ?? false;
/** The panel that has this in a narrow window. */
const panelIn = (part: Element | null) => part?.closest("#presets") ? "presets" : part?.closest("aside") ? panelsOfTheirOwn[document.querySelector("aside > details[open]")?.id ?? ""] ?? "settings" : undefined;
/** What it was before somebody began to type. */
let panelBefore: { readonly name: string | undefined } | undefined;
// Known before the window changes: a browser can hide a field a moment before it tells the page, and then the field loses the focus.
document.addEventListener("focusin", ({ target }) => {
  const panel = !phone.matches && isTyped(target as Element) ? panelIn(target as Element) : undefined;
  if (!panel) return;
  panelBefore ??= { name: document.body.dataset.panel };
  document.body.dataset.panel = panel;
});
document.addEventListener("focusout", () => {
  if (!panelBefore || !document.hasFocus()) return; // The whole window lost it, and the field gets it back.
  if (!phone.matches) {
    if (panelBefore.name) document.body.dataset.panel = panelBefore.name;
    else delete document.body.dataset.panel;
  }
  panelBefore = undefined;
});
phone.addEventListener("change", () => {
  // What somebody has open beside the collage stays in sight below it. The layouts are open from the start.
  const section = document.querySelector<HTMLElement>("aside > details[open]"), open = section?.id ?? "", isPanelShown = (document.body.dataset.panel ?? "presets") !== "presets";
  const panel = isTyped(document.activeElement) ? panelIn(document.activeElement) : undefined;
  if (phone.matches && (panel || isPanelShown || (open && open !== "layout-section"))) showPanel(panel ?? panelsOfTheirOwn[open] ?? "settings");
  if (section && isShown(section)) showFromTop(section);
  noteOpened();
});
for (const type of ["pointerdown", "keydown"]) canvas.addEventListener(type, showNewPlaces, { capture: true });
listenForViewInput(canvas, { pan, scroll, zoom, fit }, textPicking);
// After all else, because the toolbars offer the same. Without the menu, the browser's own comes.
void sectionsReady.then(() => import("./keys-and-menu.ts")).then(({ listenForMore }) => listenForMore(canvas, isMac, allPhotos, textPicking), () => {});
makeRoomForKeyboard(element("text-words"), element("caption-words"), element("sticker-words"), element("shape-words"), element("own-look-name"));
element("new-collage").addEventListener("click", () => void leave(() => goTo()));
element("show-size").addEventListener("click", showSizes);
element("save-all-pages").addEventListener("click", () => exporting.openAllPages());
/** On a phone, beside a size with a long name there is none. Without this button, the zoom buttons and all gaps take 196 pixels. */
const roomForPages = new ResizeObserver(() => {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  document.body.toggleAttribute("data-has-room-for-pages", element("collage-facts").offsetWidth + 196 + 5.2 * rem <= innerWidth);
});
for (const part of [element("collage-facts"), stage]) roomForPages.observe(part);
for (const button of document.querySelectorAll(".shows-pages")) button.addEventListener("click", () => {
  if (allPhotos.isLooking) allPhotos.stepBack(); // It covers the panel.
  showSection("settings", "pages-section");
});
element("to-frames").addEventListener("click", () => {
  settings.openFrames("photos");
  showSection("settings", "frames-section");
});
element("to-border").addEventListener("click", () => showSection("settings", "adjust-section", "frame-width-row"));
for (const [button, step] of [[undoButton, stepBack], [redoButton, stepForward]] as const) button.addEventListener("click", ({ detail }) => {
  step();
  // After the mouse, the keys go on in the list or the large photo.
  if (detail > 0 && allPhotos.isOpen) element(allPhotos.isLooking ? "photo-look" : "photo-list").focus({ preventScroll: true });
});
element("undo-removal").addEventListener("click", stepBack);
withoutRoom.querySelector("button")!.addEventListener("click", () => keepFocus(() => (withoutRoom.hidden = true)));
const newVersion = element("new-version");
listenForNewVersion((failure) => {
  // Everything that couldn't be loaded comes here, and what the person asked for counts most.
  if (failure === undefined && !newVersion.hidden && newVersion.hasAttribute("data-is-new")) return;
  const text = `${failure ? `${failure} ` : ""}There is a new version of Quilto. Load the page again, ${failure ? "then try once more" : "or some things won’t work"}.`;
  newVersion.querySelector("span")!.textContent = text;
  newVersion.toggleAttribute("data-is-new", failure !== undefined);
  newVersion.hidden = false;
  announce(text);
});
element("load-again").addEventListener("click", () => void leave(() => {
  isLeaving = true; // The person was asked already.
  askBeforeLosing();
  location.reload();
}));
const partMissing = element("part-missing");
const partMissingText = partMissing.querySelector("span")!;
type Missing = "slow" | "missing" | "failed" | "updated";
let whyMissing: Missing = "slow";
/** What comes after the start and isn't there yet, although it was asked for. */
const missingParts = new Map<string, readonly string[]>();
/** The kept collage isn't shown before a part is there. */
let isCollageWaiting = false;
/** The storage has answered, but what it has waits for a part. Also when the page went on without it. */
let isHeldBack = false;
let areStickersMissing = false;
/** Only loading the page again helps. */
let needsLoading = false;
let dismissedProblem = "";
const inWords = new Intl.ListFormat("en");
const PARTS_MISSING: Readonly<Record<Missing, string>> = {
  slow: "are still loading.", missing: "couldn’t be loaded. Check your connection.", failed: "couldn’t be started.", updated: "are missing until the page is loaded again.",
};
const COLLAGE_WAITS: Readonly<Record<Missing, string>> = {
  slow: "Your collage is still on this device. It opens as soon as the rest of Quilto is loaded.",
  missing: "The rest of Quilto couldn’t be loaded. Check your connection. Your collage is still on this device and opens as soon as the rest is there.",
  failed: "Quilto couldn’t be started completely. Your collage is still on this device. Load the page again to open it.",
  updated: "There is a new version of Quilto. Your collage is still on this device and opens once the page is loaded again.",
};
function partsProblem(): string {
  if (missingParts.size === 0) return "";
  if (isCollageWaiting) return COLLAGE_WAITS[whyMissing];
  const names = inWords.format([...missingParts.values()].flat());
  return `${names[0]!.toUpperCase()}${names.slice(1)} ${PARTS_MISSING[whyMissing]}`;
}
/** Says what of the collage or of Quilto isn't loaded. The start page has nothing of it yet, unless a collage waits. */
function showPartMissing(): void {
  const isStickerMissing = areStickersMissing && editing.choices.stickers.length > 0;
  const parts = partsProblem();
  const problem = [
    isStickerMissing && (needsLoading ? "Your stickers are missing until the page is loaded again." : "Your stickers can’t be shown yet. They come once there is a connection."),
    parts,
  ].filter(Boolean).join(" ");
  const isWaiting = isCollageWaiting && parts !== "";
  element("opening").toggleAttribute("data-told", isWaiting);
  const isHidden = problem === "" || problem === dismissedProblem || (!isWaiting && document.body.hasAttribute("data-empty"));
  if (isHidden) return partMissing.hidden ? undefined : keepFocus(() => (partMissing.hidden = true));
  const isNews = partMissing.hidden || (isWaiting && partMissingText.textContent !== problem);
  setText(partMissingText, problem);
  setText(element("load-part"), needsLoading ? "Load again" : "Try again");
  element("dismiss-part-missing").hidden = isWaiting; // Without it, nothing would say why no collage is there.
  partMissing.hidden = false;
  if (isNews) announce(problem);
}
function sayPartMissing(why: Missing): void {
  whyMissing = why;
  showPartMissing();
}
function notePart(part: string, names: readonly string[], state: LaterState): void {
  if (state === "ready") {
    missingParts.delete(part);
    return showPartMissing();
  }
  const isFirst = missingParts.size === 0;
  missingParts.set(part, names);
  if (needsLoading) return;
  if (state === "slow") return sayPartMissing(isFirst ? "slow" : whyMissing);
  needsLoading = state === "failed" || window.takeCollageFile !== undefined; // The desktop app has them on this device.
  if (needsLoading) return sayPartMissing("failed");
  sayPartMissing("missing");
  void hasNewVersion().then((isNew) => {
    if (!isNew) return;
    needsLoading = true; // That has a message of its own. This one stays when it is dismissed.
    sayPartMissing("updated");
  });
}
function noteSections(state: LaterState): void {
  notePart("sections", ["Export", "All photos"], state);
}
function noteTools(state: LaterState): void {
  notePart("pages", ["some other tools"], state);
}
/** Without a word, somebody would think that they are lost. */
async function findStickers(): Promise<string> {
  try {
    return await laterStickers.load();
  } catch (error) {
    areStickersMissing = true;
    showPartMissing();
    void hasNewVersion().then((isNew) => {
      needsLoading ||= isNew;
      showPartMissing();
    });
    throw error;
  }
}
element("load-part").addEventListener("click", () => {
  if (needsLoading) return element("load-again").click();
  trySectionsNow();
  tryToolsNow();
  tryLyingNow();
  if (areStickersMissing) void loadStickers(editing.choices.stickers).catch(() => {});
});
element("dismiss-part-missing").addEventListener("click", () => {
  dismissedProblem = partMissingText.textContent!;
  showPartMissing();
});
listenForLying((state) => notePart("lying", ["presets on a surface"], state));
element("dismiss-new-version").addEventListener("click", () => keepFocus(() => (newVersion.hidden = true)));
element("dismiss-skipped").addEventListener("click", () => keepFocus(() => {
  skipped.hidden = true;
  if (skippedOthers === othersChosen) othersChosen = noOtherFiles; // They were read.
  dismissedSilent = new Set(library.silentIds);
}));
// A key that is held removes one thing, presses a button once and goes back one step. The focus can have moved on to something else by the next repeat.
addEventListener("keydown", (event) => {
  if (!event.repeat || !["Delete", "Backspace", "Enter", "Escape"].includes(event.key)) return;
  if ((event.target as HTMLElement).closest("textarea, input:not([type=range], [type=radio], [type=checkbox])")) return; // It is for the words there.
  event.preventDefault();
  event.stopImmediatePropagation();
}, { capture: true });
addEventListener("keydown", (event) => {
  // While an input method composes, its keys are its own. Safari ends composing before it tells the key, which only has this code then.
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
  const key = event.key.toLowerCase();
  if (key === "escape") {
    if (allPhotos.isOpen) allPhotos.stepBack();
    else if (!editing.cancelDrag() && !textPicking.stepBack() && !picking.stepBack()) return;
  } else if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === "z" || (key === "y" && !event.shiftKey))) {
    if ((event.target as HTMLElement).closest("textarea, input:not([type=range], [type=radio], ui-number-input input)")) return; // Undoes typing.
    if (key === "y" || event.shiftKey) stepForward();
    else stepBack();
  } else if ((key === "pageup" || key === "pagedown") && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
    // Elsewhere they scroll or move a slider.
    if (editing.choices.pages === null || allPhotos.isOpen || !(event.target === document.body || (event.target as HTMLElement).closest("#collage, #page-strip, #preset-strip, header"))) return;
    openPage(openPageIndex(editing.choices) + (key === "pageup" ? -1 : 1));
  } else return;
  event.preventDefault();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && document.body.hasAttribute("data-empty")) keeping.listOthers(); // Their tabs may have closed.
});
const noteResize = () => {
  stageResized = true;
  requestFrame();
};
new ResizeObserver(noteResize).observe(stage);
const savingMessages = [element("saving"), element("saving-result")];
/** Without the one about adding photos, which comes and goes: the collage would jump right after its first frame. */
const otherMessages = [...stage.querySelectorAll<HTMLElement>(":scope > .message:not([role=toolbar], #import-progress)")].filter((message) => !savingMessages.includes(message));
const isWithSaving = (message: HTMLElement) => message === newVersion && newVersion.hasAttribute("data-is-new");
/** What the person just did. On a phone the last of these is alone, and the others keep their room and wait. */
const answers = [...savingMessages, newVersion, element("removed"), element("own-look-message"), skipped];
let answersByTime: HTMLElement[] = [];
const letOthersWait = () => {
  const isAsked = (message: HTMLElement) => !message.hidden && (![newVersion, skipped].includes(message) || message.hasAttribute("data-is-new"));
  const before = answersByTime.filter(isAsked);
  answersByTime = [...before, ...answers.filter((message) => isAsked(message) && !before.includes(message))];
  const last = isNarrow() ? answersByTime.findLast(isShown) : undefined;
  keepFocus(() => {
    for (const message of [...savingMessages, ...otherMessages, element("import-progress")]) message.toggleAttribute("data-waits", last !== undefined && message !== last);
  });
};
const makeRoomForMessages = () => {
  if (isPressed) return; // The collage must not move under a drag.
  letOthersWait();
  const isAlone = isNarrow() && !whatIsPicked();
  stage.toggleAttribute("data-one-message", isAlone);
  let height = isAlone ? 0 : Math.max(...[...savingMessages, ...otherMessages.filter(isWithSaving)].map((message) => message.offsetHeight)); // 0 while hidden.
  let roundHeight = isAlone ? 0 : element("photo-round").offsetHeight;
  if (isNarrow()) [height, roundHeight] = [Math.max(height, roundHeight), 0]; // One of them waits.
  savingRoomChanged ||= height !== savingRowHeight || roundHeight !== roundNoteHeight;
  savingRowHeight = height;
  roundNoteHeight = roundHeight;
  // However many lines they have. The way through photos has room of its own. Above the buttons of what is picked there is no more room to make.
  const others = isAlone ? [...savingMessages, ...otherMessages].filter(isShown) : whatIsPicked() ? [] : otherMessages.filter((message) => !isWithSaving(message) && message.id !== "photo-round" && isShown(message));
  otherMessagesTop = Math.max(0, ...others.map((message) => stage.clientHeight - message.offsetTop));
  stage.style.setProperty("--room-for-saving", `${savingRowHeight > 0 && !isNarrow() ? savingRowHeight + 10 : 0}px`);
  requestFrame();
};
/** The one message at the top. It waits while those from the bottom reach it, as on a small phone with large text. */
const mosaicFailed = element("mosaic-failed");
const letMosaicMessageWait = () => {
  if (mosaicFailed.hidden || !isShown(mosaicFailed)) return; // `hidden` first: the other works out the style of the whole page, in every step of a drag.
  const bottom = mosaicFailed.offsetTop + mosaicFailed.offsetHeight;
  mosaicFailed.toggleAttribute("data-waits", [...savingMessages, ...otherMessages].some((message) => isShown(message) && !message.hasAttribute("data-waits") && message.offsetTop < bottom));
};
const messageSizes = new ResizeObserver(makeRoomForMessages);
listenForPress((nowPressed) => {
  isPressed = nowPressed;
  library.goOnFindingFaces(); // The end of a press can be missed, and then nothing else says that it's over.
  alikePhotos.goOn();
  makeRoomForMessages();
  if (viewBeforeTyping) requestFrame();
});
for (const message of [...savingMessages, ...otherMessages, ...stage.querySelectorAll(":scope > [role=toolbar]")]) messageSizes.observe(message);
for (const id of ["text-words", "sticker-words"]) for (const type of ["focus", "blur"]) element(id).addEventListener(type, requestFrame);
addEventListener("resize", noteResize); // Also fires when only the pixel ratio changes.

// For the benchmark: open the page with ?stats to read the renderer's counters.
if (new URLSearchParams(location.search).has("stats")) Object.assign(window, { renderer, rendererStats: () => renderer.stats });

const photosAddedTwice = later<PhotosAddedTwice>(({ createPhotosAddedTwice }) => createPhotosAddedTwice(editing, library, () => freeform.kept, sayIfOthersAreHidden, keepFocus, announce), { noteAdding() {}, noteImported() {}, noteChange() {} }, ["noteImported"], ["noteAdding"]);
const keepingNotes = createKeepingNotes(keepFocus);
const { leave, noteChange: noteWhatIsLost } = createLeaving({
  async whenKept() {
    if (isHeldBack) return; // Nothing is kept before the collage is open, and what was opened so far is stored. Photos that were chosen meanwhile are asked about.
    await keeping.whenKept(isMoreComing);
    await keepPictureOfCollage();
    await keeping.whenKept(isMoreComing);
  },
  whatIsLost,
}, announce);
// Its tab may be closed next. While somebody edits, no time goes into this picture.
document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && !isLeaving && void keepPictureOfCollage());
let opensCopy = false;
const collageList = createCollageList({
  open(id) {
    opensCopy = false; // The other one was chosen after it.
    void leave(() => goTo(id));
  },
  copy: (id, name) => void copyCollage(id, name),
  delete: (collage) => keeping.deleteOther(collage),
  bringBack: (id) => keeping.bringBackOther(id),
}, announce);
const keeping = createCollageKeeping((id) => library.fileOf(id).name, placesToKeep, library.takeThumbnail, collageList.show, (state) => {
  keepingNotes.showState(state, keeping.inFile);
  // Writing fails without room, too. A storage that doesn't answer is something else.
  if (state.kind === "not kept" ? !state.waiting && !state.neverOpened : state.kind === "kept" && state.hasNoRoom) makeRoomForPhotos();
  if (saysWhenKept && state.kind === "kept" && state.partlyKept === 0 && !isMoreComing()) {
    saysWhenKept = false;
    announce(keepingNotes.showKept());
  }
  showKeptWithoutGraphics();
  askBeforeLosing();
}, (news) => announce(keepingNotes.showStorage(news)));
readFromKept(keeping.originalsOf);
const comeBack = bringBack();
decoder.prepare(); // It loads while the storage opens and the person chooses photos.
loadSections(comeBack, noteSections);
void sectionsReady.then(() => askForTools(noteTools));
void toolsReady.then(noteFacesToSort); // Groups that are open wait for people to be compared.
void comeBack.then(() => setTimeout(preparation.goOn, PREPARE_AFTER_MS));
void Promise.allSettled([comeBack, sectionsReady]).then(() => setTimeout(keepForLater, KEEP_FILES_AFTER_MS));
window.prepareToClose = prepareToClose;
const collageOpening = laterTool<CollageOpening>(({ createCollageOpening }) => createCollageOpening(() => keeping, comeBack, (then) => {
  opensCopy = false; // Like with another one from the list.
  return leave(then);
}, goTo, announce), { async open() {}, async openGiven() {} });
const openCollageFile = createCollageFileChoosing(() => askForTools(noteTools).then(() => collageOpening), async (file) => {
  if (!isLookFile(file)) return false;
  await comeBack;
  if (editing.choices.photoIds.length > 0) return false; // Its own button is beside the presets.
  await presetStrip.openLook(file);
  return true;
});

/** All parts that come later and that a kept collage is never shown without. They are loaded side by side. */
function untilShowable(choices: CollageChoices): Promise<unknown> | undefined {
  const parts = [...(choices.pages && !areToolsReady ? [askForTools(noteTools)] : []), ...(!lying() && needsLying(choices) ? [askForLying()] : [])];
  if (parts.length === 0) return undefined;
  isHeldBack = true;
  const noteWaiting = (isWaiting: boolean) => {
    isCollageWaiting = isWaiting;
    showPartMissing(); // It can have been about the part alone.
  };
  if (document.body.hasAttribute("data-opening")) noteWaiting(true); // Else the page began without it.
  return Promise.all(parts).then(() => {
    isHeldBack = false;
    if (isCollageWaiting) noteWaiting(false);
  });
}
const designOpening = createLaterDesign(({ createDesignOpening, createDesignPictures }) =>
  createDesignOpening(editing, comeBack, presetStrip.placedWell, createDesignPictures({ choices: () => editing.choices, library, renderer, photosWithFaces, draw: pictureWith }), announce, drawingOf, drawAnimeOfDesign));
const importSharing = createLaterCode(() => import("./sharing.ts"));
let sharing: Promise<void> | undefined;
/** Like the parts for saving, it comes once there are photos: without any, there is no Share. After a failure, the next call tries again. */
function loadSharing(): void {
  if (allPhotoIds().length === 0) return;
  sharing ??= Promise.all([sectionsReady, importSharing()]).then(([{ canShareCollageFile }, { createSharing }]) => {
    const canShare = canShareCollageFile();
    createSharing(editing, { canShare, send: () => void (canShare ? exporting.sendFile() : exporting.saveAsFile()) },
      () => editing.choices.animeStyles.length === 0 && allPhotoIds().some((id) => library.has(id) && library.fileOf(id).name.startsWith("anime-")), announce);
    element<HTMLButtonElement>("share").disabled = false;
  }).catch((error) => {
    console.warn("Share was not loaded:", error);
    sharing = undefined;
  });
}
addEventListener("online", loadSharing);
void comeBack.then(loadSharing);
countVisit();

/** Opens the collage of the last visit. */
async function bringBack(): Promise<void> {
  /** The page can have said so before the scripts were there. */
  const hasSaidOpening = () => element("status").textContent === OPENING;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const opened = await keeping.open(() => {
    timer = setTimeout(() => {
      element("opening").hidden = false;
      if (!hasSaidOpening()) announce(OPENING);
    }, Math.max(0, SAY_OPENING_AFTER_MS - performance.now()));
  }, openLate, {
    loadAhead({ hasPages }) {
      if (hasPages) void askForTools(noteTools);
    },
    untilShowable,
    sayNotLoaded() {
      clearTimeout(timer);
      return sayNotLoaded();
    },
    get wouldLose() {
      return wouldLose;
    },
    askAgain: library.askAgain,
    picturesNow() {
      const photos = [...reachablePhotoIds(editing.history), ...replacements.keys()].flatMap((id) => {
        const picture = library.has(id) ? library.pictureOf(id) : undefined; // One that is still being opened comes by itself.
        const faces = library.facesOf(id);
        return picture && !isStandIn(library.fileOf(id)) ? [{ id, file: library.fileOf(id), ...picture, ...(faces && { faces }) }] : [];
      });
      return [...photos, ...backgroundPictures.imagesNow()];
    },
  });
  clearTimeout(timer);
  const hasSaidSo = hasSaidOpening();
  element("opening").hidden = true;
  if (opened.choices || opened.otherCount > 0) isFirstCollage(); // It was here before anything noted it.
  if (!opened.choices) collageList.expect(opened.otherCount);
  document.body.removeAttribute("data-opening");
  element("before-start").textContent = "";
  if (opened.isStillOpening) for (const press of ["pointerdown", "keydown"]) addEventListener(press, () => (hasBegun = true), { capture: true, once: true });
  bringBackOpened(opened, hasSaidSo);
}

/** Since the page started without waiting any longer for the storage, the person pressed something. */
let hasBegun = false;
/** Photos were only in this window for a while, and a message said so. */
let saysWhenKept = false;

/** As when another script doesn't arrive. Files that wait for the collage have to be chosen again, but it doesn't come over something that the person has begun. */
function sayNotLoaded(): boolean {
  const isOpening = document.body.hasAttribute("data-opening");
  if (!isOpening && (hasBegun || choicesBeingRead > 0 || reachablePhotoIds(editing.history).size > 0)) return false;
  const openingFile = element<HTMLElementTagNameMap["ui-dialog"]>("open-file-dialog");
  if (openingFile.open) element("choose-again").hidden = openingFile.open = false;
  keepingNotes.hideWaiting();
  element("is-still-kept").hidden = element("not-loaded").hidden = false;
  askBeforeLosing();
  return true;
}

/** The storage answered after all. What the person has begun meanwhile stays, and is kept from now on, beside the last collage. */
function openLate(opened: OpenedWithPictures): (() => void) | undefined {
  if (isLeaving) return undefined;
  return () => {
    keepingNotes.hideWaiting();
    const hasPhotos = choicesBeingRead > 0 || reachablePhotoIds(editing.history).size > 0;
    saysWhenKept = !opened.inSecond && photoIdsOfAllPages(editing.choices).length > 0;
    if (!hasPhotos && !(hasBegun && opened.choices)) {
      bringBackOpened(opened, true);
      if (opened.inSecond) announce(keepingNotes.showSecond(opened.inSecond));
      return;
    }
    if (opened.choices) {
      void keeping.startAnew().then(() => keeping.listOthers());
      if (!opened.inSecond) announce(keepingNotes.offerLast(() => void leave(() => goTo(opened.collageId))));
    } else {
      const news = opened.collageId && keepingNotes.showOpened(opened); // Without an id the storage failed, which the next state tells.
      if (news) announce(news);
      keeping.listOthers();
    }
    if (opened.inSecond) announce(keepingNotes.showSecond(opened.inSecond));
    noteChange();
  };
}

function bringBackOpened(opened: StartedWith, hasSaidSo: boolean): void {
  const lostBackground = takeLostBackground(opened); // Before what is shown now is noted in its place.
  try {
    showOpened(opened);
  } catch (error) {
    console.warn("The last collage can’t be shown:", error);
    return void setAside("Your collage couldn’t be opened.");
  }
  const news = keepingNotes.showOpened({ ...opened, lostBackground });
  void exporting.tellCutOff(opened.choices ? photoIdsOfAllPages(opened.choices) : []);
  if (!opened.choices) keeping.listOthers();
  if (!library.isImporting) {
    if (news || hasSaidSo) announce(news || (opened.choices ? "Your collage is open" : "Add your photos"));
    return;
  }
  const sayPhotosAreComing = () => {
    hasAnnouncedComingBack = true;
    announce(news ? `${news} Your photos are still being opened.` : "Your collage is open. Its photos are still being opened.");
  };
  if (news || hasSaidSo) sayPhotosAreComing();
  setTimeout(() => {
    if (!isComingBack || !library.isImporting) return;
    isComingBackSlowly = true;
    if (!hasAnnouncedComingBack) sayPhotosAreComing();
    requestFrame();
  }, SAY_COMING_BACK_AFTER_MS);
}

/** Photos of the last collage that can't be shown now must stay stored, also when no other is left. */
function setAsideHidden(problem: string): boolean {
  const photoIds = allPhotoIds();
  if (photoIds.length === 0 || library.isImporting || library.silentIds.length > 0 || library.photosOf(photoIds).length > 0) return false;
  void setAside(problem);
  return true;
}

/** When no photo of the open page can be shown, another page is a better start. Returns what to say. */
function openPageThatShows(): string {
  const { choices } = editing;
  const shows = (index: number) => library.photosOf(choicesOfPage(choices, index).photoIds).length > 0;
  const open = openPageIndex(choices);
  const next = [...Array(pageCount(choices)).keys()].find(shows);
  if (choices.photoIds.length === 0 || shows(open) || next === undefined) return "";
  openPage(next);
  return `No photo on page ${open + 1} can be shown, so page ${next + 1} is open.`;
}

function sayIfOthersAreHidden(): void {
  setAsideHidden("The other photos of this collage can’t be shown now.");
}

/** The collage stays stored, and the page starts another one. */
async function setAside(problem: string): Promise<void> {
  isComingBack = false;
  const startedAnew = keeping.startAnew(); // First, or emptying the page would delete what is stored.
  editing.startFrom(startingChoices);
  announce(keepingNotes.showFailed(await startedAnew, problem));
  keeping.listOthers();
}

function showOpened({ choices, places, pictures, numbersUsed = 0 }: OpenedWithPictures): void {
  for (const each of [library, backgroundPictures]) each.countFrom(numbersUsed);
  if (choices) {
    const isImage = ({ id }: { readonly id: string }) => id.startsWith("image-");
    library.restore(pictures.filter((picture) => !isImage(picture)));
    for (const image of pictures.filter(isImage)) backgroundPictures.restore(image);
    isComingBack = true;
    layoutPlaces.open(choices, places);
    editing.startFrom(choices);
    textPanel.noteOpened(choices.texts);
  }
}

function openAgain(): void {
  location.replace(location.href.split("#")[0]!);
}

let graphicsStops = 0;

/** The graphics can stop at any time, as when the driver fails. The renderer draws again once they are back. */
function watchGraphics(): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  canvas.addEventListener("webglcontextlost", () => {
    graphicsStops++;
    isCareful = true;
    noteGraphicsFailure(whatGraphicsDid());
    timer ??= setTimeout(giveUp, GRAPHICS_COME_BACK_WITHIN_MS);
  });
  function giveUp(): void {
    // Browsers can wait with it until the page is in sight, as after the computer slept.
    if (document.hidden) return document.addEventListener("visibilitychange", () => {
      if (timer) timer = setTimeout(giveUp, GRAPHICS_COME_BACK_WITHIN_MS);
    }, { once: true });
    showKeptWithoutGraphics();
    element("graphics-stopped").hidden = false;
    askBeforeLosing();
    if (!wouldLose && mayOpenAgain()) openAgain();
  }
  canvas.addEventListener("webglcontextrestored", () => {
    clearTimeout(timer);
    timer = undefined;
    element("graphics-stopped").hidden = true;
  });
  // The previews, marks and texts are lost as well, and come back at other times.
  for (const [news, isLost] of [["webglcontextlost", true], ["contextlost", true], ["webglcontextrestored", false], ["contextrestored", false]] as const)
    addEventListener(news, ({ target }) => (target as HTMLElement).toggleAttribute?.("data-is-lost", isLost), { capture: true });
}

/** For whoever looks for the cause. It names no photo. */
function whatGraphicsDid(): string {
  const { background, patternOnTop, lightAndShadow } = editing.choices;
  const ahead = preparation.underway;
  return [
    `${Math.round(performance.now() / 1000)} s after the start`, ahead === undefined ? "drawing" : `getting part ${ahead + 1} ready`,
    `${allPhotoIds().length} photos`, `background ${background.kind}`, patternOnTop && "pattern on top", lightAndShadow && "light and shadow",
  ].filter(Boolean).join(", ");
}

function mayOpenAgain(): boolean {
  try {
    const last = Number(sessionStorage.getItem("graphics-tried"));
    sessionStorage.setItem("graphics-tried", String(Date.now()));
    return Date.now() - last > OPEN_AGAIN_ONCE_IN_MS;
  } catch {
    return false; // Without the storage it could go on for ever.
  }
}

function showKeptWithoutGraphics(): void {
  const hasCollage = photoIdsOfAllPages(editing.choices).length > 0;
  setText(element("graphics-stopped").querySelector("h1")!, hasCollage ? "Your collage can’t be drawn now" : "Quilto can’t draw now");
  setText(element("kept-without-graphics"), !hasCollage ? "Trying again usually helps." : keeping.isUnkept
    ? "Not everything about your collage is kept yet, so trying again now can lose a part of it."
    : "Your collage is kept, and trying again usually helps.");
}

/** Browsers refuse the graphics for some minutes after they failed. So this tries again, and the person doesn't have to. */
function waitForGraphics(reason: string): void {
  const failed = lastGraphicsFailure();
  const known = [reason && `The reason given: ${reason}`, failed && `They failed ${failed}.`].filter(Boolean).join(" ");
  setText(element("graphics-reason"), known);
  element("graphics-reason").hidden = !known;
  element("no-graphics").hidden = false;
  setInterval(() => {
    const gl = document.hidden ? null : document.createElement("canvas").getContext("webgl2");
    if (gl && !gl.isContextLost()) openAgain();
  }, TRY_GRAPHICS_EVERY_MS);
}

/** Light and shadow lies only on what is there. So then the page shows the checkerboard, and not the canvas. */
let isClearInLight = false;

function startRenderer(): Renderer {
  let reason = "";
  canvas.addEventListener("webglcontextcreationerror", (event) => (reason ||= (event as WebGLContextEvent).statusMessage));
  try {
    return createRenderer(canvas, {
      savesPower: isCareful,
      get showsCheckerboard() {
        return !isClearInLight;
      },
      onImproved: () => requestFrame(),
      drawSheet,
      onPatternReady: () => requestFrame(),
      onShapeReady: () => requestFrame(),
      onRest: () => requestFrame(),
      onRestored() {
        library.bringBackThumbnails();
        isBringingBack = true;
        backgroundPictures.showAgain();
        preparation.startAgain();
        tintsPreparation.startAgain();
        textPicking.drawAgain();
        presetStrip.drawAllAgain();
        sharperPhotos.postpone();
        requestFrame();
      },
    });
  } catch (error) {
    // Nothing after this runs, so the last collage stays as it is.
    // In the desktop app, another browser or its settings are no help.
    for (const words of document.querySelectorAll(window.smallCopies ? ".in-browser" : ".in-app")) words.remove();
    waitForGraphics(reason);
    throw error;
  }
}

function addToLibrary(files: readonly File[]): readonly string[] {
  if (!library.isImporting) othersChosen = noOtherFiles; // When all photos leave before they are open, nothing says that their import ended.
  return library.add(files);
}

function addPhotos(files: readonly File[]): void {
  isComingBack = false;
  keepingNotes.hideOpened();
  hideFilesNote();
  if (canvas.hidden) viewIsFitted = true; // An import in which nothing opened can leave it moved.
  const newIds = addToLibrary(files);
  photosAddedTwice.noteAdding(newIds, editing.choices.photoIds);
  const isFirst = editing.choices.photoIds.length === 0;
  const isEmpty = allPhotoIds().length === 0;
  isBeginning ||= isEmpty && editing.history.undoSteps.length === 0;
  choosesSize = isBeginning && isFirst && newIds.length === 1 ? newIds[0] : undefined;
  editing.change(`Add ${photoCountText(files.length)}`, { ...withSpacesFor(editing.choices, [...editing.choices.photoIds, ...newIds]), arrangement: freeform.kept, isMissingFine: false, ...(isEmpty && { animeStyles: [] }) });
  // New photos get them too, as they get the filters. What is for all photos already is for these as well.
  if (editing.choices.animeStyles.length > 0 && (!animeDue || animeDue.photoIds))
    animeDue = { styles: editing.choices.animeStyles, photoIds: [...(animeDue?.photoIds ?? []), ...newIds], ...(!animeDue && { step: editing.history.undoSteps.at(-1) }) };
  if (isFirst) {
    presetStrip.useWaitingLook();
    designOpening.useWaiting();
    loadSharing();
    notePlaced();
  }
  askForTools(noteTools);
  if (!presetStrip.isForYouComing(isBeginning)) pageSpreading.offer(); // Now, so that the collage doesn't move once all are there.
  textPicking.letStickersFollow();
  // Only here, because it goes through up to 200 steps and memory only grows by adding.
  library.keepOnly(new Set([...reachablePhotoIds(editing.history), ...replacements.keys()]));
  announce(`Adding ${photoCountText(files.length)}`);
  keepFocus(showScreen);
}

function showRemoved(text: string): void {
  removed.firstElementChild!.textContent = text;
  removed.hidden = allPhotoIds().length === 0; // On the start screen, Undo is at the top.
}

/** Its Undo would be for something else then. */
function hideRemoved(): void {
  if (!removed.hidden) keepFocus(() => (removed.hidden = true));
}

/** Once the file is read. Until then the photo stays. */
function replacePhoto(photoId: string, file: File): void {
  isComingBack = false;
  keepingNotes.hideOpened();
  hideFilesNote();
  for (const [newId, goneId] of replacements) if (goneId === photoId) replacements.delete(newId); // Another choice for the same place.
  replacements.set(addToLibrary([file])[0]!, photoId);
  loadPhotos();
  library.keepOnly(new Set([...reachablePhotoIds(editing.history), ...replacements.keys()]));
  announce("Replacing the photo");
  showScreen();
  requestFrame();
}

/** Returns false when somebody is typing. */
function finishPainted(): boolean {
  const comingIds = paintedIds.filter((id) => replacements.has(id)); // Without those that couldn't be opened.
  if (comingIds.length === 0) onPainted();
  if (comingIds.length === 0 || !comingIds.every(library.hasThumbnail)) return true;
  if (arePaintedKept === false) {
    arePaintedKept = "asked";
    void keeping.keepComing(comingIds).then(() => {
      arePaintedKept = true;
      requestFrame();
    });
  }
  if (arePaintedKept !== true) return true;
  if (!textPanel.pauseTyping()) return false;
  const newIds = new Map(comingIds.map((newId) => [replacements.get(newId)!, newId]));
  paintedIds = [];
  const shapes = new Map(library.photosOf([...newIds.keys()]).map(({ id, width, height }) => [id, width / height]));
  const drawn = (choices: CollageChoices) => ({ ...renamePhotos({ ...choices, arrangement: freeform.kept }, newIds, (id) => shapes.get(id)), ...(painting.over && { animeStyles: animeStylesIn(painting.over) }) });
  // Undo takes back what the styles came with, and them with it.
  if (painting.step && painting.step === editing.history.undoSteps.at(-1) && !editing.history.gesture) editing.correct(drawn);
  else editing.change(painting.label ?? "Turn into anime", drawn(editing.choices));
  for (const [goneId, newId] of newIds) {
    replacements.delete(newId);
    replaced.add(newId);
    if (cameFromAllPhotos === goneId) cameFromAllPhotos = newId;
    allPhotos.noteReplaced(goneId, newId);
    picking.noteReplaced(goneId, newId);
  }
  onPainted();
  return true;
}

/** Puts new photos that can be shown now in their places. */
function finishReplacing(): void {
  if (isPressed) return; // The next frame after it tries again.
  if (!finishPainted()) return;
  let captionWent = false;
  for (const [newId, goneId] of replacements) {
    if (paintedIds.includes(newId) || !library.hasThumbnail(newId)) continue;
    if (!textPanel.pauseTyping()) return;
    replacements.delete(newId);
    const page = pageWithPhoto(editing.choices, goneId);
    if (page >= 0) openPage(page); // Another one can have been opened meanwhile.
    if (page < 0) { // Removed meanwhile.
      askBeforeLosing();
      continue;
    }
    const shown = library.photosOf(editing.choices.photoIds).find(({ id }) => id === goneId); // It can still be on its way itself.
    const hadCaption = goneId in editing.choices.captions;
    editing.change("Replace photo", photoReplaced({ ...editing.choices, arrangement: freeform.kept }, goneId, newId, shown && shown.width / shown.height));
    replaced.add(newId);
    if (cameFromAllPhotos === goneId) cameFromAllPhotos = newId; // The way back stays.
    allPhotos.noteReplaced(goneId, newId);
    picking.noteReplaced(goneId, newId);
    announce(hadCaption ? "Photo replaced. Its caption is gone, Undo brings both back." : "Photo replaced");
    captionWent ||= hadCaption;
  }
  if (captionWent) {
    removed.firstElementChild!.textContent = "The caption went with the old photo";
    removed.hidden = false;
  }
}

const photosKeptSmall = () => photoIdsOfAllPages(editing.choices).filter((id) => isStandIn(library.fileOf(id)) && !library.isAbsent(id));

/** These photos have their originals now. */
function finishPhotos(completedIds: readonly string[]): void {
  for (const id of completedIds) keeping.addOriginal(id, library.fileOf(id));
  loadPhotos(); // Some may have been unreadable.
  exporting.noteChange();
  layoutChanged = true;
  requestFrame();
  sharperPhotos.tryAgain();
  backgroundPictures.showAgain();
  const photoIds = allPhotoIds();
  const visible = new Set(library.photosOf(photoIds).map(({ id }) => id));
  const namesOf = (ids: readonly string[]) => ids.map((id) => library.fileOf(id).name);
  announce(keepingNotes.showCompleted(completedIds.length, namesOf(photoIds.filter(library.isAbsent)), namesOf(photosKeptSmall().filter((id) => visible.has(id))), namesOf(photoIds.filter((id) => !visible.has(id) && !library.isAbsent(id)))));
}

/** Nobody knows whether a silent one ever comes. */
function isReplacementComing(): boolean {
  const silentIds = library.silentIds;
  return [...replacements.keys()].some((id) => !silentIds.includes(id));
}

/** Whether files are being opened that will be in the collage. What comes back is stored already. */
function isMoreComing(): boolean {
  return choicesBeingRead > 0 || (library.isImporting && !isComingBack) || isReplacementComing() || backgroundPanel.isOpening;
}

function whatIsLost(): string {
  const picture = exporting.isSaving ? "Your collage is still being saved as a file, and leaving stops that." : "";
  const photos = photoIdsOfAllPages(editing.choices).length > 0 ? lossIn(keeping.state) : "";
  const count = library.silentIds.length;
  const silent = count > 0 ? `${photoCountText(count)} ${count === 1 ? "hasn’t" : "haven’t"} arrived yet, so ${count === 1 ? "it" : "they"} would be missing.` : "";
  return [picture, silent, photos].filter(Boolean).join(" ");
}

/** For the list of kept collages. Not while something isn't on screen yet: the list shows the first photos then. */
function keepPictureOfCollage(): Promise<void> {
  return keeping.keepPicture(async () => {
    if (library.isImporting || isBringingBack || editing.history.gesture || layoutChanged || cropsChanged || isMosaicDue || matchedPhotos.isDue(allPhotoIds(), editing.choices.matching)) return undefined;
    if (openPageIndex(editing.choices) > 0) return pictureOfPage(choicesOfPage(editing.choices, 0));
    const { ids, placements, angles, tints } = drawn;
    const collage = collageNow();
    return collagePicture({ ...captionsNow(), collage, placements, angles }, frameNow(), editing.choices.lightAndShadow, stickersOnPage(editing.choices), textsOnPage(editing.choices), (width, height) =>
      loadPattern(collage.patternOnTop).then(() => renderer.drawApart(width, height, collage, ids, placements, angles, ids.map((id) => cropOf(id)), ids.map(ownAdjustmentsOf), tints, ids.map(matchedPhotos.matchOf)), () => undefined));
  });
}

/** Where the photos of any page are. */
function placedPage(page: CollageChoices) {
  const photos = photosInPlaces(library.photosOf(photoIdsOnPage(page)), page);
  const places = createLayoutPlaces();
  const { before = [], after = [] } = editing.choices.pages ?? {};
  places.open(page, [...before, ...after].find(({ photoIds }) => photoIds === page.photoIds)?.places);
  const isOpen = page.photoIds === editing.choices.photoIds;
  const arrangement = !page.isFreeform ? undefined : isOpen ? freeform.arrangement : page.arrangement;
  const collage = collageFrom(page, photos.length);
  const placed = isOpen && drawn.photoCount === photos.length ? { ...drawn, photoIds: drawn.ids } : arrangement ? withComing(placeTiles(arrangement, collage.canvas), page, photos) : places.place(photos, page);
  return { arrangement, collage, placed };
}

/** Small, as in the list of collages. A photomosaic has its photos in their order until its page was open. */
async function pictureOfPage(page: CollageChoices): Promise<Blob | undefined> {
  await loadTextFonts([...textsOnPage(page), ...captionsAsText(captionsIn(page, photoIdsOnPage(page)))]).catch(() => {}); // Another font has other lines, and a title can leave the photos more or less room.
  const { arrangement, collage, placed: { photoIds: ids, placements, angles, tints } } = placedPage(page);
  const outline = arrangement ? arrangement.outline ?? "rectangle" : outlineOf(collage);
  return pictureWith(page, { ...collage, outline }, { photoIds: ids, placements, angles, tints });
}

function pictureWith(page: CollageChoices, collage: Collage, { photoIds: ids, placements, angles, tints }: TilePlacements, longerSide?: number): Promise<Blob | undefined> {
  return collagePicture({ ...captionsIn(page, ids), faces: [], collage, placements, angles }, frameIn(page), page.lightAndShadow, stickersOnPage(page), textsOnPage(page), (width, height) =>
    loadPattern(collage.patternOnTop).catch(() => {}).then(() => // It is shown without it then.
      renderer.drawApart(width, height, collage, ids, placements, angles, ids.map((id) => cropOf(id, page.crops, page)), ids.map((id) => adjustmentsOnPage(page, id)), tints, ids.map(matchedPhotos.matchOf))), longerSide);
}

/** The copy opens at once, unless the person went on with something else meanwhile. Then it is in the list. */
async function copyCollage(id: string, name: string): Promise<void> {
  opensCopy = true;
  const copy = await keeping.copyOther(id);
  if (!copy.id) announce(keepingNotes.showNotCopied(name, copy.hasNoRoom));
  else if (opensCopy && document.body.hasAttribute("data-empty") && !isMoreComing()) void leave(() => goTo(copy.id, true));
  else announce(`The copy of ${name} is in “Your collages”`);
}

/** To a kept collage, or to a new one. The page starts again, so nothing of this one can get into the other. */
function goTo(collageId?: string, isNewCopy = false): void {
  isLeaving = true; // The person was asked already.
  askBeforeLosing();
  keeping.leaveFor(collageId, isNewCopy);
}

function stepBack(): void {
  const { awaited } = textPanel;
  if (textPanel.giveUpLastFont()) return afterStep(`Undone: ${awaited}`);
  textPanel.giveUpFonts();
  const { undoSteps, gesture } = editing.history;
  if (!canUndo(editing.history)) return;
  const label = gesture && gesture.state !== editing.choices ? gesture.label : undoSteps.at(-1)!.label;
  settlePicked();
  editing.undo();
  backgroundPanel.stopOpening();
  afterStep(`Undone: ${label}`);
}

function stepForward(): void {
  if (!canRedo(editing.history)) return;
  textPanel.giveUpFonts();
  const { label } = editing.history.redoSteps.at(-1)!;
  settlePicked();
  editing.redo();
  backgroundPanel.stopOpening();
  afterStep(`Redone: ${label}`);
}

function settlePicked(): void {
  textPanel.stopTyping();
  textPicking.settle();
  picking.settle();
}

function afterStep(text: string): void {
  keepFocus(showScreen);
  announceStep(text);
}

/** What had the keyboard focus when a drag began. */
let focusedBeforeDrag: Element | null | undefined;
/**
 * Moves the keyboard focus to the collage or the start screen if `change` hides or turns off what had it. During a drag it waits for the end:
 * asking whether something is shown works out the style of the whole page, which takes longer than all the rest of a step.
 */
function keepFocus(change: () => void): void {
  const hasLostFocus = document.activeElement === null || document.activeElement === document.body;
  const focused = (hasLostFocus && focusedBeforeDrag) || document.activeElement;
  change();
  if (isDragging() || picking.isCarrying) return void (focusedBeforeDrag ??= focused);
  focusedBeforeDrag = undefined;
  if (focused instanceof HTMLElement && focused !== document.body && ((focused.isConnected && (!isShown(focused) || getComputedStyle(focused).visibility === "hidden")) || focused.matches(":disabled")))
    (canvas.hidden ? document.querySelector<HTMLElement>("#empty .choices button")! : canvas.inert ? element(allPhotos.isLooking ? "photo-look" : "photo-list") : canvas).focus({ preventScroll: true });
}

function pan(dx: number, dy: number): void {
  if (canvas.hidden || allPhotos.isOpen || (dx === 0 && dy === 0)) return;
  view = panView(view, dx, dy);
  viewIsFitted = false;
  keepView();
  viewMoved = true;
  requestFrame();
}

/** A collage that is larger than its place moves no farther than to its ends, and one that a drag took farther only comes back. */
function scroll(dx: number, dy: number): void {
  if (viewIsFitted) return;
  const { scale, offsetX, offsetY } = ofWhole(view), { width, height } = wholeCanvas(collageNow()), free = freeArea(roomForMessages());
  const within = (offset: number, by: number, size: number, start: number, room: number) =>
    size <= room * 1.001 ? 0 : Math.min(Math.max(start, offset), Math.max(Math.min(start + room - size, offset), offset + by)) - offset;
  pan(within(offsetX, dx, width * scale, free.x, free.width), within(offsetY, dy, height * scale, free.y, free.height));
}

function zoom(factor: number, at: Point = { x: stage.clientWidth / 2, y: stage.clientHeight / 2 }): void {
  if (canvas.hidden || allPhotos.isOpen) return;
  view = zoomViewAt(view, at, factor, { min: fittedView().scale / 4, max: CLOSEST_SCALE });
  viewIsFitted = false;
  keepView();
  viewMoved = true;
  requestFrame();
}

function fit(): void {
  viewIsFitted = true;
  keepView();
  requestFrame();
}

function onLook(by: "preset" | "shuffle"): void {
  if (by === "preset") notePlaced();
  showNewLook();
  textPicking.letStickersFollow();
}

/** Photos are somewhere else then, so the part from before shows little of the new look. Whoever is at one photo stays there. */
function showNewLook(): void {
  everybodyNote.noteNewLook();
  if (!picking.pickedId) fit();
}

/**
 * Shows the whole canvas. The bottom stays free for the photo toolbar and messages, so they never cover the collage.
 * A message about saving can come on top of those. It gets its room at once, so picking a photo moves nothing.
 */
function fittedView(rowsHeight = heightOfRows()): View {
  const whole = wholeCanvas(collageNow()), room = roomForMessages();
  const fitted = (messagesHeight: number, rowsHeight: number) => {
    const free = freeArea(messagesHeight, rowsHeight);
    const { scale, offsetX, offsetY } = fitView(whole, free, 0);
    return { scale, offsetX: offsetX + free.x, offsetY: offsetY + free.y };
  };
  if (isNarrow() && room + rowsHeight > PHONE_MESSAGES_ROOM) { // Messages that don't reach the collage leave it where it is.
    const usual = fitted(PHONE_MESSAGES_ROOM, 0);
    if (usual.offsetY + whole.height * usual.scale <= stageSize().height - room - rowsHeight) return fromWhole(usual);
  }
  return fromWhole(fitted(room, rowsHeight));
}

function isNarrow(): boolean {
  return stageSize().width < 600;
}

/** The view is of what a frame has inside. This is of the frame and all around it. */
function ofWhole({ scale, offsetX, offsetY }: View): View {
  const { x, y } = collageNow().within ?? { x: 0, y: 0 };
  return { scale, offsetX: offsetX - x * scale, offsetY: offsetY - y * scale };
}

function fromWhole({ scale, offsetX, offsetY }: View): View {
  const { x, y } = collageNow().within ?? { x: 0, y: 0 };
  return { scale, offsetX: offsetX + x * scale, offsetY: offsetY + y * scale };
}

let sizeInDrag: { readonly width: number; readonly height: number } | undefined;
/** During a drag it is asked for only once, because that works out the style and the places of the whole page. */
function stageSize() {
  if (!(isDragging() || picking.isCarrying) || stageResized) sizeInDrag = undefined;
  return (sizeInDrag ??= { width: stage.clientWidth, height: stage.clientHeight });
}

/** The part of the canvas area that no toolbar or message covers. */
function freeArea(messagesHeight: number, rowsHeight = heightOfRows()) {
  const { width, height } = stageSize();
  const side = width < 600 ? 16 : 28;
  const bottom = messagesHeight + rowsHeight;
  return { x: side, y: side, width: width - side * 2, height: height - side - bottom };
}

/** Of the messages above the usual ones: about saving, and the one that leads through photos. */
function heightOfRows(): number {
  return [savingRowHeight, roundNoteHeight].reduce((sum, height) => sum + (height > 0 ? height + 10 : 0), 0);
}

/** For the photo toolbar and all other messages. */
function roomForMessages(): number {
  if (document.body.hasAttribute("data-keyboard")) return 16; // There are none.
  // On a phone some messages take several lines.
  return isNarrow() ? Math.max(PHONE_MESSAGES_ROOM, Math.min(otherMessagesTop + 8, stageSize().height / 2)) : 88;
}

/** Shows a small photo larger and one outside the window in it, until `goBack`. */
function comeCloser(photoId: string): void {
  if (viewIsFitted) view = fittedView();
  const { x, y, width, height, angle } = boxOf(photoId)!;
  const [free, turn] = [freeArea(roomForMessages()), (angle * Math.PI) / 180];
  const [cos, sin] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
  const part = Math.max((width * cos + height * sin) / free.width, (width * sin + height * cos) / free.height);
  const middle = { x: x + width / 2, y: y + height / 2 };
  const isInView = middle.x > free.x && middle.y > free.y && middle.x < free.x + free.width && middle.y < free.y + free.height;
  const isSmall = part < CROPPED_PART / 2;
  if (!isSmall && isInView) return;
  viewBeforeCropping = { view, isFitted: viewIsFitted };
  const closer = zoomViewAt(view, middle, isSmall ? CROPPED_PART / part : 1, { min: view.scale, max: CLOSEST_SCALE });
  view = panView(closer, free.x + free.width / 2 - middle.x, free.y + free.height / 2 - middle.y);
  viewIsFitted = false;
}

/** Moves the view no more than needed for this box to be in the free part as a whole, and zooms out only when it is too large for that. */
function withInSight(view: View, { x, y, width, height, angle }: ScreenBox, free: ReturnType<typeof freeArea>): View {
  const middle = { x: x + width / 2, y: y + height / 2 }, turn = (angle * Math.PI) / 180;
  const [cos, sin] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
  const [across, down] = [width * cos + height * sin, width * sin + height * cos];
  const factor = Math.min(1, free.width / across, free.height / down);
  const outside = (middle: number, size: number, from: number, area: number) => Math.max(0, from - (middle - size / 2)) + Math.min(0, from + area - (middle + size / 2));
  return panView(
    zoomViewAt(view, middle, factor, { min: 0, max: CLOSEST_SCALE }),
    outside(middle.x, across * factor, free.x, free.width), outside(middle.y, down * factor, free.y, free.height),
  );
}

const isWriting = () => document.activeElement === element("text-words") || document.activeElement === element("sticker-words");

function keepView(): void {
  viewBeforeTyping = undefined;
  personMovedView = isWriting();
}

/** Moves the view as little as needed for the text that is being typed to be in sight, and back afterwards. */
function followTyping(): void {
  if (!isWriting()) {
    personMovedView = false;
    if (!viewBeforeTyping || (isPressed && !textPicking.isCarrying)) return; // Nothing may move under a finger.
    if (!textPicking.isCarrying) view = viewBeforeTyping;
    viewBeforeTyping = undefined;
    return;
  }
  if (viewIsFitted || personMovedView || isPressed) return;
  viewBeforeTyping ??= view;
  const box = textPicking.boxIn(viewBeforeTyping);
  if (box) view = withInSight(viewBeforeTyping, box, freeArea(roomForMessages()));
}

function goBack(): void {
  if (viewBeforeCropping) ({ view, isFitted: viewIsFitted } = viewBeforeCropping);
  viewBeforeCropping = undefined;
}

/** Also for a pattern whose colors follow a picture that is there only now. */
function sendBackground(): void {
  const { background, patternOnTop } = collageNow();
  renderer.setBackground(background, patternOnTop);
  loadPatternNow();
}

/** Without a connection it stays out until the next change, and the panel says so. */
function loadPatternNow(): void {
  void loadPattern(editing.choices.patternOnTop).then(() => backgroundPanel.sayPatternLoaded(true), () => backgroundPanel.sayPatternLoaded(false));
}

/** The photos stay as they are, so this can follow a slider. */
function showBackground(): void {
  sendBackground();
  backgroundPictures.show(editing.choices.background);
  findEdge();
}

function findEdge(): void {
  const { background } = editing.choices;
  // What the sliders set doesn't matter, and going through a photo's pixels at every step takes time.
  const colors = JSON.stringify({ ...background, angle: 0, radius: 0, spacing: 0, size: 0, blur: 0, grain: 0 });
  if (colors === edgeFoundFor) return;
  edgeFoundFor = colors;
  element("collage-edge").hidden = !blendsWithPage(background, backgroundPictures.sampleOf(background)?.pixels, pageColor);
}

/** With the title that is about to be typed, so the photos don't move at its first letter. */
function shownChoices(): CollageChoices {
  const { waitingTitle } = textPicking;
  const { choices } = editing;
  return waitingTitle ? fitting.fittedToSpace({ ...choices, texts: [...choices.texts, waitingTitle] }, choices) : choices;
}

/** Its cells are too small for words. Until the first one is made, the layout from before is still drawn. */
const isMosaicDrawn = () => drawn.ids.length > drawn.photoCount;
/** A shape cuts photos where their captions would be. */
const showsCaptions = () => !isMosaicDrawn() && !shapeIn(shownChoices());

function captionsNow() {
  return {
    ...captionsWithoutFaces(),
    faces: drawn.ids.map((id, index) => {
      const photo = captionOnPage(editing.choices, id) && showsCaptions() ? photoWith(id) : undefined;
      return photo && facesForCaption(placedNow(), photo, index, library.facesOf(id) ?? []);
    }),
  };
}

function captionsWithoutFaces() {
  const choices = shownChoices();
  return captionsIn(showsCaptions() ? choices : { ...choices, captions: {} }, drawn.ids);
}

function captionFontNow() {
  return captionFont(editing.choices.captionLook?.font, textsOf(shownChoices()));
}

/** Whether captions can go under the photos: not in Circles, Honeycomb, a shape and a photomosaic. */
function canHaveStrips(): boolean {
  return drawn.outline === "rectangle" && showsCaptions();
}

/** A slider or a photo is dragged. */
function isDragging(): boolean {
  const { gesture } = editing.history;
  return gesture !== null && !isTyping(gesture.label);
}

/** The same object until a strip changes. Each step of a drag asks for them many times. */
function captionStripsNow(): CaptionStrips | undefined {
  const choices = shownChoices();
  const { captions, captionLook, photoStyle, background } = choices;
  if (!canHaveStrips() || !captionsGoUnder(choices) || Object.keys(captions).length === 0) return (stripsMade = undefined);
  const madeFrom = [captions, drawn, captionFontNow(), captionLook?.size, photoStyle, background, loadedFileCount()];
  const before = stripsMade;
  if (before && !(before.staysInPlace && !isDragging()) && madeFrom.every((value, i) => value === before.madeFrom[i])) return before.strips;
  const staysInPlace = isDragging() && before?.madeFrom[0] === captions && isSame(before.ids, drawn.ids);
  const dragged = captionsShown && draggedPhoto();
  const collage = { ...collageFrom(choices, drawn.photoCount), outline: drawn.outline };
  const sizeGroups = staysInPlace && captionsShown ? sizeGroupsOf(captionsShown) : undefined;
  const next = staysInPlace && dragged && captionsShown!.collage.captionStrips
    ? stripsInDrag(captionsShown!, dragged.index, dragged.tile)
    : captionStrips({ ...captionsWithoutFaces(), faces: [], collage, placements: drawn.placements, angles: drawn.angles, sizeGroups }, staysInPlace ? before!.strips : undefined);
  const isAsBefore = before && isSame(next.color, before.strips.color) && (["heights", "sizes"] as const).every((name) => isSame(Array.from(next[name]), Array.from(before.strips[name])));
  const strips = isAsBefore ? before.strips : next;
  stripsMade = { strips, ids: drawn.ids, staysInPlace, madeFrom };
  return strips;
}

/** The same object until something about them changes. None while a photo is cropped, which is over everything. */
function shownCaptions(): ShownCaptions | undefined {
  const { captions, captionLook, crops } = editing.choices;
  if (cropping.photoId !== undefined || !showsCaptions() || !drawn.ids.some((id) => captionOnPage(editing.choices, id))) return (captionsShown = undefined);
  const strips = captionStripsNow();
  const isSamePhotos = captionsShown?.ids.length === drawn.ids.length && drawn.ids.every((id, i) => id === captionsShown!.ids[i]);
  const isSameCaptions = captionsShown && isSamePhotos && captionsShown.madeFrom[0] === captions;
  if (captionsShown && isSameCaptions && draggedPhoto()) return captionsShown; // The others find their places when the drag ends.
  const madeFrom = [captions, drawn, crops, captionFontNow(), captionLook, strips, timesFacesCame, shownChoices().collageFrame];
  if (!captionsShown || (captionsShown.staysInPlace && !isDragging()) || madeFrom.some((value, i) => value !== captionsShown!.madeFrom[i])) {
    const staysInPlace = isDragging() && Boolean(isSameCaptions);
    captionsShown = { ...captionsNow(), staysInPlace, sizeGroups: staysInPlace ? sizeGroupsOf(captionsShown!) : undefined, ids: drawn.ids, collage: collageNow(), placements: drawn.placements, angles: drawn.angles, madeFrom };
  }
  return captionsShown;
}

/** The photo that is moved, resized or turned in Freeform. */
function draggedPhoto(): DraggedPhoto | undefined {
  const { choices, history: { gesture } } = editing;
  const index = picking.pickedId === undefined ? undefined : drawn.indexes.get(picking.pickedId);
  if (!gesture || !choices.isFreeform || index === undefined || choices.arrangement === gesture.state.arrangement) return undefined;
  const [x, y, width, height] = drawn.placements.subarray(index * 4, index * 4 + 4) as unknown as [number, number, number, number];
  return { index, tile: { x: x + width / 2, y: y + height / 2, width, height, angle: drawn.angles[index]! } };
}

function collageNow() {
  const captionStrips = captionStripsNow();
  return { ...collageFrom(shownChoices(), drawn.photoCount), outline: drawn.outline, ...(captionStrips && { captionStrips }) };
}

function isZoomedIn(): boolean {
  return view.scale > fittedView(0).scale * 1.001; // Messages that take room don't zoom in.
}

/** For a text or a sticker that comes over from a page beside this one: opens that page and picks it there. */
function openPageOfThing({ x, y }: Point): boolean {
  const { texts, stickers } = thingsFromBeside(editing.choices), { canvas } = collageNow();
  const [across, down] = [(x - view.offsetX) / view.scale, (y - view.offsetY) / view.scale];
  const isAt = (frame: { x: number; y: number; width: number; height: number }) => Math.abs(across - frame.x) <= frame.width / 2 && Math.abs(down - frame.y) <= frame.height / 2;
  const thing = texts.findLast((text) => isAt(textFrame(text, canvas))) ?? stickers.findLast((sticker) => isAt(stickerFrame(sticker, canvas)));
  if (!thing) return false;
  openPage(openPageIndex(editing.choices) + (thing.x < 0.5 ? -1 : 1));
  showNewPlaces();
  textPicking.pick(thing.id);
  return true;
}

/** Small photos have small targets, so a point between photos counts for the one next to it. */
function idAt(point: Point): string | undefined {
  const index = indexAt(point);
  const id = index === undefined ? undefined : drawn.ids[index];
  // One that comes over is picked on its own page. While photos are laid in a shape, those of the page before can still be there.
  return id !== undefined && editing.choices.photoIds.includes(id) ? id : undefined;
}

/** How far outside of the shape that cuts all photos a point is, in pixels of the screen. */
function outsideShape(): (at: Point) => number {
  const figures = figuresOf(collageNow());
  return ({ x, y }) => figures ? outsideFigures(figures, (x - view.offsetX) / view.scale, (y - view.offsetY) / view.scale) * view.scale : -Infinity;
}

function indexAt({ x, y }: Point): number | undefined {
  const { canvas } = collageNow();
  if (outsideShape()({ x, y }) > NEAR_PHOTO) return undefined;
  const arrangement = editing.choices.isFreeform ? freeform.arrangement : null;
  // One that comes over from the page before is over the others, and in no arrangement of this one.
  if (arrangement && hasComingPhoto()) {
    const last = drawn.ids.length - 1;
    if (photoIndexAt(drawn.placements.subarray(last * 4), view, { x, y }, drawn.angles.subarray(last), drawn.outline) === 0) return last;
  }
  const reach = Math.min(NEAR_PHOTO, (collageNow().gap * view.scale) / 2 + 1);
  for (const [dx, dy] of [[0, 0], [-reach, 0], [reach, 0], [0, -reach], [0, reach]] as const) {
    const at = { x: x + dx, y: y + dy };
    const index = arrangement ? drawn.indexes.get(tileAt(arrangement, canvas, view, at) ?? "") ?? -1 : photoIndexAt(drawn.placements, view, at, drawn.angles, drawn.outline);
    if (index >= 0 && index < drawn.ids.length) return index;
  }
  return undefined;
}

function boxOf(photoId: string): ScreenBox | undefined {
  const index = drawn.indexes.get(photoId);
  return index === undefined ? undefined : tileOnScreen(index);
}

function tileOnScreen(index: number): ScreenBox {
  return onScreen(drawn.placements.subarray(index * 4, index * 4 + 4), drawn.angles[index]!);
}

function onScreen(placement: ArrayLike<number>, angle: number): ScreenBox {
  const [x, y, width, height] = Array.from(placement) as [number, number, number, number];
  return { x: x * view.scale + view.offsetX, y: y * view.scale + view.offsetY, width: width * view.scale, height: height * view.scale, angle };
}

function photoOf(photoId: string) {
  return library.photosOf(idsOnPage(editing.choices)).find(({ id }) => id === photoId);
}

const ownAdjustmentsOf = (photoId: string) => adjustmentsOnPage(editing.choices, photoId);

/** What the person chose, and only without that where the faces are. So faces that are found later never move it. */
function cropOf(photoId: string, chosen = editing.choices.crops, page = editing.choices): PhotoCrop | undefined {
  const photo = library.has(photoId) ? library.photosOf([photoId])[0] : undefined; // It can be one of the page before.
  return cropIn({ ...page, crops: chosen }, photoId, library.facesOf(photoId), photo);
}

function photoWith(photoId: string, chosen = editing.choices.crops): Photo | undefined {
  const [photo, crop] = [photoOf(photoId), cropOf(photoId, chosen)];
  return photo && crop ? { ...photo, crop } : photo;
}

const placedNow = (): PlacedPhotos => ({ collage: collageNow(), placements: drawn.placements, angles: drawn.angles });
const photoPlacementOf = (index: number) => photoPlacementIn(placedNow(), index);

/** Where all of the photo would be, also what is cut off. */
function wholePlacementOf(photoId: string): [number, number, number, number] | undefined {
  const [photo, index] = [photoWith(photoId), drawn.indexes.get(photoId)];
  return photo && index !== undefined ? wholePlacementIn(placedNow(), photo, index) : undefined;
}

const tileArea = (index: number): Area => tileAreaOf(drawn, index);

/** Where a slow zoom begins: the largest face, or else the largest photo. In a photomosaic, the photos in its middle. */
function videoFocus(): Area {
  const { width, height } = collageNow().canvas;
  if (photomosaicIn(editing.choices) || drawn.ids.length === 0) return { left: width / 2, right: width / 2, top: height / 2, bottom: height / 2 };
  const faces = facesOnCollage();
  const sizeOf = ({ left, right, top, bottom }: Area) => (right - left) * (bottom - top);
  return (faces.length > 0 ? faces : drawn.ids.map((_, i) => tileArea(i))).reduce((largest, area) => (sizeOf(area) > sizeOf(largest) + 1 ? area : largest));
}

/** None in a photomosaic: thousands of small ones are everywhere. */
const facesOnCollage = (): Area[] => photomosaicIn(editing.choices) ? [] : drawn.ids.flatMap((_, index) => facesAt(index));

const withMarksBesideFaces = createMarksBesideFaces({
  get count() {
    return photomosaicIn(editing.choices) ? 0 : drawn.ids.length;
  },
  tileAt: tileArea,
  facesAt: (index) => facesAt(index),
  get madeFrom() {
    return [drawn, editing.choices.crops, timesFacesCame];
  },
});

/** Its marks give way to faces. */
function frameNow(choices = editing.choices): DrawnFrame | undefined {
  const frame = frameIn(choices);
  return frame && withMarksBesideFaces(frame, wholeCanvas(collageNow()));
}

/** Where found faces of the photo at this index can be seen, in canvas pixels. */
function facesAt(index: number, faces = library.facesOf(drawn.ids[index]!)): Area[] {
  const photo = faces?.length ? photoWith(drawn.ids[index]!) : undefined;
  return faces && photo ? facesIn(placedNow(), photo, index, faces) : [];
}

/** As `facesOnCollage`, with how bright each is. */
function facesInLight(): FaceInLight[] {
  const { x, y } = collageNow().within ?? { x: 0, y: 0 };
  return photomosaicIn(editing.choices) ? [] : drawn.ids.flatMap((id, index) => {
    const sample = library.pictureOf(id)?.sample;
    return (library.facesOf(id) ?? []).flatMap((face) => facesAt(index, [face]).map((area) => ({
      area: { left: area.left + x, right: area.right + x, top: area.top + y, bottom: area.bottom + y }, ...tonesOf(sample, face),
    })));
  });
}

function reveal(photoId: string): void {
  const box = boxOf(photoId)!;
  const radians = (box.angle * Math.PI) / 180;
  const [cos, sin] = [Math.abs(Math.cos(radians)), Math.abs(Math.sin(radians))];
  const [width, height] = [box.width * cos + box.height * sin, box.width * sin + box.height * cos];
  const { x, y } = middleOf(box);
  const outside = (start: number, size: number, area: number) =>
    start < 0 || size > area ? -start : Math.min(0, area - start - size);
  pan(outside(x - width / 2, width, stage.clientWidth), outside(y - height / 2, height, stage.clientHeight));
}

/** The open one of the settings before another panel. */
let sectionBefore: HTMLDetailsElement | undefined;

/** Only narrow screens have this choice. There, presets and settings together would leave no room for the collage. */
function showPanel(name: string): void {
  document.body.dataset.panel = name;
  const choice = element<HTMLElementTagNameMap["ui-segmented-control"]>("panel-choice");
  if (choice.value !== name) choice.value = name;
  const open = document.querySelector<HTMLDetailsElement>("aside > details[open]") ?? undefined;
  const isAlone = open !== undefined && open.id in panelsOfTheirOwn;
  if (!isAlone) sectionBefore = open;
  const own = Object.keys(panelsOfTheirOwn).find((id) => panelsOfTheirOwn[id] === name);
  if (own) element<HTMLDetailsElement>(own).open = true;
  else if (name === "settings" && isAlone) (sectionBefore ?? document.querySelector<HTMLDetailsElement>("aside > details")!).open = true;
  requestFrame(); // Previews are only drawn while they show.
}

/** Opens a section and brings it to the top, or a row of it into sight. The panel is the one that has it on a narrow screen. */
function showSection(panel: string, id: string, rowId?: string): void {
  showPanel(panel);
  const section = element<HTMLDetailsElement>(id);
  section.open = true;
  section.scrollTop = 0; // Where it scrolls in itself.
  section.parentElement!.scrollTop += section.getBoundingClientRect().top - section.parentElement!.getBoundingClientRect().top;
  if (rowId) {
    const control = element(rowId).querySelector<HTMLElement>("input")!;
    control.focus({ preventScroll: true });
    // Not before `showFromTop` has run for the section, which would scroll it away again.
    requestAnimationFrame(() => element(rowId).scrollIntoView({ block: "nearest" }));
    return;
  }
  const summary = section.querySelector("summary")!;
  // In a panel of its own, a section has no title to go to.
  (isShown(summary) ? summary : section.querySelector<HTMLElement>(":is(input, [role=radio]):is(:checked, [aria-checked=true])"))?.focus({ preventScroll: true });
}

/** Opens the Size section. */
function showSizes(): void {
  if (allPhotos.isLooking) allPhotos.stepBack(); // It covers the panel.
  showSection("settings", "size-section");
}

function revealWhole(photoId: string): void {
  if (viewIsFitted) return;
  if (layoutChanged) {
    placeAll();
    sharperPhotos.postpone(); // The next frame sees no change to the layout any more.
  }
  view = withInSight(view, boxOf(photoId)!, freeArea(roomForMessages()));
  viewMoved = true;
  requestFrame();
}

/**
 * After the search and whenever the person has stopped, all faces that were found are used in one step. Each step draws
 * the whole collage again, which would hold up panning and zooming.
 */
function useFacesSoon(): void {
  facesAreDue = true;
  requestFrame();
}

/** Photos don't move in their frames while the person does something, or before a picture of them was shared. With another layout or after a Shuffle everything moves anyway. */
function mayUseFaces(): boolean {
  if (isPressed || isDragging() || cropping.photoId !== undefined || exporting.hasPicture) return false; // Typing can take minutes.
  if (!allPlacesAreNew && !(facesAreDue && quietTime.isQuiet)) return false;
  facesAreDue = false;
  return true;
}

/** The only place that uploads, places photos and draws. */
function drawFrame(): void {
  if (isShapeDue()) return; // The end of it asks for another frame.
  if (isCollageDue) drawCollageFrame();
  // Previews wait while the view or a photo moves, so that it moves smoothly.
  if (viewMoved) presetStrip.wait();
  else if (!picking.isCarrying && !textPicking.isCarrying) presetStrip.drawNext();
  viewMoved = false;
}

/** Texts beside the photos need other room after typing, and also when their font arrives. */
function makeRoomForTitle(): void {
  const room = titlesIn(shownChoices())?.room;
  const isSameRoom = isSame(room, titleRoom);
  titleRoom = room;
  if (isSameRoom) return;
  if (shownChoices() === editing.choices) keeping.notePlaces();
  if (layoutChanged) return;
  picking.stopCropping(); // Its frame is about to be somewhere else.
  layoutChanged = true;
}

/** Right after another page or preset was chosen, a press or a key is for what is there now, and not for what the last frame drew. */
function showNewPlaces(): void {
  if (layoutChanged && isCollageDue && !isDragging() && !isShapeDue()) drawCollageFrame();
}

function drawCollageFrame(): void {
  isCollageDue = false;
  drawnAt = performance.now();
  const finished = library.takeArrivals(isComingBack);
  if (finished) {
    finishImport(finished);
    setTimeout(alikePhotos.goOn); // All photos go to its worker, which takes a while with a thousand.
    if (isShapeDue()) return; // Their real sizes can give a shape other places.
  }
  if (isBringingBack && !library.isBringingBack) {
    isBringingBack = false;
    performance.mark("thumbnails-back"); // For the benchmark.
    sharperPhotos.postpone();
    preparation.goOn();
    setTimeout(loadPartsSoon, LOAD_PARTS_AFTER_MS);
  }
  if (renderer.isShapeDue) shapesPreparation.startAgain();
  showWithoutRoom();
  finishReplacing();
  drawDueAnime();
  if (whatIsPicked() || allPhotoIds().length === 0) allPhotos.close(); // The panels and the export can pick, too.
  showProgress();
  letSkippedGiveWay();
  makeRoomForTitle();
  const areFacesUsed = mayUseFaces();
  const withNewFaces = areFacesUsed ? library.takeFaces() : [];
  if (withNewFaces.length > 0) {
    timesFacesCame++;
    cropsChanged = true;
    presetStrip.noteFaces();
    pageStrip.noteLooks();
    textPicking.noteFaces();
    // Its tints follow when the picture that it shows moves in its frame.
    const mosaic = photomosaicIn(editing.choices);
    if (mosaic && withNewFaces.includes(formedPhotoId(photosNow().map(({ id }) => id), mosaic)!)) layoutChanged = true;
  }
  if (areFacesUsed) { // Also when nobody is in the last photo that was looked at.
    showFoundPeopleInShape();
    placeWell();
  }
  if (captionStripsNow() !== sentStrips) cropsChanged = true; // They need more or less of their photos.
  matchedPhotos.follow(allPhotoIds(), editing.choices.matching);
  // With the first photos, the browser lays out the whole editor, which takes as long as placing a thousand of them. So each has a frame.
  const hasJustOpened = editorOpened && !isComingBack && library.isImporting;
  editorOpened = false;
  stage.toggleAttribute("data-unplaced", hasJustOpened); // What was drawn last is somewhere else.
  if (hasJustOpened) return requestFrame();
  let hasMoved = layoutChanged || cropsChanged;
  if (layoutChanged) placeAll();
  else if (cropsChanged) sendCollage();
  finishStep();
  // Also when no photo moves: captions, the marks of a frame and a video go by them, too. The picture that was saved before isn't handed out again.
  if (withNewFaces.length > 0) exporting.noteChange();
  const hasResized = stageResized; // Only now, because the editor can have just opened.
  if (hasResized) {
    renderer.resize(stage.clientWidth, stage.clientHeight, devicePixelRatio);
    // The room for the collage can end within a pixel, because the bars are as high as their letters. Stretched to it, what is drawn would be
    // blurry. A little is added, because browsers round down to parts of a pixel.
    for (const side of ["width", "height"] as const) stage.style.setProperty(`--drawn-${side}`, `${(canvas[side] + 0.005) / devicePixelRatio}px`);
    captionLayer.noteResized();
    // Only where it is used: on the page, it would be worked out again for every element, for 5 ms in the first frame with photos.
    element("collage-facts").style.setProperty("--below-stage", `${innerHeight - stage.getBoundingClientRect().bottom}px`);
    stageResized = false;
    sizeInDrag = undefined; // The window can also change while a photo is held.
    hasMoved = true;
    makeRoomForMessages(); // They can have more lines now. Before this frame is drawn, so that the collage doesn't move right after it.
  }
  // On a phone, messages make room for the zoom buttons then.
  if (document.body.hasAttribute("data-view-moved") === viewIsFitted) {
    document.body.toggleAttribute("data-view-moved", !viewIsFitted);
    makeRoomForMessages();
  }
  const hasOtherRoom = savingRoomChanged && !isPressed;
  if (hasOtherRoom) savingRoomChanged = false;
  if ((hasResized || hasOtherRoom) && cropping.photoId) {
    goBack();
    comeCloser(cropping.photoId);
  }
  if (allPhotos.isOpen) {
    drawAllPhotos(hasMoved);
    return;
  }
  view = panView(view, 0, raisedBy);
  followTyping();
  view = viewIsFitted
    ? fittedView()
    : fromWhole(keepCanvasInView(ofWhole(view), wholeCanvas(collageNow()), stageSize(), SMALLEST_VISIBLE_PART));
  raisedBy = picking.coveredByMore;
  view = panView(view, 0, -raisedBy);
  hasMoved ||= view.scale !== drawnView.scale || view.offsetX !== drawnView.offsetX || view.offsetY !== drawnView.offsetY;
  drawnView = view;
  stage.style.setProperty("--room-for-messages", `${roomForMessages()}px`);
  letMosaicMessageWait();
  renderer.setView(view);
  if (hasMoved) sharperPhotos.postpone();
  const hasMoreCopies = sharperPhotos.uploadNext();
  const wasClearInLight = isClearInLight;
  isClearInLight = lightShown() !== undefined && isClear(collageNow().background);
  // The carried copy and light on a clear background are read from what was just drawn.
  if (!renderer.isUpToDate || picking.isCarrying || isClearInLight || wasClearInLight) renderer.draw(picking.isCarrying);
  if (isComingBack && drawn.ids.length > 0 && performance.getEntriesByName("collage-back").length === 0) performance.mark("collage-back"); // For the benchmark.
  showPicked();
  lightAndShadowLayer.show(lightShown(), collageNow(), view, isClearInLight);
  showEdge();
  setText(element("zoom-level"), `${Math.round(view.scale * 100)}%`);
  if (library.hasArrivals || hasMoreCopies) requestFrameForArrivals();
}

/** All pages share the size and the notebook under the photos, so photos move on those that aren't open, too. */
function pagesWithThingsOnPhotos(): CollageChoices["pages"] {
  const { choices, history: { gesture, undoSteps } } = editing;
  const before = (gesture ?? undoSteps.at(-1))?.state;
  if (!choices.pages || !before || ![...choices.pages.before, ...choices.pages.after].some(({ stickers }) => stickers.some(canBelongToPhoto))) return choices.pages;
  if (isSame([paperUnder(before), before.size], [paperUnder(choices), choices.size])) return choices.pages;
  const pagesBefore = pagesOf(before);
  const follow = (page: Page): Page => {
    const then = pagesBefore.find(({ photoIds }) => photoIds === page.photoIds);
    if (!then || page.isFreeform || !page.stickers.some(canBelongToPhoto) || (page.stickers !== then.stickers && !followedOnPages.has(page.stickers))) return page;
    const placedIn = (all: CollageChoices, one: Page) => {
      const { placed: { photoIds: ids, placements, angles }, collage: { canvas } } = placedPage(inLookOf(all, one));
      return { ids, placements, angles, canvas };
    };
    const now = placedIn(choices, page), photoIds = library.photosOf(photoIdsOnPage(inLookOf(choices, page))).map(({ id }) => id);
    const following = followPhotos(followPhotos(then.stickers, photoIds, placedIn(before, then)), photoIds, now);
    if (isSame(following, page.stickers)) return page;
    followedOnPages.add(following);
    return { ...page, stickers: following };
  };
  const pages = { before: choices.pages.before.map(follow), after: choices.pages.after.map(follow) };
  return [...pages.before, ...pages.after].every((page, i) => page === [...choices.pages!.before, ...choices.pages!.after][i]) ? choices.pages : pages;
}

/** What goes by the new places of the photos belongs to the step that moved them. */
function finishStep(): void {
  if (textPicking.isStepUnfinished && !isMosaicDue && !library.isImporting) {
    captionLayer.show(shownCaptions(), view, draggedPhoto()); // They are taken into account as well.
    if (textPicking.finishStep() === "stickers") coveringNote.ask();
  }
  if (!isMosaicDue && !library.isImporting && !isBringingBack) {
    const stickers = withThingsOnPhotos(editing.choices.stickers), pages = pagesWithThingsOnPhotos();
    if (stickers !== editing.choices.stickers || pages !== editing.choices.pages) editing.finishStep({ stickers, pages });
  }
  coveringNote.follow();
  turnNote.follow();
  sortingNote.follow();
}

/** The photo toolbar can have gone since the last frame. */
function showPicked(): void {
  if (picking.pickedId !== cameFromAllPhotos) cameFromAllPhotos = undefined;
  keepFocus(() => {
    element("back-to-all-photos").hidden = cameFromAllPhotos === undefined;
    picking.showMarks(tileCornerRadiusOf(collageNow()) * view.scale, drawn.outline, view);
    freeformSettings.show(picking.pickedId, isZoomedIn());
    photoColorsPanel.show(picking.pickedId);
    collageFrameLayer.show(frameNow(shownChoices()), collageNow(), view);
    element("collage-frame").toggleAttribute("data-faded", cropping.photoId !== undefined); // The whole photo is behind it.
    captionLayer.show(shownCaptions(), view, draggedPhoto());
    textPicking.show(view);
    textPanel.show();
    stickerPanel.show();
    captionField.show();
    captionLookPanel.show();
  });
  backgroundPanel.showPicked(picking.pickedId);
  photomosaicPanel.showPicked(picking.pickedId);
  pageStrip.showPicked(picking.pickedId);
}

/** Not while a photo is cropped: then it is only about that photo. */
const lightShown = (): LightAndShadow | undefined => (cropping.photoId === undefined ? shownChoices().lightAndShadow ?? undefined : undefined);

const isClear = (background: Background | Color) => "kind" in background && background.kind === "transparent";

function drawAllPhotos(isPlacedAnew: boolean): void {
  if (isPlacedAnew) allPhotos.place();
  if (allPhotos.prepare()) {
    viewMoved = true;
    sharperPhotos.postpone();
  }
  const hasMoreCopies = sharperPhotos.uploadNext();
  if (!renderer.isUpToDate) renderer.draw();
  allPhotos.drawNames();
  if (library.hasArrivals || hasMoreCopies) requestFrameForArrivals();
}

/** The small copies of a kept collage need almost no decoding, so its frames don't have to leave time for that. */
function requestFrameForArrivals(): void {
  if (isBringingBack && !library.isImporting) takeBroughtBack();
  else if (isComingBack) requestFrame();
  else requestQuietFrame();
}

/** Thumbnails for a collage that was there before, mostly between its frames: a slow graphics card needs far longer for a frame than for them. */
function takeBroughtBack(): void {
  if (isTakingBroughtBack) return;
  isTakingBroughtBack = true;
  setTimeout(() => {
    isTakingBroughtBack = false;
    if (library.isImporting || !library.isBringingBack || performance.now() - drawnAt > BROUGHT_BACK_SHOWN_EVERY_MS) return requestFrame();
    library.takeArrivals(false);
    if (!library.isBringingBack) requestFrame();
    else if (library.hasArrivals) takeBroughtBack();
    else setTimeout(requestFrame, BROUGHT_BACK_SHOWN_EVERY_MS); // Shows the last ones when the next need long.
  }, 0);
}

const allChoicesOfPages = () => Array.from({ length: pageCount(editing.choices) }, (_, index) => choicesOfPage(editing.choices, index));

/** What there is to sort out on all pages. */
interface ToSort {
  readonly choices: CollageChoices;
  readonly steps: typeof editing.history.undoSteps;
  /** The person did something with these, so they stay. In a swap both count, because nobody knows which one was meant. */
  readonly chosenIds: ReadonlySet<string>;
  readonly state: string;
}
let lastToSort: ToSort | undefined;
function toSort(): ToSort {
  const { choices, history: { undoSteps: steps } } = editing;
  if (lastToSort?.choices === choices && lastToSort.steps === steps) return lastToSort;
  const pages = allChoicesOfPages(), chosenIds = new Set([...photosSwappedByHand(editing.history), ...pages.flatMap(chosenOnPage)]);
  return (lastToSort = { choices, steps, chosenIds, state: JSON.stringify([pages.map(({ photoIds }) => photoIds), [...chosenIds].sort()]) });
}
function isChosenPhoto(id: string): boolean {
  return toSort().chosenIds.has(id);
}

function chosenOnPage(page: CollageChoices): string[] {
  const { photoIds, lockedPhotoIds, largePhotoIds, crops, captions, ownAdjustments, background } = page, mosaic = photomosaicIn(page);
  return [
    ...lockedPhotoIds, ...largePhotoIds, ...[crops, captions, ownAdjustments].flatMap((all) => Object.keys(all)), ...(background.kind === "photo" ? [background.photoId] : []),
    ...((mosaic && [formedPhotoId(photoIds, mosaic)]) ?? []).flatMap((id) => id ?? []), ...freeform.movedIn(page),
  ];
}

/** Those of all photos, or of these, that are alike, blurry or very dark, as far as they are compared. Each page by itself: the same photo can be meant to be on two. */
function sortedOut(some?: readonly string[]): SortGroup[] {
  const only = some && new Set(some);
  return allChoicesOfPages().flatMap(({ photoIds }, index, { length }) => {
    const ids = library.photosOf(photoIds).map(({ id }) => id).filter((id) => !only || only.has(id));
    const groups = sections().sortOut(ids, { pictureOf: library.pictureOf, facesOf: library.foundFacesOf, showSamePeople: people.showSame, nearlySameAs: alikePhotos.nearlySameAs, fileOf: library.fileOf, isChosen: isChosenPhoto });
    return length > 1 ? groups.map((group) => ({ ...group, page: index + 1 })) : groups;
  });
}

/** Real sizes and unreadable files change the layout once, here, instead of once per photo. */
function finishImport({ openedIds, unreadableIds, untriedIds, keptIds }: FinishedImport): void {
  layoutChanged = true;
  // Real sizes and photos that leave can move its frame. Kept photos have their sizes already.
  if (!isComingBack || unreadableIds.length + untriedIds.length + keptIds.length > 0) picking.stopCropping();
  if (!isComingBack) sortingNote.add(openedIds);
  const idsNow = new Set(allPhotoIds());
  const openedCount = openedIds.filter((id) => idsNow.has(id) && !replaced.has(id)).length;
  countPhotos(openedCount, isComingBack);
  const news = isComingBack ? [] : openedCount > 0 ? [`Added ${photoCountText(openedCount)}`] : [];
  if (isComingBack && hasAnnouncedComingBack && keptIds.length === 0) news.push("All photos are open");
  // Adding others took the message away, and those before are still waited for.
  if (unreadableIds.length > 0 || hasOtherFiles(othersChosen) || library.silentIds.some((id) => !dismissedSilent.has(id))) news.push(showSkipped(unreadableIds.map((id) => library.fileOf(id).name), othersChosen));
  noteSilent();
  if (untriedIds.length > 0) void tellUntried(untriedIds.length, unreadableIds.map((id) => library.fileOf(id).name), othersChosen);
  othersChosen = noOtherFiles;
  const isOnOther = isComingBack ? openPageThatShows() : ""; // Before the message, which goes with a change.
  if (keptIds.length > 0 || isOnOther) news.push(keepingNotes.showUnreadable(keptIds.map((id) => library.fileOf(id).name), isOnOther));
  for (const id of [...unreadableIds, ...untriedIds]) replacements.delete(id);
  editing.forgetPhotos([...unreadableIds, ...untriedIds]);
  if (isBeginning && allPhotoIds().length === 1) choosesSize ??= allPhotoIds()[0]; // Also when others couldn't be opened.
  chooseSizeForPhoto(true);
  if (editing.choices.isFreeform && !isComingBack) editing.notePlaces(freeform.kept);
  keeping.notePlaces();
  pageStrip.show(editing.choices);
  pageSpreading.show(editing.choices);
  // Not in the frame that also places all photos.
  if (openedCount > 0 && !isComingBack && (isFirstCollage() || (isBeginning && wasForYouOpen()))) setTimeout(presetStrip.openForYou);
  isBeginning = false;
  if (openedCount > 0 && !isComingBack && pageSpreading.offered) news.push(pageSpreading.offered);
  if (allPhotoIds().length === 0) {
    textPanel.stopTyping();
    textPicking.pick(undefined);
  }
  if (setAsideHidden("Your collage couldn’t be opened.")) return;
  isComingBack = false;
  preparation.goOn();
  setTimeout(loadPartsSoon, LOAD_PARTS_AFTER_MS);
  keepFocus(showScreen);
  if (news.length > 0) announceStep(news.join(". "));
  photosAddedTwice.noteImported(news.join(". "));
}

function placeAll(): void {
  shapeLaying.finish(); // Saving doesn't wait for it.
  layoutChanged = false;
  allPlacesAreNew = false;
  const photos = photosNow();
  const wasDue = isMosaicDue;
  const mosaic = photos.length > 0 ? photomosaicIn(shownChoices()) : undefined;
  isMosaicDue = mosaic !== undefined && (library.isImporting || !photomosaics.make(photos, shownChoices()));
  if (isMosaicDue) requestAnimationFrame(() => setTimeout(tintsPreparation.goOn)); // Once this frame is on screen.
  if (isMosaicDue && canStayMeanwhile(photos)) {
    settings.show(editing.choices, drawn);
    presetStrip.show(editing.choices);
    photomosaicPanel.show(editing.choices, photos.map(({ id }) => id), "being made");
    keepFocus(showScreen);
    return;
  }
  const arrangement = editing.choices.isFreeform ? freeform.arrangement : undefined;
  const collage = collageFrom(shownChoices(), photos.length);
  // An arrangement can have started from another layout than the one that is chosen now.
  const outline = arrangement ? arrangement.outline ?? "rectangle" : outlineOf(collage);
  const { photoIds: ids, placements, angles, tints } = arrangement ? withComing(placeTiles(arrangement, collage.canvas), editing.choices, photos) : layoutPlaces.place(photos, shownChoices());
  const { kind } = collage.layout;
  const rowsOrColumns = stripsIn(collage.layout, placements) ?? differentStarts(placements, kind === "justified" ? 1 : 0, kind === "grid");
  const startsInCorner = Math.max(placements[0] ?? 0, placements[1] ?? 0) < collage.margin + 1;
  const indexes = new Map(ids.map((id, i) => [id, i]));
  const { pickedId } = picking;
  const pickedCopy = pickedId === undefined ? undefined : drawn.indexes.get(pickedId);
  if (pickedCopy !== undefined && ids[pickedCopy] === pickedId) indexes.set(pickedId!, pickedCopy);
  const isSameCount = drawn.photoCount === photos.length;
  drawn = { ids, photoCount: photos.length, indexes, placements, angles, tints, outline, rowsOrColumns, startsInCorner, largeSizes: () => largeSizesFor(photos, collage) };
  sendCollage();
  backgroundPictures.show(editing.choices.background);
  loadPatternNow();
  findEdge();
  if (collage.layout.kind === "shape") performance.mark("photos-laid-in-shape"); // For the benchmark.
  settings.show(editing.choices, drawn);
  presetStrip.show(editing.choices);
  const hasFailed = mosaic !== undefined && !isMosaicDue && photomosaics.hasFailed(photos, shownChoices());
  const news = photomosaicPanel.show(editing.choices, photos.map(({ id }) => id), isMosaicDue ? "being made" : !hasFailed ? "made" : photomosaics.missesPart ? "not loaded" : "failed");
  if (mosaic && !isMosaicDue) showMosaicPreview(mosaic);
  // Not after photos were added or removed: that was said just before.
  const isReady = wasDue && !isMosaicDue && mosaic;
  if (isSameCount && (isReady || news)) announce([stepSaid, isReady && (!hasFailed ? "The photomosaic is ready" : photomosaics.missesPart ? `${PHOTOMOSAIC_NOT_LOADED}, then choose the photomosaic’s photo again` : PHOTOMOSAIC_FAILED), news].filter(Boolean).join(". "));
  if (isKeptLater) noteChange();
  if (isReady && hasFailed) void hasNewVersion().then((isNew) => isNew && tellNewVersion("The photomosaic couldn’t be made."));
  keepFocus(showScreen);
}

/** Whether what is drawn can stay until the mosaic is made: the same photos in another layout, on the same canvas. */
function canStayMeanwhile(photos: readonly Photo[]): boolean {
  if (library.isImporting || drawn.photoCount !== photos.length || drawn.ids.length !== photos.length) return false;
  return photos.every(({ id }) => drawn.indexes.has(id)) && isSame(drawnCanvas, collageFrom(shownChoices(), photos.length).canvas);
}

/** Not in every step of a slider. */
function showMosaicPreview(mosaic: PhotomosaicLayout): void {
  const shown = [photomosaics.madeCount, mosaic, editing.choices.size];
  if (editing.history.gesture || library.isBringingBack || isSame(shown, previewedMosaic)) return;
  previewedMosaic = shown;
  photomosaicPanel.showPreview(collageNow(), { ...drawn, photoIds: drawn.ids });
}

/** Without placing photos again, so it can follow a drag. A photo that is being cropped is drawn whole, over all others. */
function sendCollage(): void {
  cropsChanged = false;
  if (allPhotos.isOpen) return; // It is sent when that closes.
  const { ids, placements, angles, tints } = drawn;
  const whole = cropping.photoId === undefined ? undefined : wholePlacementOf(cropping.photoId);
  const { shownAsTheyWere } = photoColorsPanel;
  const collage = shownAsTheyWere === "all" ? { ...collageNow(), adjustments: noAdjustments } : collageNow();
  const own = ids.map((id) => (shownAsTheyWere === "all" ? undefined : shownAsTheyWere === id ? noAdjustments : ownAdjustmentsOf(id)));
  renderer.setCollage(collage, ids, placements, angles, ids.map((id) => cropOf(id)), whole && { index: drawn.indexes.get(cropping.photoId!)!, placement: whole }, own, tints, ids.map((id) => (shownAsTheyWere === "all" || shownAsTheyWere === id ? undefined : matchedPhotos.matchOf(id))));
  drawnCanvas = collageNow().canvas;
  sentStrips = captionStripsNow();
  photoRounds.follow();
  everybodyNote.follow();
}

/** The second photo of a strip follows the first without a gap, so it tells which way they run. */
function stripsIn(layout: Layout, placements: Placements): number | undefined {
  if (layout.kind !== "grid" || !layout.strips) return undefined;
  const [x, y, width] = placements;
  return differentStarts(placements, y === placements[5] && Math.abs(x! + width! - placements[4]!) < 0.01 * width! ? 1 : 0, false);
}

/** How many columns (axis 0) or rows (axis 1) the photos start in. A grid's last rows can hold fewer, so only its first row counts. */
function differentStarts(placements: Placements, axis: 0 | 1, firstRowOnly: boolean): number {
  const starts = new Set<number>();
  for (let i = 0; i < placements.length; i += 4) {
    if (firstRowOnly && placements[i + 1] !== placements[1]) break;
    starts.add(placements[i + axis]!);
  }
  return Math.max(1, starts.size);
}

function showEdge(): void {
  const canvas = wholeCanvas(collageNow());
  placeOverCollage(element("collage-edge"), canvas);
  element("checkerboard").hidden = !isClearInLight;
  if (isClearInLight) placeOverCollage(element("checkerboard"), canvas);
  const coveredParts = element("covered-by-apps");
  const covered = coveredByApps(canvas);
  coveredParts.toggleAttribute("data-shown", covered > 0 && (picking.isCarrying || textPicking.isCarrying) && !cropping.photoId);
  if (covered === 0) return;
  placeOverCollage(coveredParts, canvas);
  coveredParts.style.setProperty("--covered", `${covered * view.scale}px`);
}

function placeOverCollage({ style }: HTMLElement, { width, height }: CanvasSize): void {
  style.width = `${width * view.scale}px`;
  style.height = `${height * view.scale}px`;
  const { offsetX, offsetY } = ofWhole(view);
  style.transform = `translate(${offsetX}px, ${offsetY}px)`;
}

/** Switches between the start screen and the editor, and shows what undo and redo would do. */
function showScreen(): void {
  const count = library.photosOf(editing.choices.photoIds).length;
  const isEmpty = library.photosOf(allPhotoIds()).length === 0;
  if (isEmpty && !document.body.hasAttribute("data-empty")) keeping.listOthers();
  if (document.body.hasAttribute("data-empty") !== isEmpty) [stageResized, editorOpened] = [true, !isEmpty]; // The observer tells only after this frame.
  document.body.toggleAttribute("data-empty", isEmpty);
  element("empty").hidden = !isEmpty;
  canvas.hidden = isEmpty;
  const isPageWithout = !isEmpty && count === 0 && !library.isImporting;
  if (!isPageWithout) wantsToExport = false;
  showPageWithoutPhotos();
  element("collage-facts").hidden = isEmpty;
  const [number, word] = photoCountText(count).split(" ") as [string, string];
  const pages = pageCount(editing.choices);
  const [first, last] = pages > 1
    ? [`Page ${openPageIndex(editing.choices) + 1} of ${pages}`, `, ${number} of ${photoCountText(library.photosOf(allPhotoIds()).length)}`]
    : [number, ` ${word}`];
  setText(element("photo-count").firstElementChild!, first);
  setText(element("photo-count").lastElementChild!, last);
  setText(element("all-photo-count"), photoCountText(library.photosOf(allPhotoIds()).length));
  const words = frameInWords(frameIn(editing.choices));
  canvas.ariaLabel = count === 0 ? "A page without photos" : `Collage of ${photoCountText(count)}. Press Enter to pick a photo.${editing.choices.isFreeform ? " Then arrow keys move it, Shift and arrow keys resize it, and Enter picks the next one." : ""}${words ? ` On its frame: ${words}` : ""}`;
  keepingNotes.follow(!isEmpty);
  exporting.follow(allPhotoIds(), (count > 0 || isPageWithout) && !library.isImporting && !isMosaicDue, isPageWithout ? (isPageEmpty({ photoIds: allPhotoIds() }) ? whyNoPicture() : "") : isMosaicDue && !library.isImporting ? "The photomosaic is still being made." : !library.isImporting ? "" : isComingBack ? "Your photos are still being opened." : "Photos are still being added.");
  showMosaicDue(count);
  showPartMissing();
  if (isOrderDue(editing.choices)) setTimeout(() => arrowDates.sort()); // Photos have come.
  const { undoSteps, redoSteps, gesture } = editing.history;
  if (textPanel.awaited) showStep(undoButton, "Undo", true, textPanel.awaited);
  else showStep(undoButton, "Undo", canUndo(editing.history), gesture && gesture.state !== editing.choices ? gesture.label : undoSteps.at(-1)?.label);
  showStep(redoButton, "Redo", canRedo(editing.history), redoSteps.at(-1)?.label);
  askBeforeLosing();
}

/** The person pressed Export on a page that has nothing to save. */
let wantsToExport = false;
const whyNoPicture = () => (editing.choices.photoIds.length === 0 ? "This page has no photos yet. To export a page, open one that has some." : "The photos on this page can’t be shown now.");

/** On a page less high than this on the screen, its buttons are small, so that they stay within it. */
const LOW_PAGE = 150;

function showPageWithoutPhotos(): void {
  const { photoIds } = editing.choices;
  const isWithout = library.photosOf(photoIds).length === 0 && !document.body.hasAttribute("data-empty") && !library.isImporting;
  const [place, note] = [element("fill-page"), element("page-note")];
  place.hidden = !isWithout;
  if (isWithout) {
    const { width, height } = wholeCanvas(collageNow());
    place.style.setProperty("--page-width", `${Math.round(width * view.scale)}px`);
    place.toggleAttribute("data-is-low", height * view.scale < LOW_PAGE);
  }
  place.querySelector("button")!.hidden = photoIds.length > 0;
  note.hidden = photoIds.length === 0 && !wantsToExport;
  setText(note, whyNoPicture());
}

/** The collage from before stays meanwhile, so nothing else shows that a click was taken. */
function showMosaicDue(count: number): void {
  const isDue = isMosaicDue && !library.isImporting && count > 0;
  const note = element("mosaic-note");
  if (note.hidden !== isDue) return;
  note.hidden = !isDue;
  clearTimeout(sayMosaicDue);
  // Not after photos were added or removed: that was said just before, as with a finished one.
  if (isDue && drawn.photoCount === count) sayMosaicDue = setTimeout(() => announce(note.textContent!), SAY_MOSAIC_DUE_AFTER);
}

/** Nothing can be changed or undone after this, so the removed photos go at once. */
async function prepareToClose(): Promise<void> {
  switchPageOff();
  if (exporting.isSaving) element("cancel-saving").click();
  const timer = setTimeout(() => {
    removed.hidden = true;
    for (const dialog of document.querySelectorAll("ui-dialog")) dialog.open = false; // The message is behind it.
    announce(keepingNotes.showClosing(photoIdsOfAllPages(editing.choices).length > 0));
  }, SAY_CLOSING_AFTER_MS);
  await Promise.all([keeping.prepareToClose(), removeOwnPictures()]);
  clearTimeout(timer);
}

/** Only while it is needed, because browsers may keep a page without it ready for the back button. */
function askBeforeLosing(): void {
  noteWhatIsLost();
  const isAdding = choicesBeingRead > 0 || replacements.size > 0 || library.silentIds.length > 0;
  const hasPhotos = photoIdsOfAllPages(editing.choices).length > 0;
  // Without photos there is nothing to lose: the person wanted them gone.
  wouldLose = !isLeaving && element("not-loaded").hidden && (exporting.isSaving || isAdding || (hasPhotos && (keeping.isUnkept || backgroundPanel.isOpening)));
  // Phones don't ask, and the device can close the page. Then the next visit says it.
  const { background } = editing.choices;
  const nameBehind = backgroundPanel.openingName ?? (background.kind === "image" && keeping.isUnkept ? backgroundPictures.imageName(background.imageId) : undefined);
  if (!isLeaving) noteUnkeptBackground(keeping.collageId, hasPhotos ? nameBehind : undefined);
  if (wouldLose) addEventListener("beforeunload", askBeforeLeaving);
  else removeEventListener("beforeunload", askBeforeLeaving);
}

function askBeforeLeaving(event: BeforeUnloadEvent): void {
  event.preventDefault();
}

function showStep(button: HTMLButtonElement, name: string, isPossible: boolean, label: string | undefined): void {
  button.disabled = !isPossible;
  button.title = isPossible ? `${name}: ${label}` : name;
}

function showProgress(): void {
  const { done, total } = library.progress;
  progress.hidden = total === 0 || (isComingBack && !isComingBackSlowly);
  stage.toggleAttribute("data-photos-coming-back", total > 0 && isComingBack); // Another message waits for them.
  if (total === 0) return;
  progress.ariaLabel = isComingBack ? "Opening your photos" : "Adding photos";
  setText(element("import-label"), `${progress.ariaLabel}.`);
  progress.max = total;
  progress.value = done;
  const count = element("import-count");
  count.textContent = `${numbers.format(done)} of\u00a0${numbers.format(total)}`; // What doesn't fit goes as a whole.
  count.dataset.doing = isComingBack ? "Opening" : "Adding"; // Where there is no room for more words.
}

/** Once an import is done, so that the number doesn't grow in front of the person. */
function showWithoutRoom(): void {
  const count = library.withoutRoomCount;
  if (count === shownWithoutRoom || library.isImporting || library.isBringingBack) return;
  const photos = count === 1 ? "1 photo shows as a grey tile. It stays" : `${numbers.format(count)} photos show as grey tiles. They stay`;
  const text = `This device has no graphics memory left, so ${photos} in the collage and in what you export.`;
  withoutRoom.querySelector("span")!.textContent = text;
  if (count === 0) withoutRoom.hidden = true;
  if (count > shownWithoutRoom) {
    withoutRoom.hidden = false;
    announce(text);
  }
  shownWithoutRoom = count;
}

/** After an import, an answer or a change. */
function noteSilent(): void {
  const ids = library.silentIds;
  if (ids.join() === silentNoted) return;
  silentNoted = ids.join();
  keeping.noteSilent(new Map(ids.map((id) => [id, library.fileOf(id)])));
  if (skipped.hidden || !skippedIsAboutSilent) return;
  if (library.silentIds.length > 0 || skippedNames.length > 0 || hasOtherFiles(skippedOthers)) showSkipped(skippedNames, skippedOthers);
  else keepFocus(() => (skipped.hidden = true));
}

/** Names the chosen files that aren't in the collage, and those that don't answer. Returns the summary. */
function showSkipped(unreadable: readonly string[], others: OtherFiles): string {
  const { noPhotos, unreadFolders, reason } = others;
  const silent = library.silentIds.map((id) => library.fileOf(id).name);
  const names = [...unreadable, ...unreadFolders, ...noPhotos, ...silent];
  const isNothingHere = silent.length > 0 && library.photosOf(editing.choices.photoIds).length === 0; // WebKit can't read any file while one doesn't answer.
  const summaryWith = (name: string) => {
    const kinds = [
      unreadable.length > 0 && `${photoCountText(unreadable.length)} couldn’t be opened`,
      unreadFolders.length > 0 && `${unreadFolders.length === 1 ? "1 folder" : `${numbers.format(unreadFolders.length)} folders`} couldn’t be read`,
      noPhotos.length > 0 && (noPhotos.length === 1 ? "1 file isn’t a photo" : `${numbers.format(noPhotos.length)} files aren’t photos`),
    ].filter((one) => one !== false);
    const last = kinds.pop();
    const skippedOnes = kinds.length > 0 ? `${kinds.join(", ")}, and ${last}` : last ?? "";
    const [arrived, them, they] = silent.length === 1 ? ["hasn’t arrived", "it when it does", "it doesn’t"] : ["haven’t arrived", "them when they do", "they don’t"];
    const whatHelps = isNothingHere ? ` If ${they} come, close ${window.saveFile ? "Quilto" : "the browser"}, open Quilto again, and add photos that are on this device.` : "";
    // Beside the others it is short, so that a small phone with large letters has room for all of it.
    const silentOnes = `${photoCountText(silent.length)} ${arrived} yet${skippedOnes ? "" : `, for example from a cloud${name}. Quilto adds ${them}`}.${whatHelps}`;
    const rest = silent.length === 0 ? skippedOnes + name : skippedOnes ? `${skippedOnes}. ${silentOnes}` : silentOnes;
    return reason && rest ? `${reason} ${rest}${silent.length === 0 ? "." : ""}` : reason || rest;
  };
  // A name can be too long to stand after a reason.
  showFilesNote(summaryWith(names.length === 1 && !reason ? `: ${names[0]}` : ""), { "Couldn’t be opened": unreadable, "Folders that couldn’t be read": unreadFolders, "Not photos": noPhotos, "Not arrived yet": silent }, reason !== "");
  skippedNames = unreadable;
  skippedOthers = others;
  skippedIsAboutSilent = silent.length > 0;
  skipped.toggleAttribute("data-covers-nothing", isNothingHere);
  skipped.toggleAttribute("data-is-long", names.length > 1 || skippedIsAboutSilent || (reason !== "" && names.length > 0));
  return summaryWith("");
}

/** Everything about files that were chosen is said here, one thing after the other. It stays until the next ones or until it is dismissed, so it can be read after a dialog. */
function showFilesNote(summary: string, namesByKind: Readonly<Record<string, readonly string[]>> = {}, hasReason = true): string {
  const kinds = Object.entries(namesByKind).filter(([, names]) => names.length > 0);
  skippedIsAboutSilent = false;
  skipped.removeAttribute("data-is-long");
  skipped.removeAttribute("data-covers-nothing");
  element("skipped-summary").textContent = summary;
  element("skipped-list").hidden = kinds.flatMap(([, names]) => names).length < (hasReason ? 1 : 2);
  element("skipped-list").querySelector("div")!.replaceChildren(
    ...kinds.flatMap(([kind, names]) => {
      const list = document.createElement("ul");
      list.append(...names.map((name) => {
        const item = document.createElement("li");
        item.textContent = name;
        return item;
      }));
      if (kinds.length === 1) return [list]; // The summary says it.
      const heading = document.createElement("p");
      heading.textContent = list.ariaLabel = kind;
      return [heading, list];
    }),
  );
  skipped.toggleAttribute("data-has-reason", hasReason); // Its few lines are read as a whole, and the collage makes room.
  skippedDuring = whatIsPicked();
  skipped.toggleAttribute("data-is-new", skippedDuring !== undefined);
  skipped.hidden = false;
  return summary;
}

/** There is nothing wrong with these photos. */
async function tellUntried(count: number, unreadable: readonly string[], others: OtherFiles): Promise<void> {
  const failure = `${photoCountText(count)} ${count === 1 ? "wasn’t" : "weren’t"} added.`;
  if (await hasNewVersion()) return tellNewVersion(failure);
  announce(showSkipped(unreadable, { ...others, reason: `${failure} A part of Quilto couldn’t be loaded. Check your connection, then choose ${count === 1 ? "it" : "them"} again.${others.reason ? ` ${others.reason}` : ""}` }));
}

function hideFilesNote(): void {
  keepFocus(() => {
    skipped.hidden = true;
    if (newVersion.hasAttribute("data-is-new")) newVersion.hidden = true; // What failed before is tried again.
  });
}

/** The photo, text or sticker whose buttons show now, and whether it is being cropped. */
function whatIsPicked(): string | undefined {
  const text = (textPicking.picked ?? textPicking.pickedSticker)?.id;
  return cropping.photoId ? `cropping ${cropping.photoId}` : picking.pickedId ? `photo ${picking.pickedId}` : text && `text ${text}`;
}

/** A new message is shown above the buttons of what is picked. It gives way to the buttons of anything picked later. */
function letSkippedGiveWay(): void {
  if (skippedDuring !== undefined && whatIsPicked() !== skippedDuring) {
    skippedDuring = undefined;
    skipped.removeAttribute("data-is-new");
  }
}

/** What is said about the photomosaic right after it says this again, or a screen reader could miss it. */
function announceStep(text: string): void {
  announce(text);
  stepSaid = text;
}

/** Nothing that can wait is said for so long after something else. */
const TIME_TO_READ_MS = 8000;
let saidAt = -Infinity;
function announce(text: string): void {
  stepSaid = undefined;
  saidAt = performance.now();
  element("status").textContent = text;
}
