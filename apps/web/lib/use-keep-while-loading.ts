import * as React from "react"

/**
 * Keeps a query's last answer while the next one loads, so a tab or period that asks for new data
 * doesn't swap the page for a placeholder. `shownFor` is what `data` belongs to: label the content
 * with it, not with the new pick, so old numbers never pass as the new tab's.
 */
export function useKeepWhileLoading<T, Pick>(data: T | undefined, pick: Pick) {
  const [last, setLast] = React.useState<{ data: T; pick: Pick }>()
  if (data !== undefined && last?.data !== data) setLast({ data, pick })
  if (data === undefined && last) return { data: last.data, shownFor: last.pick, updating: true }
  return { data, shownFor: pick, updating: false }
}
