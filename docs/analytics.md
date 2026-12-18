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

**Events.**

| Event | When | Properties |
| --- | --- | --- |
| `add_otto_clicked` | The Add Otto button sends someone to Discord | `for_server`: a server was picked first |
| `tracker_created` | A manager creates a tracker | `kind`: `reaction` or `phrase` |
| `live_alert_added` | A manager adds a live alert (not an edit) | `platform`: `twitch` or `youtube`; `ping_roles`: how many roles it pings |
| `summary_scheduled` | A manager adds a scheduled summary (not an edit) | `frequency`: `daily` or `weekly`; `post_channels`: how many channels it posts to |
| `feedback_sent` | Someone sends feedback from the account menu | `kind`: `idea`, `bug` or `other` |
| `ask_otto_started` | (Not sent yet) An Ask Otto conversation starts | none |
| `ask_otto_saved` | (Not sent yet) A draft from Ask Otto is saved | `result`: what it made |

Never in properties: server names or ids, channel or role names, message text,
tracker names or phrases, Discord usernames. PostHog also adds the browser,
OS, screen size and (unless IP data is discarded) a rough location.

The home page footer says analytics is on, only when it is.

## Not done yet: the bot

The bot sends nothing. A later step could use `posthog-node` from `apps/bot`,
one shared client for the process, `shutdown()` on exit:

- `command_used`, with `command` (`/tracker`, `/summary`...) and `subcommand`.
- `distinctId`: a hash of the server id, so usage can be counted per server
  without the id itself, and no person profiles (`$process_person_profile: false`).
- Nothing about who ran it, which channel, or any text they typed.

It would need `POSTHOG_PROJECT_TOKEN` and `POSTHOG_HOST` on the bot's host and its own
switch, off by default.
