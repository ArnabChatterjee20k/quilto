import type { FaceBox } from "@quilto/engine";
import { FaceFinder } from "../../../crates/faces/web/face-finder.ts";
import facesUrl from "../../../crates/faces/web/quilto_faces.wasm?url";
import { createAnimeFilter, PAINTED_SIZE, type AnimeStyle } from "./anime-filter.ts";
import type { AnimeModel } from "./anime-model.ts";
import { colorFlat, paintFlat } from "./anime-painting.ts";
import { hideFace } from "./face-hiding.ts";
import { FACE_PICTURE_SIZE } from "./face-picture.ts";
import { SHRINKING } from "./picture-shrinking.ts";

export interface AnimeRequest {
  readonly file: File;
  /** "ai" has to be downloaded first. */
  readonly style: AnimeStyle | "ai";
  readonly hidesFaces: boolean;
}

/** What comes before the answer while the model is downloaded, from 0 to 1. */
export interface ModelProgress {
  readonly downloaded: number;
}

/** Undefined when the file couldn't be opened. */
export type AnimeAnswer = "no-model" | { readonly picture: Blob; readonly faces: readonly FaceBox[] } | undefined;

/** Small faces in groups are only found in a larger picture, and parts of the photo show them larger still. */
const LOOKED_AT = 640;
const PARTS: readonly (readonly [x: number, y: number])[] = [[0, 0], [0.4, 0], [0, 0.4], [0.4, 0.4]];
const PART_SIZE = 0.6;

const finder = fetch(facesUrl).then((file) => file.arrayBuffer()).then((bytes) => WebAssembly.compile(bytes)).then((module) => FaceFinder.create(module));

addEventListener("message", async ({ data }: MessageEvent<AnimeRequest>) => postMessage((await paint(data).catch(() => undefined)) satisfies AnimeAnswer));

let filter: ReturnType<typeof createAnimeFilter> | undefined;

/** Without a graphics card that is fast enough it is drawn in a simpler way. A processor that stands in for one needs a minute for each photo. */
function drawn(canvas: OffscreenCanvas, context: OffscreenCanvasRenderingContext2D, style: AnimeStyle): OffscreenCanvas {
  try {
    return (filter ??= createAnimeFilter()).paint(canvas, style);
  } catch (error) {
    console.warn("Drawn without the graphics card:", error);
    filter = undefined;
    const painted = context.getImageData(0, 0, canvas.width, canvas.height);
    paintFlat(painted.data, canvas.width, canvas.height);
    colorFlat(painted.data, style);
    context.putImageData(painted, 0, 0);
    return canvas;
  }
}

let model: Promise<AnimeModel> | undefined;

const loadModel = () => (model ??= import("./anime-model.ts").then(({ loadAnimeModel }) => loadAnimeModel((downloaded) => postMessage({ downloaded } satisfies ModelProgress))));

async function paint({ file, style, hidesFaces }: AnimeRequest): Promise<AnimeAnswer> {
  const aiModel = style === "ai" ? await loadModel().catch((error: unknown) => console.warn("No model:", error)) : undefined;
  if (style === "ai" && !aiModel) return "no-model";
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, PAINTED_SIZE / Math.max(bitmap.width, bitmap.height));
  const [width, height] = [Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale))];
  const canvas = new OffscreenCanvas(width, height), context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.fillStyle = "#fff"; // JPEG has nothing that is see-through.
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = SHRINKING;
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const faces = findAllFaces(await finder, canvas);
  // The smaller ones first, because those are usually behind the others.
  const ordered = [...faces].sort((one, other) => one.height - other.height);
  // Before it is drawn, so that no style can bring out something of a hidden face.
  if (hidesFaces) for (const face of ordered) hideFace(context, face);
  return {
    picture: await (style === "ai" ? await aiModel!.paint(canvas) : drawn(canvas, context, style)).convertToBlob({ type: "image/jpeg", quality: 0.9 }),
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
      const known = found.findIndex((other) => isSame(box, other));
      if (known < 0) found.push(box);
      else found[known] = around(found[known]!, box); // Each look finds other edges, and none of the face may be left out.
    }
  };
  lookAt(0, 0, width, height, FACE_PICTURE_SIZE);
  if (Math.max(width, height) > FACE_PICTURE_SIZE) lookAt(0, 0, width, height, LOOKED_AT);
  if (Math.max(width, height) > LOOKED_AT) for (const [x, y] of PARTS) lookAt(x * width, y * height, PART_SIZE * width, PART_SIZE * height, LOOKED_AT);
  return found;
}

function around(one: FaceBox, other: FaceBox): FaceBox {
  const [x, y] = [Math.min(one.x, other.x), Math.min(one.y, other.y)];
  return { x, y, width: Math.max(one.x + one.width, other.x + other.width) - x, height: Math.max(one.y + one.height, other.y + other.height) - y };
}

/** A part can show only a piece of a face, whose box is smaller then. */
function isSame(one: FaceBox, other: FaceBox): boolean {
  const across = Math.min(one.x + one.width, other.x + other.width) - Math.max(one.x, other.x);
  const down = Math.min(one.y + one.height, other.y + other.height) - Math.max(one.y, other.y);
  return across > 0 && down > 0 && across * down > 0.4 * Math.min(one.width * one.height, other.width * other.height);
}
