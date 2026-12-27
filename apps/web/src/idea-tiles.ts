import type { Idea } from "@quilto/engine";
import { ignoreSecondTap } from "./second-tap.ts";

export interface IdeaTiles {
  /** For the end of the row. */
  readonly all: readonly HTMLButtonElement[];
  /** These ideas, and More ideas while there are others. None at all is an empty list. */
  show(ideas: readonly Idea[], hasMore: boolean, canSpread: boolean): void;
}

const wordsOf = (idea: Idea) => (idea.kind === "pages" ? `Spread over ${idea.count} pages` : { photomosaic: "One picture made of all", video: "A short video", year: "As a number" }[idea.kind]);

/** What else can be made of the photos, and other suggestions, as buttons after the suggested presets. */
export function createIdeaTiles(choose: (idea: Idea) => void, showMore: () => void): IdeaTiles {
  const button = (onClick: () => void) => {
    const tile = Object.assign(document.createElement("button"), { type: "button", className: "idea", hidden: true });
    const [picture, words] = [document.createElement("span"), document.createElement("span")];
    picture.className = "idea-picture";
    tile.append(picture, words);
    tile.addEventListener("click", () => {
      ignoreSecondTap(); // Something else can be there afterwards.
      onClick();
    });
    return { tile, picture, words };
  };
  const shown: (Idea | undefined)[] = [];
  const tiles = [0, 1].map((i) => button(() => choose(shown[i]!)));
  const more = button(showMore);
  more.tile.id = "more-ideas";
  more.words.textContent = "More ideas";
  more.picture.textContent = "+6";
  more.picture.ariaHidden = "true";

  return {
    all: [...tiles, more].map(({ tile }) => tile),
    show(ideas, hasMore, canSpread) {
      const focused = [...tiles, more].find(({ tile }) => tile === document.activeElement)?.tile;
      tiles.forEach(({ tile, picture, words }, i) => {
        const idea = (shown[i] = ideas[i]);
        tile.hidden = !idea;
        if (!idea) return;
        tile.disabled = idea.kind === "pages" && !canSpread;
        tile.dataset["kind"] = idea.kind;
        picture.textContent = idea.kind === "year" ? `${idea.year}` : "";
        words.textContent = wordsOf(idea);
      });
      more.tile.hidden = !hasMore;
      if (focused?.hidden) more.tile.focus({ preventScroll: true }); // Its idea is what the collage is now.
    },
  };
}
