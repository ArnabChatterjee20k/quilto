import type { stickerGroups } from "@quilto/engine";

/** By preset, the stickers that belong to its occasion. */
export const fittingStickers: Readonly<Record<string, (typeof stickerGroups)[number]>> = {
  birthday: "party", wedding: "love", travel: "travel", baby: "love", holidays: "holidays", "year-in-review": "party", garden: "seasons", love: "love", sweetheart: "love", "big-number": "party",
  "gold-initials": "love", "new-year": "party",
  party: "party", "our-day": "love", "love-notes": "love",
  diwali: "party", "festival-of-colors": "party", "best-friends": "love", "my-pet": "seasons",
  eid: "seasons", "lunar-new-year": "party", graduation: "everyday", anniversary: "love", team: "party",
};
