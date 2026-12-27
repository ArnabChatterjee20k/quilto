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

/** In `localStorage`, while For you is open among the presets. */
const FOR_YOU_OPEN = "for-you-open";

/** The next collage begins with the group that this one has open. */
export function noteForYou(isOpen: boolean): void {
  try {
    if (isOpen) localStorage.setItem(FOR_YOU_OPEN, "yes");
    else localStorage.removeItem(FOR_YOU_OPEN);
  } catch {
    // Turned off. Then it begins with all presets.
  }
}

export function wasForYouOpen(): boolean {
  try {
    return localStorage.getItem(FOR_YOU_OPEN) !== null;
  } catch {
    return false;
  }
}
