import * as React from "react"

/**
 * Wraps each run of plain text among `children` in a span, so a flex title can
 * trim its text (`text-box` doesn't apply to flex containers or to the
 * anonymous boxes around bare text). Elements pass through untouched.
 */
export function wrapTextRuns(children: React.ReactNode, className?: string): React.ReactNode {
  const out: React.ReactNode[] = []
  let run: (string | number)[] = []
  const flush = () => {
    if (run.length === 0) return
    out.push(
      <span key={`text-${out.length}`} data-slot="text" className={className}>
        {run.join("")}
      </span>
    )
    run = []
  }
  // toArray keys the elements and drops null, undefined and booleans.
  for (const child of React.Children.toArray(children)) {
    if (typeof child === "string" || typeof child === "number") {
      run.push(child)
    } else {
      flush()
      out.push(child)
    }
  }
  flush()
  return out
}
