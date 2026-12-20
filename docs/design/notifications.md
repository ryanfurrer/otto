# Notification center (FB-73)

> **Status.** Part of phase 1 is built (PR "Notification center: bell, DMs and a notices
> channel"). Built: the tables, the bell and popover in every area's top bar, the list at
> `/account/notifications` with the Discord DM switches under it, the 30 day and 200 row
> retention, and four events: missing Otto permissions, refused posts (absorbing
> `postFailures`), limits reached and Otto leaving a server where you saved messages. New: each server can pick one notices channel in
> Settings where Otto posts those problems. DMs are per kind, per person and off by
> default. Not built yet: reminders, the AI budget DM, servers added or removed, list
> almost full, new feedback and phase 3. See "What shipped" below for where it differs
> from this proposal.

A bell in the dashboard's top bar, in every mode (Admin, Member and Otto staff), with an
unread count, a popover, a list page and settings for which notifications also come by
Discord DM. Design proposal: nothing in the app changes yet.

## What shipped

Where the built version differs from the proposal below:

- **The events** are the ones Otto couldn't do something: `missingPermissions` (from
  `guilds.botPermissions`), `postFailure` (from `postFailures`) and `limitReached`. Each
  kind lives in `convex/lib/notifications.ts`; adding one is one entry.
- **Limits are noted when they're reached**, by the use that takes a server to its cap
  (daily AI answers, summaries and Ask Otto conversations; trackers, live alert channels,
  scheduled summaries and saved replies), not when one is refused. A refusal throws, which
  rolls the write back. A server lowered below its use, or at 0, isn't noted.
- **Server-level state.** A `noticeState` row per server and problem remembers when Otto
  last alerted, so dedupe doesn't depend on there being a manager. The per-person rows are
  keyed by user, server and key.
- **Recipients** come from `permissionCache` through a new `by_guild_manage` index, only
  those checked in the last 14 days, 25 at most. When someone's check finds they're no
  longer a manager, that server's rows leave their bell. When a manager's check comes after
  a longer gap (or they're new), `catchUpNotices` puts the server's outstanding
  high-severity problems in their bell, without alerting anyone else.
- **Severity** is set in `NOTICE_KINDS` by us, and never shown or chosen by managers.
  `high` is a problem that stays broken until someone fixes it (missing permissions, a post
  that can't go out): it isn't pruned or dropped past the cap while it's outstanding. `normal`
  comes and goes by itself (a limit) and follows the usual 30 days. Add a level only when a
  kind needs different handling.
- **Otto left a server where you saved messages** (`savedMessagesLeft`, FB-126) is the first
  notice for members, not managers. Its audience is `members`: the people are named by the
  event, not found from the server. `markLeft` (every way Otto leaves: removed from the
  dashboard, Discord's event, the startup sync) schedules `saved.notifyServerLeft` five minutes
  later, so a restart that briefly misses a server sends nothing. It walks the server's savers
  through `savedMessages.by_guild_user` (one read per person, not per save), 50 a run, up to
  5,000 people, and `raiseUserNotices` writes each a row keyed `savedMessagesLeft:<leftAt>`
  (so hearing about a leave twice tells no one twice, and a later leave is a new row). The
  words say when the server's data is erased (30 days after Otto left), that their saved text
  stays, and that the server's name and picture go and files may stop loading. Otto being
  added back marks the rows Fixed ("Otto is back in ..."), read, through `resolveServerLeft`.
  Unlike the managers' kinds, the DM is **on by default** (`dmDefault`): it's a one-time, useful
  heads-up, and the settings card (under "For you") turns it off. Everything else about DMs is
  the same: one an hour, a closed DM is remembered, the bell always has it. The notice is
  erased with the server (`eraseGuildNotices`), about when it would be pruned anyway.
- **Otto now keeps Not-useful AI answers** (`notUsefulKept`, FB-131) is a one-time heads-up to
  managers whose server uses AI answers with the rating switch on: the switch now also means
  Otto keeps the question and answer of an answer marked Not useful for 30 days. Bell only
  (`dm: false`, `channel: false`), normal severity. `keptAnswers.announce` raises it, once per
  server, and is run by hand after the deploy (see docs/ratings.md). It links to the Rating
  buttons card on Settings.
- **The notices channel** (`guilds.noticesChannelId`) and **DMs** are scheduled actions in
  `convex/notices.ts`, the way reminders deliver. At most five channel posts an hour per
  server and one DM an hour per person.
- **No separate DM settings card on Account settings.** The Discord DMs card is at the
  bottom of `/account/notifications`. "For you" shows to everyone; "Servers you manage" only to
  people who manage a server.

## Today

- **Otto reaches people only by DM**, through `sendDm` and `tell` in
  `packages/backend/convex/notify.ts`. When a DM fails Otto remembers it in `closedDms` for
  a day and posts in the channel instead (`tell`), or gives up (`sendDm`).
- **Who uses it:** reminders (`reminders.ts`, by DM or in the channel) and the AI budget
  alert (`aiUsage.ts`, `alertOwner`: one DM a month to `OTTO_OWNER_DISCORD_ID` when spend
  passes 70%).
- **Open PR #52 (FB-86)** records refused posts in a new `postFailures` table (one row per
  server, feature and channel) and shows them as warning alerts on Overview, Live alerts and
  Summaries. Nobody is told unless they open those pages. Its "optional channel notice" was
  left as a follow-up. This design is that follow-up: a bell row for managers, and a DM for
  those who want one.
- **The top bar** (`AppShell` in `components/app/app-shell.tsx`) is the sidebar button, the
  page title, then `actions`, `HeaderSearch` and `UserMenu` at the end. Every area uses it:
  a server's Admin pages, the member area, Server Hubs and the staff area.
- **Managers aren't a stored list.** Whether someone can manage a server is worked out from
  Discord and cached in `permissionCache` (`canManage`, by guild and person). Only people
  who've used the dashboard have rows there.
- **Open PR #48** adds an Account area (`/account`) for settings that follow you everywhere,
  off to the side like the staff area. Notifications are the same kind of thing.

## What it looks like

All of it is drawn with the app's own components in
[`apps/web/app/brand/design-system/notifications/mockups.tsx`](../../apps/web/app/brand/design-system/notifications/mockups.tsx),
on a design-only preview page at `/brand/design-system/notifications` (not linked from the
brand tabs). The screenshots were rendered from those components with react-dom/server and
the app's Tailwind CSS, then shot with headless Edge at a real 390px and 1280px viewport. The
scripts are in [`mockups/notifications/render`](mockups/notifications/render). Names are made
up.

### The bell

A ghost icon button (`Notification03Icon`) in the top bar, after Search and before the
account menu, in every area, whenever you're signed in. A small primary-colored count sits on
its corner; over 9 it says "9+". The button's label says the count ("Notifications, 3
unread"), so it isn't color alone.

**The count is everything unread, from every area.** A post failure on a server you manage
shows even while you're in Member mode or on another server. People have few notifications,
and a bell that changes with the page you're on hides things.

### The popover

Opens under the bell (a `Popover`, `w-96`, full width less a margin on phones).

- "Notifications" and, while anything is unread, a ghost **Mark all read**.
- The newest 6. Each row is the source's picture (the server's icon, or the feature's icon
  for things about you or Otto), a title that wraps (titles are sentences, not names, so
  they don't truncate), one or two lines of detail, then where it's from: the server's name,
  or "Otto staff". Repeats show "(3 times)". A problem that fixed itself shows a **Fixed**
  badge (success).
- The time and an unread dot at the end of the first line. Unread rows have a medium-weight
  title; read rows are muted.
- **The whole row is a link** to where you fix or see it (Live alerts, the tracker's page,
  Staff usage), and opening it marks it read.
- A footer with **See all** (the list page) and a settings icon (the DM settings card).
- Empty: "You're all caught up", with a line on what shows here.

### The list page

`/account/notifications`, in PR #48's Account area, with "Notifications" in its sidebar
beside "Account settings". Notifications aren't about one server or one mode, which is what
that area is for. (If #48 doesn't go in first, `/me/notifications` works the same.)

- The intro says what it is and that problems stay until they're fixed and the rest for 30 days, then one muted line
  linking to the DM settings ("Some also come by DM. Choose which in Account settings."),
  following **Link related pages both ways**.
- Beside it: a `SegmentedControl` (All, Unread (3)) and an outline **Mark all read**.
- Rows grouped by day (Today, Yesterday, Earlier) in `ItemGroup`s of outline `Item`s. Same
  content as the popover plus an area badge (You, Admin, Otto staff), since this page mixes
  them. Unread rows get a `bg-muted/40` fill as well as the dot.
- At the end of the first line: the time, the dot, and an icon button with a tooltip,
  **Mark as read** or **Mark as unread**. It's one action, so it's a button, not a ⋯ menu
  (this fits PR #62's pattern A too, which leaves single toggles out of the menu).
- A feed, so it ends with **Show more** (PATTERNS: Paging).

### DM settings

A **Notifications** card on Account settings (`/account#notifications`), with a section nav
entry. Everything shows under the bell either way; the card picks what Otto also DMs you.

- Groups only show to people they apply to: **For you** to everyone, **Servers you manage**
  to anyone with a server they can manage, **Otto staff** to staff.
- Each notification kind is a horizontal `Field` with a `Switch`, saving the moment it
  changes. Each description says how often it can come ("Once per channel until it's
  fixed", "Once a month at most", "One DM a day at most").
- Reminders aren't here: they already go where you set them, and the group links to the
  Reminders card.
- When a DM to you failed (Otto has `closedDms` for you), a warning `Alert` at the top says
  so and how to open your DMs. That's the only place you'd ever learn it today.

## Data model

### Fan-out on write: one row per person

Each notification is a row for the person it's for. A server event goes to that server's
managers who use the dashboard (`permissionCache` rows with `canManage`, by the
`by_guild_user` index's guild prefix), so the fan-out is small: one to a handful of people
per server. Staff events go to the `staff` table's rows (a few people). Member events go to
one person.

The other way, one row per event and a per-person "read up to" mark, saves writes on busy
servers, but the bell's query would have to join every server you manage and every area, and
"mark this one as read" needs its own table anyway. With few recipients per event, per-person
rows are simpler and cheaper to read, which is what runs most.

### Schema sketch

Not code yet. Validators and names would follow `schema.ts`.

```ts
/** Who it's for and what it's about. Kinds are listed in lib/notifications.ts with their area and default DM choice. */
export const vNotificationKind = v.union(
  v.literal("postFailure"),   // Admin: Otto can't post somewhere (from postFailures, PR #52)
  v.literal("listAlmostFull"),// Admin: one spot left on trackers, live alerts, summaries or saved replies
  v.literal("reminder"),      // Member: a reminder went off
  v.literal("aiBudget"),      // Staff: AI spend passed 70% of the monthly budget
  v.literal("feedback"),      // Staff: new feedback today (one row a day, counted up)
  v.literal("serverJoined"),  // Staff: a server added Otto
  v.literal("serverLeft"),    // Staff: a server removed Otto
);

notifications: defineTable({
  /** The person's Discord id, like everything else keyed to people. */
  userId: v.string(),
  kind: vNotificationKind,
  area: v.union(v.literal("member"), v.literal("manage"), v.literal("staff")),
  guildId: v.optional(v.string()),
  /**
   * One row per thing, so repeats add to it instead of piling up.
   * Like "postFailure:<guild>:liveAlerts:<channel>" or "feedback:2026-12-18".
   */
  key: v.string(),
  /** What the row says, written when it's made (the app may change the words later, old rows keep theirs). */
  title: v.string(),
  body: v.optional(v.string()),
  /** Where opening it goes, a dashboard path. */
  href: v.optional(v.string()),
  count: v.number(),
  firstAt: v.number(),
  lastAt: v.number(),
  /** Missing = unread. */
  readAt: v.optional(v.number()),
  /** The problem went away on its own (a post worked again). */
  fixedAt: v.optional(v.number()),
  /** True while a high-severity problem is outstanding. */
  holds: v.optional(v.boolean()),
})
  .index("by_user_last", ["userId", "lastAt"])        // the popover and the list, newest first
  .index("by_user_key", ["userId", "key"])            // find the row to add to
  .index("by_holds_last", ["holds", "lastAt"]),       // the daily prune, skipping outstanding high-severity ones

/** The bell's number: one small row per person, kept in step by the same mutations. */
notificationCounts: defineTable({
  userId: v.string(),
  unread: v.number(),
}).index("by_user", ["userId"]),

/** Which kinds also come by DM. Missing kinds use their default. */
notificationPrefs: defineTable({
  userId: v.string(),
  dm: v.array(v.object({ kind: vNotificationKind, on: v.boolean() })),
}).index("by_user", ["userId"]),
```

One internal function, `notify(ctx, { recipients, kind, guildId, key, title, body, href })`,
is the only way in. Per recipient it upserts by `by_user_key`, adjusts their
`notificationCounts` row when a row turns unread, and, if they want this kind by DM and it
hasn't been DMed within its limit, schedules one `sendDm`.

### Cost

The user cares about Convex cost, and the bell is on every page.

- **The bell's count reads one document.** `notifications.unreadCount` reads the person's
  `notificationCounts` row by index. Convex re-runs a query when what it read changes, so
  it only re-runs when that one number changes, not when any notification is written,
  edited or pruned. Counting unread rows instead would read up to every unread row on every
  run, and re-run on every write to them.
- **The popover's list only runs while it's open.** `notifications.recent` takes 6 by
  `by_user_last`, and the component only subscribes when the popover opens. The list page
  pages with `usePaginatedQuery` (20 at a time).
- **Writes are bounded by dedupe.** `key` keeps one row per thing. A channel that fails 500
  times is one row. For post failures, the notification is written when the `postFailures`
  row is created, and its count is bumped at most hourly, on the same `RECHECK_MS` tick
  PR #52 already uses, not on every failure.
- **Repeats don't re-alert.** Adding to a row that was already read only marks it unread
  again if its last alert was more than a day ago. Otherwise a broken channel would keep
  lighting the bell.
- **DMs are capped per kind** (see the settings card's descriptions) and only go to people
  who turned them on. Feedback is one row a day, counted up, so it's one DM a day at most.
- **Retention.** Rows are deleted 30 days after `lastAt` by a daily cron, 500 at a time,
  adjusting counts for any unread ones, except an outstanding high-severity problem
  (`holds`), which stays until it's fixed and then follows the same 30 days. Also a cap of
  200 rows per person, oldest first (an outstanding high-severity one goes last), so nobody's
  list grows without end.
- **Rough size.** A busy server with 3 dashboard managers and a broken channel: 3 rows, 3
  count updates, and at most 3 hourly bumps a day each. Staff events are a few a day. The
  biggest writer would be reminders (one row per reminder that goes off), which already do
  a write and a Discord call each.

### Absorbing PR #52

`postFailures` stays the record of what's broken, and the page alerts stay. The bell is
how people hear about it:

- `postFailures.record`, when it inserts a new row, calls `notify` for the server's
  managers: "Otto can't post live alerts in #live", "It needs Send Messages and Embed Links
  there." (the same words as `PostProblems`), linking to the page that fixes it. When
  `setMissing` learns the missing permissions, it updates the row's body.
- `postFailures.clear` (a post worked) sets `fixedAt` on the matching rows and marks them
  read, so a fixed problem drops out of the count but stays in the list with **Fixed**.
- The prune keeps its own 7 days; the notification keeps its 30.
- "Otto lost a permission in a channel" from the issue is this same event. Otto only finds
  out when a post fails, and watching every channel's permission changes would cost far more.

If #52 merges first, this is a small change to its three functions. If this goes first,
#52's recording becomes the first event.

## Which events ship first

| Event | Area | How it's found | Cost | DM default | Phase |
| --- | --- | --- | --- | --- | --- |
| Otto can't post somewhere (and Fixed) | Admin | PR #52's `postFailures` | One row per problem per manager | Off | 1 |
| AI spend passed 70% of the budget | Staff | `aiUsage.ts` already notices it | Once a month | On (it's a DM today) | 1 |
| A server added or removed Otto | Staff | `guilds.ts` join and leave | Rare | Off | 1 |
| A reminder went off | Member | `reminders.ts`, when it sends | One row per reminder | (Reminders' own setting) | 1 |
| One spot left on a list | Admin | The create mutations, when count reaches limit minus 1 | Rare | Off | 2 |
| New feedback | Staff | `feedback.ts`, when filed | One row a day, counted up | Off | 2 |
| You moved up a leaderboard | Member | A Monday cron comparing last week's top 10 | One pass per tracker a week | Off | 3 |
| Someone replied to a message you saved | Member | The bot, on each reply, looking up the replied-to message among saves | An index lookup for every reply in every server | Off | 3 |

Phase 3 is the expensive part. A leaderboard pass reads each tracker's totals once a week.
Reply detection needs a new `by_message` index on `savedMessages` and a lookup on every reply
Otto sees, so it should be behind a server switch that's off by default, or dropped.
Reactions to saved messages are left out: Otto would have to check every reaction in every
server.

## Phased plan

1. **The center and the first events.** The tables, `notify`, the bell and popover in
   `AppShell`, the list page, mark read and mark all read, the prune cron. Events: post
   failures (from #52), AI budget, servers added or removed, reminders. The AI budget DM
   moves onto `notify` (still a DM by default). No DM settings yet beyond that.
2. **DM settings and phase 2 events.** The Notifications card on Account settings, the
   closed-DMs warning, list almost full, new feedback.
3. **Member social events**, if still wanted after seeing phase 1 cost: moved up a
   leaderboard, replies to saved messages.

PATTERNS.md would get a **Notifications** entry with phase 1: when something should notify
(something a person would want to know and act on, that didn't happen while they were
looking), the `notify` call, and the title and body wording (a sentence saying what
happened, then what to do).

## Questions for you

1. **Per-person rows (fan-out on write)?** Recommended. The other way saves writes on servers
   with many managers but makes the bell's query read every server you manage.
2. **Only dashboard managers get Admin notifications.** Managers who've never signed in to
   the dashboard aren't in `permissionCache`, so they get nothing (they'd never see the bell
   anyway). Should they get a DM, or is that too much for people who haven't asked?
3. **One count across every area**, as proposed, or only the area you're in?
4. **Where the list lives:** `/account/notifications` (needs #48) or `/me/notifications`?
5. **DM defaults:** everything off except the AI budget (which DMs today). Right? Should post
   failures DM managers by default, since that's what #52 left as a follow-up?
6. **30 days and 200 rows** per person. OK?
7. **#52 first, then this?** Recommended: merge #52 as is, then phase 1 builds on it.
8. **Phase 3:** worth it, or drop replies to saved messages because of the per-reply lookup?
9. **The preview page** at `/brand/design-system/notifications`: delete it once phase 1
   ships, or keep it as a design-system page?
