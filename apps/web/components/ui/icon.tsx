import type * as React from "react"
import { HugeiconsIcon } from "@hugeicons/react"

/**
 * Line weight for every icon. Hugeicons are drawn at 24px with 1.5px lines;
 * shrunk to 16px those get thin enough to look jagged on scaled displays, so
 * the app draws them a little heavier. Change it here to change it everywhere.
 */
export const ICON_STROKE_WIDTH = 2

/** A Hugeicons icon with the app's line weight. Pass `strokeWidth` to override. */
export function Icon(props: React.ComponentProps<typeof HugeiconsIcon>) {
  return <HugeiconsIcon strokeWidth={ICON_STROKE_WIDTH} {...props} />
}
