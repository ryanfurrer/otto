"use client"

import * as React from "react"
import { Collapsible } from "@base-ui/react/collapsible"
import { api } from "@repo/backend/convex/_generated/api"
import { replyVariants } from "@repo/backend/convex/lib/replies"
import { useMutation } from "convex/react"
import { ArrowDown01Icon, Delete02Icon, PencilEdit01Icon } from "@hugeicons/core-free-icons"

import { Detail, DetailList } from "@/components/app/detail-list"
import { EmojiText } from "@/components/app/emoji"
import { useGuild } from "@/components/app/guild-context"
import { ListRowActions } from "@/components/app/list-row"
import { SECTION_SCROLL_MARGIN } from "@/components/app/section-scroll-margin"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"
import { useRevealGrowth } from "@/lib/use-reveal-growth"
import { cn } from "@/lib/utils"

import { ReplyDialog } from "./reply-dialog"
import { draftOf, type Reply } from "./reply-fields"
import { hasPace, listensSummary, paceSummary, plainText, whereSummary, whoSummary } from "./reply-summary"

/** The name and the reply, which opens to everything it's set to, without going into Edit. */
export function ReplyRow({ reply, aiReady }: { reply: Reply; aiReady: boolean }) {
  const { guildId, channelName } = useGuild()
  const setEnabled = useMutation(api.replies.setEnabled)
  const [editing, setEditing] = React.useState(false)
  const [removing, setRemoving] = React.useState(false)
  const root = React.useRef<HTMLDivElement>(null)
  const panel = useRevealGrowth(root)
  const draft = draftOf(reply)
  const variants = replyVariants(reply)
  const toggle = async (enabled: boolean) => {
    try {
      await setEnabled({ guildId, replyId: reply._id, enabled })
      track("saved_reply_toggled", { on: enabled })
    } catch (error) {
      toast.add({ title: "Couldn't update", description: errorMessage(error), type: "error" })
    }
  }
  const edit = () => setEditing(true)
  const remove = () => setRemoving(true)
  const onOff = (
    <Switch checked={reply.enabled} onCheckedChange={(enabled) => void toggle(enabled)} aria-label={reply.name} />
  )
  return (
    <Collapsible.Root ref={root} role="listitem" className={cn("border max-sm:scroll-mb-14", SECTION_SCROLL_MARGIN)}>
      <div className="flex items-start gap-3 px-4 py-3">
        <Collapsible.Trigger className="group/row flex min-h-8 min-w-0 flex-1 cursor-pointer items-start gap-3 text-start text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <Icon
            icon={ArrowDown01Icon}
            className="mt-2 size-4 shrink-0 -rotate-90 text-muted-foreground transition-transform duration-200 group-hover/row:text-foreground group-data-panel-open/row:rotate-0 motion-reduce:transition-none"
          />
          <span className="flex min-w-0 flex-1 flex-col gap-1 py-1.5">
            <span className="flex flex-wrap items-center gap-2 font-medium">
              {reply.name}
              {!reply.enabled && <Badge variant="outline">Off</Badge>}
            </span>
            <span className="truncate text-muted-foreground group-data-panel-open/row:hidden">
              <EmojiText text={plainText(reply.reply)} />
            </span>
          </span>
        </Collapsible.Trigger>
        <ListRowActions
          name={reply.name}
          buttons={[{ label: "Edit", icon: PencilEdit01Icon, onSelect: edit }]}
          more={[{ label: "Delete", icon: Delete02Icon, onSelect: remove, destructive: true }]}
          className="max-sm:hidden"
        >
          {onOff}
        </ListRowActions>
        <div className="flex min-h-8 shrink-0 items-center sm:hidden">{onOff}</div>
      </div>
      <Collapsible.Panel
        ref={panel}
        className="h-(--collapsible-panel-height) overflow-clip transition-[height] duration-200 ease-out data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none"
      >
        <DetailList className="px-4 pb-5 sm:ps-11">
          <Detail label="Listens for">
            {reply.triggers.length === 0 ? "Anything they say to Otto" : reply.triggers.join(", ")}
          </Detail>
          <Detail label={variants.length > 1 ? "Replies" : "Reply"}>
            <span className="flex flex-col gap-2">
              {variants.map((text) => (
                <span key={text} className="whitespace-pre-line">
                  <EmojiText text={text} />
                </span>
              ))}
            </span>
          </Detail>
          <Detail label="Answers">
            {whoSummary(draft)}, in {listensSummary(draft)}
          </Detail>
          {hasPace(draft) && <Detail label="Timing">{paceSummary(draft)}</Detail>}
          {reply.anyMessage && <Detail label="Where">{whereSummary(draft, channelName)}</Detail>}
          {reply.anyMessage && (
            <Detail label="AI">{reply.aiAdapts && aiReady ? "Adapts the reply to the chat" : "Off"}</Detail>
          )}
        </DetailList>
        <div className="grid grid-cols-2 gap-3 px-4 pb-4 sm:hidden">
          <Button variant="outline" className="h-10" onClick={remove}>
            <Icon icon={Delete02Icon} data-icon="inline-start" />
            Delete
          </Button>
          <Button variant="outline" className="h-10" onClick={edit}>
            <Icon icon={PencilEdit01Icon} data-icon="inline-start" />
            Edit
          </Button>
        </div>
      </Collapsible.Panel>
      <ReplyDialog aiReady={aiReady} reply={reply} open={editing} onOpenChange={setEditing} />
      <RemoveReply reply={reply} open={removing} onOpenChange={setRemoving} />
    </Collapsible.Root>
  )
}

function RemoveReply({
  reply,
  open,
  onOpenChange,
}: {
  reply: Reply
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { guildId } = useGuild()
  const remove = useMutation(api.replies.remove)
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {reply.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Otto stops sending it, and its text is gone for good. Replies it already sent stay in Discord.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={async () => {
              try {
                await remove({ guildId, replyId: reply._id })
                track("saved_reply_deleted")
                toast.add({ title: `Deleted ${reply.name}`, type: "success" })
              } catch (error) {
                toast.add({ title: "Couldn't delete", description: errorMessage(error), type: "error" })
              }
            }}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
