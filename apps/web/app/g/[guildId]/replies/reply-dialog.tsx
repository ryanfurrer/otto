"use client"

import * as React from "react"
import { useMutation } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

import { useGuild } from "@/components/app/guild-context"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"
import { useControlledOpen } from "@/lib/use-controlled-open"

import { BLANK_DRAFT, draftOf, type Draft, type Reply } from "./reply-fields"
import { ReplyForm } from "./reply-form"
import { autoName, missingFrom } from "./reply-summary"

/** New and Edit for a saved reply. */
export function ReplyDialog({
  aiReady,
  reply,
  trigger,
  ...control
}: {
  /** AI answers are on in this server, so AI can adapt replies. */
  aiReady: boolean
  reply?: Reply
  trigger?: React.ReactElement
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const { guildId } = useGuild()
  const save = useMutation(api.replies.save)
  const [open, setOpen] = useControlledOpen(control)
  const [draft, setDraft] = React.useState<Draft>(BLANK_DRAFT)
  const [pending, setPending] = React.useState(false)
  const popup = React.useRef<HTMLDivElement>(null)

  // Fill the form each time the dialog opens, however it was opened.
  const [filledFor, setFilledFor] = React.useState(false)
  if (open !== filledFor) {
    setFilledFor(open)
    if (open) setDraft(reply ? draftOf(reply) : BLANK_DRAFT)
  }

  const id = reply?._id ?? "new"
  const forMembers = draft.who === "members"
  const anyMessage = draft.listens === "any"
  const missing = missingFrom(draft)
  const name = draft.name.trim() || autoName(draft)
  const ready = !missing && !!name

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!ready) return
    setPending(true)
    try {
      const { triggers, enabled, members, chance, cooldownMinutes, alternatives } = draft
      const { repliesBeforeRest, aiAdapts, channelMode, channelIds } = draft
      await save({
        guildId,
        replyId: reply?._id,
        name,
        triggers,
        reply: draft.reply,
        alternatives,
        enabled,
        // The server drops the settings a reply no longer uses.
        members: forMembers ? members : [],
        ...(forMembers || anyMessage ? { chance, cooldownMinutes } : {}),
        ...(anyMessage ? { anyMessage, repliesBeforeRest, aiAdapts, channelMode, channelIds } : {}),
      })
      track(reply ? "saved_reply_edited" : "saved_reply_created", {
        triggers: triggers.length,
        any_message: anyMessage,
      })
      toast.add({ title: reply ? "Saved" : "Reply added", type: "success" })
      setOpen(false)
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger render={trigger} />}
      <DialogContent
        anchor="top"
        className="sm:max-w-2xl"
        ref={popup}
        initialFocus={() =>
          matchMedia("(pointer: coarse)").matches ? popup.current : document.getElementById(`reply-phrases-${id}`)
        }
      >
        <form onSubmit={submit} className="flex min-w-0 flex-col gap-6">
          <DialogHeader>
            <DialogTitle>{reply ? `Edit ${reply.name}` : "New reply"}</DialogTitle>
            <DialogDescription className="sr-only">
              {anyMessage
                ? `Otto sends this when ${forMembers ? "a chosen member's message" : "any message"} includes one of its phrases, as whole words.`
                : forMembers
                  ? "Otto sends this when a chosen member @mentions it, anywhere in a message. Commands, like a reminder, still come first."
                  : "Otto sends this when an @Otto message includes one of its phrases, as whole words."}
            </DialogDescription>
          </DialogHeader>
          <ReplyForm id={id} draft={draft} onChange={setDraft} aiReady={aiReady} />
          <DialogFooter className="sm:items-center">
            {missing && <p className="text-sm text-muted-foreground max-sm:order-last sm:me-auto">{missing}</p>}
            <Button type="submit" disabled={pending || !ready}>
              {pending && <Spinner data-icon="inline-start" />}
              {reply ? "Save" : "Add reply"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export type LayoutProps = {
  id: string
  draft: Draft
  onChange: React.Dispatch<React.SetStateAction<Draft>>
  aiReady: boolean
}
