/** In `localStorage`, from the first collage on this device on. */
export const HAD_COLLAGE = "had-collage";

/** Whether the next one is the first. */
export function hasHadNone(): boolean {
  try {
    return !localStorage.getItem(HAD_COLLAGE);
  } catch {
    return false;
  }
}

/** Whether this is the first one. It is only once. */
export function isFirstCollage(): boolean {
  if (!hasHadNone()) return false;
  try {
    localStorage.setItem(HAD_COLLAGE, "yes");
    return true;
  } catch {
    return false; // Turned off. Then it would be the first one each time.
  }
}
