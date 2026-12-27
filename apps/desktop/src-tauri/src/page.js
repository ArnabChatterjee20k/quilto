// Runs before the page. It is all that the page knows of this app: how to save a file,
// which collage file was opened, how much room there is for its photos, where small copies of them can stay, what it does without,
// and when it is on the screen.
{
  const PART_BYTES = 4 * 1024 * 1024;
  const { invoke } = window.__TAURI_INTERNALS__;

  /** They come as a list of numbers once a request to the app has failed, see page_bytes.rs. */
  const bytesOf = (answer) => answer instanceof ArrayBuffer ? answer : Uint8Array.from(answer).buffer;

  /** The app rejects with the name of the exception that the page expects. */
  const ask = (command, input, options) => invoke(command, input, options).catch((name) => {
    throw new DOMException("The file was not saved", name);
  });

  // WebKit on Linux has no sharing. On a Mac and on Windows nobody has tried it in a window like this one (#419).
  delete Navigator.prototype.canShare;
  // The page has no use for these.
  delete window.RTCPeerConnection;
  delete window.webkitRTCPeerConnection;

  window.roomToKeep = () => invoke("room_to_keep");

  window.smallCopies = {
    // Async, because a name that is no proper text can't be encoded. Then there is no copy.
    read: async (key) => bytesOf(await invoke("read_small_copy", { key: encodeURIComponent(key) })),
    keep: async (key, copy) => invoke("keep_small_copy", copy, { headers: { key: encodeURIComponent(key) } }),
    size: () => invoke("small_copies_size"),
    removeAll: () => invoke("remove_small_copies"),
  };

  window.takeCollageFile = async () => {
    const taken = await invoke("take_collage_file");
    if (taken === null) return undefined;
    const { file, size, name } = taken;
    return { size, name, read: async (start, end) => bytesOf(await invoke("read_collage_file", { file, start, end })) };
  };

  /** What came of it is only at its place once all of it is there. */
  const writePicture = async (picture, file, signal, onProgress) => {
    for (let start = 0; start < file.size; start += PART_BYTES) {
      signal.throwIfAborted();
      await ask("write_picture", await file.slice(start, start + PART_BYTES).arrayBuffer(), { headers: { picture: String(picture), start: String(start) } });
      onProgress(Math.min(1, (start + PART_BYTES) / file.size));
    }
    await ask("finish_picture", { picture, size: file.size });
  };

  window.chooseFolder = async () => {
    const name = await ask("choose_picture_folder");
    return name === null ? undefined : {
      name,
      async write(file, signal, onProgress) {
        const picture = await ask("open_in_folder", { name: file.name });
        const discard = () => invoke("discard_picture", { picture });
        signal.addEventListener("abort", discard);
        try {
          await writePicture(picture, file, signal, onProgress);
        } catch (error) {
          await discard();
          throw error;
        } finally {
          signal.removeEventListener("abort", discard);
        }
      },
    };
  };

  window.saveFile = async (file, name, signal, onProgress = () => {}) => {
    const place = await ask("choose_picture_file", { name });
    if (place === null) return undefined;
    const { picture, folder } = place;
    // At once, because a slow disk can still be busy with the last part. All that comes after it is refused.
    const discard = () => invoke("discard_picture", { picture });
    signal.addEventListener("abort", discard);
    try {
      signal.throwIfAborted();
      const made = typeof file === "function" ? await file() : file; // Making it can take long, so the question comes first.
      if (!made) {
        await discard();
        return undefined;
      }
      signal.throwIfAborted();
      await writePicture(picture, made, signal, onProgress);
    } catch (error) {
      await discard();
      throw error;
    } finally {
      signal.removeEventListener("abort", discard);
    }
    return folder;
  };

  // On Linux the window says that Quilto is starting until then. Elsewhere nobody listens. The second frame begins once the first one is drawn.
  addEventListener("DOMContentLoaded", () => {
    const tell = () => {
      if (document.body.hasAttribute("data-opening")) return;
      opening.disconnect();
      requestAnimationFrame(() => requestAnimationFrame(() => invoke("page_is_shown").catch(() => {})));
    };
    const opening = new MutationObserver(tell);
    opening.observe(document.body, { attributeFilter: ["data-opening"] });
    tell();
  });
}
