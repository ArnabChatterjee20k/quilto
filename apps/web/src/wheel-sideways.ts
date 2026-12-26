/** A mouse wheel only turns up and down. Over a row that is longer than its place, it goes along the row. */
export function turnWheelSideways(row: HTMLElement): void {
  row.addEventListener("wheel", (event) => {
    if (event.deltaX === 0 && !event.ctrlKey) row.scrollLeft += event.deltaY;
  }, { passive: true });
}
