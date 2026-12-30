# Slash commands

Discord lists every subcommand as its own entry, so each one is something people scroll past.
On 2026-12-30 the owner cut the list a bot manager sees from 39 entries to 14.

## The rule

A command earns its place when Discord is the best place to do the thing: it's quick, it
happens in the moment, or it's about the conversation you're in. Setting things up belongs on
the dashboard, or in a chat with Otto (`/setup`, `@Otto set up …`).

Before adding a command, check that rule. Before removing one, fix every message that mentions
it, and announce where the thing moved.

## Everyone: 9

| Command | Why it's here |
| --- | --- |
| `/help`, `/stats`, `/summarize`, `/feedback` | Used in the moment |
| `/remind me`, `/remind list`, `/remind cancel` | The dashboard can't list or cancel reminders |
| `/ping` | A quick way to check that Otto is connected |
| `/dashboard` | A quick link for people who don't know where to go |

Each server's own leaderboard commands, like `/kudos`, come on top.

## Bot managers: 5 more

| Command | Why it's here |
| --- | --- |
| `/setup` | Sets up a tracker, live alert or scheduled summary in a chat |
| `/streams add`, `/streams remove`, `/streams list` | Pasting a link is quicker than opening a page |
| `/auto-summary run` | You want it while a conversation is happening |

## Removed

| Command | Where it went |
| --- | --- |
| `/tracker …` | The dashboard's Trackers page. `/setup` creates them too |
| `/settings …` | The dashboard's Settings page. Manager roles are on Access |
| `/auto-summary add`, `list`, `pause`, `resume`, `remove` | The dashboard's Summaries page. `/setup` creates them too |
| `/remind settings` | Account settings |
