const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;

/** A photo that goes on on the next page. */
export interface PhotoOverEdge {
  readonly photoId: string;
  /** Of the page where the photo begins, from 1. */
  readonly page: number;
  readonly isOpenPage: boolean;
  /** No crop keeps the edge off its faces. */
  readonly isFaceCut: boolean;
  /** From 1, when only the other page shows a cut face, and this one looks right. */
  readonly onlyOnPage?: number;
}

/** What the note is about. */
export interface PhotosOverEdges {
  /** From the open page and to it. */
  find(): readonly PhotoOverEdge[];
  /** As one step. */
  keepOnItsPage(photo: PhotoOverEdge): void;
}

/** Says when the edge between two pages cuts a face. Quilto offers no such cut, but a face can be found later, and another size can leave no better one. */
export interface EdgeNote {
  /** Call it once nothing moves any more. Each photo is told about once on both of its pages, until its face is whole again. */
  look(): void;
  /** The person asked for it, also after Dismiss. */
  tellAgain(): void;
  readonly isShown: boolean;
}

/** `onShown` runs when the note comes or goes. */
export function createEdgeNote(photos: PhotosOverEdges, onShown: () => void, keepFocus: (change: () => void) => void, announce: (text: string) => void): EdgeNote {
  const note = element("edge-note"), text = element("edge-note-text");
  let shown: PhotoOverEdge | undefined;
  const dismissed = new Set<string>();
  const nameOf = ({ photoId, isOpenPage }: PhotoOverEdge) => `${photoId} ${isOpenPage}`;

  function look(): void {
    const found = photos.find();
    for (const photo of found) if (!photo.isFaceCut) dismissed.delete(nameOf(photo));
    const next = found.find((photo) => photo.isFaceCut && !dismissed.has(nameOf(photo)));
    const wasShown = shown;
    shown = next;
    if (next) {
      const says = next.onlyOnPage ? `The edge cuts a face on page ${next.onlyOnPage}.` : next.isOpenPage ? "The edge cuts a face." : `The edge cuts a face in the photo from page ${next.page}.`;
      if (note.hidden || text.textContent !== says) announce(says);
      text.textContent = says;
    }
    keepFocus(() => (note.hidden = !next));
    if (!wasShown !== !next) onShown();
  }

  element("keep-on-page").addEventListener("click", () => {
    if (shown) photos.keepOnItsPage(shown);
    look();
  });
  element("dismiss-edge-note").addEventListener("click", () => {
    if (shown) dismissed.add(nameOf(shown));
    look();
  });

  return {
    look,
    tellAgain() {
      dismissed.clear();
      look();
    },
    get isShown() {
      return !note.hidden;
    },
  };
}
