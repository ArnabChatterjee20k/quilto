import { formatFor, readPicture, writtenDown } from "./kept-collage.ts";
import type { KeptCollage, KeptPicture } from "./kept-collage.ts";

// Everything about a collage goes into the database as files. Values that are removed from a database can stay readable in
// the browser's own files for a long time. Files are deleted.
//
// Only in WebKit, the choices are bytes. When the page is reloaded while a file is written, WebKit can leave the
// database without an answer until the browser is started anew (#739). The choices are written after every click.

declare const byPackCollage: unique symbol;

/** Only `packCollage` makes one. What a new version has to understand before it can tell whether it can read the rest. */
export interface PackedCollage {
  readonly format: number;
  readonly changedAt: number;
  readonly sameSince?: number | undefined;
  readonly data: (Blob | Uint8Array<ArrayBuffer>) & { readonly [byPackCollage]: true };
}

export function packCollage({ format: _, changedAt, sameSince, ...data }: KeptCollage, isWebKit: boolean): PackedCollage {
  const text = JSON.stringify({ ...data, choices: writtenDown(data.choices) });
  return { format: formatFor(data.choices, isWebKit), changedAt, ...(sameSince !== undefined && { sameSince }), data: (isWebKit ? new TextEncoder().encode(text) : new Blob([text])) as PackedCollage["data"] };
}

/** For `readCollage`. What is broken is left out. Throws when the file can't be read now, which can be over next time. */
export async function unpackCollage(value: unknown): Promise<unknown> {
  const { format, changedAt, sameSince, data } = (value ?? {}) as Partial<Record<keyof PackedCollage, unknown>>;
  const text = data instanceof Blob ? await data.text() : data instanceof Uint8Array ? new TextDecoder().decode(data) : "";
  try {
    return { ...(JSON.parse(text) as object), format, changedAt, sameSince };
  } catch {
    return { format, changedAt };
  }
}

/** One file for each picture, because browsers are slow with many: the length of the text, the text, the sample's pixels and the small copy. */
export function packPicture({ sample, small, ...rest }: KeptPicture): Blob {
  const text = new TextEncoder().encode(JSON.stringify({ ...rest, across: sample.width, down: sample.height, hasSmall: small !== undefined }));
  // The database has the type itself, so it is known even while the file can't be read.
  return new Blob([new Uint32Array([text.length]), text, sample.pixels as Uint8ClampedArray<ArrayBuffer>, ...(small ? [small] : [])], { type: `${rest.fileSize} ${rest.fileDate}` });
}

/** Of a packed picture that can't be read now. Undefined for one from before this was noted. */
export function fileOfPacked({ type }: Blob): Pick<KeptPicture, "fileSize" | "fileDate"> | undefined {
  const [fileSize, fileDate] = type.split(" ").map(Number);
  return type !== "" && Number.isFinite(fileSize) && Number.isFinite(fileDate) ? { fileSize: fileSize!, fileDate: fileDate! } : undefined;
}

/** Undefined when it is broken. Throws when the file can't be read now, which can be over next time. */
export async function unpackPicture(value: unknown): Promise<KeptPicture | undefined> {
  if (!(value instanceof Blob)) return undefined;
  const bytes = await value.arrayBuffer();
  try {
    const textEnd = 4 + new Uint32Array(bytes, 0, 1)[0]!;
    const { across, down, hasSmall, ...rest } = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, textEnd - 4))) as Record<string, unknown>;
    const pixelsEnd = textEnd + Number(across) * Number(down) * 4;
    return readPicture({
      ...rest, sample: { width: across, height: down, pixels: new Uint8ClampedArray(bytes.slice(textEnd, pixelsEnd)) },
      ...(hasSmall === true && { small: new Uint8Array(bytes.slice(pixelsEnd)) }),
    });
  } catch {
    return undefined;
  }
}
