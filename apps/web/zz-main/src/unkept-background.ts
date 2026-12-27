import type { CollageChoices } from "./collage-choices.ts";
import type { OpenedPicture } from "./keeping-worker.ts";

/** In `localStorage`: the image behind a collage that wasn't stored yet. It stays when the page goes before that. */
const KEY = "unkept-background";

let noted = "";

/** With nothing once the image is stored, or something else was chosen. */
export function noteUnkeptBackground(collageId: string, name: string | undefined): void {
  const next = name === undefined ? "" : JSON.stringify({ collageId, name });
  if (next === noted) return;
  noted = next;
  try {
    if (next) localStorage.setItem(KEY, next);
    else localStorage.removeItem(KEY);
  } catch {} // Turned off or full. Then the next visit says nothing.
}

/** The name of the image that this collage should have behind it and hasn't. It is told only once. */
export function takeLostBackground({ collageId, choices, pictures }: { readonly collageId: string; readonly choices?: CollageChoices; readonly pictures: readonly Pick<OpenedPicture, "id" | "name">[] }): string | undefined {
  if (!choices) return undefined;
  try {
    const note = JSON.parse(localStorage.getItem(KEY) ?? "{}") as { collageId?: unknown; name?: unknown };
    if (note.collageId !== collageId || typeof note.name !== "string") return undefined;
    localStorage.removeItem(KEY);
    const { background } = choices;
    const isThere = background.kind === "image" && pictures.some(({ id, name }) => id === background.imageId && name === note.name);
    return isThere ? undefined : note.name;
  } catch {
    return undefined; // No storage, or something else was there.
  }
}
