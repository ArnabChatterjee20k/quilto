// Runs before the page. It is all that the page knows of this app: how to save a file.
{
  const PART_BYTES = 4 * 1024 * 1024;
  const { invoke } = window.__TAURI_INTERNALS__;

  /** The app rejects with the name of the exception that the page expects. */
  const ask = (command, input) => invoke(command, input).catch((name) => {
    throw new DOMException("The picture was not saved", name);
  });

  window.saveFile = async (file, name) => {
    const folder = await ask("choose_picture_file", { name });
    if (folder === null) return undefined;
    try {
      for (let start = 0; start < file.size; start += PART_BYTES)
        await ask("write_picture", await file.slice(start, start + PART_BYTES).arrayBuffer());
      await ask("finish_picture");
    } catch (error) {
      await invoke("discard_picture");
      throw error;
    }
    return folder;
  };
}
