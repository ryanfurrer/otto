import type * as React from "react"

/** Whether a list is at its limit. `max` is null when this person has no limit (Otto's owner). */
export function atLimit(count: number, max: number | null | undefined) {
  return max != null && count >= max
}

/**
 * "3 of 25 trackers." under a list that has a limit. With no limit for this
 * person (`max` null), only `children` show. Turn the list's New button off
 * at the limit with `atLimit`.
 */
export function ListLimitFooter({
  count,
  max,
  things,
  children,
}: {
  count: number
  max: number | null | undefined
  /** What the list holds, plural, like "trackers". */
  things: string
  /** More about the limit, after the count. */
  children?: React.ReactNode
}) {
  const showCount = max != null
  if (!showCount && !children) return null
  return (
    <p className="trim-y text-sm text-pretty text-muted-foreground">
      {showCount && `${count} of ${max} ${things}.`}
      {showCount && children && " "}
      {children}
    </p>
  )
}
