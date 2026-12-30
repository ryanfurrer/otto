# Fewer slash commands

A proposal. No command has changed yet.

## The problem

Someone who uses Otto said the command list feels out of hand. Discord lists every subcommand
as its own entry, so this is what people scroll past (each server's own leaderboard commands,
like `/kudos`, come on top):

| | Entries today |
| --- | --- |
| Everyone | 10 |
| Bot managers only | 29 |
| **What a bot manager sees** | **39** |

## The rule

A command earns its place when Discord is the best place to do the thing: it's quick, it
happens in the moment, or it's about the conversation you're in. Setting things up belongs on
the dashboard, or in a chat with Otto (`/setup`, `@Otto set up …`).

## Everyone: 10 to 7

| Command | Proposal | Why |
| --- | --- | --- |
| `/help`, `/stats`, `/summarize`, `/feedback` | Keep | Used in the moment |
| `/remind me`, `/remind list`, `/remind cancel` | Keep | The dashboard can't list or cancel reminders |
| `/remind settings` | Remove | Same settings in Account settings |
| `/dashboard` | Remove | `/help` links to the Server Hub, and to the dashboard for bot managers |
| `/ping` | Remove | Any other reply shows Otto is online |

## Bot managers: three sizes

| | A. Setup leaves Discord | B. Keep the basics | C. Leave them |
| --- | --- | --- | --- |
| `/setup` | Keep | Keep | Keep |
| `/streams` | `add`, `remove`, `list` | `add`, `remove`, `list` | All 3 |
| `/auto-summary` | `run` | `add`, `list`, `run` | All 6 |
| `/tracker` | None | `list`, `create`, `backfill`, `delete` | All 12 |
| `/settings` | None | `view` | All 7 |
| Manager entries | **5** | **12** | **29** |
| What a bot manager sees | **12** | **19** | **36** |

**Recommended: A.** Trackers and server settings have the most options, and a form with
previews suits them better than a row of command options. `/streams` stays because pasting a
link is quicker than opening a page. `/auto-summary run` stays because you want it while a
conversation is happening.

What A costs: a manager who sets up trackers by command has to learn a new way. `/setup`
can create trackers, live alerts and scheduled summaries from Discord, but it can't edit them.

## Before removing anything

1. Check the staff Usage page for how often each command runs. `/tracker` or `/settings`
   being used a lot is a reason to pick B.
2. Announce it before it happens, with where each thing moved.

## What the change touches

- The commands themselves: `apps/bot/src/features/`.
- Messages that tell people to run a removed command: `/help`, tracker and summary replies,
  "AI summaries are off", and what Otto's AI answers say.
- The website: the landing page's command lists, the Access page's note about hidden commands,
  and the matching tip when a manager role is added.
- `README.md`, and [`opposing-trackers.md`](opposing-trackers.md), which plans `/tracker balance`.
  With A, balances would be set up on the dashboard only.
