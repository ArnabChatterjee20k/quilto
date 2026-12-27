import "./own-start.ts"; // As in main.ts. So it is in the same file as the controls that both use, and comes before them.
/** What is only for Export, All photos, sorting out and looking through photos, in one file that comes right after the start. See `later`. */
export { createAllPhotos } from "./all-photos.ts";
export { createEverybodyNote } from "./everybody-note.ts";
export { createExporting } from "./exporting.ts";
export { createPagePictures } from "./page-pictures.ts";
export { createPeopleComparison } from "./people-comparison.ts";
export { createPhotoRounds } from "./photo-rounds.ts";
export { textsForAll } from "./picture-name.ts";
export { canMakeVideo } from "./save-video.ts";
export { createSortingNote } from "./sorting-note.ts";
export { sortOut } from "./sorting-out.ts";
export { collageAt, inDrawingOrder, numbersInDrawingOrder } from "./video-frame.ts";
export { chooseStops } from "./video-looks.ts";
