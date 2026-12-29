/**
 * For anything a link jumps to by its id. It clears the sticky top bar (56px) and the bar under it (45px:
 * a page's tabs, or a legal page's section menu on phones), with a little room above. It clears both even
 * while the top bar is hidden on phones, since a scroll up brings it back. A plain module, so server
 * components can use it too.
 */
export const SECTION_SCROLL_MARGIN = "scroll-mt-28"
