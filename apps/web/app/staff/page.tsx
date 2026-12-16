"use client"

import * as React from "react"
import { useMutation, useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { Cancel01Icon, PlusSignIcon } from "@hugeicons/core-free-icons"

import { GuildAvatar } from "@/components/app/guild-avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"

type Limit = FunctionReturnType<typeof api.staff.limits>[number]

/**
 * Every limit in one list. Each has a default for every server; per-server
 * changes sit indented under it. Changes save right away and go in the audit
 * log (and the server's own audit log, for a server's limit).
 */
export default function LimitsPage() {
  const limits = useQuery(api.staff.limits)

  if (!limits) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-64" />
        <Skeleton className="h-48" />
      </div>
    )
  }

  const groups = [...new Set(limits.map((l) => l.group))]
  return (
    <>
      <p className="text-sm text-muted-foreground">
        Changes save right away and apply to every server unless a server has its own. Otto&apos;s owner skips every
        limit.
      </p>
      {groups.map((group) => (
        <Card key={group}>
          <CardHeader>
            <CardTitle>{group}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col divide-y">
            {limits
              .filter((l) => l.group === group)
              .map((l) => (
                <LimitRow key={l.key} limit={l} />
              ))}
          </CardContent>
        </Card>
      ))}
      <RecentChanges />
    </>
  )
}

function useSetLimit(limit: Limit) {
  const setLimit = useMutation(api.staff.setLimit)
  return async (value: number | null, guildId?: string, serverName?: string) => {
    try {
      await setLimit({ key: limit.key, guildId, value })
      const where = serverName ?? "every server"
      toast.add({
        title: value === null ? `${limit.label} reset for ${where}` : `${limit.label} set to ${value} for ${where}`,
        type: "success",
      })
      return true
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
      return false
    }
  }
}

function LimitRow({ limit }: { limit: Limit }) {
  const save = useSetLimit(limit)
  const changed = limit.value !== limit.builtIn

  return (
    <div className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-48 flex-1 flex-col gap-1">
          <span className="text-sm font-medium">{limit.label}</span>
          <span className="text-sm text-muted-foreground">{limit.help}</span>
          {changed && (
            <span className="text-xs text-muted-foreground">
              Otto&apos;s default is {limit.builtIn}.{" "}
              <button type="button" className="underline underline-offset-2" onClick={() => void save(null)}>
                Go back to it
              </button>
            </span>
          )}
        </div>
        <NumberField
          label={`${limit.label}, every server`}
          unit={limit.unit}
          value={limit.value}
          min={limit.min}
          max={limit.max}
          onSave={(value) => save(value)}
        />
      </div>

      {limit.perServer && (
        <div className="ms-4 flex flex-col gap-2 border-s ps-4">
          {limit.servers.map((s) => (
            <div key={s.guildId} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-sm">{s.name}</span>
              <NumberField
                label={`${limit.label}, ${s.name}`}
                unit={limit.unit}
                value={s.value}
                min={limit.min}
                max={limit.max}
                onSave={(value) => save(value, s.guildId, s.name)}
              />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${s.name}'s own limit`}
                onClick={() => void save(null, s.guildId, s.name)}
              >
                <Icon icon={Cancel01Icon} />
              </Button>
            </div>
          ))}
          <AddServer
            taken={limit.servers.map((s) => s.guildId)}
            onPick={(server) => save(limit.value, server.guildId, server.name)}
          />
        </div>
      )}
    </div>
  )
}

/** A number box with its unit, saved on Enter or when you leave it, if it changed. */
function NumberField({
  label,
  unit,
  value,
  min,
  max,
  onSave,
}: {
  label: string
  unit: string
  value: number
  min: number
  max: number
  onSave: (value: number) => Promise<boolean>
}) {
  const [draft, setDraft] = React.useState(String(value))
  React.useEffect(() => setDraft(String(value)), [value])

  const commit = async () => {
    const next = Number(draft)
    if (draft.trim() === "" || !Number.isInteger(next)) return setDraft(String(value))
    if (next === value) return
    if (!(await onSave(next))) setDraft(String(value))
  }

  return (
    <InputGroup className="w-36 shrink-0 border-border bg-transparent dark:bg-transparent">
      <InputGroupInput
        type="number"
        inputMode="numeric"
        aria-label={label}
        className="tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        min={min}
        max={max}
        step={1}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur()
          if (e.key === "Escape") {
            setDraft(String(value))
            e.currentTarget.blur()
          }
        }}
      />
      <InputGroupAddon align="inline-end">
        <InputGroupText>{unit}</InputGroupText>
      </InputGroupAddon>
    </InputGroup>
  )
}

function AddServer({
  taken,
  onPick,
}: {
  taken: string[]
  onPick: (server: { guildId: string; name: string }) => Promise<boolean>
}) {
  const [open, setOpen] = React.useState(false)
  const [search, setSearch] = React.useState("")
  const results = useQuery(api.staff.findServers, open && search.trim() ? { search } : "skip")
  const choices = results?.filter((r) => !taken.includes(r.guildId))

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setSearch("")
      }}
    >
      <PopoverTrigger render={<Button variant="ghost" size="sm" className="w-fit text-muted-foreground" />}>
        <Icon icon={PlusSignIcon} data-icon="inline-start" />
        Set for one server
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 gap-2">
        <Input
          autoFocus
          placeholder="Server name or id"
          aria-label="Find a server"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="flex max-h-64 flex-col overflow-y-auto">
          {search.trim() && choices?.length === 0 && (
            <p className="px-2 py-1.5 text-sm text-muted-foreground">No servers found.</p>
          )}
          {choices?.map((server) => (
            <button
              key={server.guildId}
              type="button"
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-start text-sm hover:bg-accent hover:text-accent-foreground"
              onClick={async () => {
                if (await onPick(server)) setOpen(false)
              }}
            >
              <GuildAvatar name={server.name} iconUrl={server.iconUrl} className="size-6" />
              <span className="truncate">{server.name}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

const ACTIONS: Record<string, string> = {
  "limit.update": "Limit",
  "staff.add": "Added staff",
  "staff.remove": "Removed staff",
  "staff.code": "New setup code",
  "staff.setup": "Set up sign-in",
}

function RecentChanges() {
  const changes = useQuery(api.staff.recentChanges)
  if (!changes?.length) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent changes</CardTitle>
        <CardDescription>The last 50 changes made in the staff area.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col divide-y">
        {changes.map((c) => (
          <div key={c.id} className="flex flex-col gap-1 py-2 text-sm first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Badge variant="outline">{ACTIONS[c.action] ?? c.action}</Badge>
              <span className="text-xs text-muted-foreground">
                {c.actor.name} ({new Date(c.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })})
              </span>
            </div>
            {c.details && <span>{c.details}</span>}
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
