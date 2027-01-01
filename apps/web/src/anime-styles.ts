/** What the anime styles are called, also in links and kept collages. So a name on the left never changes. */
export const animeStyleNames = {
  soft: "Soft", nineties: "90s", manga: "Manga",
  "big-eyes": "Big eyes", "hand-drawn": "Hand-drawn", storybook: "Storybook", meadow: "Meadow", "clear-sky": "Clear sky", "cool-sky": "Cool sky", ink: "Ink",
} as const;
export type AnimeStyleId = keyof typeof animeStyleNames;

const WITHOUT_MODEL: ReadonlySet<string> = new Set<AnimeStyleId>(["soft", "nineties", "manga"]);
/** The desktop app comes without the models, and may ask no website for them. */
export const hasAnimeModels = !/^tauri:|\/\/tauri\.localhost/.test(globalThis.location?.href ?? "");
/** More on top of each other only take time. A link from a stranger can name any number. */
const MOST_STYLES = 6;

/** Those of them that there are, the last ones if there are too many. */
export const animeStylesIn = (value: unknown): readonly AnimeStyleId[] =>
  (Array.isArray(value) ? value.slice(-MOST_STYLES).filter((style): style is AnimeStyleId => typeof style === "string" && Object.hasOwn(animeStyleNames, style)) : []);
export const canDrawAnime = (style: AnimeStyleId) => hasAnimeModels || WITHOUT_MODEL.has(style);

const lists = new Intl.ListFormat("en");
export const namesOfStyles = (styles: readonly AnimeStyleId[]) => lists.format(styles.map((style) => animeStyleNames[style]));
