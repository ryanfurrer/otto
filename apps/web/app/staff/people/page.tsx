"use client"

import * as React from "react"
import { useMutation, useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { Add01Icon, Delete02Icon, Key01Icon } from "@hugeicons/core-free-icons"

import { CopyButton } from "@/components/app/copy-button"
import { UserAvatar } from "@/components/app/guild-avatar"
import { RowActions } from "@/components/app/row-actions"
import { ROLE_HELP, ROLE_LABELS, type GivenRole } from "@/components/app/staff-role"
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
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"

type Person = FunctionReturnType<typeof api.staff.people>["people"][number]
type SetupCode = { code: string; name: string; ready: boolean }

/**
 * Who's on Otto's staff, and each one's role. Admins and the owner add and remove people and change roles, for
 * everyone but the owner and themselves.
 */
export default function StaffPeoplePage() {
  const data = useQuery(api.staff.people)
  const status = useQuery(api.staff.status)
  const [code, setCode] = React.useState<SetupCode | null>(null)
  // When the page opened, to tell expired setup codes apart. Codes last a day, so this doesn't need to tick.
  const [now] = React.useState(() => Date.now())

  if (!data) return <Skeleton className="h-64" />

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-6">
        <dl className="grid max-w-prose grid-cols-[4rem_1fr] gap-3 text-sm text-muted-foreground">
          {ROLE_ITEMS.map((item) => (
            <React.Fragment key={item.value}>
              <dt className="font-medium text-foreground">{item.label}</dt>
              <dd>{ROLE_HELP[item.value]}</dd>
            </React.Fragment>
          ))}
          <dt className="font-medium text-foreground">{ROLE_LABELS.owner}</dt>
          <dd>{ROLE_HELP.owner}</dd>
        </dl>
        <ItemGroup>
          {data.people.map((person) => (
            <PersonRow key={person.staffId} person={person} now={now} onCode={setCode} />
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
  now,
  onCode,
}: {
  person: Person
  now: number
  onCode: (code: SetupCode) => void
}) {
  const newCode = useMutation(api.staff.newSetupCode)
  const remove = useMutation(api.staff.remove)
  const setRole = useMutation(api.staff.setRole)
  const [removing, setRemoving] = React.useState(false)
  const expired = person.codeExpiresAt !== null && person.codeExpiresAt < now

  const makeCode = async () => {
    try {
      const { code } = await newCode({ staffId: person.staffId })
      track("staff_setup_code_created")
      onCode({ code, name: person.name, ready: person.ready })
    } catch (error) {
      toast.add({ title: "Couldn't make a setup code", description: errorMessage(error), type: "error" })
    }
  }

  const changeRole = async (role: GivenRole) => {
    if (role === person.role) return
    try {
      await setRole({ staffId: person.staffId, role })
      toast.add({ title: `${person.name} is now ${role === "viewer" ? "a" : "an"} ${role}`, type: "success" })
    } catch (error) {
      toast.add({ title: "Couldn't change their role", description: errorMessage(error), type: "error" })
    }
  }
  const status = person.ready ? null : expired ? "Code expired" : person.invited ? "Invited" : "Not set up yet"
  // The role shows unless a role picker already does. One badge per row: until they're set up, their status
  // takes the badge and the role moves to the line under the name.
  const showRole = !person.canManage
  const details = [
    showRole && status && ROLE_LABELS[person.role],
    [person.email, person.username && (person.email ? `(@${person.username})` : `@${person.username}`)]
      .filter(Boolean)
      .join(" "),
  ]
    .filter(Boolean)
    .join(", ")

  return (
    <Item variant="outline">
      <ItemMedia>
        <UserAvatar name={person.name} avatarUrl={person.avatarUrl} className="size-10" />
      </ItemMedia>
      <ItemContent className="min-w-0">
        {/* A badge's height with or without one, so every row is as tall and the emails line up. */}
        <ItemTitle className="min-h-5">
          <span className="truncate">{person.invited ? `@${person.name}` : person.name}</span>
          {status ? (
            <Badge variant={expired ? "warning" : person.invited ? "info" : "outline"}>{status}</Badge>
          ) : (
            showRole && <Badge variant="outline">{ROLE_LABELS[person.role]}</Badge>
          )}
        </ItemTitle>
        {details && <ItemDescription className="truncate">{details}</ItemDescription>}
      </ItemContent>
      {person.canManage && (
        <>
          <RowActions
            actions={[
              { label: "New setup code", icon: Key01Icon, onSelect: () => void makeCode() },
              { label: "Remove", icon: Delete02Icon, onSelect: () => setRemoving(true), destructive: true },
            ]}
          >
            <RolePicker name={person.name} role={person.role} onChange={changeRole} />
          </RowActions>
          <AlertDialog open={removing} onOpenChange={setRemoving}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Remove {person.name}?</AlertDialogTitle>
                <AlertDialogDescription>
                  They lose access to the staff area right away, and their staff email and password stop working. Their
                  past changes stay in the audit log. You can add them again.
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
                      toast.add({
                        title: `Couldn't remove ${person.name}`,
                        description: errorMessage(error),
                        type: "error",
                      })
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

const ROLE_ITEMS = (["viewer", "editor", "admin"] as const).map((role) => ({ value: role, label: ROLE_LABELS[role] }))

/** A staff member's role, saved the moment it changes. Last in the row, like a list's on/off switch. */
function RolePicker({
  name,
  role,
  onChange,
}: {
  name: string
  role: Person["role"]
  onChange: (role: GivenRole) => void
}) {
  return (
    <Select items={ROLE_ITEMS} value={role} onValueChange={(next) => onChange(next as GivenRole)}>
      <SelectTrigger aria-label={`${name}'s role`} className="ms-2 w-28">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {ROLE_ITEMS.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

function AddStaff({ onCode }: { onCode: (code: SetupCode) => void }) {
  const add = useMutation(api.staff.add)
  const [who, setWho] = React.useState("")
  const [email, setEmail] = React.useState("")
  // Editor is what every staff member could do before roles.
  const [role, setRole] = React.useState<GivenRole>("editor")
  const [pending, setPending] = React.useState(false)

  return (
    <Card variant="plain">
      <CardHeader>
        <CardTitle>Add staff</CardTitle>
        <CardDescription>
          You&apos;ll get a setup code to send them, even if they&apos;ve never used the dashboard.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={async (event) => {
            event.preventDefault()
            setPending(true)
            try {
              const { code } = await add({ who, email, role })
              track("staff_member_added")
              onCode({ code, name: who.trim().replace(/^@/, ""), ready: false })
              setWho("")
              setEmail("")
              setRole("editor")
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
                <FieldLabel htmlFor="add-who">Discord username or ID</FieldLabel>
                <Input
                  id="add-who"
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
                <FieldDescription>They need this email to set up their sign-in.</FieldDescription>
              </Field>
            </div>
            <Field>
              <FieldLabel id="add-role-label">Role</FieldLabel>
              <SegmentedControl
                aria-labelledby="add-role-label"
                value={role}
                onValueChange={setRole}
                disabled={pending}
                options={ROLE_ITEMS}
              />
              <FieldDescription>{ROLE_HELP[role]}</FieldDescription>
            </Field>
            <Button type="submit" className="w-fit" disabled={pending}>
              {pending ? <Spinner data-icon="inline-start" /> : <Icon icon={Add01Icon} data-icon="inline-start" />}
              Add staff
            </Button>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}

function CodeDialog({ code, onClose }: { code: SetupCode | null; onClose: () => void }) {
  const staffUrl = typeof window === "undefined" ? "/staff" : `${window.location.host}/staff`
  return (
    <Dialog open={!!code} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Setup code for {code?.name}</DialogTitle>
          <DialogDescription>
            {code?.ready
              ? `${code.name} is already set up and can sign in with Discord, so they don't need this code.`
              : "Copy it now, because you won't see it again. It works once, within 24 hours. A newer code cancels it."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-center gap-2 rounded-xl border bg-muted px-4 py-3">
          <span className="font-mono text-xl tracking-widest">{code?.code}</span>
          <CopyButton
            iconOnly
            content={code?.code ?? ""}
            label="Copy the setup code"
            toast={{ title: "Copied the setup code", onCopied: () => track("staff_setup_code_copied") }}
          />
        </div>
        {!code?.ready && (
          <p className="text-sm text-muted-foreground">
            They sign in with Discord at <span className="font-medium text-foreground">{staffUrl}</span>, then enter
            their email, this code and a new password.
          </p>
        )}
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
