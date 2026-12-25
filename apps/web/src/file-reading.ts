const LOOK_AGAIN_MS = 300;

/**
 * WebKit refuses to read anything from when the page is about to go until it is back, or stays after all, even a few bytes
 * that the page made itself (#946). A file that can't be read then isn't broken.
 */
export const isReadingRefused = () => new Blob(["."]).arrayBuffer().then(() => false, () => true);

export async function untilFilesCanBeRead(): Promise<void> {
  while (await isReadingRefused()) await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS));
}
