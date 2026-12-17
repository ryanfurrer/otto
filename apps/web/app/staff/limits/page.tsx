"use client"

import * as React from "react"
import { useMutation, useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { Cancel01Icon, Add01Icon } from "@hugeicons/core-free-icons"

import { GuildAvatar } from "@/components/app/guild-avatar"
import { TEXT_LINK } from "@/components/app/links"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"
import { cn } from "@/lib/utils"

type Limit = FunctionReturnType<typeof api.staff.limits>[number]

/**
 * Every limit in one list, in plain sections by group. Each has a default for every server; servers with
 * their own sit under it. Changes save right away and go in the audit log (and the server's own audit log,
 * for a server's limit).
 */
export default function LimitsPage() {
  const limits = useQuery(api.staff.limits)

  if (!limits) {
    return (
      <div className="flex flex-col gap-10">
        <Skeleton className="h-64" />
        <Skeleton className="h-48" />
      </div>
    )
  }

  const groups = [...new Set(limits.map((l) => l.group))]
  return (
    <div className="flex flex-col gap-10">
      <p className="trim-y text-sm text-muted-foreground">
        Changes save right away and apply to every server unless a server has its own. Otto&apos;s owner skips every
        limit.
      </p>
      {groups.map((group) => (
        <Card key={group} variant="plain">
          <CardHeader>
            <CardTitle>{group}</CardTitle>
          </CardHeader>
          {/* Less room between limits than between groups, so each group reads as one block. */}
          <CardContent className="flex flex-col gap-8">
            {limits
              .filter((l) => l.group === group)
              .map((l) => (
                <LimitRow key={l.key} limit={l} />
              ))}
          </CardContent>
        </Card>
      ))}
    </div>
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

/**
 * One limit: its text with the value beside it, then any servers with their own value as rows under it.
 * Every value box is the same width and ends at the same edge, so they line up down the page. On phones
 * each value goes under its label at full width, like any phone form, and so does each server's.
 */
function LimitRow({ limit }: { limit: Limit }) {
  const save = useSetLimit(limit)
  const changed = limit.value !== limit.builtIn

  return (
    <div id={limit.key} className="flex scroll-mt-20 flex-col gap-5">
      <div className={VALUE_ROW}>
        <div className="flex flex-col gap-3">
          <span className="trim-y text-sm font-medium">{limit.label}</span>
          <span className="trim-y text-sm text-muted-foreground">{limit.help}</span>
          {changed && (
            <span className="trim-y text-xs text-muted-foreground">
              Otto&apos;s default is {limit.builtIn}.{" "}
              <button type="button" className={cn(TEXT_LINK, "cursor-pointer")} onClick={() => void save(null)}>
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
        <div className="flex flex-col gap-3 max-sm:gap-5">
          {limit.servers.map((s) => (
            <div key={s.guildId} className={cn(VALUE_ROW, "max-sm:gap-3")}>
              <span className="flex min-w-0 items-center gap-2">
                <GuildAvatar name={s.name} iconUrl={s.iconUrl} className="size-6" />
                <span className="truncate text-sm">{s.name}</span>
              </span>
              <NumberField
                label={`${limit.label}, ${s.name}`}
                unit={limit.unit}
                value={s.value}
                min={limit.min}
                max={limit.max}
                onSave={(value) => save(value, s.guildId, s.name)}
                onRemove={() => void save(null, s.guildId, s.name)}
                removeLabel={`Remove ${s.name}'s own limit`}
              />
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

/**
 * Text on the left, the value box on the right; the same two columns for a limit and its server rows. On
 * phones it's one column: the value under its text.
 */
const VALUE_ROW = "grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-6"

/**
 * A number box with its unit, saved on Enter or when you leave it, if it changed. A server's own value has
 * its remove button inside the box, after the unit, so every box keeps the same width.
 */
function NumberField({
  label,
  unit,
  value,
  min,
  max,
  onSave,
  onRemove,
  removeLabel,
}: {
  label: string
  unit: string
  value: number
  min: number
  max: number
  onSave: (value: number) => Promise<boolean>
  onRemove?: () => void
  removeLabel?: string
}) {
  const [draft, setDraft] = React.useState(String(value))
  // Show the new value when it changes elsewhere.
  const [shown, setShown] = React.useState(value)
  if (value !== shown) {
    setShown(value)
    setDraft(String(value))
  }

  const commit = async () => {
    const next = Number(draft)
    if (draft.trim() === "" || !Number.isInteger(next)) return setDraft(String(value))
    if (next === value) return
    if (!(await onSave(next))) setDraft(String(value))
  }

  return (
    <InputGroup className="w-full shrink-0 sm:w-40">
      <InputGroupInput
        type="number"
        inputMode="numeric"
        aria-label={label}
        className="[appearance:textfield] tabular-nums [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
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
        {onRemove && (
          <InputGroupButton size="icon-xs" aria-label={removeLabel} onClick={onRemove}>
            <Icon icon={Cancel01Icon} />
          </InputGroupButton>
        )}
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
      {/* A text link lined up with the limit's label, not a padded button. */}
      <PopoverTrigger className="flex w-fit items-center gap-1.5 rounded-sm text-sm text-muted-foreground outline-offset-4 outline-ring transition-colors hover:text-foreground focus-visible:outline-2 data-popup-open:text-foreground">
        <Icon icon={Add01Icon} className="size-4" />
        <span className="trim-y">Set for one server</span>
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
