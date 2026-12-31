# Opposing trackers (FB-64)

The proposal below was built as **matchups**, with these changes:

- It's called a matchup, not a balance. Sides go by their trackers' names, because a matchup can
  be a rivalry (Dogs vs Cats) and not only good against bad.
- Admins choose what one of the second tracker is worth, starting at 1.
- Everyone sees both sides. There's no switch to hide one.
- Boards show how far ahead someone is and for which side, never a signed number, plus each
  side's total.
- A matchup is hidden while either tracker is off, because one side would stop counting.
- Wide screens show two lists. Phones show the same two mirrored, and very large text on a small
  phone stacks them (`components/app/matchup-board.tsx`).
- It's in Beta. Matchups load apart from trackers, and answers that include both leave matchups
  out when they can't be read, so a problem with them can't stop tracker commands, counting or
  leaderboards (`matchupsBroken.test.ts`, `commandsWithMatchups.test.ts`).
- Not built: `{balance}` in announcements, and an Overview card.

The original proposal follows, with its old name.

## The problem

A member asked:

> I feel like Kudos should take away penalties and vice versa. You're either on the kudos
> end of the spectrum, or the penalties.

Today every tracker is its own counter with its own leaderboard. New servers get
🙌 Kudos (anyone can react) and 🔨 Bans (managers only). Someone with 14 kudos and 3 bans
sits near the top of both boards, and nothing says which side they're on overall.

What the member wants:

1. One number per person: kudos minus penalties.
2. A board that reads like a spectrum, with the kudos end at one side and the
   penalties end at the other.
3. It works for every period (day, week, month, year, all time), like other boards.

What has to stay true:

- 🙌 Kudos and 🔨 Bans keep working exactly as now: their own `/kudos` and `/bans`,
  their own access rules, announcements, channel filters and "count past messages".
- Managers can set it up and take it down without losing counts.
- Members can tell what the number means without reading docs.

## How trackers work today (the parts this touches)

- `trackers`: one row per tracker. Access (`everyone` or `roles`), `allowSelf`, channel
  filter, emoji (several allowed), optional `announce`.
- `trackerEvents`: one row per counted reaction (or phrase message). Unique per
  tracker, message and reactor. It stores the five buckets it was counted into, so
  removing a reaction undoes exactly that.
- `trackerTotals`: one row per tracker, period, bucket and person, with `count` and a
  per-emoji breakdown. `adjustTotals` deletes a row when its count reaches 0, so a count
  is never negative. Boards read the `by_board` index (`count` descending) and skip
  people who hide themselves (`lib/boards.ts`).
- Periods: every event lands in day, week, month, year and all-time buckets, in the
  server's timezone and week start. Changing either rebuilds totals from events.
- Announcements: `recordReaction` schedules `announcements.send` per tracker, with
  `{emoji} {name} {target} {reactor} {count} {link}`. Removing a reaction posts the
  rescind template.
- Backfill: a job per tracker reads channel history and records events with the same
  rules. It never announces.
- Discord: one `/<key>` command per enabled tracker (`leaderboards.ts` in the bot),
  and `/stats`. Managers set trackers up on the dashboard or with `/setup`.

## Options

### A. A balance: link two trackers, work out the net when reading (recommended)

A new small thing, a **balance**, names two existing trackers: one that adds and one
that takes away. "⚖️ Karma: 🙌 Kudos minus 🔨 Bans." Nothing about counting changes.
The balance's board reads both trackers' totals for the same bucket and subtracts.

- **Schema.** One new table:

  ```ts
  balances: defineTable({
    guildId: v.string(),
    key: v.string(),            // its slash command: /karma
    name: v.string(),           // "Karma"
    emoji: v.string(),          // match key, like trackers
    emojiDisplay: v.string(),   // "⚖️"
    emojiImageUrl: v.optional(v.string()),
    description: v.optional(v.string()),
    plusTrackerId: v.id("trackers"),
    minusTrackerId: v.id("trackers"),
    /** Show the penalties end on boards. Default true. */
    showMinusEnd: v.optional(v.boolean()),
    enabled: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_guild", ["guildId"])
    .index("by_guild_key", ["guildId", "key"])
    .index("by_plus", ["plusTrackerId"])
    .index("by_minus", ["minusTrackerId"]),
  ```

  `key` shares a namespace with tracker keys, since both become slash commands.
  `trackers`, `trackerEvents` and `trackerTotals` don't change.
- **Reading a board.** `leaderboards.balance({ guildId, balance, period, date, limit })`
  reads every `trackerTotals` row of both boards for that bucket (`by_board` with
  `trackerId`, `period`, `bucket`), merges them by person into `{ plus, minus, net }`,
  sorts by net, skips hidden people, and returns the top of the kudos end and the
  bottom of the penalties end. A tracker's per-emoji breakdown comes along for free.
- **Cost.** One read per person who got either kind of point in that bucket. A week
  board is small. An all-time board for a busy server could be a few thousand rows,
  which a Convex query handles. If a server ever outgrows that, add a
  `balanceTotals` table kept up to date in `adjustTotals` (option A2 below). Nothing
  else would change.
- **Can it go negative?** Yes. That's the point: a net below zero puts you on the
  penalties end. People at exactly 0 who got points sit in the middle.
- **Ties.** People with the same net share a rank, like trackers today. Within a tie,
  list whoever has more of the plus tracker first, then by name. Ranks on the
  penalties end count from the bottom (1 is the most negative).
- **Announcements.** Each tracker keeps its own. Add one placeholder, `{balance}`,
  that renders the target's all-time net, after this one, for every balance the
  tracker is in: "⚖️ Karma: −4". It's empty for trackers in no balance. No new messages get posted.
- **Discord.**
  - `/karma period:` shows the balance's board: the kudos end and the penalties end.
  - `/stats` adds a field per balance, before the trackers, with signed numbers:
    "⚖️ Karma: **0** today, **−2** this week, …".
  - Managers set balances up on the dashboard only, like trackers
    ([slash-commands.md](slash-commands.md)).
- **Dashboard.** Balances live on the Trackers page, under the trackers, with a
  "New balance" button. A balance is small, so New and Edit are a Dialog (like live
  alerts). The dialog shows a live preview of the board from current counts, so a
  manager sees who ends up where before saving. Each linked tracker's page shows one
  muted line ("Part of ⚖️ Karma, which takes 🔨 Bans away from 🙌 Kudos. Edit the
  balance.") and the balance links back to both, following "Link related pages both
  ways".
- **Server Hub and Overview.** A balance appears as one more tab beside the trackers,
  and as one more card on Overview, showing the spectrum.
- **Backfill.** Nothing new. Counting past messages for either tracker updates the
  balance on the next read.
- **Turning things off.** A balance whose tracker is off keeps showing what that tracker
  already counted. Deleting a tracker that's in a balance deletes the balance too, and
  the delete dialog says so ("⚖️ Karma uses it and will be deleted too.").
- **Privacy.** A balance shows only totals per side, never who gave what. Who reacted
  is as visible as it is now (announcements and the message itself). The server's
  leaderboard visibility applies as is, and people hidden from leaderboards stay
  hidden. Because a balance puts people on a public "penalties end", managers can
  hide that end (`showMinusEnd: false`): the board then lists only the kudos end, and
  everyone still sees their own spot in their stats.
- **Migration.** None. It's a new table, and servers opt in by making a balance.

**Good:** small, additive, reversible. Kudos and Bans keep their own boards, so "who
has the most kudos" still exists. Works with phrase trackers too.
**Not so good:** a new concept to learn (a balance next to trackers). Reads cost more
than a plain board. Sorting happens in memory, so the full ranking isn't one index read.

#### A2. Same, with precomputed totals

Same as A, plus a `balanceTotals` table (`balanceId`, `period`, `bucket`, `userId`, `net`,
`plus`, `minus`) with a `by_board` index on `net`. `adjustTotals` would look up the
balances using the tracker it just changed and update their rows. Creating a balance or
changing its trackers rebuilds its rows from the two trackers' totals (not from events).
Faster boards, at the cost of extra writes on every counted reaction. Worth it only once
a real server is too big for A.

### B. One tracker with plus and minus emoji

A tracker's emoji each get a sign: 🙌 counts +1, 🔨 counts −1. One tracker, one board,
one `/karma` command.

- **Schema.** `extraEmojis[].sign` (and a sign for the first emoji). `trackerTotals` gets
  `plus` and `minus` alongside `count`, since a row can't be deleted just because the
  net reaches 0. `adjustTotals` changes to delete only when both are 0.
- **Access.** Today access is per tracker. Kudos is everyone and Bans is managers only,
  so access would move to each emoji. That touches `recordReaction`, backfill's access
  check and the "Who can react" card.
- **Events.** One event per tracker, message and reactor. Reacting 🙌 and 🔨 on the same
  message would have to be either one event with a mixed sign or a new unique key.
- **Announcements** would need a template per sign ("got kudos" vs "got banned").
- **Migration.** To join an existing Kudos and Bans, move Bans' events into Kudos with a
  sign, rebuild totals, and delete Bans. `/bans` disappears, and so does the plain
  "most kudos" board.

**Good:** one concept, one board. **Not so good:** touches nearly every part of trackers,
breaks the "count never negative" rule in the hot path, and merging is one-way.

### C. One tracker offsets another

Mark 🔨 Bans as "takes away from 🙌 Kudos". Every counted ban also subtracts one from
the person's Kudos totals.

- **Schema.** `trackers.offsets: v.optional(v.id("trackers"))`.
- **Counting.** `recordReaction` for Bans also adjusts Kudos totals. The Kudos board then
  needs a floor (0) or negative counts. With a floor, removing a ban later can't be
  undone exactly without replaying events.
- **"And vice versa"** means Kudos also offsets Bans, so both boards show the same net
  twice, with different names.
- **Backfill and rebuilds** for one tracker would change the other's totals.

**Good:** no new screen; it's a setting on a tracker. **Not so good:** the Kudos board
stops meaning "kudos received", it's one-directional, and writes get coupled.

## Comparison

| | A. Balance | B. Signed tracker | C. Offset |
| --- | --- | --- | --- |
| Changes to counting | None | Large | Medium |
| Kudos and Bans keep their boards | Yes | No (merged) | Changed (net) |
| Different access per side | Yes, as now | Needs per-emoji access | Yes |
| Undo | Delete the balance | Hard (merged events) | Turn off, rebuild |
| Goes negative | Yes | Yes | Floor or negative |
| Extra cost | Reads (A2: writes) | Writes | Writes |
| New concept for managers | A balance | Signs on emoji | One setting |

## Recommendation

**A, a balance computed when read.** It answers the member's request (one number, a
kudos end and a penalties end) without touching how anything is counted, and it can be
deleted without losing anything. Start with read-time sums and move to A2 only if a
real server's all-time board gets slow.

## What the mockups show

In [`mockups/opposing-trackers/`](mockups/opposing-trackers/), each at 1280px and 390px,
in dark and light:

- [`setup.html`](mockups/opposing-trackers/setup.html): the Trackers page with a
  Balances section, the New balance dialog with a live preview, and the muted line on
  🔨 Bans' page.
- [`leaderboard.html`](mockups/opposing-trackers/leaderboard.html): the Server Hub board
  for ⚖️ Karma: a spectrum strip with "You" on it, the kudos end and the penalties end,
  each row with its net and its 🙌 and 🔨 counts.
- [`discord.html`](mockups/opposing-trackers/discord.html): `/karma`, `/stats` and an
  announcement using `{balance}`, each with the exact text Otto would send.

Open a file to see every screen. `?frame=dialog-dark-390` (screen, theme, width) draws one
frame on its own; that's how the PNGs in [`screenshots/`](mockups/opposing-trackers/screenshots/)
were made, with headless Edge and no dev server.

## Build plan (if A is picked)

1. Backend: `balances` table, `balances.create/update/remove` (manager), the
   `leaderboards.balance` read, `{balance}` in `lib/announce.ts`, `userStats` lines,
   cascade on tracker delete, audit log entries. convex-test tests for net, ties,
   negatives, hidden people, the penalties end switch and the cascade.
2. Bot: `/<balance key>` commands (from the same watcher as tracker commands),
   `/stats` lines.
3. Web: Balances section and dialog on Trackers, the muted line on tracker pages, a tab
   on the Hub and Leaderboards pages, an Overview card.
4. Limits: a few balances per server (say 5), through `api.guilds.listLimits`.

## Questions for you

1. **What do we call it?** "Balance" in this proposal. Other options: "Scale",
   "Spectrum", "Rivalry". And should new servers get ⚖️ Karma (Kudos minus Bans) made
   for them, or only when a manager asks?
2. **One for one?** Is one ban worth one kudos, or should a balance have a weight
   ("each 🔨 takes away 3 🙌")? This proposal says one for one, with room to add a weight.
3. **The penalties end in public.** Show it by default, or hide it by default and let
   managers turn it on? Members can already see who has the most bans, but "penalties
   end" is a stronger label.
4. **People at 0.** Leave out of the Discord board, and show them on the web as a single
   "6 members at 0" row? (The mockups do this.)
5. **Announcements.** Is `{balance}` in the existing templates enough, or do you want
   new posts when someone crosses from one end to the other ("@Jo is back on the kudos
   end")? That would cost extra Discord messages, so it would sit behind a switch.
6. **More than two trackers?** For example ⚖️ Karma = 🙌 Kudos + 🎉 Wins − 🔨 Bans. The
   table could hold lists instead of two ids. Worth it now, or keep it to two?
7. **Its own slash command?** `/karma` like a tracker, or only an option on the plus
   tracker's command (`/kudos view:balance`)? Its own command is clearer but uses one of
   the server's commands.
8. **Should the balance board replace the two boards on the Hub**, or sit beside them as
   a third tab? The mockups put it beside them, first.
