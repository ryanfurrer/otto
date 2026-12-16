"use client"

import * as React from "react"
import { useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

import { useGuild } from "@/components/app/guild-context"
import { RolePicker } from "@/components/app/pickers"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"

export default function AccessPage() {
  const { guildId, isAdmin } = useGuild()
  const settings = useQuery(api.guilds.getSettings, { guildId })
  const update = useMutation(api.guilds.updateSettings)
  /** Unsaved edits; null means "showing what's saved". */
  const [draft, setDraft] = React.useState<string[] | null>(null)
  const [pending, setPending] = React.useState(false)

  if (!settings) return <Skeleton className="h-64 max-w-2xl" />
  const roleIds = draft ?? settings.managerRoleIds

  const dirty = JSON.stringify([...roleIds].sort()) !== JSON.stringify([...settings.managerRoleIds].sort())

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Bot managers</CardTitle>
          <CardDescription>
            Bot managers can use this dashboard and the configuration commands (/tracker, /streams,
            /settings, /auto-summary). They can also use restricted trackers like bans.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Alert variant="info">
              <AlertTitle>Always managers</AlertTitle>
              <AlertDescription>
                The server owner and anyone with Administrator or Manage Server.
              </AlertDescription>
            </Alert>
            <Field data-disabled={!isAdmin || undefined}>
              <FieldLabel htmlFor="manager-roles">Also these roles</FieldLabel>
              <RolePicker id="manager-roles" value={roleIds} onChange={setDraft} disabled={!isAdmin} />
              <FieldDescription>
                {isAdmin
                  ? "Members with any of these roles become bot managers."
                  : "Only the owner and members with Manage Server can change this."}
              </FieldDescription>
            </Field>
            {roleIds.length > 0 && (
              <Alert variant="info">
                <AlertTitle>Show them the commands in Discord</AlertTitle>
                <AlertDescription>
                  Discord only shows the configuration commands to members with Manage Server. To
                  show them to these roles too, open Server Settings in Discord, then Integrations,
                  then Otto, and add the roles to /tracker, /streams, /settings and /auto-summary.
                </AlertDescription>
              </Alert>
            )}
          </FieldGroup>
        </CardContent>
        {isAdmin && (
          <CardFooter>
            <Button
              disabled={!dirty || pending}
              onClick={async () => {
                setPending(true)
                try {
                  await update({ guildId, managerRoleIds: roleIds })
                  setDraft(null)
                  toast.add({ title: "Manager roles saved", type: "success" })
                } catch (error) {
                  toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
                } finally {
                  setPending(false)
                }
              }}
            >
              {pending && <Spinner data-icon="inline-start" />}
              Save
            </Button>
          </CardFooter>
        )}
      </Card>
    </div>
  )
}
