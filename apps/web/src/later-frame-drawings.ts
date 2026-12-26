import type { FrameDrawing } from "./collage-frame.ts";

/** Of the frames whose kind says `isLater`, by their names there. The page reads this file only when one of them is needed, and the worker that saves has it. */
export const laterFrameDrawings: Readonly<Record<string, FrameDrawing>> = {};
