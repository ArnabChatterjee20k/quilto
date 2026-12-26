const LOOK_AGAIN_MS = 300;

/**
 * WebKit refuses to read anything from when the page is about to go until it is back, or stays after all, even a few bytes
 * that the page made itself (#946). A file that can't be read then isn't broken.
 */
export const isReadingRefused = () => new Blob(["."]).arrayBuffer().then(() => false, () => true);

export async function untilFilesCanBeRead(): Promise<void> {
  while (await isReadingRefused()) await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS));
}

/** Reading isn't refused in the very moment when the page is about to go. */
const REFUSED_WITHIN_MS = 300;

/**
 * For work that reads files for long. What fails after the page was about to go may only have failed for that: WebKit breaks off all that is
 * under way, also when the person then stays. Call `end` when the work is over.
 */
export function watchLeaving(): { hasStayed(): Promise<boolean>; end(): void } {
  let wasAboutToGo = false;
  const note = () => void (wasAboutToGo = true);
  addEventListener("beforeunload", note); // Only now, because Firefox may keep no page for Back that has one.
  return {
    /** Whether the page was about to go since the last call and is still here. While it goes, there is no answer. */
    async hasStayed() {
      if (!wasAboutToGo) return false;
      await new Promise((resolve) => setTimeout(resolve, REFUSED_WITHIN_MS));
      await untilFilesCanBeRead();
      wasAboutToGo = false;
      return true;
    },
    end: () => removeEventListener("beforeunload", note),
  };
}
