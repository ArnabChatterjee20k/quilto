import type { FaceBox } from "@quilto/engine";
import { FaceFinder } from "../../../crates/faces/web/face-finder.ts";
import { FACE_PICTURE_SIZE } from "./face-picture.ts";
import { SHRINKING } from "./picture-shrinking.ts";
import facesUrl from "../../../crates/faces/web/quilto_faces.wasm?url";

export interface FaceRequest {
  readonly photoId: string;
  /** A small copy of the photo, or the original when there is none. */
  readonly picture: Blob;
}

export interface FacesOfPhoto {
  readonly photoId: string;
  /** The largest first. Undefined when looking for them failed. */
  readonly faces: readonly FaceBox[] | undefined;
}

const finder = fetch(facesUrl).then((file) => file.arrayBuffer()).then((bytes) => WebAssembly.compile(bytes)).then((module) => FaceFinder.create(module));

addEventListener("message", async ({ data: { photoId, picture } }: MessageEvent<FaceRequest>) => {
  const faces = await findFaces(picture).catch(() => undefined);
  postMessage({ photoId, faces } satisfies FacesOfPhoto);
});

async function findFaces(picture: Blob): Promise<FaceBox[]> {
  const bitmap = await createImageBitmap(picture);
  try {
    const scale = Math.min(1, FACE_PICTURE_SIZE / Math.max(bitmap.width, bitmap.height));
    const [width, height] = [Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale))];
    const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })!;
    context.imageSmoothingQuality = SHRINKING;
    context.drawImage(bitmap, 0, 0, width, height);
    const found = (await finder).find(context.getImageData(0, 0, width, height).data, width, height);
    return found.sort((one, other) => other.width * other.height - one.width * one.height)
      .map((face) => ({ x: face.x / width, y: face.y / height, width: face.width / width, height: face.height / height }));
  } finally {
    bitmap.close();
  }
}
