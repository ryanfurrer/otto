"use client"

import * as React from "react"
import { useMutation, usePaginatedQuery, useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import type { FunctionReturnType } from "convex/server"
import { Alert02Icon, Notification03Icon, Tick02Icon } from "@hugeicons/core-free-icons"

import { NoticeRow, useMarkAllRead } from "@/components/app/notifications"
import { useScrollToHash } from "@/lib/use-scroll-to-hash"
import { TEXT_LINK } from "@/components/app/links"
import { SECTION_SCROLL_MARGIN } from "@/components/app/section-nav"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Icon } from "@/components/ui/icon"
import { ItemGroup } from "@/components/ui/item"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"
import { groupByDay } from "@/lib/notification-days"

const PAGE_SIZE = 20

type Show = "all" | "unread"

/** What Otto told you, and which of it also comes by DM. */
export default function NotificationsPage() {
  const unread = useQuery(api.notifications.unreadCount, {})
  const [show, setShow] = React.useState<Show>("all")
  const markAllRead = useMarkAllRead()
  const { results, status, loadMore } = usePaginatedQuery(
    api.notifications.list,
    { unreadOnly: show === "unread" },
    { initialNumItems: PAGE_SIZE },
  )
  const preferences = useQuery(api.notifications.preferences, {})
  useScrollToHash(preferences !== undefined)

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex max-w-prose flex-col gap-3">
            <p className="trim-y text-sm text-pretty text-muted-foreground">
              What Otto told you about the servers you manage, and about servers where you saved messages. Problems stay here until they&apos;re fixed, and the rest for 30 days.
            </p>
            <p className="trim-y text-sm text-pretty text-muted-foreground">
              Some also come by DM, or in a channel on the server.{" "}
              <a href="#dms" className={TEXT_LINK}>
                Choose which DMs below.
              </a>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              aria-label="Show"
              value={show}
              onValueChange={setShow}
              options={[
                { value: "all", label: "All" },
                { value: "unread", label: unread ? `Unread (${unread})` : "Unread" },
              ]}
            />
            {!!unread && (
              <Button variant="outline" onClick={() => void markAllRead()}>
                <Icon icon={Tick02Icon} data-icon="inline-start" />
                Mark all read
              </Button>
            )}
          </div>
        </div>

        {status === "LoadingFirstPage" ? (
          <div className="flex flex-col gap-4">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </div>
        ) : results.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Icon icon={Notification03Icon} />
              </EmptyMedia>
              <EmptyTitle>{show === "unread" ? "Nothing unread" : "You're all caught up"}</EmptyTitle>
              <EmptyDescription>
                {show === "unread"
                  ? "Everything Otto told you is marked read."
                  : "When Otto can't do something on a server you manage, or leaves a server where you saved messages, it shows here."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="flex flex-col gap-10">
            {groupByDay(results).map((group) => (
              <section key={group.label} className="flex flex-col gap-4" aria-label={group.label}>
                <h2 className="trim-y text-sm font-medium text-muted-foreground">{group.label}</h2>
                <ItemGroup>
                  {group.notices.map((notice) => (
                    <NoticeRow key={notice._id} notice={notice} variant="list" />
                  ))}
                </ItemGroup>
              </section>
            ))}
            {status !== "Exhausted" && (
              <Button
                variant="outline"
                className="self-center"
                disabled={status === "LoadingMore"}
                onClick={() => loadMore(PAGE_SIZE)}
              >
                {status === "LoadingMore" && <Spinner data-icon="inline-start" />}
                Show more
              </Button>
            )}
          </div>
        )}
      </section>

      <DmSettings />
    </div>
  )
}

/**
 * Which notifications Otto also DMs you. Everything shows under the bell either way, and the DMs are off until
 * you turn them on. Only people who manage a server see the switches, since all of them are about servers you manage.
 */
function DmSettings() {
  const preferences = useQuery(api.notifications.preferences, {})
  const managed = useQuery(api.access.managedGuilds, {})
  const setDm = useMutation(api.notifications.setDm)

  if (preferences === undefined || managed === undefined) return <Skeleton className="h-64" />

  const save = async (kind: Parameters<typeof setDm>[0]["kind"], on: boolean, label: string) => {
    try {
      await setDm({ kind, on })
      toast.add({ title: on ? `Otto will DM you: ${label}` : `Otto won't DM you: ${label}`, type: "success" })
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
    }
  }

  const kinds = preferences?.kinds ?? []

  return (
    <Card variant="plain" id="dms" className={SECTION_SCROLL_MARGIN}>
      <CardHeader>
        <CardTitle>Discord DMs</CardTitle>
        <CardDescription>
          Everything shows under the bell either way. Pick what Otto also sends you by DM, never more than one an hour.
          Problems on a server only go to people who manage it.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {preferences?.dmsClosed && (
          <Alert variant="warning">
            <Icon icon={Alert02Icon} />
            <AlertTitle>Otto couldn&apos;t DM you</AlertTitle>
            <AlertDescription>
              Your DMs are closed to Otto. In Discord, open a server&apos;s Privacy Settings and turn on Direct
              Messages. Otto tries again tomorrow.
            </AlertDescription>
          </Alert>
        )}
        <FieldGroup className="gap-10">
          <DmGroup legend="For you" kinds={kinds.filter((k) => k.audience === "members")} onChange={(kind, on, label) => void save(kind, on, label)} />
          {managed.length === 0 ? (
            <p className="text-sm text-pretty text-muted-foreground">
              Problems on a server are about servers you manage. When you manage one, you can choose here which of them
              Otto DMs you.
            </p>
          ) : (
            <DmGroup
              legend="Servers you manage"
              kinds={kinds.filter((k) => k.audience === "managers")}
              onChange={(kind, on, label) => void save(kind, on, label)}
            />
          )}
        </FieldGroup>
      </CardContent>
    </Card>
  )
}

type DmKind = NonNullable<FunctionReturnType<typeof api.notifications.preferences>>["kinds"][number]

/** One group of DM switches on the card. Nothing renders for a group with no kinds. */
function DmGroup({
  legend,
  kinds,
  onChange,
}: {
  legend: string
  kinds: DmKind[]
  onChange: (kind: DmKind["kind"], on: boolean, label: string) => void
}) {
  if (kinds.length === 0) return null
  return (
    <FieldSet>
      <FieldLegend variant="label">{legend}</FieldLegend>
      <FieldGroup>
        {kinds.map((kind) => (
          <Field key={kind.kind} orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor={`dm-${kind.kind}`}>{kind.label}</FieldLabel>
              <FieldDescription>{kind.frequency}.</FieldDescription>
            </FieldContent>
            <Switch
              id={`dm-${kind.kind}`}
              checked={kind.dm}
              onCheckedChange={(on) => onChange(kind.kind, on, kind.label)}
            />
          </Field>
        ))}
      </FieldGroup>
    </FieldSet>
  )
}
