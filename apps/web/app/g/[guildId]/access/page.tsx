"use client"

import * as React from "react"
import { useMutation, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { FunctionReturnType } from "convex/server"

import { useGuild } from "@/components/app/guild-context"
import { MenuPath } from "@/components/app/menu-path"
import { RolePicker } from "@/components/app/pickers"
import { SaveFooter } from "@/components/app/save-footer"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { trackSettings } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"
import { useDraft } from "@/lib/use-draft"

type Settings = NonNullable<FunctionReturnType<typeof api.guilds.getSettings>>

export default function AccessPage() {
  const { guildId } = useGuild()
  const settings = useQuery(api.guilds.getSettings, { guildId })
  if (!settings) return <Skeleton className="h-64 max-w-2xl" />
  return (
    <div className="flex max-w-2xl flex-col gap-10">
      <ManagersCard settings={settings} />
    </div>
  )
}

function ManagersCard({ settings }: { settings: Settings }) {
  const { guildId, isAdmin } = useGuild()
  const update = useMutation(api.guilds.updateSettings)
  const { draft: roleIds, setDraft, dirty, reset } = useDraft(settings.managerRoleIds)
  const [pending, setPending] = React.useState(false)

  return (
    <Card variant="plain">
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          setPending(true)
          try {
            await update({ guildId, managerRoleIds: roleIds })
            trackSettings("server", { managerRoleIds: roleIds })
            toast.add({ title: "Saved", type: "success" })
          } catch (error) {
            toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
          } finally {
            setPending(false)
          }
        }}
        className="flex flex-col gap-6"
      >
        <CardHeader>
          <CardTitle>Bot managers</CardTitle>
          <CardDescription>
            Bot managers can use this dashboard and the configuration commands (/tracker, /streams, /settings,
            /auto-summary). They can also use restricted trackers like bans.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Alert variant="info">
              <AlertTitle>Always managers</AlertTitle>
              <AlertDescription>The server owner and anyone with Administrator or Manage Server.</AlertDescription>
            </Alert>
            <Field data-disabled={!isAdmin}>
              <FieldLabel htmlFor="manager-roles">Also these roles</FieldLabel>
              <RolePicker id="manager-roles" value={roleIds} onChange={setDraft} disabled={!isAdmin} />
              {!isAdmin && (
                <FieldDescription>
                  Only the server owner and members with Administrator or Manage Server can change this.
                </FieldDescription>
              )}
            </Field>
            {roleIds.length > 0 && (
              <Alert variant="info">
                <AlertTitle>Show them the commands in Discord</AlertTitle>
                <AlertDescription>
                  Discord only shows the configuration commands to members with Manage Server. To show them to these
                  roles too, open <MenuPath steps={["Server Settings", "Integrations", "Otto"]} /> in Discord and add the
                  roles to /tracker, /streams, /settings and /auto-summary.
                </AlertDescription>
              </Alert>
            )}
          </FieldGroup>
        </CardContent>
        {isAdmin && <SaveFooter dirty={dirty} pending={pending} onReset={reset} />}
      </form>
    </Card>
  )
}
