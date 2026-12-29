"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { useAction, useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { Delete02Icon, Logout03Icon, RotateClockwiseIcon } from "@hugeicons/core-free-icons"
import { listWords } from "@repo/backend/convex/lib/postProblems"

import { useGuild } from "@/components/app/guild-context"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DangerZone as FoldedDangerZone } from "@/components/app/danger-zone"
import { FIELD_ACTION_BELOW_ON_PHONES } from "@/components/app/row-actions"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"

/** Matches RESTORE_DAYS in the backend. */
const RESTORE_DAYS = 30
const dateFormat = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric" })
const ERASED_AFTER_LEAVING_DAYS = 30
const DATA_ITEMS = ["trackers", "counts", "live alerts", "saved replies", "scheduled summaries"]
const ADMIN_ONLY = "Only the server owner and members with Administrator or Manage Server can do this."

/** Settings' last section: remove Otto, delete data. */
export function DangerZone({ guildName, id, className }: { guildName: string; id?: string; className?: string }) {
  const { isAdmin } = useGuild()
  return (
    <FoldedDangerZone
      id={id}
      className={className}
      description={isAdmin ? "Remove Otto from the server, or delete its data." : ADMIN_ONLY}
    >
      <FieldGroup>
        <Field orientation="horizontal" className={FIELD_ACTION_BELOW_ON_PHONES}>
          <FieldContent>
            <FieldLabel>Remove Otto</FieldLabel>
            <FieldDescription>
              Otto leaves {guildName}. Its data is kept for {ERASED_AFTER_LEAVING_DAYS} days. Add Otto back in that time
              and it picks up where you left off, or delete the data now.
            </FieldDescription>
          </FieldContent>
          <RemoveOttoDialog guildName={guildName} disabled={!isAdmin} />
        </Field>
        <Field orientation="horizontal" className={FIELD_ACTION_BELOW_ON_PHONES}>
          <FieldContent>
            <FieldLabel>Delete server data</FieldLabel>
            <FieldDescription>
              Otto stays and starts fresh. You can restore the old data for {RESTORE_DAYS} days.
            </FieldDescription>
          </FieldContent>
          <DeleteDataDialog guildName={guildName} disabled={!isAdmin} />
        </Field>
      </FieldGroup>
    </FoldedDangerZone>
  )
}

function dataList(...more: string[]) {
  const text = listWords([...DATA_ITEMS, ...more])
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`
}

function purgeDate() {
  return dateFormat.format(Date.now() + RESTORE_DAYS * 24 * 60 * 60 * 1000)
}

function RemoveOttoDialog({ guildName, disabled }: { guildName: string; disabled: boolean }) {
  const { guildId } = useGuild()
  const router = useRouter()
  const removeOtto = useAction(api.guildData.removeOtto)
  const [open, setOpen] = React.useState(false)
  const [deleteData, setDeleteData] = React.useState(false)
  const [pending, setPending] = React.useState(false)

  const submit = async () => {
    setPending(true)
    try {
      await removeOtto({ guildId, deleteData })
      track("otto_removed", { data_deleted: deleteData })
      toast.add({
        title: `Otto left ${guildName}`,
        description: deleteData ? `Its data will be erased on ${purgeDate()}.` : undefined,
        type: "success",
      })
      router.replace("/servers")
    } catch (error) {
      toast.add({ title: "Couldn't remove Otto", description: errorMessage(error), type: "error" })
      setPending(false)
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return
        setOpen(next)
        if (!next) setDeleteData(false)
      }}
    >
      <AlertDialogTrigger
        render={
          <Button variant="destructive" disabled={disabled}>
            <Icon icon={Logout03Icon} data-icon="inline-start" />
            Remove Otto
          </Button>
        }
      />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove Otto from {guildName}?</AlertDialogTitle>
          <AlertDialogDescription>
            Otto leaves the server. Its commands, live alerts and counting stop until Otto is back. Data you don&apos;t
            delete is erased {ERASED_AFTER_LEAVING_DAYS} days after Otto leaves, unless Otto is added back.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <Field orientation="horizontal">
          <Checkbox
            id="remove-delete-data"
            checked={deleteData}
            onCheckedChange={(checked) => setDeleteData(checked === true)}
            disabled={pending}
          />
          <FieldContent>
            <FieldLabel htmlFor="remove-delete-data">Also delete this server&apos;s data</FieldLabel>
            <FieldDescription>
              {dataList("settings", "the audit log")}. Add Otto back before {purgeDate()} to restore them.
            </FieldDescription>
          </FieldContent>
        </Field>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={pending} onClick={submit}>
            {pending && <Spinner data-icon="inline-start" />}
            {deleteData ? "Remove and delete" : "Remove Otto"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function DeleteDataDialog({ guildName, disabled }: { guildName: string; disabled: boolean }) {
  const { guildId } = useGuild()
  const deleteData = useMutation(api.guildData.deleteData)
  const [open, setOpen] = React.useState(false)
  const [pending, setPending] = React.useState(false)

  const submit = async () => {
    setPending(true)
    try {
      await deleteData({ guildId })
      track("server_data_deleted")
      toast.add({
        title: "Deleted server data",
        description: `You can restore it until ${purgeDate()}.`,
        type: "success",
      })
      setOpen(false)
    } catch (error) {
      toast.add({ title: "Couldn't delete data", description: errorMessage(error), type: "error" })
    } finally {
      setPending(false)
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <AlertDialogTrigger
        render={
          <Button variant="destructive" disabled={disabled}>
            <Icon icon={Delete02Icon} data-icon="inline-start" />
            Delete data
          </Button>
        }
      />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {guildName}&apos;s data?</AlertDialogTitle>
          <AlertDialogDescription>
            {dataList("the audit log")} are cleared. Settings go back to their defaults, including a public Server Hub,
            and Otto starts over with the default trackers. The old data is erased on {purgeDate()}. Until then an admin
            can restore it from Settings.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={pending} onClick={submit}>
            {pending && <Spinner data-icon="inline-start" />}
            Delete data
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/**
 * Shown while deleted data can still be restored. Restoring replaces whatever
 * trackers and alerts were set up since.
 */
export function RestoreDataNotice() {
  const { guildId, isAdmin } = useGuild()
  const pending = useQuery(api.guildData.pendingDeletion, { guildId })
  const restore = useMutation(api.guildData.restoreData)
  const [busy, setBusy] = React.useState(false)
  const [open, setOpen] = React.useState(false)
  if (!pending) return null

  const what = [
    pending.trackers.length > 0 && pending.trackers.join(", "),
    pending.alertCount > 0 && `${pending.alertCount} live alert${pending.alertCount === 1 ? "" : "s"}`,
  ].filter(Boolean)

  const submit = async () => {
    setBusy(true)
    try {
      await restore({ guildId, deletionId: pending._id })
      track("server_data_restored")
      toast.add({ title: "Restored server data", type: "success" })
      setOpen(false)
    } catch (error) {
      toast.add({ title: "Couldn't restore", description: errorMessage(error), type: "error" })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Alert variant="warning">
      <Icon icon={RotateClockwiseIcon} />
      <AlertTitle>Deleted data can be restored until {dateFormat.format(pending.purgeAt)}</AlertTitle>
      <AlertDescription>
        {what.length > 0
          ? `Includes ${what.join(" and ")}, with their counts and settings.`
          : "Includes settings and the audit log."}
        {!isAdmin && " Ask the server owner or an admin to restore it."}
      </AlertDescription>
      {isAdmin && (
        <AlertAction>
          <AlertDialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
            <AlertDialogTrigger
              render={
                <Button size="sm" variant="outline">
                  Restore
                </Button>
              }
            />
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Restore deleted data?</AlertDialogTitle>
                <AlertDialogDescription>
                  {dataList("settings")} go back to how they were before the deletion. Any of those you set up since are
                  deleted. Audit log entries from both are kept.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
                <AlertDialogAction disabled={busy} onClick={submit}>
                  {busy && <Spinner data-icon="inline-start" />}
                  Restore
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </AlertAction>
      )}
    </Alert>
  )
}
