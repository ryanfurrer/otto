# Plan

## Architecture

```
┌──────────────┐   ┌──────────────────┐   ┌─────────────────────────────────┐
│  Bot (Node)  │   │  Dashboard (web) │   │            Convex               │
│  discord.js  │──►│  Next.js         │──►│  data, logic, auth, crons       │
│  reactions,  │   │  Discord login   │   │  HTTP action ◄── Twitch EventSub│
│  commands    │   │                  │   │  actions ──► Discord REST       │
└──────────────┘   └──────────────────┘   └─────────────────────────────────┘
```

- **Bot:** only things that need the gateway: reaction events and slash commands. It
  holds no logic of its own and authenticates to Convex with `BOT_SECRET`.
- **Dashboard:** Convex Auth (Discord OAuth). Permissions are checked against Discord
  with the bot token and cached for 12h in `permissionCache`. They are re-checked when
  a server page opens and then hourly.
- **Twitch alerts:** run entirely in Convex. Twitch webhooks go to Convex, and Convex
  posts through the Discord REST API.

## Who can manage the bot

The server owner, anyone with Administrator or Manage Server, and any role in the
server's **manager roles**. Only owners/admins can edit the manager role list.
Every config change, from Discord or the dashboard, goes through the same
`manager*` Convex function and is written to the audit log.

## Trackers (kudos, bans, …)

- A tracker is an emoji plus access rules. Access is either everyone, or bot managers
  plus chosen roles. New servers get **Kudos 🙌** (everyone) and **Bans 🔨** (managers only).
- Each reaction is one `trackerEvents` row and increments 5 `trackerTotals` buckets:
  day, week (calendar week, Monday or Sunday start), month, year (YTD for the current
  year), and all-time. Buckets use the server's timezone (default America/Chicago).
- Removing a reaction undoes exactly the buckets it counted.
- Changing the timezone or week start rebuilds the totals from the events.

## Roadmap

- [x] Phase 0: workspace, Convex, bot feature registry, guild sync, `/ping`
- [x] Phase 1: trackers, period leaderboards, a `/<tracker>` command per tracker, `/stats`, `/tracker`, `/settings`
- [x] Phase 2: dashboard (login, permissions, settings, trackers, leaderboards, access, audit log), public leaderboard, landing page
- [x] Phase 3: Twitch alerts (`/streams`, dashboard page, EventSub, daily reconcile)
- [ ] Verify end to end with real Discord + Twitch credentials on a cloud Convex deployment
- [ ] Manual count corrections for managers
- [ ] Rate limits on config commands if the bot goes public (convex rate-limiter component)
- [x] YouTube live alerts, alongside Twitch in `/streams` and the Streams page (built 2026-12-15).
  WebSub pushes on each channel's uploads, plus the free uploads feed every 5 minutes as a
  backup, then the Data API (1 unit per 50 videos) to see what's live. Upcoming streams
  are re-checked around their start time and live ones until they end. Streams already
  running when a channel is added, or found more than 3 hours in, aren't announced.
- [ ] Another stream platform via the same source → subscription fan-out (e.g. Kick)

## Next features (planned 2026-12-15)

Build order, with each available from slash commands and the dashboard:

1. ✅ **Backfill alerts.** When counting past messages finishes or fails, DM whoever
   started it (default) or post in a chosen channel. Can be turned off per job.
2. ✅ **Channel filters.** Trackers (phrase and emoji) count in all channels (default),
   only chosen channels, or all except chosen ones, picked in a combo box. A category
   covers its channels, including later ones; threads follow their parent channel.
   Counting past messages respects the filter and also reads threads, forum posts and
   voice chats. Existing counts are kept when the filter changes. The Trackers page
   warns about channels Otto can't read.
3. ✅ **Member access.** Leaderboard visibility becomes a per-server setting: Public,
   Members only (signed in, membership checked) or Managers only. Members get a page
   per server with every leaderboard and their own stats. The server list uses the
   member's own Discord server list from sign-in rather than one Discord call per
   server Otto is in.
   Built: `leaderboardVisibility` replaces `publicLeaderboard` (old rows read as
   public/managers until next saved). `/settings leaderboard visibility:`, a radio
   group in Settings. `/leaderboard/[id]` signs people in, checks membership once
   (cached 12h, "Check again" after joining) and shows "Your stats". Managers-only
   boards don't reveal the server name to outsiders.
4. ✅ **Link previews.** Each server's leaderboard link gets its own preview image
   (server name, icon, top 3), refreshed every few minutes. Only Public leaderboards
   show data; others get the generic Otto image. Only Otto's own links: Discord takes
   a link's preview from the linked site, so other sites' previews can't change.
   Built: `leaderboards.preview` (no sign-in; data only for Public boards), page
   metadata in `app/leaderboard/[guildId]/page.tsx`, image at `…/og` (5-minute CDN
   cache, `v=` in the URL changes every 5 minutes). Follows `?tracker=&period=`.
5. ✅ **Penalty announcements.** Opt-in per emoji tracker: a channel and a message
   template. Every counted reaction posts its own announcement. Mentions show the
   name without pinging by default.
   Built: `announce` {channelId, template, ping} on trackers, `/tracker announce`, an
   "Announce each one" section in the tracker dialog (placeholder buttons, live
   preview). `recordReaction` schedules `announcements.send`, which checks the channel
   is in the same server and records `announceError` (shown on the Trackers page).
   Counting past messages never announces; removing a reaction doesn't delete the post.
   Public leaderboard reads now return a slim tracker (no roles, channels or
   announcement settings).
6. ✅ **AI summaries** (phase 1 built 2026-12-15; automatic summaries still to do). `/summarize`, `@Otto summarize` and **Apps → Summarize from
   here**, plus automatic summaries per channel (every N messages or on a schedule).
   Model: Claude Haiku 5.5 (one setting, easy to change). Discord's Integrations
   settings control who can run the command; Otto adds cooldowns, a message cap per
   summary and a daily limit per server. Replies are visible only to the person who
   asked, with a Share button, and link each topic to its messages. Message text is
   sent to the AI provider but never stored, so servers opt in and see a notice.
   Target: under 30 seconds per summary.
   Built: `/summarize since:` (required, 30 minutes to 7 days; no message-count option, the
   user's call), Apps → Summarize from here, `@Otto summarize` (latest 100 messages, a
   span like 2h, or as a reply to start from that message). Summaries post in the channel by default (the user's call:
   no Share step), with a Go to the first message button; `/summarize private:True` keeps
   one to yourself. Errors only show to whoever asked. Opt-in per server (Settings card and
   `/settings summaries`), 500 messages per summary, 30 s per person, 50 per server per
   24 h. Only usage rows (who, when) are stored. About 5 s for 60 messages on dev.
   Built (phase 2): scheduled summaries, set up on the dashboard's Summaries page or with
   `/auto-summary`. Daily or weekly at an hour in the server's timezone (the user's call: a
   schedule, not every N messages), covering everything since the last one; quiet stretches
   (fewer than N messages, default 10) roll into the next. Each posts in one or more channels
   (default: the summarized one). Up to 10 per server, separate from the 50 a day.
