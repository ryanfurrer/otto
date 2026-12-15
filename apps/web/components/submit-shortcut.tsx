"use client"

import * as React from "react"

/**
 * Cmd+Enter (Ctrl+Enter on Windows and Linux) saves the form you're typing in,
 * or confirms the open alert dialog. Disabled buttons stay disabled: if the
 * form's save button can't be pressed, the shortcut does nothing either.
 */
export function SubmitShortcut() {
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.defaultPrevented) return
      if (event.isComposing || event.repeat) return
      const target = event.target instanceof Element ? event.target : null

      const form = target?.closest("form") ?? openDialog()?.querySelector("form")
      if (form) {
        const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')
        event.preventDefault()
        if (submit?.disabled) return
        form.requestSubmit(submit ?? undefined)
        return
      }

      const action = openDialog()?.querySelector<HTMLButtonElement>('[data-slot="alert-dialog-action"]')
      if (action) {
        event.preventDefault()
        if (!action.disabled) action.click()
      }
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [])
  return null
}

/** The dialog on top, if one is open. */
function openDialog() {
  const open = document.querySelectorAll<HTMLElement>(
    '[data-slot="dialog-content"][data-open], [data-slot="alert-dialog-content"][data-open]',
  )
  return open.length ? open[open.length - 1] : null
}
