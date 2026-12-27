/**
 * Calls back when somebody or something opens or closes a section, before the next press.
 * The browser's `toggle` event can come after that press has begun, and what moves away under it isn't chosen.
 */
export function onOpenOrClose(section: HTMLDetailsElement, act: () => void): void {
  let wasOpen = section.open;
  new MutationObserver(() => {
    if (section.open === wasOpen) return; // Opened again while open, or closed and opened at once.
    wasOpen = section.open;
    act();
  }).observe(section, { attributeFilter: ["open"] });
}
