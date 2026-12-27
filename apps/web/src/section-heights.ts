import { isShown } from "./shown.ts";

/** What can be cut by the lower edge. */
const PARTS = "[role=radio], button, label, summary, h2, .row, input"; // Not text, which looks whole when a line of it is missing.
/** What stays at the lower edge and covers what is behind it, while its own place is further down. */
const LINES = "#background-adjustments, #filter-strength, #effect-strength, #light-strength, #to-border, #collage-frame-width";
/** In CSS pixels: so much of something has to be missing, or in sight, to be seen as cut. */
const SEEN = 10;
const ROOM_FOR_RING = 4;

/** Where the open section scrolls in itself, its lower edge goes through a row, never between two. So it shows that there is more. Gives what does it at once for a section that has just opened. */
export function keepRowsCut(panel: HTMLElement): () => void {
  let wasInItself = false;
  const fit = () => {
    const section = panel.querySelector<HTMLElement>(":scope > details[open]");
    if (!section) return;
    const isInItself = getComputedStyle(section).overflowY === "auto";
    if (isInItself && !wasInItself) panel.scrollTop = 0; // It scrolled as a whole in a lower window. Now all names have room.
    wasInItself = isInItself;
    const { scrollTop } = section;
    section.style.maxHeight = section.style.scrollPaddingBottom = "";
    const height = section.clientHeight;
    if (!isInItself || section.scrollHeight <= height + 1) return;
    if (scrollTop > 0) section.scrollTop = 0; // It is about what shows before anybody scrolls.
    const start = section.getBoundingClientRect().top + section.clientTop;
    const lines = [...section.querySelectorAll<HTMLElement>(LINES)].filter((line) => isShown(line) && getComputedStyle(line).position === "sticky");
    section.style.scrollPaddingBottom = `${Math.max(0, ...lines.map((line) => line.offsetHeight + 2 * ROOM_FOR_RING))}px`; // So what gets the focus isn't behind them.
    const covered = Math.max(0, ...lines.map((line) => line.getBoundingClientRect()).filter(({ bottom }) => Math.abs(bottom - start - height) < 2).map(({ height }) => height));
    const edge = height - covered;
    let last = { top: 0, bottom: 0 };
    let isCut = false;
    for (const part of section.querySelectorAll<HTMLElement>(PARTS)) {
      if (lines.some((line) => line.contains(part)) || part.parentElement === section || !isShown(part)) continue;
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
