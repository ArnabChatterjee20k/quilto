/** Why a picture was not saved. */
export type PictureProblem =
  | { readonly kind: "unreadable photos"; readonly names: readonly string[]; /** At least one is only in the storage, and still is. */ readonly comeBack?: boolean }
  | { readonly kind: "no room" }
  | { readonly kind: "folder not writable" }
  | { readonly kind: "no font" }
  | { readonly kind: "graphics stopped" }
  /** The website has other files now, and saving needs one that this page hadn't read yet. */
  | { readonly kind: "new version" }
  | { readonly kind: "unknown" };

/** These photos could be read when they were added and can't any more, or are other pictures now. */
export class UnreadablePhotos extends Error {
  readonly names: readonly string[];
  constructor(names: readonly string[]) {
    super(`${names.length} photos can't be read`);
    this.names = names;
  }
}

/** The font of a text can't be loaded. */
export class MissingFont extends Error {}

/** The device's graphics stopped, and usually they come back. */
export class GraphicsStopped extends Error {}

export function problemOf(error: unknown): PictureProblem {
  if (error instanceof UnreadablePhotos) return { kind: "unreadable photos", names: error.names };
  if (error instanceof MissingFont) return { kind: "no font" };
  if (error instanceof GraphicsStopped) return { kind: "graphics stopped" };
  if (error instanceof DOMException && error.name === "QuotaExceededError") return { kind: "no room" };
  if (error instanceof DOMException && error.name === "NoModificationAllowedError") return { kind: "folder not writable" };
  return { kind: "unknown" };
}
