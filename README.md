# Otto: Discord bot + dashboard

Kudos leaderboards, joke ban counts, and Twitch and YouTube live alerts for any number of
Discord servers, with a web dashboard for bot managers and a public leaderboard page.

```
apps/bot           discord.js gateway process: reactions + slash commands
apps/web           Next.js landing page, dashboard and public leaderboard (shadcn/ui)
packages/backend   Convex: database, all logic, Discord login, Twitch and YouTube webhooks, crons
```

See [PLAN.md](./PLAN.md) for the design and roadmap.

## Demo mode and screenshots

`pnpm demo` runs the dashboard on made-up data with no sign-in or Convex, and `pnpm shots` takes
and publishes dark and light screenshots of it. See [docs/demo-mode.md](./docs/demo-mode.md).

## One-time setup

### 1. Discord application

In the [Discord Developer Portal](https://discord.com/developers/applications), create an application. Then:

- **Bot** tab: reset and copy the **token**. Under **Privileged Gateway Intents**, turn on
  **Server Members Intent** and **Message Content Intent**. Without them the bot can't log in.
- **OAuth2** tab: copy the **Client ID** and **Client Secret**. Add the redirect
  `<CONVEX_SITE_URL>/oauth/discord/callback`. Step 2 prints `CONVEX_SITE_URL`.

### 2. Convex backend

```sh
pnpm install
cd packages/backend
npx convex dev            # first run: log in / create a project (keep it running)
```

In another terminal, from the repo root (`pnpm convex ...` runs the Convex CLI in
`packages/backend` for you, which is where it has to run):

```sh
pnpm convex env set AUTH_DISCORD_CLIENT_ID <client id>
pnpm convex env set AUTH_DISCORD_CLIENT_SECRET <client secret>
pnpm convex env set DISCORD_BOT_TOKEN <bot token>
pnpm convex env set BOT_SECRET <any long random string>
pnpm convex env set SITE_URL http://localhost:3000
pnpm convex env get CONVEX_SITE_URL   # use this for the OAuth redirect above
```

### 3. Bot

```sh
cp apps/bot/.env.example apps/bot/.env     # fill it in (CONVEX_URL is in packages/backend/.env.local)
pnpm dev:bot
```

The bot registers its slash commands every time it starts, so there's no deploy step.
Shared commands (`/ping`, `/stats`, ...) register globally, so every server gets them.
Each tracker also gets its own leaderboard command per server (`/kudos`, `/bans`), which
updates as soon as a tracker is created, renamed or deleted, from Discord or the dashboard.
If a command doesn't show up, press Ctrl+R in Discord to refresh its command list.

To try a new command in your test server before every server gets it, set `DEV_GUILD_ID`
in `apps/bot/.env` and add `devOnly: true` to the command. Remove the flag to release it.

Invite it with the landing page's **Add to Discord** button, or with
`https://discord.com/oauth2/authorize?client_id=<id>&scope=bot+applications.commands&permissions=309238909952`.

The permissions it asks for are listed in one place,
`packages/backend/convex/lib/permissions.ts`; the number above is their sum, and the
landing page and the bot's own links build from the list. When a feature needs a new
permission, add it there (with the feature it's for and when a server needs it) and
update the number in this link. Discord only gives a new permission to servers that
authorize Otto again, so managers see an "Otto needs more permissions" banner on the
dashboard with an **Update permissions** button, and Otto's "can't do that here" replies
carry the same button. Someone with Manage Server has to approve it.

### 4. Dashboard

```sh
cp apps/web/.env.example apps/web/.env.local   # NEXT_PUBLIC_CONVEX_URL + NEXT_PUBLIC_DISCORD_CLIENT_ID
pnpm dev:web
```

### 5. Twitch alerts (optional)

1. Register an app at [dev.twitch.tv/console](https://dev.twitch.tv/console). Any OAuth
   redirect works; it isn't used.
2. Set the credentials:

   ```sh
   pnpm convex env set TWITCH_CLIENT_ID <id>
   pnpm convex env set TWITCH_CLIENT_SECRET <secret>
   pnpm convex env set TWITCH_EVENTSUB_SECRET <random 10-100 char string>
   ```

Twitch must reach `<CONVEX_SITE_URL>/twitch/eventsub` over HTTPS. That works on a Convex
cloud deployment, but not on a local one.

### 6. YouTube alerts (optional)

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project,
   enable **YouTube Data API v3**, and create an API key (restrict it to that API).
2. Set the key and a random secret that signs YouTube's push notifications:

   ```sh
   pnpm convex env set YOUTUBE_API_KEY <key>
   pnpm convex env set YOUTUBE_WEBSUB_SECRET <random string under 200 characters>
   ```

YouTube has no "went live" webhook. Otto subscribes to each channel's uploads through
YouTube's WebSub hub (which calls `<CONVEX_SITE_URL>/youtube/websub`), checks the free
uploads feed every 5 minutes as a backup, and asks the Data API whether new videos are
live. That costs about 1 quota unit per check of up to 50 videos, well inside the default
10,000 units a day. When the feed fails, the Data API lists the uploads instead, for up to
20 channels per check (at most 5,760 units a day). With more channels, they take turns.

### 7. AI summaries (optional)

1. Create an API key in the [Claude Console](https://platform.claude.com/settings/keys).
2. Set it:

   ```sh
   pnpm convex env set ANTHROPIC_API_KEY <key>
   ```

Each server still has to turn summaries on (Settings, or `/settings summaries`), since
message text is sent to Anthropic to write them. Scheduled summaries (the Summaries page,
or `/auto-summary`) are started by a Convex cron every 5 minutes and posted by Convex. The model is set in
`packages/backend/convex/lib/claude.ts` (`SUMMARY_MODEL`).

### 8. Analytics (optional)

The dashboard can send product analytics to PostHog. It's off unless
`NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` is set on the dashboard (Vercel). It uses
PostHog's US cloud unless `NEXT_PUBLIC_POSTHOG_HOST` says otherwise. See
[docs/analytics.md](docs/analytics.md) for how to turn it on and what's collected.

The bot can send command totals (`command_used`) to the same project. It's off
unless `POSTHOG_PROJECT_TOKEN` is set on the bot's host. `POSTHOG_HOST` is
optional and defaults to the US cloud.

With the same token set, the website and the bot also send error reports. For the
backend's, set it on the Convex deployment too:

```sh
pnpm convex env set POSTHOG_PROJECT_TOKEN <token>
```

## Adding a feature

1. **Backend:** add `packages/backend/convex/<feature>.ts`. Use `managerQuery` /
   `managerMutation` / `managerAction` from `convex/lib/functions.ts` for anything
   configurable. The same function then works from slash commands and the dashboard,
   with permission checks and `ctx.guild` / `ctx.actor` provided.
2. **Bot:** add `apps/bot/src/features/<feature>/index.ts` exporting a `Feature`
   (commands, per-server `guildCommands`, and/or events). List it in
   `apps/bot/src/features/index.ts` and restart the bot.
3. **Dashboard:** add `apps/web/app/g/[guildId]/<feature>/page.tsx` and a `NAV` entry in
   `apps/web/app/g/[guildId]/layout.tsx`.
4. **Tests:** add `<feature>.test.ts` next to the backend file. See Testing below.

## Testing

`pnpm test` runs the backend tests. `pnpm --filter @repo/backend test:watch` re-runs
them as you save. They use [convex-test](https://docs.convex.dev/testing/convex-test), an
in-memory copy of Convex: no deployment, no Discord, nothing to sign in to, and each test
starts from an empty database.

- Tests live next to the code they test, as `<name>.test.ts` in `packages/backend/convex/`.
  Convex skips any file with more than one dot in its name, so they're never deployed.
- `convex/test.setup.ts` has helpers: `newBackend()`, `signIn(t)` (a dashboard user with a
  real Convex Auth session) and `addGuild(t)`.
- Bot calls pass `bot: { secret, userId, isAdmin, roleIds }`. Stub `BOT_SECRET` with
  `vi.stubEnv` (see `guilds.test.ts`).
- What it can't check: Discord, Twitch, YouTube, Linear and Anthropic calls, and the
  dashboard and bot themselves. Those still need a try on dev.

GitHub runs the type check and tests on every pull request.

## Deploying

Merging to `main` deploys everything, backend first. The Tests workflow
(`.github/workflows/test.yml`) runs these in order, and stops if one fails:

1. The tests.
2. **Deploy backend** runs `convex deploy` on production.
3. **Deploy bot** sends the same commit to Railway and waits for it to start. Railway skips it when nothing in
   `apps/bot` or `packages/backend` changed.

Vercel builds the website itself and releases it once **Deploy backend** passes.

This depends on two settings outside this repo:

- **Railway:** auto deploys are off in the `otto` service's settings. The repo stays connected.
- **Vercel:** Deployment Checks, in the project's settings, has the GitHub check `Deploy backend`.

Each deploy key is a secret on its own GitHub environment, which only `main` can use:

| Secret | Environment | Where to make a new one |
| --- | --- | --- |
| `CONVEX_DEPLOY_KEY` | `convex-production` | Convex, the production deployment's settings. Allow only `deployment:deploy`. |
| `RAILWAY_TOKEN` | `railway-production` | Railway, the project's settings, under Tokens. Choose production. |

Environment variables for the backend are set on the production deployment itself, with `SITE_URL` set to
the real dashboard URL. The bot's are set in Railway.

### Changes that need care

- **Changing or removing something the website or bot uses:** the old website and bot keep running for a
  few minutes against the new backend. Add the new version in one pull request, then remove the old one
  in a later one.
- **Backfills and other one-off commands:** these stay manual. Put the exact command under "Deploy notes"
  in the pull request, and run it once Deploy backend has passed. Code that reads the new data has to
  work before the backfill has run.
- **An index on a large table:** the deploy stops and asks for confirmation, which it can't get on GitHub.
  Run `cd packages/backend && npx convex deploy` yourself, then re-run the failed job.

For a preview of a pull request, add the `preview` label (see
[docs/demo-mode.md](docs/demo-mode.md#preview-a-pull-request)).
