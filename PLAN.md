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

## Build order (agreed 2026-12-15)

Each step lists the questions to settle before building it. The ideas below have the
details. Every feature works from Discord and the dashboard.

0. **Start of next session: prod checks** (about 15 minutes, no code).
   - How the scheduled summary job went.
   - Try multi-role live-alert pings, a YouTube live alert, multi-emoji trackers.
   - Test "Remove Otto" on Otto Test Bot in Furrer Dev.
   - Confirm the prod Discord app has the dashboard's OAuth redirect.
1. **Quick wins** (small, standalone, one session).
   - **`/help`** and `@Otto help`. Adds one place that handles `@Otto` mentions, which
     reminders and Talk to Otto then plug into. Decide: reply only to the asker, or in
     the channel?
   - **Reminders.** Decide: DM or channel by default, the furthest ahead a reminder can
     be, and whether repeating reminders are in scope.
   - **Suggestions to Linear.** Collects feedback early, while the rest gets built.
     Decide: which Linear team or project, and whether anyone in any server can send one.
2. **UI and design pass.** Show design options before building.
   - One way to move between servers (today: the dashboard switcher, the leaderboard
     switcher and /servers). Plan room for the member area in step 5.
   - Light mode colors, the unused badge variants, the rough edges the user noted.
3. **Talk to Otto and the shared AI pieces.**
   - Replies a server sets up itself (a trigger and a reply), with a dashboard page.
   - AI replies, opt-in per server, with per-server and per-person limits.
   - AI buttons on the dashboard, starting with tracker descriptions.
   Decide: how much channel history AI replies see, and the daily limits.
4. **The Otto agent.** Builds a tracker from a request on the dashboard or in Discord,
   asks follow-up questions, and the manager confirms the result. The user wants to
   flesh this out more before building. Decide how to host the agent when we get here.
   Questions (drafted 2026-12-16, for the user to answer):
   - What can it build at first: only trackers, or also live alerts and scheduled
     summaries? Can it edit or delete existing ones, or only create?
   - Where does it start: a box on the Trackers page, its own "Ask Otto" page, `@Otto`
     in Discord, or all three? In Discord, does the conversation happen in a thread?
   - How does it ask follow-ups: clickable choices only, or free typing too? How many
     questions at most before it shows the draft?
   - The draft at the end: shown as the normal tracker form, filled in and ready to
     save, or as a summary card with Confirm and Edit?
   - Which settings should it always ask about rather than guess (channels, pings,
     self-reactions, who can react, announcements)?
   - Who can use it: only bot managers, like every other setting?
   - Limits: how many agent conversations per server per day, and per person? Does it
     share the same daily pool as the quick AI buttons?
   - Does it remember past conversations, or does each request start fresh?
   - Which model: the cheap one summaries use, or a stronger one because it reasons
     about settings? (Stronger costs more per conversation.)
   - Hosting: run the loop in Convex actions with our own tools (simplest, fits the
     codebase), or use a hosted agent service? Default: our own loop in Convex.
   - What if someone asks for something Otto can't do yet? Say so and suggest
     `/feedback`?
5. **Member area and personal reaction actions.** Biggest step; can be split.
   - A dashboard for every member: their servers, stats and settings.
   - Two modes, so people only see what they care about. One login button opens a menu:
     "For server admins" goes to the manage dashboard, "For members" goes to their
     profile. It's the same Discord sign-in either way; the choice sets where they land
     and can be switched later (someone can be both). Members change settings for all
     servers at once or per server. Fits with the step 2 navigation work.
   - Each mode looks a little different so it's obvious which one you're in, especially
     for managers switching between them. Color first (for example a different accent
     per mode); other differences like corner radius maybe later. Set this up as a
     theme per mode, so step 6's per-server page styling can build on the same theming.
   - Personal reaction actions, starting with 🔖 saving links to a list on their dashboard.
   - Connected accounts, then 🔖 on YouTube links adding to a playlist. Google's review
     of the YouTube permission takes a while, so apply early.
   - Otto's own emojis, if standard ones aren't enough by then.
   Questions (drafted 2026-12-16, for the user to answer):
   - Member area:
     - What's on a member's home page first: their servers, their stats across servers,
       saved links, reminders?
     - Can members see their rank on every leaderboard in one place?
     - Do members get any settings at first (timezone for reminders, DM preferences,
       hiding themselves from leaderboards)?
     - "All servers or per server" settings: which settings are per server? Default:
       everything is global, with per-server overrides added only when asked for.
     - Is the member area private to the member, or is there a public profile too?
   - Two modes:
     - Should the mode be remembered per browser or on the account?
     - Where does a manager land after signing in: their last mode, or always admin?
   - Personal reaction actions:
     - Which emoji is the first action (🔖 to save)? Fixed by Otto, or picked by each
       member?
     - Can a server turn personal actions off, or limit them to some channels?
     - What if a server has a tracker on the same emoji: both happen, or the tracker
       wins?
     - Does Otto confirm a save (a DM, an ephemeral message, a reaction on the
       message), or stay silent?
     - What gets saved: the link only, or also the message text and who posted it?
       (Saving message text copies it out of the server; members should know.)
     - Members who never signed in to the dashboard: does 🔖 still save for them, waiting
       for when they sign in, or does it do nothing?
   - Connected accounts:
     - Google/YouTube first, or wait until saved links on the dashboard are used?
       Google's review of the YouTube permission takes weeks, so apply early if yes.
     - Which playlist: one the member picks once, or one Otto creates ("Saved from
       Discord")?
     - Any other apps worth connecting (Spotify, Raindrop, Notion, Pocket alternatives)?
   - Otto's own emojis: application emojis (no server slots) or uploaded per server?
     Default: try application emojis first.

6. **Server page styling** (future). Server admins style their public server page (today
   the leaderboard page; it may hold more later). Only that page: the manage dashboard
   keeps Otto's look. Likely colors, a banner and the server's icon; how far it goes
   (fonts, layouts, custom CSS) is still open. Name the page first, ideally in the
   step 2 design pass.

**Backlog** (when there's a reason): manual count corrections, limits on config commands
before Otto goes public, Kick alerts, a per-tracker "points can't be taken back" setting.

## Ideas to flesh out later (noted 2026-12-15)

Not planned yet; details still to decide.

- **Suggestions to Linear.** Members send a message to Otto's Linear board as a feature
  suggestion, most likely with a message menu command (Apps → Suggest to Otto) that opens a
  short notes form and replies only to them. Otto saves it in Convex, then creates the Linear
  issue with an API key kept in Convex. Needs a per-person limit, no duplicates per message,
  and a clear note that the message is copied out of the server.
- **Talk to Otto (`@Otto …`).** Mentioning Otto gets a reply. Two layers:
  - Deterministic replies that always work: built-in ones (help, a member's stats, a
    leaderboard, a reminder) plus replies a server sets up itself (a trigger phrase and a
    reply).
  - AI replies, opt-in per server like summaries, answered by Claude with Otto's API key.
    Needs per-server and per-person limits (it's paid for by Otto), a notice that messages
    go to the AI provider, and a decision on how much channel history it sees.
  `@Otto summarize` already works, so this extends the existing mention handling.
- **`/help`.** Lists what Otto does in this server: only features that are on, the server's
  trackers (emoji first), live alerts, summaries, with the matching commands. Also answers
  `@Otto help`. Deterministic, no AI.
- **Reminders.** `/remind` or `@Otto remind me …`: Otto pings the person at that time, in the
  channel or by DM (their pick). Convex's scheduler runs each one at its time. Times like
  "in 2 hours" or "tomorrow 9am" parse without AI, in the person's timezone (falls back to
  the server's). Members can list and cancel their own reminders.
- **Personal reaction actions (bookmarks and more).** A member reacts with a chosen emoji and
  Otto does something for *that member*. Discord tells Otto who reacted, so different
  people can get different results. Example: a 🔖 on a YouTube link adds it to the member's
  chosen YouTube playlist; on any other link, it saves it somewhere else (a list on their
  dashboard, or another connected app). Needs:
  - A personal dashboard for every member, not just managers: their actions, their
    connected accounts and what each emoji does.
  - Connected accounts (for example Google, to add to YouTube playlists). Google's YouTube
    permission needs app verification before the public can use it, and each playlist
    add costs 50 of the 10,000 daily API units.
  - Rules for which emojis Otto listens to, so personal actions don't clash with a
    server's trackers.
- **Otto's own emojis.** Ship a few emojis with Otto to use for reaction actions. Two ways
  to get them in front of members:
  - Upload them to each server. Needs the Create Expressions permission in the invite (not
    in today's `permissions=216064`), uses the server's emoji slots, and Otto must track
    each server's emoji ids in case they're renamed or deleted. Probably a dashboard
    button rather than automatic on join.
  - Application emojis (up to 2,000, owned by Otto, no server slots). Only Otto can use
    them; test whether members can click a reaction Otto added with one.
- **Claude on the dashboard.** Opt-in AI for managers, in two sizes. Both share the per-server
  AI limits.
  - Quick helpers: an AI button next to a field (for example a tracker's description) that
    fills it in. The manager edits it if needed and saves as usual.
  - An Otto agent that builds things from a request, on the dashboard or with `@Otto`
    in Discord: "build a tracker that counts 🍪 reactions in #art and announces each one".
    It asks follow-up questions for the settings it can't guess (who it pings, whether
    self-reactions count, channels, announcements and so on), offering choices to click
    rather than typing where it can. It ends with a summary of the finished tracker for the
    manager to confirm. It only drafts; saving goes through the same checks as the tracker
    form, and only someone who can manage the server can confirm. Could grow to other
    features later (live alerts, scheduled summaries).
