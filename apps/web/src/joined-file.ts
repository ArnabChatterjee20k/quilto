import type { JoiningNews, JoiningRequest } from "./joining-worker.ts";
import { joiningWorker } from "./parts.ts";
import { newPictureName, removePicture, takePicture } from "./picture-file.ts";
import type { TakenPicture } from "./picture-file.ts";
import { areFilesHeld } from "./save-picture.ts";

export interface JoinedFile extends TakenPicture {
  readonly file: File;
}

/**
 * A file made of several private ones, as one of its own. A browser opens each part only when a download gets there, so without this the
 * download fails once they are removed, as when the page closes. Where that can't be written, it stays in parts. Rejects when it is aborted.
 */
export async function joined(file: File, signal: AbortSignal, onProgress: (part: number) => void): Promise<JoinedFile> {
  const inParts: JoinedFile = { file, release() {} };
  if (window.saveFile) return inParts; // It has written all when it answers.
  const url = await joiningWorker.load().catch(() => undefined);
  await areFilesHeld;
  signal.throwIfAborted();
  if (!url) return inParts;
  const fileName = newPictureName();
  const worker = new Worker(url, { type: "module", name: "joining-worker" });
  try {
    const isOnDisk = await new Promise<boolean>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<JoiningNews>) => ("progress" in data ? onProgress(data.progress) : resolve(data.isOnDisk));
      worker.onerror = () => resolve(false);
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      worker.postMessage({ file, fileName } satisfies JoiningRequest);
    });
    if (isOnDisk) {
      const { file: whole, release } = await takePicture(fileName, file.type);
      return { file: new File([whole], file.name, { type: file.type }), release };
    }
  } catch (error) {
    worker.terminate();
    void removePicture(fileName);
    signal.throwIfAborted();
    console.warn("The file stays in parts:", error);
    return inParts;
  } finally {
    worker.terminate();
  }
  void removePicture(fileName);
  return inParts;
}
