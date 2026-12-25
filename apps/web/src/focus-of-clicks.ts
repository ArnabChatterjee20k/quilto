/**
 * Safari leaves buttons, radio buttons and checkboxes without the focus when they are clicked. Then nothing on the page has it,
 * and what gives it on when a button goes away, or takes the arrow keys afterwards, never starts. Here they take it, as in
 * other browsers.
 */
addEventListener("click", ({ target, detail }) => {
  const isByHand = detail > 0;
  if (!isByHand || document.activeElement !== document.body || !(target instanceof Element)) return;
  const clicked = target.closest<HTMLElement>("button, summary, label, input:is([type=radio], [type=checkbox])");
  (clicked instanceof HTMLLabelElement ? clicked.control : clicked)?.focus({ preventScroll: true });
}, { capture: true });
