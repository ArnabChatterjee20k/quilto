import type { FaceBox } from "@quilto/engine";
import { FaceFinder } from "../../../crates/faces/web/face-finder.ts";
import facesUrl from "../../../crates/faces/web/quilto_faces.wasm?url";

export interface FaceRequest {
  readonly photoId: string;
  /** A small copy of the photo. */
  readonly picture: Blob;
}

export interface FacesOfPhoto {
  readonly photoId: string;
  /** The largest first. */
  readonly faces: readonly FaceBox[];
}

const finder = WebAssembly.compileStreaming(fetch(facesUrl)).then((module) => FaceFinder.create(module));

addEventListener("message", async ({ data: { photoId, picture } }: MessageEvent<FaceRequest>) => {
  const faces = await findFaces(picture).catch(() => []);
  postMessage({ photoId, faces } satisfies FacesOfPhoto);
});

async function findFaces(picture: Blob): Promise<FaceBox[]> {
  const bitmap = await createImageBitmap(picture);
  try {
    const { width, height } = bitmap;
    const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })!;
    context.drawImage(bitmap, 0, 0);
    const found = (await finder).find(context.getImageData(0, 0, width, height).data, width, height);
    return found.sort((one, other) => other.width * other.height - one.width * one.height)
      .map((face) => ({ x: face.x / width, y: face.y / height, width: face.width / width, height: face.height / height }));
  } finally {
    bitmap.close();
  }
}
