/** In `localStorage`, from the first collage on this device on. */
export const HAD_COLLAGE = "had-collage";

export function hasHadCollage(): boolean {
  try {
    return localStorage.getItem(HAD_COLLAGE) !== null;
  } catch {
    return false;
  }
}

/** Whether this is the first one. It is only once. */
export function isFirstCollage(): boolean {
  try {
    if (localStorage.getItem(HAD_COLLAGE)) return false;
    localStorage.setItem(HAD_COLLAGE, "yes");
    return true;
  } catch {
    return false; // Turned off. Then it would be the first one each time.
  }
}
