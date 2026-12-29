/**
 * Give each card or `PageSection` a `SectionNavLayout` links to. It clears the sticky top bar
 * (56px), and the tab bar under it on phones (45px), with a little room above the card. It clears
 * both even while the top bar is hidden on phones, since a scroll up brings it back. A plain module,
 * so server components like `PageSection` can use it too.
 */
export const SECTION_SCROLL_MARGIN = "scroll-mt-28 lg:scroll-mt-20"
