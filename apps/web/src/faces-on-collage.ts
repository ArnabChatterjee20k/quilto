import { cornerRadiusOf, photoArea, photoInTile, stripUnder, wholePhotoPlacement } from "@quilto/engine";
import type { Collage, FaceBox, Photo, PhotoCrop, Placements } from "@quilto/engine";
import { collageFrom } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { edgesOf, overCut } from "./page-edges.ts";
import { areaOf } from "./text-place.ts";
import type { Area } from "./text-place.ts";

/** Photos where a collage has them. */
export interface PlacedPhotos {
  readonly collage: Collage;
  readonly placements: Placements;
  /** Clockwise degrees. */
  readonly angles: Float32Array;
}

/** In a box around a face. Hair and ears are outside. */
export const WHOLE_FACE = { x: 0, y: 0, width: 1, height: 1 };
const [HEAD, EYES_TO_MOUTH] = [{ x: -0.15, y: -0.3, width: 1.3, height: 1.3 }, { x: 0.1, y: 0.3, width: 0.8, height: 0.6 }];
/** What a caption keeps clear, the most important last. */
const PARTS_FOR_CAPTIONS = [WHOLE_FACE, HEAD, EYES_TO_MOUTH];

export function tileAreaOf({ placements, angles }: Pick<PlacedPhotos, "placements" | "angles">, index: number): Area {
  const [x, y, width, height] = placements.subarray(index * 4, index * 4 + 4) as unknown as [number, number, number, number];
  return areaOf(x + width / 2, y + height / 2, width, height, angles[index]!);
}

/** Where the photo is inside its tile: all of it, or what a frame around it leaves. */
export function photoPlacementIn({ collage, placements, angles }: PlacedPhotos, index: number): { placement: [number, number, number, number]; cornerRadius: number } {
  const [tileRadius, frame, strip, outline] = [cornerRadiusOf(collage), collage.photoStyle?.frame, stripUnder(collage, index), collage.outline ?? "rectangle"];
  const tile = placements.subarray(index * 4, index * 4 + 4);
  return {
    placement: photoInTile(tile, angles[index]!, tileRadius, frame, outline, strip),
    cornerRadius: photoArea(tile[2]!, tile[3]!, tileRadius, frame, outline, strip).cornerRadius,
  };
}

/** Where all of the photo would be, also what is cut off. */
export const wholePlacementIn = (placed: PlacedPhotos, photo: Photo, index: number): [number, number, number, number] =>
  wholePhotoPlacement(photo, photoPlacementIn(placed, index).placement, placed.angles[index]!, placed.collage.outline ?? "rectangle");

/** Where these faces of the photo at this index can be seen, or this part of them, in canvas pixels. The photo has its crop. */
export function facesIn(placed: PlacedPhotos, photo: Photo, index: number, faces: readonly FaceBox[], part = WHOLE_FACE): Area[] {
  if (faces.length === 0) return [];
  const tile = tileAreaOf(placed, index);
  const [x, y, width, height] = wholePlacementIn(placed, photo, index);
  const angle = placed.angles[index]!;
  const turn = (angle * Math.PI) / 180;
  return faces.flatMap((face) => {
    const [across, down] = [(face.x + face.width / 2 - 0.5) * width, (face.y + face.height / 2 - 0.5) * height];
    const [middleX, middleY] = [x + width / 2 + across * Math.cos(turn) - down * Math.sin(turn), y + height / 2 + across * Math.sin(turn) + down * Math.cos(turn)];
    const isSeen = middleX > tile.left && middleX < tile.right && middleY > tile.top && middleY < tile.bottom;
    if (!isSeen) return [];
    const [right, below] = [(part.x + part.width / 2 - 0.5) * face.width * width, (part.y + part.height / 2 - 0.5) * face.height * height];
    return areaOf(middleX + right * Math.cos(turn) - below * Math.sin(turn), middleY + right * Math.sin(turn) + below * Math.cos(turn), part.width * face.width * width, part.height * face.height * height, angle);
  });
}

/** What a caption on the photo keeps clear. */
export const facesForCaption = (placed: PlacedPhotos, photo: Photo, index: number, faces: readonly FaceBox[]): Area[] =>
  PARTS_FOR_CAPTIONS.flatMap((part) => facesIn(placed, photo, index, faces, part));

/** What the person chose, and only without that where the faces are. `photo` is for one at an edge of the page, whose cut goes past its faces. */
export function cropIn(page: CollageChoices, photoId: string, faces: readonly FaceBox[] | undefined, photo?: Photo): PhotoCrop | undefined {
  const { left, right } = edgesOf(page);
  const edge = left?.photoId === photoId ? left : right?.photoId === photoId ? right : undefined;
  const crop = (edge ? edge.crop : page.crops[photoId]) ?? (faces?.length ? { zoom: 1, faces, hasRoomBelow: page.hasRoomBelowFaces } : undefined);
  return (edge && photo && overCut().cropAtEdge(photo, crop, page, edge, faces ?? [], collageFrom(page, page.photoIds.length).photoStyle)?.crop) ?? crop;
}
