/**
 * Changes the words on a button, also while it is pressed. Safari drops the click of a button whose text is put there anew
 * between press and release, for example because a field lost the focus. So the text itself stays, and only says something else.
 */
export function writeOnButton(place: Element, words: string): void {
  const text = place.firstChild;
  if (text && text instanceof Text && !text.nextSibling) text.data = words;
  else place.textContent = words;
}
