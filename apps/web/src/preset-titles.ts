import type { CollageText } from "@quilto/engine";
import type { PhotoDate } from "./date-worker.ts";

export type OfferedTitle = Pick<CollageText, "words" | "font">;

/** Titles that say what a preset is for. Without words, it is the year of the photos. */
export const presetTitles: Readonly<Record<string, Pick<OfferedTitle, "font"> & Partial<OfferedTitle>>> = {
  birthday: { words: "Happy birthday", font: "pacifico" },
  wedding: { words: "Our wedding", font: "cormorant-garamond" },
  travel: { words: "Travel", font: "courier-prime" },
  baby: { words: "Hello, baby", font: "shantell-sans" },
  holidays: { words: "Happy holidays", font: "fraunces" },
  "year-in-review": { font: "oswald" },
  garden: { words: "In the garden", font: "cormorant-garamond" },
  love: { words: "With love", font: "caveat" },
  sweetheart: { words: "You & me", font: "pacifico" },
  party: { words: "Let’s party", font: "shantell-sans" },
  "our-day": { words: "Our day", font: "cormorant-garamond" },
  "love-notes": { words: "All my love", font: "caveat" },
  diwali: { words: "Happy Diwali", font: "abril-fatface" },
  "festival-of-colors": { words: "Happy Holi", font: "righteous" },
  "best-friends": { words: "Best friends", font: "pacifico" },
  "my-pet": { words: "My best buddy", font: "shantell-sans" },
  eid: { words: "Eid Mubarak", font: "cormorant-garamond" },
  "lunar-new-year": { words: "Happy Lunar New Year", font: "abril-fatface" },
  graduation: { words: "We did it!", font: "fraunces" },
  anniversary: { words: "Happy anniversary", font: "cormorant-garamond" },
  team: { words: "What a team", font: "oswald" },
};

/** The year in which most photos were taken, and the later one of two. The dates of files don't count, because copying changes them. */
export function yearOfMost(dates: readonly (PhotoDate | null | undefined)[]): number | undefined {
  const counts = new Map<number, number>();
  for (const date of dates) {
    if (!date || date.isOfFile) continue;
    const year = new Date(date.at).getFullYear();
    counts.set(year, (counts.get(year) ?? 0) + 1);
  }
  return [...counts].sort(([year, count], [otherYear, otherCount]) => otherCount - count || otherYear - year)[0]?.[0];
}

/** The title that a preset offered, while its words are still the same. `year` is the one that would be offered now. */
export function unchangedTitle(texts: readonly CollageText[], year: () => number | undefined): CollageText | undefined {
  return texts.find(({ words, titleAt }) => (titleAt || texts.length === 1) && (Object.values(presetTitles).some((title) => title.words === words) || (/^\d{4}$/.test(words) && words === `${year()}`)));
}
