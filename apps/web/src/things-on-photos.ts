import { holdsPhoto, holdsWell, onItsPhoto, photoHeldBy } from "@quilto/engine";
import type { AroundThings, CollageSticker, OnPhoto } from "@quilto/engine";

export interface PlacedPhotos extends Omit<AroundThings, "taken"> {
  /** Which photo is in each place. */
  readonly ids: readonly string[];
}

/** Tape and clips of a preset belong to their photo: they move, turn, grow and go with it. In another color they still do, until somebody moves them. */
export interface ThingsOnPhotos {
  /** The stickers, with these where their photos are now. The same list when all are there. `photoIds` are all photos of the page. */
  follow(stickers: readonly CollageSticker[], photoIds: readonly string[], photos: PlacedPhotos): readonly CollageSticker[];
  /** Whether `follow` knows a photo for it. */
  isOnPhoto(sticker: CollageSticker): boolean;
}

/** Of one that didn't come with the preset, or got another color, the place tells. */
export const canBelongToPhoto = (sticker: CollageSticker) => (sticker.fromPreset || sticker.findsPlace) === true && holdsPhoto(sticker);

/**
 * Which photo it is isn't kept: it can be told from where the thing lies, as long as nothing has moved since. So it works for collages of any age,
 * and is found when they are shown for the first time.
 */
export function createThingsOnPhotos(): ThingsOnPhotos {
  const known = new WeakMap<CollageSticker, { readonly photoId: string; readonly photoIds: readonly string[]; readonly on: OnPhoto }>();
  return {
    follow(stickers, photoIds, photos) {
      // A photomosaic shows a photo in many places, and photos that aren't there yet have none.
      if (!stickers.some(canBelongToPhoto) || photos.ids.length !== photoIds.length) return stickers;
      let isSameList = true;
      const next = stickers.flatMap((sticker) => {
        if (!canBelongToPhoto(sticker)) return [sticker];
        const before = known.get(sticker);
        if (!before) {
          const on = photoHeldBy(sticker, photos);
          if (on && (sticker.fromPreset || holdsWell(sticker, on))) known.set(sticker, { photoId: photos.ids[on.photo]!, photoIds, on });
          return [sticker];
        }
        const photoId = photoIds.includes(before.photoId) ? before.photoId : replacedBy(before.photoId, before.photoIds, photoIds);
        const photo = photoId === undefined ? -1 : photos.ids.indexOf(photoId);
        const moved = photo < 0 ? undefined : onItsPhoto(sticker, { ...before.on, photo }, photos);
        if (moved) known.set(moved, { photoId: photoId!, photoIds, on: before.on });
        isSameList &&= moved === sticker;
        return moved ? [moved] : [];
      });
      return isSameList ? stickers : next;
    },
    isOnPhoto: (sticker) => known.has(sticker),
  };
}

/** The photo that came in the place of one that is gone. */
function replacedBy(goneId: string, before: readonly string[], now: readonly string[]): string | undefined {
  const id = before.length === now.length ? now[before.indexOf(goneId)] : undefined;
  return id !== undefined && !before.includes(id) ? id : undefined;
}
