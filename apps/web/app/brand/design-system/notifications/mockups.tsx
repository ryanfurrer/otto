"use client"

/*
 * The notification center (FB-73), drawn with the dashboard's own parts. Design only: nothing in the dashboard
 * uses these yet. Each piece is a picture of one state (the popover drawn open, the list with made-up rows), so it
 * can be rendered without Convex. Made-up people and servers only. The proposal is docs/design/notifications.md.
 */

import * as React from "react"
import {
  AlarmClockIcon,
  Alert02Icon,
  BubbleChatAddIcon,
  Clock01Icon,
  DashboardSquare01Icon,
  DollarCircleIcon,
  LiveStreaming01Icon,
  Message01Icon,
  Notification03Icon,
  RankingIcon,
  SearchIcon,
  Settings01Icon,
  Settings02Icon,
  Shield01Icon,
  SidebarLeftIcon,
  TallyFiveIcon,
  Tick02Icon,
  AiMagicIcon,
  MailOpen01Icon,
  Globe02Icon,
  Home01Icon,
  SlidersHorizontalIcon,
  UserMultipleIcon,
  Analytics01Icon,
  ThumbsUpIcon,
  UserCircleIcon,
  ArrowLeft01Icon,
} from "@hugeicons/core-free-icons"
import { buildNotice, NOTICE_KINDS } from "@repo/backend/convex/lib/notifications"
import { cn } from "cn"

import { GuildAvatar, UserAvatar } from "@/components/app/guild-avatar"
import { TEXT_LINK } from "@/components/app/links"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field"
import { Icon } from "@/components/ui/icon"
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

/* The data */

export type Area = "member" | "manage" | "staff"

export type Notice = {
  id: string
  area: Area
  title: React.ReactNode
  body?: React.ReactNode
  /** The server it's about. Its icon is the row's picture. */
  server?: string
  icon?: React.ComponentProps<typeof Icon>["icon"]
  /** "5m", "3h", "Mon". */
  at: string
  /** On the list page, where rows sit under a day heading: the time of day, when `at` would repeat the heading. */
  listAt?: string
  unread: boolean
  /** A problem that fixed itself (a post worked again). */
  fixed?: boolean
  /** Happened more than once; collapsed into this row. */
  times?: number
}

const CANT_POST_ALERTS = buildNotice("postFailure", {
  feature: "liveAlerts",
  reason: "missingPermissions",
  missing: ["Send Messages", "Embed Links"],
  channelId: "1",
})
const CANT_POST_SUMMARIES = buildNotice("postFailure", {
  feature: "summaries",
  reason: "missingPermissions",
  missing: [],
  channelId: "2",
})
const AT_LIMIT = buildNotice("limitReached", { subject: "trackers", max: 10 })
const LEFT_SERVER = buildNotice("savedMessagesLeft", { server: "Quiet Lake", eraseAt: Date.UTC(2027, 0, 17, 18) })

export const SAMPLE: Notice[] = [
  {
    id: "post-live",
    area: "manage",
    server: "Pixel Club",
    title: CANT_POST_ALERTS.title,
    body: CANT_POST_ALERTS.body,
    at: "5m",
    unread: true,
    times: 3,
  },
  {
    id: "reminder",
    area: "member",
    icon: AlarmClockIcon,
    title: "Your reminder went off",
    body: "Book the venue for Saturday.",
    at: "1h",
    unread: true,
  },
  {
    id: "budget",
    area: "staff",
    icon: DollarCircleIcon,
    title: "AI spend passed 70% of the budget",
    body: "$35.10 of $50 this month. Nothing is paused.",
    at: "2h",
    unread: true,
  },
  {
    id: "limit",
    area: "manage",
    server: "Night Owls",
    title: AT_LIMIT.title,
    body: AT_LIMIT.body,
    at: "4h",
    unread: false,
  },
  {
    id: "fixed",
    area: "manage",
    server: "Pixel Club",
    title: CANT_POST_SUMMARIES.title,
    body: CANT_POST_SUMMARIES.body,
    at: "Yesterday",
    listAt: "6:12 PM",
    unread: false,
    fixed: true,
  },
  {
    id: "saved-left",
    area: "member",
    server: "Quiet Lake",
    title: LEFT_SERVER.title,
    body: LEFT_SERVER.body,
    at: "Yesterday",
    listAt: "9:40 AM",
    unread: true,
  },
]

export const OLDER: Notice[] = [
  {
    id: "rank",
    area: "member",
    icon: RankingIcon,
    title: "You moved up to #2 in 🙌 Kudos",
    body: "Pixel Club, last week. Up from #5.",
    at: "Mon",
    unread: false,
  },
  {
    id: "feedback",
    area: "staff",
    icon: BubbleChatAddIcon,
    title: "4 new feedback",
    body: "3 ideas and 1 bug, filed in Linear.",
    at: "Mon",
    unread: false,
  },
  {
    id: "joined",
    area: "staff",
    icon: Globe02Icon,
    title: "Otto joined Cozy Corner",
    body: "41 servers now.",
    at: "Sun",
    unread: false,
  },
]

/** What the owner of Otto sees: staff notifications plus their own. */
export const STAFF_SAMPLE: Notice[] = [
  SAMPLE[2],
  {
    id: "feedback-today",
    area: "staff",
    icon: BubbleChatAddIcon,
    title: "2 new feedback",
    body: "1 idea and 1 bug, filed in Linear.",
    at: "3h",
    unread: true,
  },
  {
    id: "left",
    area: "staff",
    icon: Globe02Icon,
    title: "Otto was removed from Quiet Lake",
    body: "40 servers now.",
    at: "6h",
    unread: false,
  },
  OLDER[2],
]

const AREA_LABEL: Record<Area, string> = { member: "You", manage: "Admin", staff: "Otto staff" }

/* The bell */

/**
 * The bell in the top bar, beside the account menu. The count is everything unread, from every area, so a
 * failure on a server you manage shows even while you're in Member mode. Over 9 it says "9+".
 */
export function BellButton({ unread, open }: { unread: number; open?: boolean }) {
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications"
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      aria-expanded={open}
      className={cn("relative", open && "bg-muted")}
    >
      <Icon icon={Notification03Icon} />
      {unread > 0 && (
        <span
          aria-hidden
          className="absolute end-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums ring-2 ring-background"
        >
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Button>
  )
}

/* A row */

function RowMedia({ notice, size }: { notice: Notice; size: "sm" | "default" }) {
  const box = size === "sm" ? "size-8" : "size-10"
  if (notice.server)
    return (
      <GuildAvatar name={notice.server} className={box} fallbackClassName={size === "sm" ? "text-xs" : undefined} />
    )
  return (
    <span className={cn("flex items-center justify-center rounded-full bg-muted text-muted-foreground", box)}>
      <Icon icon={notice.icon ?? Notification03Icon} className="size-4" />
    </span>
  )
}

function UnreadDot({ unread }: { unread: boolean }) {
  if (!unread) return null
  return (
    <span className="flex size-2 shrink-0 rounded-full bg-primary">
      <span className="sr-only">Unread</span>
    </span>
  )
}

/** Where it came from, under the text: the server's name, or "Otto staff". Member rows about you say nothing. */
function Source({ notice }: { notice: Notice }) {
  const from = notice.server ?? (notice.area === "staff" ? "Otto staff" : null)
  if (!from && !notice.times && !notice.fixed) return null
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      {notice.fixed && <Badge variant="success">Fixed</Badge>}
      {from && <span>{from}</span>}
      {notice.times && notice.times > 1 && <span>({notice.times} times)</span>}
    </span>
  )
}

function Title({ notice }: { notice: Notice }) {
  // A notification's title is a sentence, so it wraps instead of truncating like a name.
  return (
    <ItemTitle className={cn(!notice.unread && "font-normal text-muted-foreground")}>
      <span className="text-pretty">{notice.title}</span>
    </ItemTitle>
  )
}

/** One notification in the bell's popover: the whole row opens it, and opening it marks it read. */
export function PopoverRow({ notice }: { notice: Notice }) {
  return (
    <Item size="sm" render={<a href="#" />} className="flex-nowrap items-start rounded-xl px-3">
      <ItemMedia>
        <RowMedia notice={notice} size="sm" />
      </ItemMedia>
      <ItemContent className="min-w-0 gap-1.5">
        <Title notice={notice} />
        {notice.body && <ItemDescription className="line-clamp-2">{notice.body}</ItemDescription>}
        <Source notice={notice} />
      </ItemContent>
      <div className="flex shrink-0 items-center gap-2 pt-0.5">
        <span className="text-xs text-muted-foreground tabular-nums">{notice.at}</span>
        <span className="flex w-2 justify-center">
          <UnreadDot unread={notice.unread} />
        </span>
      </div>
    </Item>
  )
}

/* The popover */

const POPOVER_SURFACE =
  "flex flex-col rounded-3xl bg-popover text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/5 dark:ring-foreground/10"

/**
 * The bell's popover, drawn open. The newest 6, a Mark all read button while anything is unread, and links to
 * the full list and the DM settings. It's a PopoverContent (`w-96`, `p-0`) in the real thing.
 */
export function NotificationPopover({ notices, className }: { notices: Notice[]; className?: string }) {
  const unread = notices.filter((n) => n.unread).length
  return (
    <div role="dialog" aria-label="Notifications" className={cn(POPOVER_SURFACE, "w-96 max-w-full", className)}>
      <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
        <h2 className="trim-y text-base font-medium">Notifications</h2>
        {unread > 0 && (
          <Button variant="ghost" size="xs">
            <Icon icon={Tick02Icon} data-icon="inline-start" />
            Mark all read
          </Button>
        )}
      </div>
      {notices.length > 0 ? (
        <div className="flex flex-col px-1 pb-1">
          {notices.slice(0, 6).map((notice) => (
            <PopoverRow key={notice.id} notice={notice} />
          ))}
        </div>
      ) : (
        <PopoverEmpty />
      )}
      <div className="flex items-center justify-between gap-2 border-t px-2 py-2">
        <Button variant="ghost" size="sm" render={<a href="#" />}>
          See all
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Notification settings" render={<a href="#" />}>
          <Icon icon={Settings02Icon} />
        </Button>
      </div>
    </div>
  )
}

function PopoverEmpty() {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon icon={Notification03Icon} />
      </span>
      <p className="trim-y font-medium">You&apos;re all caught up</p>
      <p className="trim-y text-sm text-pretty text-muted-foreground">
        When Otto has something for you, like a reminder or a problem on a server you manage, it shows here.
      </p>
    </div>
  )
}

/** The empty popover, for the states shot. */
export function NotificationPopoverEmpty({ className }: { className?: string }) {
  return <NotificationPopover notices={[]} className={className} />
}

/* The list page */

/**
 * One notification on the list page: a list row. The time and Mark as read (or unread) sit at the end of the
 * first line, like the popover. Under the text: which area it's from, and the server.
 */
export function ListRow({ notice }: { notice: Notice }) {
  const label = notice.unread ? "Mark as read" : "Mark as unread"
  return (
    <Item variant="outline" className={cn("flex-nowrap items-start", notice.unread && "bg-muted/40")}>
      <ItemMedia>
        <RowMedia notice={notice} size="default" />
      </ItemMedia>
      <ItemContent className="min-w-0 gap-2">
        <Title notice={notice} />
        {notice.body && <ItemDescription>{notice.body}</ItemDescription>}
        <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          {notice.fixed && <Badge variant="success">Fixed</Badge>}
          <Badge variant="outline">{AREA_LABEL[notice.area]}</Badge>
          {notice.server && <span>{notice.server}</span>}
          {notice.times && notice.times > 1 && <span>({notice.times} times)</span>}
        </span>
      </ItemContent>
      <ItemActions className="shrink-0 self-start">
        <span className="text-xs text-muted-foreground tabular-nums">{notice.listAt ?? notice.at}</span>
        <UnreadDot unread={notice.unread} />
        <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} />}>
            <Icon icon={notice.unread ? Tick02Icon : MailOpen01Icon} />
          </TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
      </ItemActions>
    </Item>
  )
}

function DayGroup({ label, notices }: { label: string; notices: Notice[] }) {
  return (
    <section className="flex flex-col gap-4" aria-label={label}>
      <h2 className="trim-y text-sm font-medium text-muted-foreground">{label}</h2>
      <ItemGroup>
        {notices.map((notice) => (
          <ListRow key={notice.id} notice={notice} />
        ))}
      </ItemGroup>
    </section>
  )
}

/**
 * /me/notifications: every notification, newest first, grouped by day. A feed, so it ends with Show more. The
 * intro row has All and Unread, and Mark all read.
 */
export function NotificationListPage() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-prose flex-col gap-3">
          <p className="trim-y text-sm text-pretty text-muted-foreground">
            What Otto told you, from every server you&apos;re in or manage. Problems stay here until they&apos;re fixed, and the rest for 30 days.
          </p>
          <p className="trim-y text-sm text-pretty text-muted-foreground">
            Some also come by DM.{" "}
            <a href="#" className={TEXT_LINK}>
              Choose which in Account settings.
            </a>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            aria-label="Show"
            value="all"
            onValueChange={() => {}}
            options={[
              { value: "all", label: "All" },
              { value: "unread", label: "Unread (3)" },
            ]}
          />
          <Button variant="outline">
            <Icon icon={Tick02Icon} data-icon="inline-start" />
            Mark all read
          </Button>
        </div>
      </div>
      <div className="flex flex-col gap-10">
        <DayGroup label="Today" notices={SAMPLE.slice(0, 4)} />
        <DayGroup label="Yesterday" notices={SAMPLE.slice(4)} />
        <DayGroup label="Earlier" notices={OLDER} />
      </div>
      <Button variant="outline" className="self-center">
        Show more
      </Button>
    </div>
  )
}

/* DM settings */

function DmField({ id, label, description, on }: { id: string; label: string; description: string; on: boolean }) {
  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <FieldDescription>{description}</FieldDescription>
      </FieldContent>
      <Switch id={id} checked={on} />
    </Field>
  )
}

/**
 * The Notifications card on /me/settings: which notifications also come by DM. Everything shows in the bell either
 * way. Groups only show for people they apply to (managers, staff). `closed` shows the note for DMs Otto couldn't send.
 */
export function DmSettingsCard({ closed }: { closed?: boolean }) {
  return (
    <Card variant="plain" id="notifications">
      <CardHeader>
        <CardTitle>Notifications</CardTitle>
        <CardDescription>
          Everything shows under the bell at the top of the dashboard. Pick what Otto also sends you by DM.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {closed && (
          <Alert variant="warning">
            <Icon icon={Alert02Icon} />
            <AlertTitle>Otto couldn&apos;t DM you yesterday</AlertTitle>
            <AlertDescription>
              Your DMs are closed to Otto. In Discord, open a server&apos;s Privacy Settings and turn on Direct
              Messages. Otto tries again tomorrow.
            </AlertDescription>
          </Alert>
        )}
        <FieldGroup className="gap-10">
          <FieldSet>
            <FieldLegend variant="label">For you</FieldLegend>
            <FieldDescription>
              Reminders already come where you set them.{" "}
              <a href="#" className={TEXT_LINK}>
                Change that in Reminders.
              </a>
            </FieldDescription>
            <FieldGroup>
              <DmField
                id="dm-saved"
                label="Replies to messages you saved"
                description="When someone replies to a message you saved in the last week."
                on={false}
              />
              <DmField
                id="dm-saved-left"
                label={NOTICE_KINDS.savedMessagesLeft.label}
                description={`${NOTICE_KINDS.savedMessagesLeft.frequency}.`}
                on
              />
              <DmField
                id="dm-rank"
                label="You moved up a leaderboard"
                description="Once a week, on Monday, if you moved up in the top 10."
                on={false}
              />
            </FieldGroup>
          </FieldSet>
          <FieldSet>
            <FieldLegend variant="label">Servers you manage</FieldLegend>
            <FieldGroup>
              <DmField
                id="dm-post"
                label={NOTICE_KINDS.postFailure.label}
                description={`${NOTICE_KINDS.postFailure.frequency}.`}
                on
              />
              <DmField
                id="dm-limit"
                label={NOTICE_KINDS.limitReached.label}
                description={`${NOTICE_KINDS.limitReached.frequency}.`}
                on={false}
              />
            </FieldGroup>
          </FieldSet>
          <FieldSet>
            <FieldLegend variant="label">Otto staff</FieldLegend>
            <FieldGroup>
              <DmField
                id="dm-budget"
                label="AI spend passes 70% of the budget"
                description="Once a month at most."
                on
              />
              <DmField
                id="dm-feedback"
                label="New feedback"
                description="One DM a day at most, with how many came in."
                on={false}
              />
              <DmField
                id="dm-servers"
                label="A server adds or removes Otto"
                description="Every time it happens."
                on={false}
              />
            </FieldGroup>
          </FieldSet>
        </FieldGroup>
      </CardContent>
    </Card>
  )
}

/* The frame: a picture of the dashboard around a page */

type NavLink = { label: string; icon: React.ComponentProps<typeof Icon>["icon"]; active?: boolean }
type NavGroup = { label: string | null; items: NavLink[] }

const ADMIN_NAV: NavGroup[] = [
  { label: null, items: [{ label: "Overview", icon: DashboardSquare01Icon, active: true }] },
  {
    label: "Community",
    items: [
      { label: "Leaderboards", icon: RankingIcon },
      { label: "Trackers", icon: TallyFiveIcon },
      { label: "Live alerts", icon: LiveStreaming01Icon },
      { label: "Summaries", icon: AiMagicIcon },
      { label: "Saved replies", icon: Message01Icon },
    ],
  },
  {
    label: "Server",
    items: [
      { label: "Settings", icon: Settings01Icon },
      { label: "Access", icon: Shield01Icon },
      { label: "Audit log", icon: Clock01Icon },
    ],
  },
]

const STAFF_NAV: NavGroup[] = [
  {
    label: null,
    items: [
      { label: "Home", icon: Home01Icon, active: true },
      { label: "Limits", icon: SlidersHorizontalIcon },
      { label: "Staff", icon: UserMultipleIcon },
      { label: "Usage", icon: Analytics01Icon },
      { label: "Ratings", icon: ThumbsUpIcon },
      { label: "Audit log", icon: Clock01Icon },
    ],
  },
]

/** The account area from PR #48, with Notifications added beside Account settings. */
const ACCOUNT_NAV = (active: string): NavGroup[] => [
  {
    label: null,
    items: [
      { label: "Account settings", icon: UserCircleIcon, active: active === "Account settings" },
      { label: "Notifications", icon: Notification03Icon, active: active === "Notifications" },
    ],
  },
]

export type ShellMode = "manage" | "staff" | "account"

/**
 * A still of the dashboard: the sidebar (hidden on phones, like the real one) and the top bar with the bell.
 * The sidebar and top bar copy AppShell's classes; the page goes in `children`. `overlay` is drawn over the page
 * at the top right, under the bell (the open popover).
 */
export function ShellPicture({
  mode,
  title,
  server,
  unread,
  overlay,
  children,
}: {
  mode: ShellMode
  title: string
  server?: string
  unread: number
  overlay?: React.ReactNode
  children: React.ReactNode
}) {
  const nav = mode === "manage" ? ADMIN_NAV : mode === "staff" ? STAFF_NAV : ACCOUNT_NAV(title)
  const place = mode === "manage" ? server ?? "Pixel Club" : mode === "staff" ? "Otto staff" : "Otto Account"
  return (
    <div className="flex h-full min-h-svh w-full bg-background">
      <aside className="hidden w-64 shrink-0 flex-col gap-2 border-e bg-sidebar p-2 text-sidebar-foreground md:flex">
        {mode === "manage" && (
          <Tabs value="manage">
            <TabsList aria-label="Mode" className="w-full">
              <TabsTrigger value="manage">Admin</TabsTrigger>
              <TabsTrigger value="member">Member</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        <div className="flex h-12 items-center gap-2 rounded-xl px-2">
          {mode === "manage" ? (
            <GuildAvatar name={place} className="size-8" fallbackClassName="text-xs" />
          ) : (
            <UserAvatar name="Avery Quinn" className="size-8" />
          )}
          <span className="truncate text-sm font-medium">{place}</span>
        </div>
        <div className="flex h-8 items-center gap-2 rounded-xl border bg-background px-2 text-sm text-muted-foreground">
          <Icon icon={SearchIcon} className="size-4" />
          <span>Search</span>
          <KbdGroup className="ms-auto">
            <Kbd>Ctrl</Kbd>
            <Kbd>K</Kbd>
          </KbdGroup>
        </div>
        {nav.map((group, i) => (
          <div key={group.label ?? i} className="flex flex-col gap-1 p-2">
            {group.label && <p className="px-2 pb-1 text-xs font-medium text-sidebar-foreground/70">{group.label}</p>}
            {group.items.map((item) => (
              <span
                key={item.label}
                className={cn(
                  "flex h-8 items-center gap-2 rounded-xl px-2 text-sm",
                  item.active && "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                )}
              >
                <Icon icon={item.icon} className="size-4" />
                {item.label}
              </span>
            ))}
          </div>
        ))}
        {mode !== "manage" && (
          <span className="mt-auto flex h-8 items-center gap-2 rounded-xl px-2 text-sm text-muted-foreground">
            <Icon icon={ArrowLeft01Icon} className="size-4" />
            Back to Pixel Club
          </span>
        )}
      </aside>
      <div className="relative flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <Button variant="ghost" size="icon" aria-label="Toggle sidebar">
            <Icon icon={SidebarLeftIcon} />
          </Button>
          <h1 className="truncate text-sm font-medium">{title}</h1>
          <div className="ms-auto flex items-center gap-2">
            <Button variant="ghost" size="icon" aria-label="Search" className="md:hidden">
              <Icon icon={SearchIcon} />
            </Button>
            <BellButton unread={unread} open={Boolean(overlay)} />
            <Button variant="ghost" size="icon" aria-label="Account">
              <UserAvatar name="Avery Quinn" className="size-7" />
            </Button>
          </div>
        </header>
        <main className="flex flex-1 flex-col gap-6 p-4 md:p-6">{children}</main>
        {overlay && <div className="absolute end-2 top-14 z-20 max-w-[calc(100%-1rem)] md:end-4">{overlay}</div>}
      </div>
    </div>
  )
}

/** A dimmed picture of a page, behind the open popover. */
export function PageBackdrop({ intro }: { intro: string }) {
  return (
    <div className="flex max-w-5xl flex-col gap-6 opacity-60">
      <p className="max-w-prose trim-y text-sm text-muted-foreground">{intro}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {["🙌 Kudos", "🔥 Fire", "👀 Sightings", "🎉 Party"].map((name) => (
          <div key={name} className="flex h-40 flex-col gap-3 rounded-2xl border p-4">
            <p className="trim-y text-sm font-medium">{name}</p>
            {[1, 2, 3].map((rank) => (
              <div key={rank} className="flex items-center gap-2">
                <span className="w-4 text-xs text-muted-foreground">{rank}</span>
                <span className="size-6 rounded-full bg-muted" />
                <span className="h-2 flex-1 rounded-full bg-muted" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
