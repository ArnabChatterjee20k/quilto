import type { FaceBox } from "@quilto/engine";
import { FaceFinder } from "../../../crates/faces/web/face-finder.ts";
import facesUrl from "../../../crates/faces/web/quilto_faces.wasm?url";
import { ANIME_SIZE, colorsOfFace, drawAnimeFace, paintFlat } from "./anime-painting.ts";
import { FACE_PICTURE_SIZE } from "./face-picture.ts";
import { SHRINKING } from "./picture-shrinking.ts";

export interface AnimeRequest {
  readonly file: File;
  /** People in it get other faces than with another number. */
  readonly variety: number;
}

/** Undefined when the file couldn't be opened. */
export type AnimeAnswer = { readonly picture: Blob; readonly faces: readonly FaceBox[] } | undefined;

/** Small faces in groups are only found in a larger picture, and parts of the photo show them larger still. */
const LOOKED_AT = 640;
const PARTS: readonly (readonly [x: number, y: number])[] = [[0, 0], [0.4, 0], [0, 0.4], [0.4, 0.4]];
const PART_SIZE = 0.6;

const finder = fetch(facesUrl).then((file) => file.arrayBuffer()).then((bytes) => WebAssembly.compile(bytes)).then((module) => FaceFinder.create(module));

addEventListener("message", async ({ data }: MessageEvent<AnimeRequest>) => postMessage((await paint(data).catch(() => undefined)) satisfies AnimeAnswer));

async function paint({ file, variety }: AnimeRequest): Promise<AnimeAnswer> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, ANIME_SIZE / Math.max(bitmap.width, bitmap.height));
  const [width, height] = [Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale))];
  const canvas = new OffscreenCanvas(width, height), context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.fillStyle = "#fff"; // JPEG has nothing that is see-through.
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = SHRINKING;
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const faces = findAllFaces(await finder, canvas);
  const painted = context.getImageData(0, 0, width, height);
  paintFlat(painted.data, width, height);
  context.putImageData(painted, 0, 0);
  // The smaller ones first, because those are usually behind the others.
  const ordered = [...faces].sort((one, other) => one.height - other.height);
  for (const [i, face] of ordered.entries()) drawAnimeFace(context, face, colorsOfFace(painted.data, width, height, face), variety + i);
  return {
    picture: await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 }),
    faces: ordered.reverse().map((face) => ({ x: face.x / width, y: face.y / height, width: face.width / width, height: face.height / height })),
  };
}

/** In pixels of the canvas. One that isn't found stays recognizable, so this looks several times. */
function findAllFaces(finder: FaceFinder, canvas: OffscreenCanvas): FaceBox[] {
  const { width, height } = canvas, found: FaceBox[] = [];
  const lookAt = (left: number, top: number, wide: number, high: number, size: number) => {
    const scale = Math.min(1, size / Math.max(wide, high)), [across, down] = [Math.max(1, Math.round(wide * scale)), Math.max(1, Math.round(high * scale))];
    const context = new OffscreenCanvas(across, down).getContext("2d", { willReadFrequently: true })!;
    context.imageSmoothingQuality = SHRINKING;
    context.drawImage(canvas, left, top, wide, high, 0, 0, across, down);
    for (const face of finder.find(context.getImageData(0, 0, across, down).data, across, down)) {
      const box = { x: left + face.x / scale, y: top + face.y / scale, width: face.width / scale, height: face.height / scale };
      if (!found.some((other) => isSame(box, other))) found.push(box);
    }
  };
  lookAt(0, 0, width, height, FACE_PICTURE_SIZE);
  if (Math.max(width, height) > FACE_PICTURE_SIZE) lookAt(0, 0, width, height, LOOKED_AT);
  if (Math.max(width, height) > LOOKED_AT) for (const [x, y] of PARTS) lookAt(x * width, y * height, PART_SIZE * width, PART_SIZE * height, LOOKED_AT);
  return found;
}

/** A part can show only a piece of a face, whose box is smaller then. */
function isSame(one: FaceBox, other: FaceBox): boolean {
  const across = Math.min(one.x + one.width, other.x + other.width) - Math.max(one.x, other.x);
  const down = Math.min(one.y + one.height, other.y + other.height) - Math.max(one.y, other.y);
  return across > 0 && down > 0 && across * down > 0.4 * Math.min(one.width * one.height, other.width * other.height);
}
