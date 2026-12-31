# List rows (FB-85)

One row pattern for every list in the dashboard. **Decided: B, refined** (see Decision
below). The pattern is written up under List rows in [PATTERNS.md](PATTERNS.md), and
`/brand/design-system/list-rows` shows it live. The lists switch over in a follow-up PR.
The rest of this page is the proposal as it was, kept for the reasons.

## The problem

Rows show their actions as separate icon buttons on wider screens. On phones those fold
into a ⋯ menu that drops to its own line under the text, so the row gets taller and the
menu sits in a different place from every other screen size. Trackers do their own thing
(a copy button, the switch and a Manage button), which on phones also drop under the text.

Rendering today's rows at 390px turned up a second problem: a live alert with three badges
squeezes the streamer's name down to one letter ("p" for pixelfox), because the badges
can't wrap.

## Every list today

| List | Where | Built with | Actions | Badges and controls | At 390px |
| --- | --- | --- | --- | --- | --- |
| Staff | Staff area, People (`app/staff/people/page.tsx`) | `Item` + `RowActions` | New setup code (until they've set up), Remove (owner only, not on the owner's row) | Owner, Invited, Code expired, Not set up yet | ⋯ on its own line under the text |
| Trackers | Manage, Trackers (`app/g/[guildId]/trackers/page.tsx`) | `Item` + its own `ItemActions` with `ROW_ACTIONS_BELOW_ON_PHONES` | Copy leaderboard link (icon), Manage (labelled, goes to the tracker's page); the name also links there | `/key`, Off, on/off switch, a warning line and backfill progress | Copy, switch and Manage on their own line |
| Saved replies | Manage, Saved replies (`replies/page.tsx`) | `Item` + `RowActions` | Edit, Delete | Off, trigger badges, on/off switch | ⋯ and switch on their own line |
| Live alerts | Manage, Live alerts (`streams/page.tsx`) | `Item` + `RowActions` | Edit, Remove; the name links to the channel | Twitch or YouTube, Live (a link), Pings, Custom message | ⋯ on its own line; the name gets squeezed by the badges |
| Scheduled summaries | Manage, Summaries (`summaries/page.tsx`) | `Item` + `RowActions` | Post one now, Edit, Remove | Weekly or Daily, Off, Summarizing, on/off switch, last run line | ⋯ and switch on their own line |
| Saved messages | Member area, Saved (`app/me/saved/page.tsx`) | `Item` (top-aligned) + `RowActions` | Open in Discord, Remove | Time; the message, files and embeds | ⋯ on its own line at the bottom; the avatar moves into the name's line |
| Design system specimen | Brand, Design system (`app/brand/design-system/page.tsx`) | `Item` + `RowActions` | Edit, Delete | Off, switch | Same as saved replies |
| Live now | Server home (`app/g/[guildId]/page.tsx`) | `Item size="sm"`, the whole row is a link | None | Live | Fits |
| Try next | Server home | `Item`, the whole row is a link, chevron | None | None | Fits |

Not rows, so not part of this: the tables (audit logs, staff Ratings, which has one Open in
Discord icon button per row, staff Usage, the Server Hub table, leaderboards, the landing
page) and the server picker's tiles, which already open a menu on click.

## Three patterns

All three were real components, built from the same parts as today (`Item`,
`DropdownMenu`, `Button`, `Switch`), on a preview page that drew every list with each
pattern. Only the chosen one is left, in
[`list-row.tsx`](../../apps/web/components/app/list-row.tsx).

All three share two fixes:
- **The row's end never wraps.** Actions sit at the end of the first line on every screen,
  top-aligned so they're in the same corner however tall the row gets (`ROW`:
  `flex-nowrap` on the `Item`).
- **Badges wrap under a long name** instead of squeezing it (`TITLE`: `flex-wrap
  gap-y-1.5` on the `ItemTitle`). This fixes the live alert bug above.

### A: one ⋯ menu at the end (`RowMenu`)

Every action goes in one ⋯ menu at the row's end, on every screen size. A control that
shows a state (the on/off switch, and the role picker coming in #51) stays out of the
menu, just before the ⋯, so it can be read and flipped in one tap. The menu lists the main
action first (Edit, Manage, Open in Discord), then the others, then a line and the
destructive one. A row with nothing to do (the owner on staff People) has no ⋯. A tracker's
name still links to its page.

- Good: one place for actions, the same on every list and every screen. The most room for
  the text on phones (a switch and a ⋯ at most). Works for every list, with no exceptions.
  A drop-in for `RowActions` (same `RowAction` type).
- Costs: Edit takes two clicks instead of one, and the actions aren't visible until the
  menu opens.

### B: the main button, then ⋯ (`RowButtonAndMenu`)

The main action is a labelled button (Edit, Manage, Open in Discord) and the rest go in ⋯.
On phones the button shrinks to its icon so the text keeps some width. The name opens the
same thing as the button.

- Good: the most common action is visible and labelled on wider screens.
- Costs: three controls at the end on phones (switch, icon button, ⋯), so text gets about
  40px less than A, and summaries and replies wrap onto more lines. Phones get an unlabelled
  icon button again, which is part of what this issue is about. Staff has no main action,
  so it's just ⋯ there, and the lists don't match.

### C: the whole row opens it (`CLICKABLE_ROW`, `RowOpen`, `RowOpenEnd`)

Click anywhere on the row to edit it, or to open a tracker's page (shown with a chevron).
The name's button stretches over the row, so the row lights up on hover and shows a focus
ring, and the switch and ⋯ sit above it and take their own clicks. ⋯ holds the rest (Post
one now, Remove). Rows with nothing to open (staff) or that hold their own links and
pictures (a saved message, a live alert's Live badge) can't be clicked through, so they
fall back to A.

- Good: the biggest target for the most common action, and the fewest controls on the row.
- Costs: two kinds of row (clickable and not) that look the same until hovered, and on a
  phone there's no hover to tell them apart. Links inside a row (a live alert's name and
  Live badge) need lifting above the stretched button one by one.

## Comparison

| | A | B | C |
| --- | --- | --- | --- |
| Same on every screen | Yes | No (button shrinks to an icon) | Yes |
| Same on every list | Yes | No (staff has no main button) | No (staff and saved fall back to A) |
| Controls at the row's end on a phone | 1 or 2 | 2 or 3 | 1 to 3 |
| Clicks to edit | 2 | 1 | 1 |
| Room for text on a phone | Most | Least | Most |
| Change from today | `RowActions` to `RowMenu` | New button per list | New row behavior per list |

## Decision: B, refined

The proposal recommended A. The pick was B, changed:

- **Main actions stay one click away, as icon buttons** with a tooltip and an
  `aria-label`, on every screen. The rest go in ⋯. Trackers' Manage becomes an icon Edit.
- **Switches and pickers stay in the row**, before the buttons.
- **Saved messages keep Open in Discord visible.**
- **Every row puts the end in the top corner**, on its first line. At first only tall rows
  did and short rows centered it, but on phones short rows grow tall too, so the buttons
  moved around from row to row.
- **No line before destructive items** in ⋯. They stay last, in red.
- **Tables are left out.** Staff Ratings keeps its own button.
- **The preview page stays** as the design-system page for list rows.

Which actions are on the row, list by list, is in PATTERNS.md.

## Staff People

The issue suggested converting staff People as a proof. Open PR #51 (staff roles)
rewrites that same row (a role picker at the end, one badge per row, a new details line),
so converting it here would conflict with nearly every line #51 changes. It's left as is.
#51's role picker stays in the row, before the ⋯, like a switch.

## Building it

In a follow-up PR, after the open PRs that touch these lists merge (#40, #59, #57, #43 and
#46, #51):

1. Done: `ListRowActions`, `ROW` and `TITLE` are in `components/app/list-row.tsx`, and saved replies and matchups use them.
2. Switch each list from `RowActions` to `ListRowActions`, with the actions in
   PATTERNS.md's table: trackers, summaries, live alerts, saved replies, saved messages,
   staff People and the design system's Lists specimen.
3. Remove `RowActions` and `ROW_ACTIONS_BELOW_ON_PHONES` once nothing uses them, and
   fold PATTERNS.md's List rows into Lists.

## Mockups

Of the proposal, before the decision. Rendered from the preview page's components to
static HTML (react-dom/server and the app's Tailwind CSS) and shot with headless Edge, so no dev server ran. In
[mockups/list-rows/screenshots/](mockups/list-rows/screenshots/): `today`, `pattern-a`,
`pattern-b` and `pattern-c`, each in dark and light at 1280 and 390. Each one shows every
list, plus a row with its menu drawn open.
