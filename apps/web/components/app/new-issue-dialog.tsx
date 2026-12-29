"use client"

import * as React from "react"
import { useAction } from "convex/react"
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
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"

type Kind = "idea" | "improvement" | "bug" | "other"

const KINDS: { value: Kind; label: string }[] = [
  { value: "idea", label: "Idea" },
  { value: "improvement", label: "Improvement" },
  { value: "bug", label: "Bug" },
  { value: "other", label: "Other" },
]

/** Linear's priorities, in its numbers: 0 none, then 1 (urgent) to 4 (low). */
export const PRIORITIES = [
  { value: 0, label: "No priority" },
  { value: 1, label: "Urgent" },
  { value: 2, label: "High" },
  { value: 3, label: "Medium" },
  { value: 4, label: "Low" },
] as const

const PRIORITY_ITEMS = PRIORITIES.map((p) => ({ value: String(p.value), label: p.label }))

// Same as ISSUE_LIMITS in the backend's issues.ts.
const TITLE_MAX = 200
const DESCRIPTION_MAX = 10_000

/** File a new issue in Otto's Linear team, from the staff Issues page. */
export function NewIssueDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const create = useAction(api.issues.create)
  const [title, setTitle] = React.useState("")
  const [description, setDescription] = React.useState("")
  const [kind, setKind] = React.useState<Kind>("idea")
  const [priority, setPriority] = React.useState("0")
  const [pending, setPending] = React.useState(false)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!title.trim()) return
    setPending(true)
    try {
      const issue = await create({ title, description, kind, priority: Number(priority) })
      toast.add({
        title: "Issue added",
        description: `${issue.identifier}: ${issue.title}`,
        type: "success",
        actionProps: {
          children: "Open in Linear",
          onClick: () => window.open(issue.url, "_blank", "noopener,noreferrer"),
        },
      })
      setTitle("")
      setDescription("")
      setKind("idea")
      setPriority("0")
      onOpenChange(false)
    } catch (error) {
      toast.add({ title: "Couldn't add the issue", description: errorMessage(error), type: "error" })
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-6">
          <DialogHeader>
            <DialogTitle>New issue</DialogTitle>
            <DialogDescription>
              Files it in Otto&apos;s Linear team, with your name, and notes it in the audit log.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="issue-title">Title</FieldLabel>
              <Input
                id="issue-title"
                required
                maxLength={TITLE_MAX}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Sort the leaderboard by streak"
              />
            </Field>
            <Field>
              <FieldLabel>What is it?</FieldLabel>
              <SegmentedControl aria-label="What is it?" value={kind} onValueChange={setKind} options={KINDS} />
              <FieldDescription>Added as a label, when the team has one by that name.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="issue-priority">Priority</FieldLabel>
              <Select
                items={PRIORITY_ITEMS}
                value={priority}
                onValueChange={(value) => value !== null && setPriority(value as string)}
              >
                <SelectTrigger id="issue-priority" className="w-full sm:w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRIORITY_ITEMS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="issue-description">Description</FieldLabel>
              <Textarea
                id="issue-description"
                rows={6}
                className="min-h-32"
                maxLength={DESCRIPTION_MAX}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  kind === "bug" ? "What happened, and what should have?" : "What should change, and why?"
                }
              />
              <FieldDescription>Markdown works, like in Linear.</FieldDescription>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="submit" disabled={pending || !title.trim()}>
              {pending && <Spinner data-icon="inline-start" />}
              Add issue
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
