"use client"

import * as React from "react"
import {
  AiMagicIcon,
  ArrowRight01Icon,
  Delete02Icon,
  Key01Icon,
  Link04Icon,
  LinkSquare02Icon,
  Message01Icon,
  PencilEdit01Icon,
  PlayIcon,
  TwitchIcon,
  YoutubeIcon,
} from "@hugeicons/core-free-icons"
import { cn } from "cn"

import { EmojiGlyph } from "@/components/app/emoji"
import { UserAvatar } from "@/components/app/guild-avatar"
import { ROW_ACTIONS_BELOW_ON_PHONES, RowActions, type RowAction } from "@/components/app/row-actions"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Switch } from "@/components/ui/switch"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

import { BrandSection, SpecimenLabel } from "../../parts"
import { CLICKABLE_ROW, OpenMenuPicture, ROW, TITLE, RowButtonAndMenu, RowMenu, RowOpen, RowOpenEnd } from "./patterns"

/*
 * A design-only page for FB-85: every list in the dashboard, drawn with today's rows and with each proposed
 * pattern, side by side. Made-up people and example.com emails only. Not linked from the brand tabs; the
 * proposal (docs/design/list-rows.md) links here.
 */

type Pattern = "today" | "a" | "b" | "c"

/** How a row's item opens: a dialog (Edit), its own page (a tracker's Manage), or Discord. */
type Open = { label: string; icon: RowAction["icon"]; kind: "dialog" | "page" | "external" }

type Row = {
  name: string
  media: React.ReactNode
  mediaIcon?: boolean
  /** The name as shown, when it isn't just `name` (an invite shows @name). */
  title?: string
  badges?: React.ReactNode
  /** Lines between the title and the description. */
  body?: React.ReactNode
  description?: React.ReactNode
  /** Lines after the description. */
  footer?: React.ReactNode
  /** Has an on/off switch, starting on or off. */
  enabled?: boolean
  open?: Open
  /** Everything else, in order; destructive last. */
  actions: RowAction[]
  /** One line of description, like a saved reply's text. */
  clampOneLine?: boolean
  /** Tall rows (a saved message) start at the top. */
  tall?: boolean
}

const noop = () => {}
const edit: Open = { label: "Edit", icon: PencilEdit01Icon, kind: "dialog" }
const removeAction: RowAction = { label: "Remove", icon: Delete02Icon, onSelect: noop, destructive: true }
const deleteAction: RowAction = { label: "Delete", icon: Delete02Icon, onSelect: noop, destructive: true }

const emoji = (display: string) => <EmojiGlyph display={display} className="size-5" />
const avatar = (name: string) => <UserAvatar name={name} className="size-10" />

/* The lists, with made-up data */

const STAFF: Row[] = [
  {
    name: "Avery Quinn",
    media: avatar("Avery Quinn"),
    badges: <Badge variant="secondary">Owner</Badge>,
    description: "avery@example.com (@avery.q)",
    actions: [],
  },
  {
    name: "Jordan Blake",
    media: avatar("Jordan Blake"),
    description: "jordan@example.com (@jblake)",
    actions: [{ label: "New setup code", icon: Key01Icon, onSelect: noop }, removeAction],
  },
  {
    name: "river.k",
    title: "@river.k",
    media: avatar("river.k"),
    badges: <Badge variant="info">Invited</Badge>,
    description: "river@example.com",
    actions: [{ label: "New setup code", icon: Key01Icon, onSelect: noop }, removeAction],
  },
  {
    name: "Sam Ortiz",
    media: avatar("Sam Ortiz"),
    badges: <Badge variant="warning">Code expired</Badge>,
    description: "sam.ortiz@example.com",
    actions: [{ label: "New setup code", icon: Key01Icon, onSelect: noop }, removeAction],
  },
]

const copyLink: RowAction = { label: "Copy leaderboard link", icon: Link04Icon, onSelect: noop }
const manage: Open = { label: "Manage", icon: ArrowRight01Icon, kind: "page" }

const TRACKERS: Row[] = [
  {
    name: "Kudos",
    media: emoji("🙌"),
    badges: (
      <Badge variant="secondary" className="font-mono">
        /kudos
      </Badge>
    ),
    body: <p className="text-sm">For thank-yous and great help.</p>,
    description: "Anyone can react. Announces in #wins",
    enabled: true,
    open: manage,
    actions: [copyLink],
  },
  {
    name: "Bans",
    media: emoji("🔨"),
    badges: (
      <Badge variant="secondary" className="font-mono">
        /bans
      </Badge>
    ),
    description: "Bot managers only",
    enabled: false,
    open: manage,
    actions: [copyLink],
  },
]

const REPLIES: Row[] = [
  {
    name: "Server rules",
    media: <Icon icon={Message01Icon} />,
    mediaIcon: true,
    body: (
      <div className="flex flex-wrap gap-1.5">
        {["!rules", "rules?", "where are the rules"].map((trigger) => (
          <Badge key={trigger} variant="secondary" className="font-normal">
            {trigger}
          </Badge>
        ))}
      </div>
    ),
    clampOneLine: true,
    description: "Read #rules before you post. Be kind, keep spoilers in #spoilers, and ask a mod if you're unsure.",
    enabled: true,
    open: edit,
    actions: [deleteAction],
  },
  {
    name: "Game night",
    media: <Icon icon={Message01Icon} />,
    mediaIcon: true,
    body: (
      <div className="flex flex-wrap gap-1.5">
        <Badge variant="secondary" className="font-normal">
          !event
        </Badge>
      </div>
    ),
    clampOneLine: true,
    description: "Sign up for Friday's game night in #events.",
    enabled: false,
    open: edit,
    actions: [deleteAction],
  },
]

const ALERTS: Row[] = [
  {
    name: "pixelfox",
    media: avatar("pixelfox"),
    badges: (
      <>
        <Badge variant="outline">
          <Icon icon={TwitchIcon} data-icon="inline-start" />
          Twitch
        </Badge>
        <Badge variant="destructive">Live</Badge>
        <Badge variant="outline">Pings @Stream fans</Badge>
      </>
    ),
    description: "Posts in #live-now",
    open: edit,
    actions: [removeAction],
  },
  {
    name: "Night Owl Gaming",
    media: avatar("Night Owl Gaming"),
    badges: (
      <>
        <Badge variant="outline">
          <Icon icon={YoutubeIcon} data-icon="inline-start" />
          YouTube
        </Badge>
        <Badge variant="outline">Custom message</Badge>
      </>
    ),
    description: "Posts in #live-now",
    open: edit,
    actions: [removeAction],
  },
]

const postNow: RowAction = { label: "Post one now", icon: PlayIcon, onSelect: noop }

const SUMMARIES: Row[] = [
  {
    name: "#general",
    media: <Icon icon={AiMagicIcon} />,
    mediaIcon: true,
    badges: <Badge variant="outline">Weekly</Badge>,
    description: "Mondays at 9:00 AM, posts in #recap. Next one in 3 days.",
    footer: <p className="text-sm text-muted-foreground">Last posted 4 days ago (212 messages)</p>,
    enabled: true,
    open: edit,
    actions: [postNow, removeAction],
  },
  {
    name: "#art-share",
    media: <Icon icon={AiMagicIcon} />,
    mediaIcon: true,
    badges: <Badge variant="outline">Daily</Badge>,
    description: "Every day at 6:00 PM, posts in the same channel.",
    enabled: false,
    open: edit,
    actions: [postNow, removeAction],
  },
]

const SAVED: Row[] = [
  {
    name: "Mika Tan",
    media: avatar("Mika Tan"),
    badges: <span className="shrink-0 text-xs font-normal text-muted-foreground">2 hours ago</span>,
    body: (
      <p className="text-sm">
        Here&apos;s the bracket for Saturday. Check-in opens at noon and the first matches start at 1. If you can&apos;t
        make it, tell a mod by Friday so we can fill your spot.
      </p>
    ),
    description: "In #tournaments, saved yesterday",
    open: { label: "Open in Discord", icon: LinkSquare02Icon, kind: "external" },
    actions: [removeAction],
    tall: true,
  },
]

const LISTS: { title: string; where: string; rows: Row[] }[] = [
  { title: "Staff", where: "Staff area, People", rows: STAFF },
  { title: "Trackers", where: "Manage, Trackers", rows: TRACKERS },
  { title: "Saved replies", where: "Manage, Saved replies", rows: REPLIES },
  { title: "Live alerts", where: "Manage, Live alerts", rows: ALERTS },
  { title: "Scheduled summaries", where: "Manage, Summaries", rows: SUMMARIES },
  { title: "Saved messages", where: "Member area, Saved", rows: SAVED },
]

/* One row, drawn with a pattern */

function DemoRow({ row, pattern, menuOpen }: { row: Row; pattern: Pattern; menuOpen?: boolean }) {
  const [enabled, setEnabled] = React.useState(row.enabled)

  // C opens the item from anywhere on the row; rows with nothing to open (staff) or that open Discord (a saved
  // message holds its own links and pictures) stay plain and use A's menu.
  const clickable = pattern === "c" && (row.open?.kind === "dialog" || row.open?.kind === "page")
  const openAction: RowAction | undefined = row.open && { label: row.open.label, icon: row.open.icon, onSelect: noop }
  const allActions = openAction ? [openAction, ...row.actions] : row.actions
  // A and C's menus list the main action first, so Edit is always the top item.
  const menuActions = pattern === "b" ? row.actions : clickable ? row.actions : allActions

  const toggle = enabled !== undefined && (
    <Switch
      checked={enabled}
      onCheckedChange={setEnabled}
      aria-label={row.name}
      className={pattern === "today" ? "ms-2" : undefined}
    />
  )

  // The name: a link to the item's page, or (B) a button that opens the same thing as the Edit button.
  const label = row.title ?? row.name
  let name: React.ReactNode = label
  if (clickable) {
    name = <RowOpen>{label}</RowOpen>
  } else if (row.open?.kind === "page" || (pattern === "b" && row.open?.kind === "dialog")) {
    name = (
      <button type="button" className="min-w-0 truncate text-start hover:underline hover:underline-offset-4">
        {label}
      </button>
    )
  }

  let end: React.ReactNode
  if (pattern === "today") {
    end =
      row.open?.kind === "page" ? (
        <ItemActions className={ROW_ACTIONS_BELOW_ON_PHONES}>
          <Tooltip>
            <TooltipTrigger render={<Button variant="outline" size="icon" aria-label="Copy leaderboard link" />}>
              <Icon icon={Link04Icon} />
            </TooltipTrigger>
            <TooltipContent>Copy leaderboard link</TooltipContent>
          </Tooltip>
          {toggle}
          <Button variant="outline">
            Manage
            <Icon icon={ArrowRight01Icon} data-icon="inline-end" />
          </Button>
        </ItemActions>
      ) : allActions.length > 0 ? (
        <RowActions actions={allActions}>{toggle}</RowActions>
      ) : null
  } else if (pattern === "a" || (pattern === "c" && !clickable)) {
    end = (
      <RowMenu name={row.name} actions={menuActions}>
        {toggle}
      </RowMenu>
    )
  } else if (pattern === "b") {
    end = (
      <RowButtonAndMenu name={row.name} primary={openAction} actions={menuActions}>
        {toggle}
      </RowButtonAndMenu>
    )
  } else {
    end = (
      <RowOpenEnd name={row.name} actions={menuActions} page={row.open?.kind === "page"}>
        {toggle}
      </RowOpenEnd>
    )
  }

  return (
    <Item
      variant="outline"
      className={cn(pattern !== "today" && ROW, clickable && CLICKABLE_ROW, row.tall && "items-start")}
    >
      <ItemMedia variant={row.mediaIcon ? "icon" : "default"}>{row.media}</ItemMedia>
      <ItemContent className="min-w-0 gap-2">
        {/* Today's titles keep the badges on the name's line. The proposals let them wrap under the name, so a
            long name and three badges still fit on a phone. */}
        <ItemTitle className={cn("min-h-5", pattern !== "today" && TITLE)}>
          {name}
          {row.badges}
          {enabled === false && <Badge variant="outline">Off</Badge>}
        </ItemTitle>
        {row.body}
        {row.description && (
          <ItemDescription className={cn(row.clampOneLine && "line-clamp-1")}>{row.description}</ItemDescription>
        )}
        {row.footer}
      </ItemContent>
      {menuOpen && pattern !== "today" ? (
        <div className="relative shrink-0 self-start">
          {end}
          <OpenMenuPicture actions={menuActions} />
        </div>
      ) : (
        end
      )}
    </Item>
  )
}

/* The page */

const FRAMES: { pattern: Pattern; title: string; description: string }[] = [
  {
    pattern: "today",
    title: "Today",
    description:
      "Icon buttons with tooltips on wider screens. On phones they fold into a ⋯ menu that drops to its own line under the text. Trackers have their own mix: a copy button, the switch and a Manage button.",
  },
  {
    pattern: "a",
    title: "A: one ⋯ menu at the end",
    description:
      "Every action goes in one ⋯ menu in the row's top corner, on every screen. The on/off switch stays out, just before it. A tracker's name links to its page.",
  },
  {
    pattern: "b",
    title: "B: main button, then ⋯",
    description:
      "The main action (Edit, Manage, Open in Discord) is a labelled button, and the rest go in ⋯. On phones the button shrinks to its icon. The name opens the same thing.",
  },
  {
    pattern: "c",
    title: "C: the whole row opens it",
    description:
      "Click anywhere on the row to edit it (or open a tracker's page, with a chevron). The switch and ⋯ take their own clicks; ⋯ holds the rest, like Remove. Rows with nothing to open, like staff, use A.",
  },
]

function Frame({ pattern, title, description }: (typeof FRAMES)[number]) {
  return (
    <BrandSection id={`pattern-${pattern}`} title={title} description={description}>
      <div data-frame={pattern} className="flex flex-col gap-8">
        {LISTS.map((list) => (
          <div key={list.title} className="flex flex-col gap-3">
            <SpecimenLabel>
              {list.title} <span className="font-normal">({list.where})</span>
            </SpecimenLabel>
            <ItemGroup>
              {list.rows.map((row) => (
                <DemoRow key={row.name} row={row} pattern={pattern} />
              ))}
            </ItemGroup>
          </div>
        ))}
        {pattern !== "today" && (
          // Room under the row for the menu drawn open.
          <div className="flex flex-col gap-3 pb-36">
            <SpecimenLabel>Menu open (a summary)</SpecimenLabel>
            <ItemGroup>
              <DemoRow row={SUMMARIES[0]} pattern={pattern} menuOpen />
            </ItemGroup>
          </div>
        )}
      </div>
    </BrandSection>
  )
}

export default function ListRowsPage() {
  return (
    <>
      <title>List rows (proposed) | Otto brand</title>
      <BrandSection
        title="List rows (proposed)"
        description="Three ways every list's rows could work, beside today's, for FB-85. Design only: the dashboard doesn't use these yet. The names and emails are made up."
      >
        <nav aria-label="Patterns" className="flex flex-wrap gap-2">
          {FRAMES.map((frame) => (
            <Button key={frame.pattern} variant="outline" size="sm" render={<a href={`#pattern-${frame.pattern}`} />}>
              {frame.title}
            </Button>
          ))}
        </nav>
      </BrandSection>
      {FRAMES.map((frame) => (
        <Frame key={frame.pattern} {...frame} />
      ))}
    </>
  )
}
