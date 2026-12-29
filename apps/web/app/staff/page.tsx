"use client"

import * as React from "react"
import Link from "next/link"
import { useMutation, useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { TEXT_LINK } from "@/components/app/links"
import { Tick02Icon } from "@hugeicons/core-free-icons"

import { GuildAvatar } from "@/components/app/guild-avatar"
import { DisabledReason, useStaffRole } from "@/components/app/staff-role"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { track } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"
import { shortDay, timeAgo } from "@/lib/time"

type Home = FunctionReturnType<typeof api.staff.home>

const number = new Intl.NumberFormat()
const dayName = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
})

/**
 * The staff area's first page: what needs someone first (a quiet day is one line), then the last 7 days in
 * numbers, then the servers that added Otto most recently.
 */
export default function StaffHomePage() {
  const home = useQuery(api.staff.home)

  if (!home) {
    return (
      <div className="flex flex-col gap-10">
        <Skeleton className="h-24" />
        <Skeleton className="h-32" />
        <Skeleton className="h-48" />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-10">
      <NeedsALook home={home} />
      <LastWeek home={home} />
      <NewestServers home={home} />
    </div>
  )
}

function NeedsALook({ home }: { home: Home }) {
  const retry = useMutation(api.staff.retryFeedback)
  const { canChange } = useStaffRole()
  const [retrying, setRetrying] = React.useState(false)
  const { feedback, atCap, notSetUp } = home
  const empty = !feedback && atCap.length === 0 && notSetUp.length === 0

  return (
    <Card variant="plain">
      <CardHeader>
        <CardTitle>Needs a look</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {empty && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Icon icon={Tick02Icon} className="size-4" />
            <span className="trim-y">Nothing needs a look right now.</span>
          </p>
        )}
        {feedback && (
          <Attention
            title={
              feedback.count === 1
                ? "1 piece of feedback hasn't reached Linear"
                : `${feedback.count} pieces of feedback haven't reached Linear`
            }
            description={[
              `${feedback.count === 1 ? "It's" : "The oldest is"} from ${timeAgo(feedback.oldestAt)}.`,
              feedback.error,
              feedback.canRetry && "Otto tries again every hour.",
            ]
              .filter(Boolean)
              .join(" ")}
            action={
              feedback.canRetry && (
                <DisabledReason reason={canChange ? null : "Viewers can't retry feedback."}>
                  <Button
                    variant="outline"
                    disabled={retrying || !canChange}
                    onClick={async () => {
                      setRetrying(true)
                      try {
                        await retry()
                        track("staff_feedback_retried")
                        toast.add({ title: "Sending it to Linear", type: "success" })
                      } catch (error) {
                        toast.add({ title: "Couldn't retry", description: errorMessage(error), type: "error" })
                      } finally {
                        setRetrying(false)
                      }
                    }}
                  >
                    {retrying && <Spinner data-icon="inline-start" />}
                    Retry now
                  </Button>
                </DisabledReason>
              )
            }
          />
        )}
        {atCap.map((server) => (
          <Attention
            key={`${server.limitKey}:${server.guildId}`}
            title={`${server.name} reached its ${server.what} limit`}
            description={`${number.format(server.used)} of ${number.format(server.cap)} in the last 24 hours.`}
            action={
              <Button variant="outline" render={<Link href={`/staff/limits#${server.limitKey}`} />}>
                {canChange ? "Change limit" : "See limit"}
              </Button>
            }
          />
        ))}
        {notSetUp.map((person) => (
          <Attention
            key={person.staffId}
            title={`${person.name} hasn't set up their staff sign-in`}
            description={
              person.codeExpiresAt === null
                ? "They need a setup code."
                : person.codeExpiresAt < home.now
                  ? "Their setup code has expired."
                  : `Their setup code expires ${timeAgo(person.codeExpiresAt)}.`
            }
            action={
              <Button variant="outline" render={<Link href="/staff/people" />}>
                Open Staff
              </Button>
            }
          />
        ))}
      </CardContent>
    </Card>
  )
}

/** One thing to look at: a warning dot, what and why, and the button that deals with it. */
function Attention({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return (
    // On phones the button goes under the text, at the right, like a horizontal field's.
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <div className="flex min-w-0 flex-1 basis-64 gap-3">
        <span className="mt-[0.2em] size-2 shrink-0 rounded-full bg-warning" aria-hidden />
        <div className="flex min-w-0 flex-col gap-3">
          <span className="trim-y text-sm font-medium">{title}</span>
          <span className="line-clamp-2 trim-y text-sm text-muted-foreground">{description}</span>
        </div>
      </div>
      {action && <div className="ms-auto shrink-0">{action}</div>}
    </div>
  )
}

function LastWeek({ home }: { home: Home }) {
  const figures = [
    { label: "Times used", daily: home.did },
    { label: "AI summaries", daily: home.summaries },
    { label: "AI suggestions", daily: home.suggestions },
  ]
  return (
    <Card variant="plain">
      <CardHeader>
        <CardTitle>The last 7 days</CardTitle>
        <CardDescription>
          Across every server, with days in UTC. More on{" "}
          <Link href="/staff/usage" className={TEXT_LINK}>
            Usage
          </Link>
          .
        </CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-3 gap-4 sm:gap-8">
        {figures.map((f) => (
          <Figure key={f.label} label={f.label} daily={f.daily} days={home.days} />
        ))}
      </CardContent>
    </Card>
  )
}

/** A 7-day total, today's count, and a bar per day (today in full color). */
function Figure({ label, daily, days }: { label: string; daily: number[]; days: string[] }) {
  const total = daily.reduce((a, b) => a + b, 0)
  const max = Math.max(1, ...daily)
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <span className="trim-y truncate text-sm text-muted-foreground">{label}</span>
      <span className="trim-y text-2xl font-semibold tabular-nums">{number.format(total)}</span>
      <div className="flex h-8 items-end gap-0.5" role="img" aria-label={`${label}, each of the last 7 days`}>
        {daily.map((count, i) => (
          <div
            key={days[i]}
            title={`${dayName.format(new Date(days[i]))}: ${number.format(count)}`}
            className="flex h-full flex-1 items-end"
          >
            <div
              className={
                i === daily.length - 1 ? "w-full rounded-t-sm bg-foreground" : "w-full rounded-t-sm bg-foreground/30"
              }
              style={{ height: `${Math.max(6, (count / max) * 100)}%` }}
            />
          </div>
        ))}
      </div>
      <span className="trim-y text-xs text-muted-foreground tabular-nums">
        {number.format(daily[daily.length - 1])} today
      </span>
    </div>
  )
}

function NewestServers({ home }: { home: Home }) {
  const { count, addedThisWeek } = home.servers
  return (
    <Card variant="plain">
      <CardHeader>
        <CardTitle>Newest servers</CardTitle>
        <CardDescription>
          {number.format(count)} {count === 1 ? "server has" : "servers have"} Otto.{" "}
          {addedThisWeek === 0 ? "None added in the last 7 days." : `${addedThisWeek} added in the last 7 days.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {home.newestServers.map((server) => (
          <div key={server.guildId} className="flex items-center gap-3">
            <GuildAvatar name={server.name} iconUrl={server.iconUrl} className="size-8" />
            <span className="trim-y min-w-0 flex-1 truncate text-sm">{server.name}</span>
            <span className="trim-y shrink-0 text-sm text-muted-foreground">Added {shortDay(server.addedAt)}</span>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
