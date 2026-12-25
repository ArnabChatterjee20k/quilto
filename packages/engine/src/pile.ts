/** Puts a text or a sticker over or under all others of its kind. Gives the same list when it is there already. */
export function moveInPile<Thing extends { readonly id: string }>(pile: readonly Thing[], id: string, to: "front" | "back"): readonly Thing[] {
  const thing = pile.find((thing) => thing.id === id);
  if (!thing || pile.at(to === "front" ? -1 : 0) === thing) return pile;
  const others = pile.filter((other) => other !== thing);
  return to === "front" ? [...others, thing] : [thing, ...others];
}
