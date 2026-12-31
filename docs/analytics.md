# Analytics (PostHog)

The dashboard and the public site can send product analytics to
[PostHog](https://posthog.com). It's off unless the key env var is set.
Without it, no PostHog code loads and nothing is sent.

## Turning it on

1. Create a PostHog project on the US cloud. In its settings:
   - **Enable cookieless tracking** (Settings, then Project, then Web analytics): on.
     Required. The dashboard runs PostHog in cookieless mode, and PostHog drops
     cookieless events while this is off.
   - **Discard client IP data**: on. Otto doesn't need locations.
   - **Session replay**, **Heatmaps** and **Surveys**: leave off. The dashboard turns
     them off in code too, and a test (`options.test.ts`) keeps replay off.
2. On Vercel (the `apps/web` project), add for Production and Preview:

   | Variable | Value |
   | --- | --- |
   | `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` | The project token (starts with `phc_`), named as in PostHog's Next.js docs |
   | `NEXT_PUBLIC_POSTHOG_HOST` | Optional. Defaults to `https://us.i.posthog.com` (US cloud). Set `https://eu.i.posthog.com` or a self-hosted address to use another host. |

3. Redeploy. `NEXT_PUBLIC_` values are built into the page, so a new deploy is
   needed after any change.

To try it locally, put the same lines in `apps/web/.env.local`. To turn it
off, remove the key and redeploy.

## How it works

- `apps/web/instrumentation-client.ts` starts loading PostHog when the page
  opens. `posthog-js` is only fetched when analytics is on, and not at all for
  browsers that send Do Not Track or Global Privacy Control.
- Requests go to `/otto-relay` on the dashboard's own domain, and
  `next.config.ts` forwards them to PostHog, so ad blockers don't drop them.
- `lib/analytics/options.ts` has the PostHog settings: cookieless mode
  (`cookieless_mode: "always"`), no person profiles, no autocapture, no session
  replay, no heatmaps, no surveys, no feature flag calls, no extra scripts.
- `components/analytics.tsx` sends a pageview on each route change.
- Custom events are typed in `lib/analytics/events.ts`. Send them with
  `track("tracker_created", { kind })` from `@/lib/analytics`.

## What's collected

**Pageviews.** Each page is sent as its route, not its real address:
`/g/[guildId]/trackers`, `/hub/[guildId]`, `/g/[guildId]/trackers/[trackerKey]`.
Query strings, hashes and page titles (which hold server names) are dropped.
Referrers from other sites keep only their domain. This is done in
`lib/analytics/sanitize.ts`, on every event, before it leaves the browser.

**People.** Nobody is identified, signed in or not. PostHog runs in cookieless
mode: nothing is stored in cookies, `localStorage` or `sessionStorage`, and
PostHog's servers count unique visitors with a hash that changes daily. There
are no person profiles, so no consent banner is needed. Browsers that send Do
Not Track or Global Privacy Control don't load PostHog at all.

**Events.** Every feature use on the dashboard sends one event. They're typed
in `apps/web/lib/analytics/events.ts`, named snake_case `noun_verb`. A test
checks that this table lists every one.

| Event | When | Properties |
| --- | --- | --- |
| `add_otto_clicked` | The Add Otto button sends someone to Discord | `for_server`: a server was picked first |
| `otto_added` | Otto finishes joining a server it was just added to | none |
| `server_list_shared` | Someone shares their server list from Discord | none |
| `sign_in_started` | Someone starts Discord sign-in | `from`: `card`, `menu` or `hub` |
| `sign_in_completed` | Someone signs in with email and password (staff) | `method`: `password` |
| `sign_out_completed` | Someone signs out | `from`: `menu` or `palette` |
| `command_palette_used` | Something is picked in the command palette | `group`: its heading, like `Pages` |
| `theme_changed` | A signed-in person changes the theme | `theme`: `system`, `light` or `dark` |
| `feedback_sent` | Someone sends feedback from the account menu | `kind`: `idea`, `improvement`, `bug` or `other` |
| `setting_changed` | A switch or choice on Settings, Access or account settings is saved | `area`: `server` or `account`; `setting`: its key; `on` for switches; `choice` for fixed choices |
| `server_hub_link_copied` | A Server Hub link is copied | `with_tracker`: it opens on one tracker |
| `server_hub_access_checked` | Someone asks the Server Hub to check their membership again | none |
| `server_favorite_toggled` | A server is starred or unstarred | `on` |
| `tracker_created` | A manager creates a tracker | `kind`: the tracker's kind, like `reaction` or `phrase` |
| `tracker_edited` | A manager saves a tracker's settings | `fields`: the changed setting keys |
| `tracker_toggled` | A manager turns a tracker on or off | `on` |
| `tracker_deleted` | A manager deletes a tracker | none |
| `matchup_created` | A manager creates a matchup | `weighted`: one side counts for more |
| `matchup_edited` | A manager saves changes to a matchup | `weighted` |
| `matchup_toggled` | A manager turns a matchup on or off | `on` |
| `matchup_deleted` | A manager deletes a matchup | none |
| `tracker_description_generated` | Claude writes a tracker's description | none |
| `backfill_started` | A manager counts a tracker's past messages | `range`: `30d`, `90d`, `1y` or `all` |
| `backfill_cancelled` | A manager stops a backfill | none |
| `saved_reply_created` | A manager adds a saved reply | `triggers`: how many trigger phrases; `any_message`: whether it listens to every message |
| `saved_reply_edited` | A manager saves a saved reply | `triggers`: how many trigger phrases; `any_message`: whether it listens to every message |
| `saved_reply_toggled` | A manager turns a saved reply on or off | `on` |
| `saved_reply_deleted` | A manager deletes a saved reply | none |
| `saved_reply_triggers_suggested` | Claude suggests trigger phrases | `suggested`: how many |
| `live_alert_added` | A manager adds a live alert | `platform`: `twitch` or `youtube`; `ping_roles`: how many roles it pings |
| `live_alert_edited` | A manager saves a live alert | `ping_roles`: how many roles it pings |
| `live_alert_deleted` | A manager deletes a live alert | none |
| `summary_created` | A manager adds a scheduled summary | `frequency`: `daily` or `weekly`; `post_channels`: how many channels it posts to |
| `summary_edited` | A manager saves a scheduled summary | as above |
| `summary_toggled` | A manager turns a scheduled summary on or off | `on` |
| `summary_run_started` | A manager runs a summary now | none |
| `summary_deleted` | A manager deletes a scheduled summary | none |
| `server_data_deleted` | A manager deletes a server's data | none |
| `server_data_restored` | A manager restores a server's data | none |
| `otto_removed` | A manager removes Otto from a server | `data_deleted`: its data was deleted too |
| `saved_message_removed` | Someone takes a message off their saved board | none |
| `staff_limit_changed` | Staff change a limit | `limit`: its key; `scope`: `all` or `server`; `reset`: back to the default |
| `staff_ai_model_changed` | Staff change an AI feature's model or effort | `feature`, `model`, `effort` |
| `staff_ai_budget_changed` | Staff set or remove the monthly AI budget | `removed` |
| `staff_member_added` | Staff add a person | none |
| `staff_member_removed` | Staff remove a person | none |
| `staff_setup_code_created` | Staff make a new setup code | none |
| `staff_setup_code_copied` | Staff copy a setup code | none |
| `staff_feedback_retried` | Staff send a feedback note to Linear again | none |
| `staff_sign_in_saved` | A staff member saves their email and password | `change`: they already had one |
| `ask_otto_started` | (Not sent yet) An Ask Otto conversation starts | none |
| `ask_otto_saved` | (Not sent yet) A draft from Ask Otto is saved | `result`: what it made |

`setting_changed` sends `on` for switches and `choice` only for fixed,
lowercase choices like `monday`. Timezones, role lists and text send only the
setting's key (`lib/analytics/settings.ts`).

Never in properties: server, channel, role, user or tracker ids or names,
message or reply text, phrases, Discord usernames, emails. PostHog also adds
the browser, OS, screen size and (unless IP data is discarded) a rough
location.

The home page footer says analytics is on, only when it is, and links to the
Analytics section of `/privacy`. That section and the PostHog entry under
Services (both in `app/privacy/page.tsx`) show only while analytics is on, and
say what's counted and what isn't, in plain words. Keep them in step with this
file, and update the page's date when they change.

Demo mode (`NEXT_PUBLIC_DEMO_MODE=1`) turns analytics off even with a key set,
so screenshots on fixture data never reach PostHog.

## The bot

The bot sends one event, `command_used`, each time a slash command, mention
command or context menu command runs. It's off unless `POSTHOG_PROJECT_TOKEN`
is set on the bot's host.

| Variable | Value |
| --- | --- |
| `POSTHOG_PROJECT_TOKEN` | The same project token as the dashboard |
| `POSTHOG_HOST` | Optional. Defaults to `https://us.i.posthog.com` (US cloud). |

| Property | Value |
| --- | --- |
| `command` | The command, like `/remind set`, `tracker` (every server's tracker commands together), a mention command's name, or a context menu command's name |
| `kind` | `slash`, `mention` or `context_menu` |

Totals only. There's no server, channel or user id, no distinct id of our own
(PostHog makes a random one for each event), no person profile, no location,
and nothing anyone typed.

It's sent from `recordUse` in `apps/bot/src/core/convex.ts`, the same place the
staff Usage page counts come from. `apps/bot/src/core/analytics.ts` holds one
shared `posthog-node` client. `capture()` only queues the event, so it never
slows or breaks a command; batches go out every 20 events or 10 seconds, and
the bot flushes the queue on SIGINT and SIGTERM.

## Errors

The backend, the bot and the website send their errors to PostHog's error
tracking, in the same project. Each sends only while its token is set:

| Where | Variable |
| --- | --- |
| Backend (Convex) | `POSTHOG_PROJECT_TOKEN`, and optionally `POSTHOG_HOST` |
| Bot (Railway) | `POSTHOG_PROJECT_TOKEN`, and optionally `POSTHOG_HOST` |
| Website (Vercel) | `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`, and optionally `NEXT_PUBLIC_POSTHOG_HOST` |

Convex can report errors itself, but only on its Pro plan.

**Using it.** Call `reportError("What failed", error)` where you'd call
`console.error`. It logs too. The first argument is sent as written, so it's
always fixed text; ids and names go in `details` (backend and bot), which is only
logged.

| Code | Import from |
| --- | --- |
| Backend actions | `convex/lib/reportError.ts` |
| Bot | `apps/bot/src/core/report.ts` |
| Website, in the browser | `@/lib/analytics` |
| Website, on the server | `reportServerError` in `@/lib/report-server-error` |

**What's reported without calling anything**

- Backend actions and webhooks that throw. Import `action`, `internalAction` and
  `httpAction` from `convex/lib/reportError.ts`, not `_generated/server` (a test
  checks).
- Crons that run a mutation: wrap it in `job()` in `crons.ts`.
- Scheduled functions that fail: `errorReports.ts` looks for them every hour.
- Queries and mutations that throw for the bot or the website. They arrive from
  there, named in the message, like `[CONVEX M(reminders:create)]`.
- Anything uncaught in the bot, in the browser, or while Next renders a page.

**What isn't.** Messages written for people (`fail`, `UserError`), Discord saying
Otto can't post somewhere, browser extensions' errors, browsers that send Do Not
Track or Global Privacy Control, and demo mode. The bot and each browser tab send
the same failure once a minute at most.

**What's in a report.** The app, what failed, the error's type and message, and
the code locations. `convex/lib/errorReport.ts` cleans every report before it's
sent: Discord and Convex ids, emails, keys, quoted text, `{data}`, link paths and
page addresses come out. It can't recognize a name in the middle of plain text, so
don't write error messages that hold one.

To find the full error, look in the app's own logs at the report's time. Reports of
Convex errors include the request id that the Convex dashboard's logs show.

**Alerts.** In PostHog: Error tracking, then its settings, then Alerting, then New
notification. Pick Discord and paste a channel's webhook URL.
