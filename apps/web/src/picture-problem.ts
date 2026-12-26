/** Why a picture was not saved. */
export type PictureProblem =
  | { readonly kind: "unreadable photos"; readonly names: readonly string[] }
  /** Their files don't answer, and those of photos that aren't in the picture don't either. */
  | { readonly kind: "held up photos"; readonly names: readonly string[] }
  | { readonly kind: "no room" }
  | { readonly kind: "folder not writable" }
  | { readonly kind: "no font" }
  | { readonly kind: "no sticker" }
  /** A file of Quilto itself couldn't be loaded. */
  | { readonly kind: "missing part" }
  | { readonly kind: "graphics stopped" }
  /** `reason` is for a report, in the browser's words. `hasStarted`: a picture was being drawn, so it can help to take less memory or a smaller size.
   * `undecoded`: the name of a photo whose file is there and still didn't open, because it is broken or there was no memory for it. */
  | { readonly kind: "unknown"; readonly reason: string; readonly hasStarted?: boolean; readonly undecoded?: string };

/** These photos could be read when they were added and can't any more, or are other pictures now. */
export class UnreadablePhotos extends Error {
  readonly names: readonly string[];
  constructor(names: readonly string[]) {
    super(`${names.length} photos can't be read`);
    this.names = names;
  }
}

/** The file is there, but no picture came of it. Browsers say the same when it is broken and when there is no memory for it. */
export class UndecodedPhoto extends Error {
  readonly photoName: string;
  constructor(photoName: string, cause: unknown) {
    super("A photo that can be read was not decoded", { cause });
    this.photoName = photoName;
  }
}

/** These photos don't answer while others don't. WebKit can't read any file until those do. */
export class HeldUpPhotos extends Error {
  readonly names: readonly string[];
  constructor(names: readonly string[]) {
    super(`${names.length} photos wait for others`);
    this.names = names;
  }
}

/** A file of Quilto can't be loaded. */
export class MissingPart extends Error {}

/** The font of a text can't be loaded. */
export class MissingFont extends Error {}

/** The drawing of a sticker can't be loaded. */
export class MissingSticker extends Error {}

/** The device's graphics stopped, and usually they come back. */
export class GraphicsStopped extends Error {}

export function problemOf(error: unknown): PictureProblem {
  if (error instanceof UnreadablePhotos) return { kind: "unreadable photos", names: error.names };
  if (error instanceof HeldUpPhotos) return { kind: "held up photos", names: error.names };
  if (error instanceof MissingFont) return { kind: "no font" };
  if (error instanceof MissingSticker) return { kind: "no sticker" };
  if (error instanceof MissingPart) return { kind: "missing part" };
  if (error instanceof GraphicsStopped) return { kind: "graphics stopped" };
  if (error instanceof DOMException && error.name === "QuotaExceededError") return { kind: "no room" };
  if (error instanceof DOMException && error.name === "NoModificationAllowedError") return { kind: "folder not writable" };
  if (error instanceof UndecodedPhoto) return { kind: "unknown", reason: reasonOf(error), undecoded: error.photoName };
  return { kind: "unknown", reason: reasonOf(error) };
}

function reasonOf(error: unknown): string {
  if (!(error instanceof Error || error instanceof DOMException)) return String(error);
  return `${error.name}: ${error.message}${error.cause === undefined ? "" : ` (${reasonOf(error.cause)})`}`;
}

/** For a report that anyone can read. Longer names first, because one can be a part of another. */
export function withoutNames(reason: string, names: readonly string[]): string {
  return [...new Set(names)].filter((name) => name !== "").sort((a, b) => b.length - a.length).reduce((text, name) => text.replaceAll(name, "[a file]"), reason);
}
