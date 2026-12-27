/** What can be cut by the lower edge. */
const PARTS = "[role=radio], button, label, summary, p, h2, .row, input";
/** In CSS pixels: so much of something has to be missing, or in sight, to be seen as cut. */
const SEEN = 10;

/** Where the open section scrolls in itself, its lower edge goes through a row, never between two. So it shows that there is more. Gives what does it at once for a section that has just opened. */
export function keepRowsCut(panel: HTMLElement): () => void {
  const fit = () => {
    const section = panel.querySelector<HTMLElement>(":scope > details[open]");
    if (!section) return;
    const { scrollTop } = section;
    section.style.maxHeight = "";
    const height = section.clientHeight;
    if (getComputedStyle(section).overflowY !== "auto" || section.scrollHeight <= height + 1) return;
    // What stays at the lower edge covers what is behind it.
    const below = section.querySelector<HTMLElement>("#background-adjustments"), covered = below && getComputedStyle(below).position === "sticky" ? below.offsetHeight : 0;
    const start = section.getBoundingClientRect().top + section.clientTop - section.scrollTop, edge = height - covered;
    let last = { top: 0, bottom: 0 };
    let isCut = false;
    for (const part of section.querySelectorAll<HTMLElement>(PARTS)) {
      if (below?.contains(part) || part.parentElement === section || !part.checkVisibility()) continue;
      const box = part.getBoundingClientRect(), top = box.top - start, bottom = box.bottom - start;
      if (box.height < 2 * SEEN) continue;
      if (top < edge - SEEN && bottom > edge + SEEN) isCut = true;
      else if (bottom <= edge + SEEN && bottom > last.bottom) last = { top, bottom };
    }
    const cut = (last.top + last.bottom) / 2 + covered;
    if (!isCut && cut > height / 2) section.style.maxHeight = `${cut}px`;
    if (section.scrollTop !== scrollTop) section.scrollTop = scrollTop;
  };
  const observer = new ResizeObserver(fit);
  observer.observe(panel);
  for (const controls of panel.querySelectorAll(":scope > details > .controls")) observer.observe(controls);
  return fit;
}
