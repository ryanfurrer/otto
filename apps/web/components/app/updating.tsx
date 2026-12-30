import { Spinner } from "@/components/ui/spinner"

/** On content kept while its replacement loads, with `data-updating`: mutes its text once the wait is noticeable. */
export const UPDATING_TEXT = "transition-colors data-updating:text-muted-foreground data-updating:delay-300"

/** Shows beside kept content once the wait is noticeable. Always takes its space, so nothing moves. */
export function UpdatingSpinner({ updating }: { updating: boolean }) {
  return (
    <span className="size-3.5 shrink-0 text-muted-foreground" aria-hidden>
      {updating && <Spinner className="size-3.5 transition-opacity delay-300 starting:opacity-0" />}
    </span>
  )
}
