"use client"

import * as React from "react"
import { useConvex, useMutation } from "convex/react"
import type { ConvexReactClient } from "convex/react"
import { useParams } from "next/navigation"
import { api } from "@repo/backend/convex/_generated/api"
import type { Id } from "@repo/backend/convex/_generated/dataModel"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"

type Kind = "idea" | "improvement" | "bug" | "other"

// Short labels so all four fit at 390px.
const KINDS: { value: Kind; label: string }[] = [
  { value: "idea", label: "Idea" },
  { value: "improvement", label: "Improvement" },
  { value: "bug", label: "Bug" },
  { value: "other", label: "Other" },
]

const PLACEHOLDER: Record<Kind, string> = {
  idea: "What should Otto do that it doesn't yet?",
  improvement: "What does Otto do that could work better?",
  bug: "What happened, and what did you expect?",
  other: "What's on your mind?",
}

const NOTE_MAX = 1000

/**
 * Watch the feedback until it reaches Linear, like the bot does for its thanks.
 * If Otto added it to a request that's already open, swap the thanks toast for
 * one that says so. Gives up after a few minutes (Linear may not be set up).
 */
function followFiling(convex: ConvexReactClient, id: Id<"feedback">, thanksToast: string) {
  const watch = convex.watchQuery(api.feedback.filingFromDashboard, { id })
  let done = false
  const stop = () => {
    done = true
    clearTimeout(timeout)
    unsubscribe()
  }
  const check = () => {
    if (done) return
    let filing
    try {
      filing = watch.localQueryResult()
    } catch {
      stop()
      return
    }
    if (!filing) return
    stop()
    if (!filing.addedToExisting) return
    toast.close(thanksToast)
    toast.add({
      title: "Sent",
      description: "It matched an existing request, so we added yours to it.",
      type: "success",
    })
  }
  const timeout = setTimeout(stop, 5 * 60 * 1000)
  const unsubscribe = watch.onUpdate(check)
  // In case it was already filed before the watch started.
  check()
}

/** Feedback for the people who make Otto. Filed in their Linear. Same as /feedback in Discord. */
export function FeedbackDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const send = useMutation(api.feedback.submitFromDashboard)
  const convex = useConvex()
  // On a server's pages, say which server it's about.
  const params = useParams<{ guildId?: string }>()
  const [kind, setKind] = React.useState<Kind>("idea")
  const [note, setNote] = React.useState("")
  const [pending, setPending] = React.useState(false)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!note.trim()) return
    setPending(true)
    try {
const id = await send({ kind, note, guildId: params.guildId })
      track("feedback_sent", { kind })
      const thanks = toast.add({
        title: "Thanks for the feedback!",
        description: "It's on its way.",
        type: "success",
      })
      followFiling(convex, id, thanks)
      setNote("")
      setKind("idea")
      onOpenChange(false)
    } catch (error) {
      toast.add({
        title: "Couldn't send it",
        description: errorMessage(error),
        type: "error",
      })
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-6">
          <DialogHeader>
            <DialogTitle>Send feedback</DialogTitle>
            <DialogDescription>
              Ideas, improvements, bugs, anything at all. It goes to the people who make Otto, with your Discord name.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel>What is it?</FieldLabel>
              <SegmentedControl aria-label="What is it?" value={kind} onValueChange={setKind} options={KINDS} />
              <FieldDescription>Idea: something new. Improvement: make something that exists better.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="feedback-note">Tell us about it</FieldLabel>
              <Textarea
                id="feedback-note"
                rows={5}
                className="min-h-28"
                maxLength={NOTE_MAX}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={PLACEHOLDER[kind]}
              />
              <FieldDescription>
                In Discord, use /feedback, or right-click a message and pick Apps, then Send as feedback to Otto.
              </FieldDescription>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="submit" disabled={pending || !note.trim()}>
              {pending && <Spinner data-icon="inline-start" />}
              Send
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
