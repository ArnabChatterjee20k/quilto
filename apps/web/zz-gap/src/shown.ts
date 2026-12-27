/** Whether the page shows the element at all. Safari has `checkVisibility` since 17.4 only. */
export const isShown = (element: Element): boolean => element.checkVisibility?.() ?? element.getClientRects().length > 0;
