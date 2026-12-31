"use client"

import * as React from "react"
import Link from "next/link"
import {
  AiMagicIcon,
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

import { TEXT_LINK } from "@/components/app/links"
import { EmojiGlyph } from "@/components/app/emoji"
import { UserAvatar } from "@/components/app/guild-avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

import { BrandSection, Rule, SpecimenLabel } from "../../parts"
import {
  ListRowActions,
  menuOrder,
  ROW,
  RowIconButton,
  RowMoreMenu,
  TITLE,
  type RowAction,
  type RowButton,
} from "@/components/app/list-row"

/*
 * The list row pattern (FB-85), with every list drawn in it and its states. Made-up people and example.com emails
 * only. The Lists section of the design system links here, and this page links back.
 */

/* Actions */

const noop = () => {}
const edit: RowButton = { label: "Edit", icon: PencilEdit01Icon, onSelect: noop }
/** A tracker's Edit opens its page. In-page here, so the preview doesn't navigate. */
const editPage: RowButton = { label: "Edit", icon: PencilEdit01Icon, href: "#trackers" }
const remove: RowAction = { label: "Remove", icon: Delete02Icon, onSelect: noop, destructive: true }
const del: RowAction = { label: "Delete", icon: Delete02Icon, onSelect: noop, destructive: true }
const copyLink: RowAction = { label: "Copy leaderboard link", icon: Link04Icon, onSelect: noop }
const postNow: RowAction = { label: "Post one now", icon: PlayIcon, onSelect: noop }
const newCode: RowAction = { label: "New setup code", icon: Key01Icon, onSelect: noop }

/* Rows, with made-up data */

type Row = {
  name: string
  /** The name as shown, when it isn't just `name` (an invite shows @name). */
  title?: string
  media: React.ReactNode
  mediaIcon?: boolean
  /** The name links somewhere: the item's page, or a live alert's channel. */
  link?: boolean
  badges?: React.ReactNode
  /** Lines between the title and the description. */
  body?: React.ReactNode
  description?: React.ReactNode
  /** One line of description, like a saved reply's text. */
  clampOneLine?: boolean
  /** One line of description that cuts off mid-word, like an email. */
  truncate?: boolean
  /** Lines after the description. */
  footer?: React.ReactNode
  /** Has an on/off switch, starting on or off. */
  enabled?: boolean
  /** Has #51's role picker, starting on this role. */
  role?: Role
  buttons?: RowButton[]
  more?: RowAction[]
  /** A saved message: on phones its avatar moves into the name's line. */
  saved?: boolean
}

type Role = "viewer" | "editor" | "admin"
const ROLE_ITEMS: { value: Role; label: string }[] = [
  { value: "viewer", label: "Viewer" },
  { value: "editor", label: "Editor" },
  { value: "admin", label: "Admin" },
]

const emoji = (display: string) => <EmojiGlyph display={display} className="size-5" />
const avatar = (name: string) => <UserAvatar name={name} className="size-10" />
const triggers = (list: string[]) => (
  <div className="flex flex-wrap gap-1.5">
    {list.map((trigger) => (
      <Badge key={trigger} variant="secondary" className="font-normal">
        {trigger}
      </Badge>
    ))}
  </div>
)

const KUDOS: Row = {
  name: "Kudos",
  media: emoji("🙌"),
  link: true,
  badges: (
    <Badge variant="secondary" className="font-mono">
      /kudos
    </Badge>
  ),
  body: <p className="text-sm">For thank-yous and great help.</p>,
  description: "Anyone can react. Announces in #wins",
  enabled: true,
  buttons: [editPage],
  more: [copyLink],
}

const BANS: Row = {
  name: "Bans",
  media: emoji("🔨"),
  link: true,
  badges: (
    <Badge variant="secondary" className="font-mono">
      /bans
    </Badge>
  ),
  description: "Server admins only",
  enabled: false,
  buttons: [editPage],
  more: [copyLink],
}

const GENERAL: Row = {
  name: "#general",
  media: <Icon icon={AiMagicIcon} />,
  mediaIcon: true,
  badges: <Badge variant="outline">Weekly</Badge>,
  description: "Mondays at 9:00 AM, posts in #recap. Next one in 3 days.",
  footer: <p className="text-sm text-muted-foreground">Last posted 4 days ago (212 messages)</p>,
  enabled: true,
  buttons: [edit],
  more: [postNow, remove],
}

const ART: Row = {
  name: "#art-share",
  media: <Icon icon={AiMagicIcon} />,
  mediaIcon: true,
  badges: <Badge variant="outline">Daily</Badge>,
  description: "Every day at 6:00 PM, posts in the same channel.",
  enabled: false,
  buttons: [edit],
  more: [postNow, remove],
}

const PIXELFOX: Row = {
  name: "pixelfox",
  media: avatar("pixelfox"),
  link: true,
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
  buttons: [edit],
  more: [remove],
}

const NIGHT_OWL: Row = {
  name: "Night Owl Gaming",
  media: avatar("Night Owl Gaming"),
  link: true,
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
  buttons: [edit],
  more: [remove],
}

const RULES: Row = {
  name: "Server rules",
  media: <Icon icon={Message01Icon} />,
  mediaIcon: true,
  body: triggers(["!rules", "rules?", "where are the rules"]),
  description: "Read #rules before you post. Be kind, keep spoilers in #spoilers, and ask a mod if you're unsure.",
  clampOneLine: true,
  enabled: true,
  buttons: [edit],
  more: [del],
}

const GAME_NIGHT: Row = {
  name: "Game night",
  media: <Icon icon={Message01Icon} />,
  mediaIcon: true,
  body: triggers(["!event"]),
  description: "Sign up for Friday's game night in #events.",
  clampOneLine: true,
  enabled: false,
  buttons: [edit],
  more: [del],
}

const MEMBER_REPLY: Row = {
  name: "Mika's catchphrase",
  media: <Icon icon={Message01Icon} />,
  mediaIcon: true,
  body: (
    <div className="flex flex-wrap gap-1.5">
      <Badge variant="secondary" className="font-normal">
        let&apos;s go
      </Badge>
      <Badge variant="outline" className="font-normal">
        @Mika Tan
      </Badge>
    </div>
  ),
  description: "LET'S GOOOO 🎉",
  clampOneLine: true,
  enabled: true,
  buttons: [edit],
  more: [del],
}

const KARMA: Row = {
  name: "Karma",
  media: emoji("⚖️"),
  badges: (
    <Badge variant="secondary" className="font-mono">
      /karma
    </Badge>
  ),
  body: <p className="text-sm">Are you a saint or a menace?</p>,
  description: "Kudos vs Penalties",
  enabled: true,
  buttons: [edit],
  more: [del],
}

const SAVED: Row = {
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
  truncate: true,
  buttons: [
    {
      label: "Open in Discord",
      icon: LinkSquare02Icon,
      href: "https://discord.com",
      external: true,
      ariaLabel: "Open Mika Tan's message in Discord",
    },
  ],
  more: [remove],
  saved: true,
}

const OWNER: Row = {
  name: "Avery Quinn",
  media: avatar("Avery Quinn"),
  badges: <Badge variant="secondary">Owner</Badge>,
  description: "avery@example.com (@avery.q)",
  truncate: true,
}

const JORDAN: Row = {
  name: "Jordan Blake",
  media: avatar("Jordan Blake"),
  description: "jordan@example.com (@jblake)",
  truncate: true,
  role: "admin",
  more: [remove],
}

const RIVER: Row = {
  name: "river.k",
  title: "@river.k",
  media: avatar("river.k"),
  badges: <Badge variant="info">Invited</Badge>,
  description: "river@example.com",
  truncate: true,
  role: "viewer",
  more: [newCode, remove],
}

const SAM: Row = {
  name: "Sam Ortiz",
  media: avatar("Sam Ortiz"),
  badges: <Badge variant="warning">Code expired</Badge>,
  description: "sam.ortiz@example.com",
  truncate: true,
  role: "editor",
  more: [newCode, remove],
}

const LISTS: { id: string; title: string; where: string; rows: Row[] }[] = [
  { id: "trackers", title: "Trackers", where: "Manage, Trackers", rows: [KUDOS, BANS] },
  { id: "matchups", title: "Matchups", where: "Manage, Trackers", rows: [KARMA] },
  { id: "summaries", title: "Scheduled summaries", where: "Manage, Summaries", rows: [GENERAL, ART] },
  { id: "live-alerts", title: "Live alerts", where: "Manage, Live alerts", rows: [PIXELFOX, NIGHT_OWL] },
  {
    id: "saved-replies",
    title: "Saved replies and member replies",
    where: "Manage, Saved replies",
    rows: [RULES, GAME_NIGHT, MEMBER_REPLY],
  },
  { id: "saved-messages", title: "Saved messages", where: "Member area, Saved", rows: [SAVED] },
  {
    id: "staff",
    title: "Staff People",
    where: "Staff area, People, with #51's role picker",
    rows: [OWNER, JORDAN, RIVER, SAM],
  },
]

/* One row */

function DemoRow({ row, phone, end }: { row: Row; phone?: boolean; end?: React.ReactNode }) {
  const [enabled, setEnabled] = React.useState(row.enabled)
  const label = row.title ?? row.name
  const name = row.link ? (
    <a href="#trackers" className="min-w-0 truncate hover:underline hover:underline-offset-4">
      {label}
    </a>
  ) : (
    label
  )

  const control =
    enabled !== undefined ? (
      <Switch checked={enabled} onCheckedChange={setEnabled} aria-label={row.name} />
    ) : row.role ? (
      <Select items={ROLE_ITEMS} defaultValue={row.role}>
        <SelectTrigger aria-label={`${row.name}'s role`} className="w-24">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {ROLE_ITEMS.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    ) : null

  // As on the Saved page: below sm a saved message's avatar moves into the name's line. The phone frame is
  // drawn on any screen, so it always shows the phone layout. There the row takes the page's color, so it stands
  // out from the frame's gray.
  return (
    <Item variant="outline" className={cn(ROW, phone && "bg-background")}>
      <ItemMedia
        variant={row.mediaIcon ? "icon" : "default"}
        className={cn(row.saved && (phone ? "hidden" : "max-sm:hidden"))}
      >
        {row.media}
      </ItemMedia>
      <ItemContent className="min-w-0 gap-2">
        <ItemTitle className={cn("min-h-5", TITLE)}>
          {row.saved && <UserAvatar name={row.name} className={cn("size-6", !phone && "sm:hidden")} />}
          {name}
          {row.badges}
          {enabled === false && <Badge variant="outline">Off</Badge>}
        </ItemTitle>
        {row.body}
        {row.description && (
          <ItemDescription className={cn(row.clampOneLine && "line-clamp-1", row.truncate && "truncate")}>
            {row.description}
          </ItemDescription>
        )}
        {row.footer}
      </ItemContent>
      {end ?? (
        <ListRowActions name={row.name} buttons={row.buttons} more={row.more}>
          {control}
        </ListRowActions>
      )}
    </Item>
  )
}

/* States, drawn (a real hover, focus ring or open menu only shows while you use it) */

/** The ghost button's hover and open look, and the focus ring, as fixed classes. */
const HOVER = "bg-muted text-foreground dark:bg-muted/50"
const FOCUS = "border-ring ring-3 ring-ring/30"

function TooltipPicture({ children }: { children: React.ReactNode }) {
  return (
    <div
      aria-hidden="true"
      className="absolute start-1/2 bottom-full z-20 mb-2 -translate-x-1/2 rounded-xl bg-foreground px-3 py-1.5 text-xs whitespace-nowrap text-background"
    >
      {children}
      <span className="absolute start-1/2 top-full size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] bg-foreground" />
    </div>
  )
}

/**
 * Same classes as DropdownMenuContent and DropdownMenuItem. The first item is drawn highlighted. On wide screens
 * it hangs from ⋯; below md the row's text reaches under ⋯, so it hangs under the whole row (from the nearest
 * `relative` parent, the ItemGroup) instead of covering it.
 */
function MenuPicture({ actions }: { actions: RowAction[] }) {
  const item = "flex min-h-7 items-center gap-2 rounded-xl px-2 py-1.5 text-sm [&_svg]:size-4 [&_svg]:shrink-0"
  return (
    <div
      aria-hidden="true"
      className="absolute end-0 top-full z-20 mt-1 w-max min-w-44 rounded-2xl bg-popover p-1 text-popover-foreground shadow-lg ring-1 ring-foreground/5 max-md:end-4 dark:ring-foreground/10"
    >
      {menuOrder(actions).map((action, index) => (
        <div
          key={action.label}
          className={cn(
            item,
            action.destructive ? "text-destructive" : index === 0 && "bg-accent text-accent-foreground"
          )}
        >
          <Icon icon={action.icon} />
          {action.label}
        </div>
      ))}
    </div>
  )
}

function StateEnd({ row, state }: { row: Row; state: "hover" | "focus" | "menu" }) {
  const [enabled, setEnabled] = React.useState(row.enabled ?? false)
  const button = row.buttons?.[0] ?? edit
  const more = row.more ?? []
  return (
    <ItemActions className="shrink-0 gap-1 self-start">
      <div className="me-1 flex items-center gap-2">
        <Switch checked={enabled} onCheckedChange={setEnabled} aria-label={row.name} />
      </div>
      <div className="relative">
        <RowIconButton
          name={row.name}
          action={button}
          className={cn(state === "hover" && HOVER, state === "focus" && FOCUS)}
        />
        {state === "hover" && <TooltipPicture>{button.label}</TooltipPicture>}
      </div>
      <div className="md:relative">
        <RowMoreMenu name={row.name} actions={more} className={cn(state === "menu" && HOVER)} />
        {state === "menu" && <MenuPicture actions={more} />}
      </div>
    </ItemActions>
  )
}

/* Sections */

function Anatomy() {
  return (
    <BrandSection
      id="anatomy"
      title="A row"
      description="The item's icon or emoji, its name (a link when it has its own page), badges and a muted description. At the end: the on/off switch, an icon button for each main action, then ⋯ for the rest."
    >
      <ItemGroup>
        <DemoRow row={KUDOS} />
      </ItemGroup>
      <ul className="flex max-w-prose flex-col gap-3">
        <Rule kind="do">
          Show the main action as an icon button: Edit, or Open in Discord on a saved message. It gets a tooltip, and an
          aria-label with the item&apos;s name (&quot;Edit Kudos&quot;).
        </Rule>
        <Rule kind="do">
          Put everything else in ⋯ (&quot;More for <em>name</em>&quot;), with Remove or Delete last, in red.
        </Rule>
        <Rule kind="do">
          Keep a switch or a picker in the row, before the buttons, so its state can be read and changed in one tap.
        </Rule>
        <Rule kind="dont">Label the buttons with words. The tooltip says what they do.</Rule>
        <Rule kind="dont">Draw a line before the destructive item in ⋯.</Rule>
        <Rule kind="dont">Show ⋯ on a row with nothing in it (the owner on staff People).</Rule>
      </ul>
    </BrandSection>
  )
}

function States() {
  return (
    <BrandSection
      id="states"
      title="States"
      description="Hover or tab to any row on this page to see the real thing. These are drawn, so they show in a screenshot."
    >
      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-3">
          <SpecimenLabel>Normal</SpecimenLabel>
          <ItemGroup>
            <DemoRow row={RULES} />
          </ItemGroup>
        </div>
        <div className="flex flex-col gap-3">
          {/* Room above the row for the tooltip. */}
          <SpecimenLabel className="mb-8">Hover on Edit (the tooltip names it)</SpecimenLabel>
          <ItemGroup>
            <DemoRow row={RULES} end={<StateEnd row={RULES} state="hover" />} />
          </ItemGroup>
        </div>
        <div className="flex flex-col gap-3">
          <SpecimenLabel>Keyboard focus on Edit</SpecimenLabel>
          <ItemGroup>
            <DemoRow row={RULES} end={<StateEnd row={RULES} state="focus" />} />
          </ItemGroup>
        </div>
        {/* Room under the row for the menu. */}
        <div className="flex flex-col gap-3 pb-24">
          <SpecimenLabel>⋯ open (a summary: Post one now, then Remove)</SpecimenLabel>
          <ItemGroup className="relative">
            <DemoRow row={GENERAL} end={<StateEnd row={GENERAL} state="menu" />} />
          </ItemGroup>
        </div>
      </div>
    </BrandSection>
  )
}

function EveryList() {
  return (
    <BrandSection
      id="lists"
      title="Every list"
      description="Each list in the pattern. The switch and buttons sit in the top corner of every row, on its first line, short or tall."
    >
      <div className="flex flex-col gap-8">
        {LISTS.map((list) => (
          <div key={list.id} id={list.id} className="flex scroll-mt-6 flex-col gap-3">
            <SpecimenLabel>
              {list.title} <span className="font-normal">({list.where})</span>
            </SpecimenLabel>
            <ItemGroup>
              {list.rows.map((row) => (
                <DemoRow key={row.name} row={row} />
              ))}
            </ItemGroup>
          </div>
        ))}
      </div>
    </BrandSection>
  )
}

/** Which actions each list shows on the row, and which go in ⋯. */
const PRIMARY: { list: string; row: string; more: string }[] = [
  { list: "Trackers", row: "Switch, Edit (opens its page)", more: "Copy leaderboard link" },
  { list: "Scheduled summaries", row: "Switch, Edit", more: "Post one now, Remove" },
  { list: "Live alerts", row: "Edit", more: "Remove" },
  { list: "Saved replies", row: "Switch, Edit", more: "Delete" },
  { list: "Matchups", row: "Switch, Edit", more: "Delete" },
  { list: "Member replies (#59)", row: "Switch, Edit", more: "Delete" },
  { list: "Reminders", row: "Edit, once reminders can be edited", more: "Open in Discord, Cancel" },
  { list: "Saved messages", row: "Open in Discord", more: "Remove" },
  { list: "Staff People", row: "Role picker (#51)", more: "New setup code (until they've set up), Remove" },
]

function PrimaryActions() {
  return (
    <BrandSection
      id="primary"
      title="What's on the row"
      description="Edit is on the row, and so is Open in Discord for saved messages. Duplicate, Post one now, Copy link, Remove, Delete and the like go in ⋯."
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="whitespace-normal">List</TableHead>
            <TableHead className="whitespace-normal">On the row</TableHead>
            <TableHead className="whitespace-normal">In ⋯</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {PRIMARY.map((entry) => (
            <TableRow key={entry.list}>
              <TableCell className="align-top font-medium whitespace-normal">{entry.list}</TableCell>
              <TableCell className="align-top whitespace-normal">{entry.row}</TableCell>
              <TableCell className="align-top whitespace-normal">{entry.more}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="flex flex-col gap-3">
        <SpecimenLabel>Exceptions</SpecimenLabel>
        <ul className="flex max-w-prose list-disc flex-col gap-2 ps-5 text-sm text-pretty">
          <li>
            <strong className="font-medium">Trackers:</strong> Edit replaces Manage and opens the tracker&apos;s page,
            like the name. Delete stays in the page&apos;s Danger zone, so ⋯ holds only Copy leaderboard link.
          </li>
          <li>
            <strong className="font-medium">Saved messages:</strong> Open in Discord is on the row instead of Edit.
            There&apos;s nothing to edit, and opening it is the main thing you do with one.
          </li>
          <li>
            <strong className="font-medium">Staff People:</strong> no icon button. The role picker is the edit, and the
            owner&apos;s row has nothing at all.
          </li>
          <li>
            <strong className="font-medium">Reminders:</strong> no dashboard list yet. When there is one, Open in
            Discord goes in ⋯, since it opens the message the reminder is about, not the reminder.
          </li>
          <li>
            <strong className="font-medium">Member replies</strong> are saved replies that only chosen members set off,
            so they&apos;re the same row with member badges.
          </li>
        </ul>
      </div>
    </BrandSection>
  )
}

function Phones() {
  return (
    <BrandSection
      id="phones"
      title="On phones"
      description="The same row on every screen: the switch and buttons don't change at a breakpoint, and they stay icon buttons. The frame below is 358px wide, a 390px phone's content width."
    >
      <ul className="flex max-w-prose list-disc flex-col gap-2 ps-5 text-sm text-pretty">
        <li>
          The end never wraps under the text. It stays at the end of the first line (<code>ROW</code> on the Item).
        </li>
        <li>
          Badges wrap under the name instead of squeezing it (<code>TITLE</code> on the ItemTitle).
        </li>
        <li>The name and one-line descriptions (an email, a saved reply&apos;s text) cut off with an ellipsis.</li>
        <li>Longer text, like a summary&apos;s schedule or a saved message, wraps onto more lines.</li>
        <li>
          A saved message&apos;s avatar moves into the name&apos;s line, as on the Saved page today, so the message gets
          the width. It&apos;s the one thing that changes, below the <code>sm</code> breakpoint.
        </li>
        <li>
          Staff People is the tightest row: the role picker and ⋯ leave about 120px for the name and email. Both cut
          off; the badge wraps under the name.
        </li>
      </ul>
      {/* On a real phone the frame drops its padding, so it's the full content width there too. */}
      <div className="rounded-3xl bg-muted/40 p-4 max-sm:bg-transparent max-sm:p-0 dark:bg-muted/20">
        <div className="mx-auto flex w-full max-w-[358px] flex-col gap-4">
          <SpecimenLabel>358px</SpecimenLabel>
          <ItemGroup>
            <DemoRow row={KUDOS} phone />
            <DemoRow row={GENERAL} phone />
            <DemoRow row={PIXELFOX} phone />
            <DemoRow row={RULES} phone />
            <DemoRow row={SAVED} phone />
            <DemoRow row={SAM} phone />
          </ItemGroup>
        </div>
      </div>
    </BrandSection>
  )
}

function Considered() {
  return (
    <details className="max-w-prose text-sm">
      <summary className="cursor-pointer font-medium">Considered</summary>
      <div className="mt-3 flex flex-col gap-2 text-pretty text-muted-foreground">
        <p>
          <strong className="font-medium text-foreground">One ⋯ menu for everything.</strong> The most room for text,
          but Edit took two clicks and nothing showed what a row could do.
        </p>
        <p>
          <strong className="font-medium text-foreground">The whole row opens it.</strong> A big target, but clickable
          and plain rows looked the same until hovered, and phones have no hover. Staff and saved messages couldn&apos;t
          use it.
        </p>
      </div>
    </details>
  )
}

const SECTIONS = [
  { id: "anatomy", title: "A row" },
  { id: "states", title: "States" },
  { id: "lists", title: "Every list" },
  { id: "primary", title: "What's on the row" },
  { id: "phones", title: "On phones" },
]

export default function ListRowsPage() {
  return (
    <>
      <title>List rows | Otto brand</title>
      <BrandSection
        title="List rows"
        description={
          <>
            How every list&apos;s rows work, from trackers to staff People. Part of the design system:{" "}
            <Link href="/brand/design-system#lists" className={TEXT_LINK}>
              Lists
            </Link>{" "}
            there shows the empty state. Tables, like staff Ratings, keep their own buttons. The names and emails are
            made up.
          </>
        }
      >
        <nav aria-label="On this page" className="flex flex-wrap gap-2">
          {SECTIONS.map((section) => (
            <Button key={section.id} variant="outline" size="sm" render={<a href={`#${section.id}`} />}>
              {section.title}
            </Button>
          ))}
        </nav>
      </BrandSection>
      <Anatomy />
      <States />
      <EveryList />
      <PrimaryActions />
      <Phones />
      <Considered />
    </>
  )
}
