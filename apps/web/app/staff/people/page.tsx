"use client"

import * as React from "react"
import { useMutation, useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { Copy01Icon, PlusSignIcon } from "@hugeicons/core-free-icons"

import { UserAvatar } from "@/components/app/guild-avatar"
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
  AlertDialogTrigger,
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
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"

type Person = FunctionReturnType<typeof api.staff.people>["people"][number]

/** Who's on Otto's staff. Only the owner adds and removes people. */
export default function StaffPeoplePage() {
  const data = useQuery(api.staff.people)
  const status = useQuery(api.staff.status)
  const [code, setCode] = React.useState<{ code: string; name: string } | null>(null)

  if (!data) return <Skeleton className="h-64" />

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Staff</CardTitle>
          <CardDescription>
            Staff can change limits and see usage. Only the owner adds and removes staff, and only the owner skips
            limits.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col divide-y">
          {data.people.map((person) => (
            <PersonRow key={person.staffId} person={person} canEdit={data.canEdit} onCode={setCode} />
          ))}
        </CardContent>
      </Card>
      {data.canEdit && <AddStaff onCode={setCode} />}
      {status && <StaffSetUpCard key={status.email} change needsCode={false} email={status.email} />}
      <CodeDialog code={code} onClose={() => setCode(null)} />
    </>
  )
}

function PersonRow({
  person,
  canEdit,
  onCode,
}: {
  person: Person
  canEdit: boolean
  onCode: (code: { code: string; name: string }) => void
}) {
  const newCode = useMutation(api.staff.newSetupCode)
  const remove = useMutation(api.staff.remove)
  const expired = person.codeExpiresAt !== null && person.codeExpiresAt < Date.now()

  return (
    <div className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
      <UserAvatar name={person.name} avatarUrl={person.avatarUrl} className="size-8" />
      <div className="flex min-w-0 flex-1 basis-52 flex-col">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
          <span className="truncate">{person.invited ? `@${person.name}` : person.name}</span>
          {person.isOwner && <Badge>Owner</Badge>}
          {!person.ready && (
            <Badge variant={expired ? "warning" : person.invited ? "info" : "outline"}>
              {expired ? "Code expired" : person.invited ? "Invited" : "Not set up yet"}
            </Badge>
          )}
        </span>
        <span className="truncate text-sm text-muted-foreground">
          {person.email}
          {person.username && ` (@${person.username})`}
        </span>
      </div>
      {canEdit && !person.isOwner && (
        <div className="ms-11 flex gap-2 sm:ms-0">
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              try {
                const { code } = await newCode({ staffId: person.staffId })
                onCode({ code, name: person.name })
              } catch (error) {
                toast.add({ title: "Couldn't make a code", description: errorMessage(error), type: "error" })
              }
            }}
          >
            New setup code
          </Button>
          <AlertDialog>
            <AlertDialogTrigger render={<Button variant="ghost" size="sm" />}>Remove</AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Remove {person.name} from staff?</AlertDialogTitle>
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
                      toast.add({ title: `${person.name} removed from staff`, type: "success" })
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
        </div>
      )}
    </div>
  )
}

function AddStaff({ onCode }: { onCode: (code: { code: string; name: string }) => void }) {
  const add = useMutation(api.staff.add)
  const [who, setWho] = React.useState("")
  const [email, setEmail] = React.useState("")
  const [pending, setPending] = React.useState(false)

  return (
    <Card>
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
              {pending ? <Spinner data-icon="inline-start" /> : <Icon icon={PlusSignIcon} data-icon="inline-start" />}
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
