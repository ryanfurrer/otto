import * as React from "react"

/**
 * Open state for a dialog that can be opened by its own trigger or by its
 * parent (say, from a menu item). Pass `open` and `onOpenChange` to control it.
 */
export function useControlledOpen(control: { open?: boolean; onOpenChange?: (open: boolean) => void }) {
  const [own, setOwn] = React.useState(false)
  const open = control.open ?? own
  const setOpen = (next: boolean) => {
    if (control.open === undefined) setOwn(next)
    control.onOpenChange?.(next)
  }
  return [open, setOpen] as const
}
