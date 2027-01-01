"use client"

import * as React from "react"
import { useMutation, useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import { BUDGET_ALERT_SHARE, GIF_ANSWER_EFFORT } from "@repo/backend/convex/lib/aiCost"
import { Icon } from "@/components/ui/icon"
import { Alert02Icon, Cancel01Icon, Add01Icon } from "@hugeicons/core-free-icons"

import { GuildAvatar } from "@/components/app/guild-avatar"
import { TEXT_LINK } from "@/components/app/links"
import { DisabledReason, useStaffRole } from "@/components/app/staff-role"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"
import { cn } from "@/lib/utils"

type Limit = FunctionReturnType<typeof api.staff.limits>[number]
type AiSettings = FunctionReturnType<typeof api.staff.aiSettingsView>
type AiFeature = AiSettings["features"][number]
type AiModel = AiSettings["models"][number]
type AiEffort = AiSettings["efforts"][number]

/**
 * Every limit in one list, in plain sections by group. Each has a default for every server; servers with
 * their own sit under it. Changes save right away and go in the audit log (and the server's own audit log,
 * for a server's limit).
 */
export default function LimitsPage() {
  const limits = useQuery(api.staff.limits)
  const { canChange } = useStaffRole()
  const readOnly = canChange ? null : "Viewers can't change limits."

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
      <p className="trim-y max-w-prose text-sm text-pretty text-muted-foreground">
        Each limit applies to every server that doesn&apos;t have its own. When a server gets its own, its managers see
        that in their audit log. Otto&apos;s owner has no limits.
        {readOnly && " You're a viewer, so you can see these limits and AI settings but can't change them."}
      </p>
      <AiCard />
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
                <LimitRow key={l.key} limit={l} readOnly={readOnly} />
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
      track("staff_limit_changed", { limit: limit.key, scope: guildId ? "server" : "all", reset: value === null })
      const reset = serverName ? `Removed ${serverName}'s own limit` : "Back to Otto's default for every server"
      toast.add({
        title: value === null ? reset : `Set to ${value} for ${serverName ?? "every server"}`,
        description: limit.label,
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
 * `readOnly` is why it can't change (for viewers): the boxes turn off and say so, and the ways to change
 * it go away.
 */
function LimitRow({ limit, readOnly }: { limit: Limit; readOnly: string | null }) {
  const save = useSetLimit(limit)
  const changed = limit.value !== limit.builtIn

  return (
    <div id={limit.key} className="flex scroll-mt-20 flex-col gap-5">
      <div className={VALUE_ROW}>
        <div className="flex flex-col gap-3">
          <span className="trim-y text-sm font-medium">{limit.label}</span>
          {limit.help && <span className="trim-y text-sm text-muted-foreground">{limit.help}</span>}
          {changed && (
            <span className="trim-y text-xs text-muted-foreground">
              Otto&apos;s default is {limit.builtIn}.
              {!readOnly && (
                <>
                  {" "}
                  <button type="button" className={cn(TEXT_LINK, "cursor-pointer")} onClick={() => void save(null)}>
                    Reset to default
                  </button>
                </>
              )}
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
          readOnly={readOnly}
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
                onRemove={readOnly ? undefined : () => void save(null, s.guildId, s.name)}
                removeLabel={`Remove ${s.name}'s own limit`}
                readOnly={readOnly}
              />
            </div>
          ))}
          {!readOnly && (
            <AddServer
              taken={limit.servers.map((s) => s.guildId)}
              onPick={(server) => save(limit.value, server.guildId, server.name)}
            />
          )}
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
 * its remove button inside the box, after the unit, so every box keeps the same width. With `readOnly`, the
 * box is off and its tooltip says why.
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
  readOnly = null,
}: {
  label: string
  unit: string
  value: number
  min: number
  max: number
  onSave: (value: number) => Promise<boolean>
  onRemove?: () => void
  removeLabel?: string
  readOnly?: string | null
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
    <DisabledReason reason={readOnly} className="w-full shrink-0 sm:w-40">
      <InputGroup className="w-full shrink-0 sm:w-40" data-disabled={readOnly ? "true" : undefined}>
        <InputGroupInput
          type="number"
          inputMode="numeric"
          aria-label={label}
          disabled={!!readOnly}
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
    </DisabledReason>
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
          placeholder="Server name or ID"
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

const MODEL_LABELS: Record<AiModel, string> = {
  "claude-haiku-5-5": "Haiku 5.5",
  "claude-sonnet-5-5": "Sonnet 5.5",
  "claude-opus-5-5": "Opus 5.5",
}
const BUDGET_ALERT_PERCENT = Math.round(BUDGET_ALERT_SHARE * 100)
const OWNER_ONLY = "Only Otto's owner can change AI models and the budget."
const EFFORT_LABELS: Record<AiEffort, string> = { low: "Low", medium: "Medium", high: "High" }

const usd = (value: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 }).format(value)

/**
 * The model and effort for each AI feature, and the monthly AI budget. Laid out like the limits under it:
 * text on the left, controls on the right. Every staff member sees them; only the owner can change them.
 */
function AiCard() {
  const ai = useQuery(api.staff.aiSettingsView)
  // Viewers already read why in the page's intro, so the owner-only line is for editors and admins.
  const { canChange } = useStaffRole()
  if (!ai) return <Skeleton className="h-64" />
  return (
    <Card variant="plain">
      <CardHeader>
        <CardTitle>AI models and budget</CardTitle>
        <CardDescription>Better models and more effort cost more.</CardDescription>
        {!ai.canEdit && canChange && (
          <CardDescription className="text-xs">Only Otto&apos;s owner can change these.</CardDescription>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-12">
        {!ai.available && (
          <Alert variant="warning">
            <Icon icon={Alert02Icon} />
            <AlertTitle>AI isn&apos;t set up on this bot</AlertTitle>
            <AlertDescription className="text-pretty">
              Set <code>ANTHROPIC_API_KEY</code> on the Convex deployment. Until then, every AI feature is off. Saved
              replies still work.
            </AlertDescription>
          </Alert>
        )}
        {ai.features.map((feature) => (
          <AiChoiceRow
            key={feature.feature}
            feature={feature}
            models={ai.models}
            efforts={ai.efforts}
            canEdit={ai.canEdit}
          />
        ))}
        <BudgetRow budget={ai.monthlyBudget} spent={ai.spent} canEdit={ai.canEdit} />
      </CardContent>
    </Card>
  )
}

function AiChoiceRow({
  feature,
  models,
  efforts,
  canEdit,
}: {
  feature: AiFeature
  models: readonly AiModel[]
  efforts: readonly AiEffort[]
  canEdit: boolean
}) {
  const setChoice = useMutation(api.staff.setAiChoice)
  const save = async (model: AiModel, effort: AiEffort) => {
    if (model === feature.model && effort === feature.effort) return
    try {
      await setChoice({ feature: feature.feature, model, effort })
      track("staff_ai_model_changed", { feature: feature.feature, model, effort })
      toast.add({ title: `${feature.label} now use ${MODEL_LABELS[model]} at ${effort} effort`, type: "success" })
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    }
  }
  const changed = feature.model !== feature.defaults.model || feature.effort !== feature.defaults.effort
  const items = models.map((m) => ({ value: m, label: MODEL_LABELS[m] }))

  return (
    <div className={VALUE_ROW}>
      <div className="flex flex-col gap-3">
        <span className="trim-y text-sm font-medium">{feature.label}</span>
        {feature.feature === "aiAnswer" && (
          <span className="trim-y text-xs text-muted-foreground">
            Answers about GIFs use at least {GIF_ANSWER_EFFORT} effort.
          </span>
        )}
        {changed && canEdit && (
          <span className="trim-y text-xs text-muted-foreground">
            Otto&apos;s default is {MODEL_LABELS[feature.defaults.model]} at {feature.defaults.effort} effort.{" "}
            <button
              type="button"
              className={cn(TEXT_LINK, "cursor-pointer")}
              onClick={() => void save(feature.defaults.model, feature.defaults.effort)}
            >
              Reset to default
            </button>
          </span>
        )}
      </div>
      <DisabledReason reason={canEdit ? null : OWNER_ONLY} className="max-sm:w-full">
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full sm:flex-nowrap">
          <Select
            items={items}
            value={feature.model}
            disabled={!canEdit}
            onValueChange={(m) => void save(m as AiModel, feature.effort)}
          >
            <SelectTrigger aria-label={`${feature.label} model`} className="w-full sm:w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {items.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <SegmentedControl
            aria-label={`${feature.label} effort`}
            className="max-sm:w-full"
            disabled={!canEdit}
            value={feature.effort}
            onValueChange={(effort) => void save(feature.model, effort)}
            options={efforts.map((e) => ({ value: e, label: EFFORT_LABELS[e] }))}
          />
        </div>
      </DisabledReason>
    </div>
  )
}

/** The monthly budget in US dollars. Empty means no alert. Saved on Enter or when you leave it. */
function BudgetRow({ budget, spent, canEdit }: { budget: number | null; spent: number; canEdit: boolean }) {
  const setBudget = useMutation(api.staff.setAiBudget)
  const shown = budget === null ? "" : String(budget)
  const [draft, setDraft] = React.useState(shown)
  // A saved change, here or from another staff member, replaces the draft.
  const [lastShown, setLastShown] = React.useState(shown)
  if (lastShown !== shown) {
    setLastShown(shown)
    setDraft(shown)
  }

  const commit = async () => {
    const text = draft.trim().replace(/^\$/, "").replace(/,/g, "")
    const next = text === "" ? null : Number(text)
    if (next !== null && !Number.isFinite(next)) return setDraft(shown)
    if (next === budget) return
    try {
      await setBudget({ monthlyBudget: next })
      track("staff_ai_budget_changed", { removed: next === null })
      toast.add({
        title: next === null ? "Monthly AI budget removed" : `Monthly AI budget set to ${usd(next)}`,
        type: "success",
      })
    } catch (error) {
      setDraft(shown)
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    }
  }

  return (
    <div className={VALUE_ROW}>
      <div className="flex flex-col gap-3">
        <span className="trim-y text-sm font-medium">Monthly AI budget (USD)</span>
        <span className="trim-y text-sm text-muted-foreground">
          Otto DMs its owner when the month&apos;s spend reaches {BUDGET_ALERT_PERCENT}% of this. AI keeps running past
          the budget. Leave it empty for no alert.
        </span>
        <span className="trim-y text-xs text-muted-foreground">
          {usd(spent)} spent so far this month{budget !== null && ` (${Math.round((spent / budget) * 100)}%)`}.
        </span>
      </div>
      <DisabledReason reason={canEdit ? null : OWNER_ONLY} className="w-full shrink-0 sm:w-40">
        <InputGroup className="w-full shrink-0 sm:w-40" data-disabled={canEdit ? undefined : "true"}>
          <InputGroupAddon align="inline-start">
            <InputGroupText>$</InputGroupText>
          </InputGroupAddon>
          <InputGroupInput
            type="number"
            inputMode="decimal"
            aria-label="Monthly AI budget in US dollars"
            placeholder="No alert"
            disabled={!canEdit}
            className="[appearance:textfield] tabular-nums [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            min={0}
            step={0.01}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void commit()}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur()
              if (e.key === "Escape") {
                setDraft(shown)
                e.currentTarget.blur()
              }
            }}
          />
          <InputGroupAddon align="inline-end">
            <InputGroupText>a month</InputGroupText>
          </InputGroupAddon>
        </InputGroup>
      </DisabledReason>
    </div>
  )
}
