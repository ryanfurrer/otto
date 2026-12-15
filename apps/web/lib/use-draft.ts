"use client"

import * as React from "react"

/**
 * Local edits to some saved values. `dirty` while they differ. When the saved
 * values change (after a save, or someone else's edit) and there are no local
 * edits, the draft follows them; local edits are kept until saved or reset.
 */
export function useDraft<T>(saved: T) {
  const savedKey = JSON.stringify(saved)
  const [base, setBase] = React.useState(savedKey)
  const [draft, setDraft] = React.useState(saved)

  if (savedKey !== base) {
    // Adjusting state during render: https://react.dev/learn/you-might-not-need-an-effect
    if (JSON.stringify(draft) === base) setDraft(saved)
    setBase(savedKey)
  }

  const dirty = JSON.stringify(draft) !== base
  const reset = () => setDraft(JSON.parse(base) as T)
  return { draft, setDraft, dirty, reset }
}
