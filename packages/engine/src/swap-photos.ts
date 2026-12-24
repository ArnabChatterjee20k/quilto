import type { Photo } from "./collage.ts";

/** The photos with two of them in each other's place, in every layout. The others stay where they are, or nearly. */
export function swapPhotos(photos: readonly Photo[], first: string, second: string): readonly Photo[] {
  const one = photos.find(({ id }) => id === first), other = photos.find(({ id }) => id === second);
  if (!one || !other || one === other) return photos;
  return photos.map((photo) => (photo === one ? inPlaceOf(other, one) : photo === other ? inPlaceOf(one, other) : photo));
}

function inPlaceOf(photo: Photo, left: Photo): Photo {
  const { placeShape: _, ...own } = photo;
  const shape = left.placeShape ?? shapeOf(left);
  return shape === shapeOf(photo) ? own : { ...own, placeShape: shape };
}

/** Photos with broken sizes are arranged as squares. */
function shapeOf({ width, height }: Photo): number {
  const shape = width / height;
  return width > 0 && height > 0 && shape < Infinity && shape > 0 ? shape : 1;
}
