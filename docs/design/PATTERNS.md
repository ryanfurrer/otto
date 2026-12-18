# Otto UI patterns

How Otto's pages are built, so a new feature looks and behaves like the rest. Before you
design a feature, check here. If a feature needs something this doesn't cover, decide it
once, add it here, and use it everywhere.

Each pattern names the code that implements it. Use that code rather than copying its
classes.

## Pages

**Widths.** Pages are left-aligned in the admin area and centered in the member and
staff areas. Ask Otto is the one admin page that's centered: it's a chat, so its column
and empty state sit in the middle of the page.

| Page type | Width | Examples |
| --- | --- | --- |
| A list of things | `max-w-3xl` | Trackers, Live alerts, Summaries, Saved replies |
| Settings | `max-w-2xl` | Settings, Access |
| One thing's settings | `max-w-4xl` | A tracker |
| Tables and logs | `max-w-4xl` | Audit log, staff audit |
| Overview grids | `max-w-5xl` | Overview |
| A chat | `max-w-3xl`, or `max-w-6xl` with a draft beside it | Ask Otto |

**Header.** The shell shows the page title (h1). Pages don't repeat it, in any area
(admin, member or staff). A page starts with an intro paragraph:
`max-w-prose text-sm text-muted-foreground`, saying what the feature does in one or two
sentences. A control for the whole page (a period, a server filter) sits beside it, in
the same `flex flex-wrap items-end justify-between gap-4` row as a list's New button.

**Cards.** Sections of settings are `Card variant="plain"`, in every area. Bordered cards
are for things side by side in a grid (Overview's leaderboards, Member Home's servers)
and for a card on its own, like sign-in.

**Groups of cards.** When several cards on a settings page belong together, put them
in `PageSection` (`components/app/page-section.tsx`): an h2 (`text-lg font-semibold`)
over the cards, `gap-6` below the heading and `gap-10` between the cards. Settings'
"AI" section is the example. Cards that don't fit a group stay above the sections, and
the Danger zone stays last.

**Section nav.** A settings-style page with five or more cards, where people come to
change one thing, gets a link to each card: `SectionNavLayout`
(`components/app/section-nav.tsx`). On wide screens it's a sticky list beside the cards;
on phones it's a row of tabs in `PageBar` that scrolls sideways. The section in view is
highlighted, and a tapped one briefly gets an outline. Settings and the tracker page use
it. To add it:
- Wrap the cards in `<SectionNavLayout sections={...} className="max-w-4xl">`. It sets
  the `gap-10` between the cards, so they go straight inside.
- Give each card (or `PageSection`) an `id` and `SECTION_SCROLL_MARGIN`, so a jump
  clears the tab bar on phones. `PageSection` has the margin already.
- One entry per card, labeled like its title, shortened if it's long ("Server Hub" for
  "Who can see the Server Hub"). A `PageSection` is one entry, named like its heading;
  its cards don't get their own. The Danger zone is the last entry.
- Notices like `RestoreDataNotice` go first inside the layout, with no entry.

Lists, forms in a dialog and pages with three cards or fewer don't get one.

**Linking to a card.** Give the card an `id` and `SECTION_SCROLL_MARGIN`, and link to
`page#id`. A page that shows a skeleton while it loads calls
`useScrollToHash(loaded)` (`lib/use-scroll-to-hash.ts`), so the link still lands on the
card. Saved replies links to `settings#ai-answers` this way.

**Link related pages both ways.** When a setting on one page shapes another page, link
them in both directions, so a manager never has to hunt for it:
- The page it affects shows one muted line with the setting's current state and a link
  to it ("AI answers are off. Turn them on in Settings.").
- The setting's card links back to the page it shapes (AI answers links to Saved replies).
Add these whenever a feature's controls and its content live on different pages.

**A bar under the top bar.** A page's section tabs go in `PageBar`
(`components/app/app-shell.tsx`): a full-width slot under the top bar that sticks as the
page scrolls. `SectionNavLayout`'s tabs on phones use it.

**Spacing.**

| Space between | Gap |
| --- | --- |
| A label and its control | `gap-2` (built into Field) |
| Rows in a list | `gap-4` (built into ItemGroup) |
| Blocks inside a section (intro, list, footer) | `gap-6` |
| Sections of a page | `gap-10`, everywhere |

**Text trim.** Text blocks use `trim-y` (or `trim-t`/`trim-b`) so padding around text
looks the same as padding beside it. Clamped and truncated text clips with a margin, so
descenders show and the next line doesn't. Never use negative margins to line text up.

**Text wrap.** Descriptions (`CardDescription`, `DialogDescription`, `FieldDescription`,
`ItemDescription` and the rest in `components/ui`) use `text-pretty`, so a short last line
isn't left stranded. Use it on any other paragraph of muted help text too.

**Negative margins** are only for ghost buttons whose box shows only on hover, pulled out
so their text or icon lines up with the content around them. Use `GHOST_BLEED`
(`components/app/ghost-bleed.ts`); `MoreLink` and Overview's leaderboard chevrons do.
Anything else that needs to reach the edge gets a slot for it, like `PageBar`.

## Lists

A list page (Trackers is the reference):

1. The intro row: `flex flex-wrap items-end justify-between gap-4`, with the intro
   paragraph and a "New *thing*" button (`Add01Icon`).
2. While loading: two `Skeleton className="h-20"` rows.
3. When empty: `<Empty className="border">` with the feature's icon in `EmptyMedia`, a
   title ("No *things* yet"), an example of what to make, and the New button.
4. The rows: `ItemGroup` of `<Item variant="outline">`. Each row has the feature's icon
   (or the item's emoji) in `ItemMedia`, the name in `ItemTitle`, and one or two lines of
   `ItemDescription`.
5. Under the list: "*N* of *M* *things*." with `ListLimitFooter`
   (`components/app/list-limit.tsx`), when there's a limit. The limits come from
   `api.guilds.listLimits`; turn the New button off with `atLimit`. The owner skips some
   limits, so the footer hides for them there.

**Row actions** use `RowActions` (`components/app/row-actions.tsx`): icon buttons with
tooltips on wider screens and a ⋯ menu on phones. Order: extra actions, then Edit
(`PencilEdit01Icon`), then Remove or Delete (`Delete02Icon`, destructive). An on/off
switch goes last, as a child with `className="ms-2"`, labelled with the item's name.

**Off.** A turned-off item keeps its place in the list and shows
`<Badge variant="outline">Off</Badge>` after its name.

**Paging.** A feed (newest first, read top down, like Saved messages) ends with a
"Show more" button. A log (the audit logs) pages with Newer and Older under the table.

## Badges

A badge's color means a state: `destructive` for Live, `warning` for something that needs
a look (Code expired), `info` for waiting on someone (Invited), `success` and
`destructive` for a change up or down. Types and labels (Weekly, Twitch, Owner, a
tracker's `/key`) and switched-off items (Off) stay neutral: `outline` or `secondary`.
A status badge always says the status in words, so color is never the only signal.

## Creating and editing

| What | How |
| --- | --- |
| A small thing (a live alert, a scheduled summary) | A Dialog, for both New and Edit |
| A small thing with a Discord preview (a saved reply) | A wide Dialog (`sm:max-w-4xl`), the preview beside the form on wider screens and under it on phones |
| A big thing with several topics (a tracker) | A Dialog to create it, then its own page with a card per topic |
| A setting | Saves the moment it changes (switches, segmented controls, pickers) |
| A group of fields that only make sense together | A card with `SaveFooter`: Discard (while there are changes) and Save |

Forms use `Field`, `FieldLabel`, `FieldDescription` and `FieldGroup`. A switch beside its
label uses `Field orientation="horizontal"`.

**Tall dialogs.** `DialogContent` fits the screen and scrolls inside. Put the buttons in
`DialogFooter`, last: it sticks to the bottom, so Save is always in view, even on a phone.
Don't add your own `max-h` or `overflow` to a dialog.

**Words.** The list button says "New *thing*", and so does the command palette. The
dialog's title matches it: "New *thing*" when creating, "Edit *name*" when editing. The
dialog's button says "Add *thing*" when creating and "Save" when editing.

| Thing | List button and dialog title | Dialog button |
| --- | --- | --- |
| Tracker | New tracker | Create and set up |
| Live alert | New live alert | Add live alert |
| Scheduled summary | New summary | Add summary |
| Saved reply | New reply | Add reply |

## Removing

- **Delete** when the thing and its data are gone for good (trackers and their counts,
  saved replies, server data).
- **Remove** when it comes off a list and can be added again with nothing lost (live
  alerts, scheduled summaries, staff, saved messages, Otto itself).

Both ask first with an AlertDialog titled "Delete *name*?" or "Remove *name*?", no quotes.
The description says what happens and what stays ("Replies it already sent stay in
Discord.").

## Feedback

Toasts (`toast.add`):

| When | Title |
| --- | --- |
| Saved | "Saved" |
| Created | "*Thing* added" |
| Removed or deleted | "Removed *name*" or "Deleted *name*" |
| Failed | "Couldn't *verb*", with the error as the description |

## Feature switches

A feature a server turns on or off is a `Card variant="plain"` with a `CardTitle`, a
`CardDescription` and a `Switch` in `CardAction`. Settings inside it are horizontal
Fields with switches. If it sends anything to an AI provider, its description says so.

## AI buttons

Ghost, `size="xs"`, `AiMagicIcon`:

- **"Write with AI"**, then **"Try another"**, fills in a text field.
- **"Suggest with AI"** adds items to a list (like trigger phrases).

**Chat (Ask Otto).** Built from shadcn's [AI Elements](https://ui.shadcn.com/docs/ai-elements),
in their Base UI versions. They're patterns over shadcn's chat primitives, added with the
shadcn CLI so the code lives in the app, and they take plain props, so Convex queries drive
them without the Vercel AI SDK:

- Chat: `MessageScroller` for the thread (it follows new messages), `Message` for each turn,
  and a muted `Bubble` for the person's messages. Otto's messages are plain text beside its
  logo, with no bubble.
- Prompt Input: an `InputGroup` with an `InputGroupTextarea` (Enter sends, Shift+Enter adds
  a line) and a round send button at the end of its bottom row.
  While a conversation is going, "Start over" is a ghost button at the start of that row.
  It's the only one: the draft card's footer keeps just its own actions (Save, Change
  something), so it isn't repeated there.
- The day's count ("2 of 20 conversations today.") is a muted `ListLimitFooter` line under
  the message box. It shows on the start screen, and during a conversation only once 3 or
  fewer are left.
- Suggestion (`components/ui/suggestion.tsx`) for Otto's clickable choices. Earlier
  questions keep theirs, turned off, with the one picked in `secondary`.
- `shimmer` on "Otto is thinking" while it works.

**Chat with a draft.** The draft Otto proposes is the feature's normal form, filled in, in
a bordered `Card` with a "Draft *thing*" badge, never a chat bubble. It reuses the
feature's own field components (`trackers/fields.tsx`, `streams/alert-fields.tsx`,
`summaries/schedule-fields.tsx`), so a field changed in one place changes in both. Save
calls the feature's normal create function, then links to what it made.

- At `lg` and wider: the chat on the left and the draft on the right, under a "Draft"
  label, so each answer visibly fills in the form. Before there's a draft, a dashed
  `Empty` holds its place.
- Narrower: one column, and the draft is Otto's last message.
- The two layouts mount the draft card in different places, so its edits live in the page
  (`useDraftForm`), above the switch. Crossing `lg` (rotating a tablet) keeps them; a new
  draft from Otto starts them over.
- The page fills the window under the top bar, so the thread scrolls and the message box
  stays at the bottom.
- On wide screens the draft column scrolls on its own, so Save is reachable at any height.
  A scrolling column clips what's outside its children, like a card's ring and shadow, so
  it gets `px-1 pb-1` to keep the card's usual edge, in light mode especially.

**Floating link.** One quiet button for a page people may want from anywhere: an outline
`size="sm"` button with an icon and a label, fixed at the bottom right (`end-4 bottom-4`,
`md:end-6 md:bottom-6`). On phones (under `sm`) it's just the icon, in a `size-9` square
that's easy to tap, with an `aria-label`, and a tooltip with the label when there's a
mouse. It only links to the page; no panel or popover. It hides on the
page it opens, and it adds a spacer after the page's content so it never covers the end of
the page, on phones too. Only Ask Otto has one (`AskOttoLink`); don't add a second.

## Links and icons

- A link inside a sentence uses `TEXT_LINK` (`components/app/links.tsx`).
- "All *things* ›" at the end of a heading row uses `MoreLink`. "‹ *Page*" above a
  heading uses `BackLink`.
- Icons are Hugeicons through `Icon`, with a 2px stroke. Add buttons use `Add01Icon`.
- A path through a menu ("Apps, then Summarize from here") uses `MenuPath`
  (`components/app/menu-path.tsx`), with an arrow icon between the steps. Never type
  "→". Discord bot text keeps plain words, since Discord can't show icons.

## Writing

- Sentence case everywhere.
- Never "·" as a separator. Use muted text, parentheses or a badge.
- A tracker's name always starts with its emoji (`trackerLabel`).
- Say what something does for the person, in plain words.

## Checking a design

Before a page ships, look at it at 1280px and at 390px, in dark and light mode. On
phones, row actions, field actions and card actions move under the content
(`ROW_ACTIONS_BELOW_ON_PHONES`, `FIELD_ACTION_BELOW_ON_PHONES`,
`CARD_ACTION_BELOW_ON_PHONES`, all in `components/app/row-actions.tsx`).
`CARD_ACTION_BELOW_ON_PHONES` has two parts: `.header` goes on the CardHeader and
`.action` on the CardAction, so a long title isn't cut short by the action beside it.

## Decided

These came out of the [page audit](audit-2026-12-16.md). The owner decided each on
2026-12-17, and they're applied above.

1. **Saved replies edit in a Dialog**, wide enough for the Discord preview beside the
   form, like live alerts and summaries. Resolved.
2. **Words for creating.** "New live alert" and "New summary", with dialog titles to
   match. Resolved.
3. **Section spacing** is `gap-10` everywhere, staff Limits included. Resolved.
4. **Member pages** match the admin pages: no repeated title, plain cards. Resolved.
5. **Staff list** uses `RowActions`, like every other list. Resolved.
6. **Negative margins** only for hover-only ghost buttons, through `GHOST_BLEED`. The
   tracker page's tab bar uses `PageBar` instead. Resolved.
7. **Paging.** "Show more" for feeds, Newer and Older for logs. Resolved.
8. **List limits.** `api.guilds.listLimits` and `ListLimitFooter`, on Trackers, Live
   alerts, Summaries and Saved replies. Resolved.
