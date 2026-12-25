import { readPicture } from "./kept-collage.ts";
import type { KeptCollage, KeptPicture } from "./kept-collage.ts";

// Everything about a collage goes into the database as files. Values that are removed from a database can stay readable in
// the browser's own files for a long time. Files are deleted.

/** What a new version has to understand before it can tell whether it can read the rest. */
export interface PackedCollage {
  readonly format: number;
  readonly changedAt: number;
  readonly data: Blob;
}

export function packCollage({ format, changedAt, ...data }: KeptCollage): PackedCollage {
  return { format, changedAt, data: (self.name.startsWith("bytes") ? new TextEncoder().encode(JSON.stringify(data)) : new Blob([JSON.stringify(data)])) as Blob };
}

/** For `readCollage`. What is broken is left out. Throws when the file can't be read now, which can be over next time. */
export async function unpackCollage(value: unknown): Promise<unknown> {
  const { format, changedAt, data } = (value ?? {}) as Partial<Record<keyof PackedCollage, unknown>>;
  const text = data instanceof Uint8Array ? new TextDecoder().decode(data) : data instanceof Blob ? await data.text() : "";
  try {
    return { ...(JSON.parse(text) as object), format, changedAt };
  } catch {
    return { format, changedAt };
  }
}

/** One file for each picture, because browsers are slow with many: the length of the text, the text, the sample's pixels and the small copy. */
export function packPicture({ sample, small, ...rest }: KeptPicture): Blob {
  const text = new TextEncoder().encode(JSON.stringify({ ...rest, across: sample.width, down: sample.height, hasSmall: small !== undefined }));
  return new Blob([new Uint32Array([text.length]), text, sample.pixels as Uint8ClampedArray<ArrayBuffer>, ...(small ? [small] : [])]);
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
