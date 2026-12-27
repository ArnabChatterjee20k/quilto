/** What a link to a design has after the page's address. Browsers send nothing from there on to a server. */
export const DESIGN_START = "#design=";
export const isDesignLink = (hash: string) => hash.startsWith(DESIGN_START);
