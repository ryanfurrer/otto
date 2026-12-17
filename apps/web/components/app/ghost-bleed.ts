/**
 * The only place Otto uses negative margins. A ghost button's box only shows on hover, so at rest its text or
 * icon should line up with the content around it, not its invisible box. These pull the button out by its
 * padding (and a chevron by the space Hugeicons leaves around it). Never use them on anything whose box shows
 * at rest, or to line up text.
 */
export const GHOST_BLEED = {
  /** A `size="sm"` button ending in a chevron, at the end of a heading row (like `MoreLink`). */
  smEnd: "-my-2 -me-2",
  /** A `size="icon-sm"` chevron in a CardAction: the chevron lines up with the card's content below it. */
  iconSmEnd: "-my-1 -me-[calc(--spacing(1.5)+--spacing(4)/3)]",
} as const
