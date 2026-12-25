/**
 * Safari leaves a button without the focus when it is clicked. Then nothing on the page has it, and what gives it on when a
 * button goes away, or takes the arrow keys afterwards, never starts. Here a clicked button takes it, as in other browsers.
 */
addEventListener("click", ({ target, detail }) => {
  const isByHand = detail > 0;
  if (!isByHand || document.activeElement !== document.body || !(target instanceof Element)) return;
  target.closest<HTMLElement>("button, summary")?.focus({ preventScroll: true });
}, { capture: true });
