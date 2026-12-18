"use client"

import * as React from "react"
import { useMutation, useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { Add01Icon, Copy01Icon, Delete02Icon, Key01Icon } from "@hugeicons/core-free-icons"

import { UserAvatar } from "@/components/app/guild-avatar"
import { RowActions } from "@/components/app/row-actions"
import { StaffSetUpCard } from "@/components/app/staff-setup"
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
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
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"

type Person = FunctionReturnType<typeof api.staff.people>["people"][number]

/** Who's on Otto's staff. Only the owner adds and removes people. */
export default function StaffPeoplePage() {
  const data = useQuery(api.staff.people)
  const status = useQuery(api.staff.status)
  const [code, setCode] = React.useState<{ code: string; name: string } | null>(null)
  // When the page opened, to tell expired setup codes apart. Codes last a day, so this doesn't need to tick.
  const [now] = React.useState(() => Date.now())

  if (!data) return <Skeleton className="h-64" />

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-6">
        <p className="max-w-prose text-sm text-muted-foreground">
          Staff can change limits and see usage. Only the owner adds and removes staff, and only the owner skips limits.
        </p>
        <ItemGroup>
          {data.people.map((person) => (
            <PersonRow key={person.staffId} person={person} canEdit={data.canEdit} now={now} onCode={setCode} />
          ))}
        </ItemGroup>
      </div>
      {data.canEdit && <AddStaff onCode={setCode} />}
      {status && <StaffSetUpCard key={status.email} change needsCode={false} email={status.email} />}
      <CodeDialog code={code} onClose={() => setCode(null)} />
    </div>
  )
}

function PersonRow({
  person,
  canEdit,
  now,
  onCode,
}: {
  person: Person
  canEdit: boolean
  now: number
  onCode: (code: { code: string; name: string }) => void
}) {
  const newCode = useMutation(api.staff.newSetupCode)
  const remove = useMutation(api.staff.remove)
  const [removing, setRemoving] = React.useState(false)
  const expired = person.codeExpiresAt !== null && person.codeExpiresAt < now

  const makeCode = async () => {
    try {
      const { code } = await newCode({ staffId: person.staffId })
      track("staff_setup_code_created")
      onCode({ code, name: person.name })
    } catch (error) {
      toast.add({ title: "Couldn't make a code", description: errorMessage(error), type: "error" })
    }
  }

  return (
    <Item variant="outline">
      <ItemMedia>
        <UserAvatar name={person.name} avatarUrl={person.avatarUrl} className="size-10" />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle>
          <span className="truncate">{person.invited ? `@${person.name}` : person.name}</span>
          {person.isOwner && <Badge variant="secondary">Owner</Badge>}
          {!person.ready && (
            <Badge variant={expired ? "warning" : person.invited ? "info" : "outline"}>
              {expired ? "Code expired" : person.invited ? "Invited" : "Not set up yet"}
            </Badge>
          )}
        </ItemTitle>
        <ItemDescription className="truncate">
          {person.email}
          {person.username && ` (@${person.username})`}
        </ItemDescription>
      </ItemContent>
      {canEdit && !person.isOwner && (
        <>
          <RowActions
            actions={[
              { label: "New setup code", icon: Key01Icon, onSelect: () => void makeCode() },
              { label: "Remove", icon: Delete02Icon, onSelect: () => setRemoving(true), destructive: true },
            ]}
          />
          <AlertDialog open={removing} onOpenChange={setRemoving}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Remove {person.name}?</AlertDialogTitle>
                <AlertDialogDescription>
                  They lose the staff area right away, and their staff email and password stop working.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onClick={async () => {
                    try {
                      await remove({ staffId: person.staffId })
                      track("staff_member_removed")
                      toast.add({ title: `Removed ${person.name}`, type: "success" })
                    } catch (error) {
                      toast.add({ title: "Couldn't remove", description: errorMessage(error), type: "error" })
                    }
                  }}
                >
                  Remove
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </Item>
  )
}

function AddStaff({ onCode }: { onCode: (code: { code: string; name: string }) => void }) {
  const add = useMutation(api.staff.add)
  const [who, setWho] = React.useState("")
  const [email, setEmail] = React.useState("")
  const [pending, setPending] = React.useState(false)

  return (
    <Card variant="plain">
      <CardHeader>
        <CardTitle>Add staff</CardTitle>
        <CardDescription>
          They don&apos;t need to have used the dashboard yet. You&apos;ll get a setup code to send them.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={async (event) => {
            event.preventDefault()
            setPending(true)
            try {
              const { code } = await add({ who, email })
              track("staff_member_added")
              onCode({ code, name: who.trim().replace(/^@/, "") })
              setWho("")
              setEmail("")
            } catch (error) {
              toast.add({ title: "Couldn't add them", description: errorMessage(error), type: "error" })
            } finally {
              setPending(false)
            }
          }}
        >
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="add-who">Discord username</FieldLabel>
                <Input
                  id="add-who"
                  placeholder="username or user id"
                  required
                  value={who}
                  onChange={(e) => setWho(e.target.value)}
                  disabled={pending}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="add-email">Their email</FieldLabel>
                <Input
                  id="add-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={pending}
                />
                <FieldDescription>They sign in with this.</FieldDescription>
              </Field>
            </div>
            <Button type="submit" className="w-fit" disabled={pending}>
              {pending ? <Spinner data-icon="inline-start" /> : <Icon icon={Add01Icon} data-icon="inline-start" />}
              Add and make a setup code
            </Button>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}

function CodeDialog({ code, onClose }: { code: { code: string; name: string } | null; onClose: () => void }) {
  const staffUrl = typeof window === "undefined" ? "/staff" : `${window.location.host}/staff`
  return (
    <Dialog open={!!code} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Setup code for {code?.name}</DialogTitle>
          <DialogDescription>
            Send it to them however you like. It works once, for 24 hours, and this is the only time it shows. Making a
            new code cancels this one.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-center gap-2 rounded-xl border bg-muted px-4 py-3">
          <span className="font-mono text-xl tracking-widest">{code?.code}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Copy code"
            onClick={async () => {
              if (!code) return
              await navigator.clipboard.writeText(code.code)
              track("staff_setup_code_copied")
              toast.add({ title: "Code copied", type: "success" })
            }}
          >
            <Icon icon={Copy01Icon} />
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          They sign in with Discord at <span className="font-medium text-foreground">{staffUrl}</span>, then enter their
          email, this code and a new password.
        </p>
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
