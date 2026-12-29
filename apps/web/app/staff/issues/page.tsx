"use client"

import * as React from "react"
import { useAction, useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { Add01Icon, Alert02Icon, ArrowUpRight01Icon, Search01Icon, TaskDaily01Icon } from "@hugeicons/core-free-icons"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Item, ItemActions, ItemContent, ItemGroup, ItemTitle } from "@/components/ui/item"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { fullTime, timeAgo } from "@/lib/time"
import { NewIssueDialog, PRIORITIES } from "@/components/app/new-issue-dialog"

type Issue = FunctionReturnType<typeof api.issues.list>["issues"][number]

/** Linear's state types, in three groups. */
type Group = "backlog" | "progress" | "done"
function groupOf(stateType: string): Group {
  if (stateType === "started") return "progress"
  if (stateType === "completed" || stateType === "canceled") return "done"
  return "backlog" // triage, backlog, unstarted (Todo)
}

type StatusFilter = "open" | Group | "all"
const STATUSES: { value: StatusFilter; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "backlog", label: "Backlog" },
  { value: "progress", label: "In progress" },
  { value: "done", label: "Done recently" },
  { value: "all", label: "All" },
]

type PriorityFilter = "any" | `${number}`
const PRIORITY_FILTERS: { value: PriorityFilter; label: string }[] = [
  { value: "any", label: "Any priority" },
  ...PRIORITIES.map((p) => ({ value: String(p.value) as PriorityFilter, label: p.label })),
]

const STATUS_BADGE: Record<Group, "outline" | "info" | "success"> = {
  backlog: "outline",
  progress: "info",
  done: "success",
}

function matches(issue: Issue, status: StatusFilter, priority: PriorityFilter, search: string) {
  const group = groupOf(issue.stateType)
  if (status === "open" ? group === "done" : status !== "all" && group !== status) return false
  if (priority !== "any" && issue.priority !== Number(priority)) return false
  if (!search) return true
  const text = `${issue.identifier} ${issue.title} ${issue.labels.map((l) => l.name).join(" ")}`.toLowerCase()
  return search
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
}

/**
 * Otto's Linear issues: open ones and those done in the last 14 days, each linking to Linear, and a way to
 * file a new one. The list is Otto's copy, refreshed from Linear when the page opens (at most once a minute).
 */
export default function StaffIssuesPage() {
  const data = useQuery(api.issues.list)
  const staff = useQuery(api.staff.status)
  const refresh = useAction(api.issues.refresh)
  const [refreshing, setRefreshing] = React.useState(true)
  const [creating, setCreating] = React.useState(false)
  const [status, setStatus] = React.useState<StatusFilter>("open")
  const [priority, setPriority] = React.useState<PriorityFilter>("any")
  const [search, setSearch] = React.useState("")

  React.useEffect(() => {
    // Errors are saved for the page to show; a refused refresh (not staff) can't happen past the layout.
    refresh({})
      .catch(() => {})
      .finally(() => setRefreshing(false))
  }, [refresh])

  const configured = data?.configured ?? true
  // Viewers see the issues but can't file them (`canFileIssues` in the backend's issues.ts).
  const canFile = data?.canFile ?? staff?.canChange ?? false
  const shown = React.useMemo(
    () => (data?.issues ?? []).filter((issue) => matches(issue, status, priority, search.trim())),
    [data, status, priority, search]
  )
  const filtered = status !== "open" || priority !== "any" || search.trim() !== ""
  const clearFilters = () => {
    setStatus("open")
    setPriority("any")
    setSearch("")
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p className="max-w-prose text-sm text-pretty text-muted-foreground">
          Otto&apos;s open issues in Linear, and the ones done in the last 14 days.
          {data && !canFile && " You're a viewer, so you can see issues but can't file them."}
        </p>
        {canFile && (
          <Button disabled={!configured} onClick={() => setCreating(true)}>
            <Icon icon={Add01Icon} data-icon="inline-start" />
            New issue
          </Button>
        )}
      </div>

      {data && !data.configured && (
        <Alert variant="warning">
          <Icon icon={Alert02Icon} />
          <AlertTitle>Linear isn&apos;t set up on this bot</AlertTitle>
          <AlertDescription className="text-pretty">
            Set <code>LINEAR_API_KEY</code> and <code>LINEAR_TEAM_ID</code> on the Convex deployment. Until then,
            this page stays empty and members&apos; feedback waits to be filed.
          </AlertDescription>
        </Alert>
      )}
      {data?.configured && data.error && (
        <Alert variant="warning">
          <Icon icon={Alert02Icon} />
          <AlertTitle>Couldn&apos;t reach Linear</AlertTitle>
          <AlertDescription className="text-pretty">
            {data.refreshedAt
              ? `These are from ${timeAgo(data.refreshedAt)}. Otto tries again when you reopen this page.`
              : "Otto tries again when you reopen this page."}{" "}
            <span className="break-words">({data.error})</span>
          </AlertDescription>
        </Alert>
      )}

      {configured && (
        <div className="flex flex-wrap gap-2">
          <InputGroup className="w-full sm:w-auto sm:flex-1">
            <InputGroupAddon align="inline-start">
              <Icon icon={Search01Icon} />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              aria-label="Search issues"
              placeholder="Search by title, ID or label"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </InputGroup>
          <FilterSelect label="Status" value={status} onChange={setStatus} items={STATUSES} />
          <FilterSelect label="Priority" value={priority} onChange={setPriority} items={PRIORITY_FILTERS} />
        </div>
      )}

      {data === undefined || (refreshing && data.configured && data.refreshedAt === null) ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      ) : !data.configured ? null : shown.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Icon icon={TaskDaily01Icon} />
            </EmptyMedia>
            <EmptyTitle>{filtered ? "No issues match" : "No open issues"}</EmptyTitle>
            {(filtered || canFile) && (
              <EmptyDescription>
                {filtered
                  ? "Try another status or priority, or fewer words."
                  : "File a bug someone found, or an idea from a server."}
              </EmptyDescription>
            )}
          </EmptyHeader>
          {(filtered || canFile) && (
            <EmptyContent>
              {filtered ? (
                <Button variant="outline" onClick={clearFilters}>
                  Clear filters
                </Button>
              ) : (
                <Button onClick={() => setCreating(true)}>
                  <Icon icon={Add01Icon} data-icon="inline-start" />
                  New issue
                </Button>
              )}
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <ItemGroup>
          {shown.map((issue) => (
            <IssueRow key={issue.id} issue={issue} />
          ))}
        </ItemGroup>
      )}

      {data?.configured && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          {refreshing && <Spinner />}
          <span>
            {refreshing
              ? "Checking Linear for changes"
              : `${shown.length} of ${data.issues.length} ${data.issues.length === 1 ? "issue" : "issues"}.${
                  data.refreshedAt ? ` Updated from Linear ${timeAgo(data.refreshedAt)}.` : ""
                }`}
          </span>
        </p>
      )}

      <NewIssueDialog open={creating} onOpenChange={setCreating} />
    </>
  )
}

function FilterSelect<T extends string>({
  label,
  value,
  onChange,
  items,
}: {
  label: string
  value: T
  onChange: (value: T) => void
  items: { value: T; label: string }[]
}) {
  return (
    <Select items={items} value={value} onValueChange={(next) => next !== null && onChange(next as T)}>
      <SelectTrigger className="flex-1 sm:w-40 sm:flex-none" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** One issue: its ID and title, then its status, priority and labels, and when it last changed. Opens Linear. */
function IssueRow({ issue }: { issue: Issue }) {
  const group = groupOf(issue.stateType)
  return (
    <Item variant="outline" size="sm" render={<a href={issue.url} target="_blank" rel="noreferrer" />}>
      <ItemContent className="min-w-0 gap-2.5">
        <ItemTitle className="w-full items-start">
          <span className="shrink-0 font-normal text-muted-foreground tabular-nums">{issue.identifier}</span>
          {/* Titles wrap instead of truncating, so they can be read in full on phones. */}
          <span className="min-w-0 text-pretty">{issue.title}</span>
        </ItemTitle>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={STATUS_BADGE[group]}>{issue.stateName}</Badge>
          {issue.priority > 0 && <Badge variant="outline">{issue.priorityLabel}</Badge>}
          {issue.labels.map((label) => (
            <Badge key={label.name} variant="secondary">
              {label.name}
            </Badge>
          ))}
          <time
            dateTime={new Date(issue.updatedAt).toISOString()}
            title={fullTime.format(issue.updatedAt)}
            className="text-xs text-muted-foreground"
          >
            Updated {timeAgo(issue.updatedAt)}
          </time>
        </div>
      </ItemContent>
      <ItemActions className="max-sm:hidden">
        <Icon icon={ArrowUpRight01Icon} className="text-muted-foreground" />
        <span className="sr-only">(opens in Linear)</span>
      </ItemActions>
    </Item>
  )
}
