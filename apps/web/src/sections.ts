import "./own-start.ts"; // As in main.ts. So it is in the same file as the controls that both use, and comes before them.
/** What is only for Export, All photos, sorting out and notes about photos, in one file that comes right after the start. See `later`. */
export { createAllPhotos } from "./all-photos.ts";
export { createEverybodyNote } from "./everybody-note.ts";
export { canShareCollageFile, createExporting } from "./exporting.ts";
export { createPhotosAddedTwice } from "./photos-added-twice.ts";
export { textsForAll } from "./picture-name.ts";
export { canMakeVideo } from "./save-video.ts";
export { createSortingNote } from "./sorting-note.ts";
export { sortOut } from "./sorting-out.ts";
export { collageAt, inDrawingOrder, numbersInDrawingOrder } from "./video-frame.ts";
export { chooseStops } from "./video-looks.ts";
