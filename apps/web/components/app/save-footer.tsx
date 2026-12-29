"use client"

import { useMarkTabUnsaved } from "@/components/app/page-tabs"
import { Button } from "@/components/ui/button"
import { CardFooter } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"

/**
 * The footer of a settings card that saves with a button: Discard (only while
 * there are changes) and Save. Put the card's fields in a form whose submit
 * saves them. On a page with `PageTabs`, it also marks the tab while there are changes.
 */
export function SaveFooter({
  dirty,
  pending,
  onReset,
  disabled,
}: {
  dirty: boolean
  pending: boolean
  onReset: () => void
  disabled?: boolean
}) {
  useMarkTabUnsaved(dirty)
  return (
    <CardFooter className="justify-end gap-2">
      {dirty && (
        <Button type="button" variant="ghost" onClick={onReset} disabled={pending}>
          Discard
        </Button>
      )}
      <Button type="submit" disabled={!dirty || pending || disabled}>
        {pending && <Spinner data-icon="inline-start" />}
        Save
      </Button>
    </CardFooter>
  )
}
