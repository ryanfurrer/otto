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
- [ ] Another stream platform via the same source → subscription fan-out (e.g. Kick)
