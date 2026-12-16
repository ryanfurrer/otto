"use client"

import * as React from "react"
import { useMutation } from "convex/react"
import { useParams } from "next/navigation"
import { api } from "@repo/backend/convex/_generated/api"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { errorMessage } from "@/lib/errors"

type Kind = "idea" | "bug" | "other"

const KINDS: { value: Kind; label: string }[] = [
  { value: "idea", label: "Idea" },
  { value: "bug", label: "Something's broken" },
  { value: "other", label: "Other" },
]

const NOTE_MAX = 1000

/** Feedback for the people who make Otto. Filed in their Linear. Same as /feedback in Discord. */
export function FeedbackDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const send = useMutation(api.feedback.submitFromDashboard)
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
      await send({ kind, note, guildId: params.guildId })
      toast.add({
        title: "Thanks for the feedback!",
        description: "It's on its way.",
        type: "success",
      })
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
              Ideas, bugs, anything at all. It goes to the people who make Otto,
              with your Discord name.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel>What is it?</FieldLabel>
              <ToggleGroup
                variant="outline"
                value={[kind]}
                onValueChange={(value) => {
                  const next = value[0] as Kind | undefined
                  if (next) setKind(next)
                }}
              >
                {KINDS.map((item) => (
                  <ToggleGroupItem key={item.value} value={item.value}>
                    {item.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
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
                placeholder={
                  kind === "bug"
                    ? "What happened, and what did you expect?"
                    : "What would make Otto better?"
                }
              />
              <FieldDescription>
                In Discord, use /feedback, or right-click a message and pick
                Apps, then Send as feedback to Otto.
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
