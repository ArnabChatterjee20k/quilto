import "./sections.ts"; // It comes to everybody right after the start. Without this, what the two share would be cut into more files, which are larger together.
/** What only a link to a design needs, in one file. See `later-design.ts`. */
export { createDesignOpening } from "./design-opening.ts";
export { createDesignPictures } from "./design-picture.ts";
