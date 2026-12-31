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
| Settings | `max-w-2xl` | Settings, Account settings, Access |
| One thing's settings | `max-w-3xl` | A tracker |
| Tables and logs | `max-w-4xl` | Audit log, staff audit |
| Overview grids | `max-w-5xl` | Overview |
| A chat | `max-w-3xl`, or `max-w-6xl` with a draft beside it | Ask Otto |

**Header.** The shell shows the page title (h1). Pages don't repeat it, in any area
(admin, member or staff). A page starts with an intro paragraph:
`max-w-prose text-sm text-muted-foreground`, saying what the feature does in one or two
sentences. A rule that decides how the feature behaves and that nothing else on the page says
(when a saved reply fires) may go in a second short paragraph. A control for the whole page (a period, a server filter) sits beside it, in
the same `flex flex-wrap items-end justify-between gap-4` row as a list's New button. A
list with search puts its filters in the search row instead (see Search).

**Setting rows.** A setting that saves the moment it changes is a `SettingRow`
(`components/app/setting-row.tsx`): its name, a short sentence, and the control at the end.
Space separates rows, never lines. Rows that belong together go in a `PageSection`
(`components/app/page-section.tsx`), a heading over the group. When a tab holds only one group,
`titleHidden` leaves the heading to screen readers, since the tab already says it.

**Where an explanation goes.** In order, stopping at the first that's enough:
1. The row's sentence: what someone needs to make the choice.
2. One fold at the end of the page or tab, named for what's in it ("What Otto sends and keeps"), never
   "Details": limits, and what's sent or kept, listed by setting. A `DisclosureRow` without a value,
   holding a `DetailList` (`components/app/detail-list.tsx`). Never a fold per row: the links become
   the clutter.
3. The Privacy Policy, for the full data terms.

**Cards.** A group of fields with its own Save is a `Card variant="plain"`, in every area. Bordered
cards are for things side by side in a grid (Overview's leaderboards, Member Home's servers)
and for a card on its own, like sign-in.

**Tabs.** How they look says what they do:

| Style | What it does | Examples |
| --- | --- | --- |
| Underlined (`LineTabsRow`) | Switches what the page shows | Settings, a tracker, the leaderboard's trackers, Brand |
| Boxed (`TabsList`) | Switches the view, period or mode of the same thing | Leaderboard period, Admin and Member |
| Boxed (`SegmentedControl`) | Holds a setting's value | Theme, Weeks start on |

In all three, the marker slides to what was picked (200ms) and the content switches at once. A new control
like these uses `useSlidingSelection` and `SELECTION_MARKER`, so they all move the same way.

Tabs never scroll the page to a section. Links that do (legal pages) don't look like tabs.

**Settings in tabs.** A settings page too long to take in at once uses `PageTabs`
(`components/app/page-tabs.tsx`): underlined tabs in `PageBar`, on every screen size. Settings,
Account settings and the tracker page use it.
- Group by what people come to change, General first. The Danger zone is its own tab, last, so
  nobody reaches it by scrolling, and nothing in it needs folding away.
- The tab is in the URL (`?tab=ai`). A link to anything inside a tab by its id opens that tab.
- Tabs stay mounted, so unsaved changes survive a look at another tab. `SaveFooter` puts a dot on
  the tab while there are any.
- In an area with centered pages, pass `centered` so the tabs line up with the content.
- Notices like `RestoreDataNotice` go above `PageTabs`, so they show on every tab.

Lists, forms in a dialog and pages with three cards or fewer don't get tabs.

**Legal pages.** Terms and Privacy (`components/app/legal-page.tsx`) are long-form text on
one long page: `max-w-4xl`, the page title, intro and date on top, then `SectionNavLayout`
(`components/app/section-nav.tsx`) with one plain card per policy section (`LegalSection`). It links
to each section: a sticky list beside the text on wide screens, and an "On this page" menu in
`PageBar` on phones. The section's heading is its h2. Long titles get a
shorter `label` for the nav. They sit outside the dashboard, so `PageBarFrame`
(`components/app/page-bar.tsx`) gives them a sticky top bar with a slot for the phone tabs. Keep
prose `max-w-prose text-pretty`.

**Linking to a setting.** Give the row or card an `id` and `SECTION_SCROLL_MARGIN`, and link to
`page#id`. `SettingRow` and `PageSection` have the margin already, and `PageTabs` opens the right tab.
A page without tabs that shows a skeleton while it loads calls `useScrollToHash(loaded)`
(`lib/use-scroll-to-hash.ts`), so the link still lands. Saved replies links to `settings#ai-answers` this way.

**Link related pages both ways.** When a setting on one page shapes another page, link
them in both directions, so a manager never has to hunt for it:
- The page it affects shows one muted line with the setting's current state and a link
  to it ("AI answers are off. Turn them on in Settings.").
- The setting's card links back to the page it shapes (AI answers links to Saved replies).
Add these whenever a feature's controls and its content live on different pages.

**A bar under the top bar.** The top bar (sidebar button, page title, account) sticks as
the page scrolls. On phones it slides away while you scroll down and comes back when you
scroll up or reach the top (`useHideOnScroll`, `hooks/use-hide-on-scroll.ts`). A page's tabs go in `PageBar` (`components/app/page-bar.tsx`): a
full-width slot under the top bar that sticks with it. `PageTabs` and
the legal pages' menu use it, and slide to the top on phones while the top bar is away. Anything a link jumps to needs a
scroll margin that clears both bars, like `SECTION_SCROLL_MARGIN`, since the top bar can
come back.

**Where a setting goes.** A setting about one server goes on that server's Settings page
(`/g/[guildId]/settings`). A setting about the person, the same in every server and every
mode, goes in Account settings (`/account`): appearance, timezone, reminders, leaderboard
privacy, favorite servers and their Discord account. Bot replies that point people to a
personal setting link to its card there (`/account#timezone`).

**Areas off to the side.** The Otto staff area and Account settings aren't modes. They
open from the account menu in any mode, use the member grays, have no Admin / Member tabs,
and don't change the mode people land in next time. Their sidebar has `AreaBrand` on top
and `BackToLastPlace` at the bottom (`components/app/side-area.tsx`), and their
`AppShell` mode is `"staff"` or `"account"`. Account settings is also linked at the bottom
of every other sidebar, above Otto's logo or the "Back to" link (`AppShell` adds it).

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

**A setting for the whole list** can sit at the top of the list page, between the intro
row and the rows, when it only affects that page's items. Live alerts' default channel is
the example: a `Field` with its picker, saved on pick, and any warning about it right
under it. A setting that shapes other pages too goes on Settings, linked both ways.

**Filters.** A long list people search through (staff Issues) gets a row under the intro:
a search `InputGroup` with `Search01Icon` that takes the free width, then a `Select` per
filter (`sm:w-40`). On phones the search takes its own line and the selects share the
next. When filters hide everything, the Empty state says "No *things* match" with a
"Clear filters" button. Under the list, a muted line says "*N* of *M* *things*."

**Row actions** use `RowActions` (`components/app/row-actions.tsx`): icon buttons with
tooltips on wider screens and a ⋯ menu on phones. Order: extra actions, then Edit
(`PencilEdit01Icon`), then Remove or Delete (`Delete02Icon`, destructive). An on/off
switch goes last, as a child with `className="ms-2"`, labelled with the item's name.

**Off.** A turned-off item keeps its place in the list and shows
`<Badge variant="outline">Off</Badge>` after its name. When only some rows have a badge, give
every row's `ItemTitle` `min-h-5` (a badge's height), so rows with and without one are as tall.

**Search.** A list people dig through (Saved messages) gets a search field in a filter
row under the intro. The list's filters (a server picker) move from beside the intro into
that row: `flex flex-col gap-3 sm:flex-row sm:items-center`, search first with
`sm:flex-1`, then each filter at its natural width (`sm:w-fit`, capped with
`sm:max-w-48`). On phones they stack, full width, search on top.
- `InputGroup` with `SearchIcon` at the start (a `Spinner` while it searches) and a
  clear button (`Cancel01Icon`, "Clear search") at the end once something is typed.
  Escape clears it too.
- The placeholder lists everything it looks in ("Search by text, author, server or channel").
- It searches once typing pauses (300ms), and keeps the search in the URL as `?q=`, so
  it survives a reload and can be shared.
- Results use the list's own rows. No matches: `<Empty className="border">` with
  `SearchIcon`, "No *things* match “*search*”", a line on what search looks at, and a
  Clear search button.
- On the backend it's a Convex search index, filtered to the signed-in person.

**Paging.** A feed (newest first, read top down, like Saved messages) ends with a
"Show more" button. A log (the audit logs) pages with Newer and Older under the table.

## Images

An image people might want to see bigger opens in the dashboard's viewer, not a new tab:
`ImageLightbox` (`components/app/image-lightbox.tsx`). It's full-screen on a black scrim,
always dark (light mode too), with the picture or video as big as fits at its own shape
(scaled up if it's small). Arrows and the arrow keys step through a group; Esc, the close
button or a click beside the picture closes it. On a
phone, swipe left or right to step and down to close (not from a video's controls bar, so
scrubbing still works); the picture follows the finger unless reduced motion is on. Its
bottom bar keeps the old routes one click away: "Open original" and "Open in Discord".

- Wrap a group (a saved message's files and embeds) in `LightboxGroup` with every image and
  video it shows, in order. An image inside calls `useLightbox(src)` and becomes a button
  that opens it. Videos stay playable where they are and get a "View larger" icon button
  in their top corner (with a tooltip) that opens the viewer. The viewer plays a video when
  you reach it, with controls, and pauses it when you step away or close.
- An image that won't load keeps its fallback on the page, and the viewer says it didn't
  load and points to Discord.
- Small previews that stand for a link (an embed's thumbnail) stay links.

## Badges

A badge's color means a state: `destructive` for Live, `warning` for something that needs
a look (Code expired), `info` for waiting on someone (Invited), `success` and
`destructive` for a change up or down. Types and labels (Weekly, Twitch, Owner, a
tracker's `/key`) and switched-off items (Off) stay neutral: `outline` or `secondary`.
A status badge always says the status in words, so color is never the only signal.
While a status is waiting to clear (Invited, Code expired on staff People), it takes the
place of the row's type badge (the person's role), and the type moves to the line under the
name. Badges that say different things (Weekly and Off) still sit side by side.
**Beta** (`outline`) means a feature works but may still change as people use it. It shows once
beside the feature's heading and once in the dialog that makes one, never on each row or in
Discord. It comes off when we stop expecting changes that people would have to relearn.
Work items (Linear issues) use `outline` until they're started, `info` in progress and
`success` when done, with the status's own name ("Todo", "In Review").

## Creating and editing

| What | How |
| --- | --- |
| A small thing (a live alert, a scheduled summary) | A Dialog, for both New and Edit |
| A message Otto sends (a saved reply) | A Dialog (`sm:max-w-2xl`) that is the conversation: what someone says, then what Otto answers, typed in place (`ReplyForm`). Its settings are `DisclosureRow`s under it |
| A small thing with a live result (a matchup) | A wide Dialog (`sm:max-w-4xl`), the result beside the form on wider screens and under it on phones. Its settings are `DisclosureRow`s |
| A big thing with several topics (a tracker) | Its own page to create it (`/trackers/new`), with only what it needs to exist, then its own page, in tabs, with a card per topic. Both use the same field components |
| A setting | Saves the moment it changes (switches, segmented controls, pickers) |
| A group of fields that only make sense together | A card with `SaveFooter`: Discard (while there are changes) and Save |

Forms use `Field`, `FieldLabel`, `FieldDescription` and `FieldGroup`. A list of short
text items (trigger phrases, a tracker's phrases) is a `PhraseInput`
(`components/app/phrase-input.tsx`): chips, with Enter or a comma adding one, and a pasted list
(commas or one per line) adding them all. A form with a phrase limit shows "3 of 25" beside the
label (`REPLY_LIMITS.triggers`). A switch beside its label uses `Field orientation="horizontal"`.

**A page that creates something** (New tracker) reads top to bottom as one form: a `BackLink`, the
title, a plain card per topic, and one button at the end. It says up front what can't be changed
later. While something's missing, the button is off and the line beside it says what to do.

**Emoji that count, and icons.** Where an emoji is what gets counted, its field says "Emoji to
count". Where it's only shown by a name, it says "Icon" (`NameFields`, `CountedEmojiFields` in
`components/app/trackers/fields.tsx`).

**Several versions of a text.** A text a manager can write more than one version of (a saved
reply's variations) shows one at a time in the same box (`OttoTurn` in the replies page). Under it:
arrows around "1 of 3" and Remove once there are several, then "Add another reply" (outline, disabled
at the cap) and "Suggest with AI". A list row shows the first text, and opens to show them all. Anywhere a
variation is shown, a "Shuffle" ghost button picks another (`pickVariant`, never the same one
twice in a row).

**Emoji in text.** A text field that takes emoji (a saved reply) has a small "Add emoji" button
in its label row: `EmojiField compact animated`, the same picker trackers use, with
`insertAtCursor` (`lib/insert-at-cursor.ts`) putting the emoji where the cursor was and
`finalFocus` sending focus back to the field. Show saved text with `EmojiText`
(`components/app/emoji.tsx`) so emoji are images, like the preview, not the OS font.

**Pickers.** Roles, channels and members use `RolePicker`, `ChannelPicker` and
`MemberPicker` (`components/app/pickers.tsx`): chips in a box, with a list to add more.
`MemberPicker` searches Discord as you type, since a server can have too many members to
list.

**Chance and cooldown.** Something that shouldn't fire every time (a member reply) gets
two selects side by side: "How often" ("Every time", "Half the time", "1 in 3 times") and
"Then wait" ("No wait", "10 minutes", "1 hour"). The labels come from `chanceLabel` and
`cooldownLabel` in `lib/replies.ts`, so the dashboard and the list rows say the same thing.
Something people pile onto (a reply to any message) sends a few in a row first: "How often" on
its own row, then "Rest after" ("5 replies") beside "Rest for" ("10 minutes"). It always rests.

**Settings most people leave alone.** A form shows what the thing needs to exist. Everything else is a
`DisclosureRow` (`components/app/disclosure-row.tsx`): its label, its current value in words, and the
fields when it's opened.
- The value is always there, so nobody opens a row just to see what's set. A row that doesn't apply isn't shown.
- On a small phone with large text, the value goes under the label, so it isn't squeezed to a word per line.
- When something inside stops the form from saving, pass `problem`. It takes the value's place.
- Put the field that asks for more first, so what it opens is in view.
- A dialog with rows uses `DialogContent anchor="top"`, so opening one doesn't move the row.
- While something's missing, the line beside the button says what.
- What opens scrolls into view, and the row that was tapped stays on screen (`useRevealGrowth`,
  `lib/use-reveal-growth.ts`). Anything else that opens in place uses it too.

**A list whose items have a lot set** (saved replies) shows the name and one line of what matters most. The
rest opens in the row, with the same labels the dialog uses, so nobody goes into Edit just to read.

**Text in fields** is at least 16px on touch screens, or iPhones zoom the page in. A rule in `globals.css`
covers every field, so a field's own text size only counts with a mouse.

**Names.** A saved reply without a name takes its first phrase (`autoName`), since only server admins see it.

**Tall dialogs.** `DialogContent` fits the screen and scrolls inside. Put the buttons in
`DialogFooter`, last: it sticks to the bottom, so Save is always in view, even on a phone.
Don't add your own `max-h` or `overflow` to a dialog.

**Words.** The list button says "New *thing*", and so does the command palette. The
dialog's title matches it: "New *thing*" when creating, "Edit *name*" when editing. The
dialog's button says "Add *thing*" when creating and "Save" when editing.

| Thing | List button and dialog title | Dialog button |
| --- | --- | --- |
| Tracker | New tracker (a page) | Create tracker |
| Live alert | New live alert | Add live alert |
| Scheduled summary | New summary | Add summary |
| Saved reply | New reply | Add reply |
| Matchup | New matchup | Add matchup |

## Removing

- **Delete** when the thing and its data are gone for good (trackers and their counts,
  saved replies, matchups, server data).
- **Remove** when it comes off a list and can be added again with nothing lost (live
  alerts, scheduled summaries, staff, saved messages, Otto itself).

Both ask first with an AlertDialog titled "Delete *name*?" or "Remove *name*?", no quotes.
The description says what happens and what stays ("Replies it already sent stay in
Discord.").

## List rows

The row pattern every list is moving to (FB-85). Saved replies and matchups have it. Until the follow-up PR
switches the others over, they keep `RowActions` as described under Lists. The live page, with
every list and its states, is `/brand/design-system/list-rows`. The components are in
`components/app/list-row.tsx`.

A row: the icon or emoji, the name (a link to the item's page when it has one), badges,
a muted description. At the end, in order (`ListRowActions`):

1. **The on/off switch, or a picker** (#51's role picker on staff People). It stays in
   the row, so its state can be read and changed in one tap. Labelled with the item's name.
2. **An icon button for each main action** (`RowIconButton`): ghost, `size="icon"`, a
   tooltip with the action ("Edit") and an `aria-label` with the item's name
   ("Edit Kudos"). No text labels.
3. **⋯ for the rest** (`RowMoreMenu`), labelled "More for *name*": Duplicate, Post one
   now, Copy link and the like, then Remove or Delete last, in red
   (`variant="destructive"`), with no line before it. A row with nothing to put in it
   has no ⋯.

**What's on the row.** Edit, and Open in Discord on saved messages. Everything else goes
in ⋯.

| List | On the row | In ⋯ |
| --- | --- | --- |
| Trackers | Switch, Edit (opens its page) | Copy leaderboard link |
| Scheduled summaries | Switch, Edit | Post one now, Remove |
| Live alerts | Edit | Remove |
| Saved replies and member replies | Switch, Edit | Delete |
| Matchups | Switch, Edit | Delete |
| Reminders (no list yet) | Edit, once reminders can be edited | Open in Discord, Cancel |
| Saved messages | Open in Discord | Remove |
| Staff People | Role picker | New setup code (until they've set up), Remove |

**Layout.**
- **The same on every screen.** The end has no breakpoints; the buttons stay icon buttons
  on phones. The one change is a saved message's avatar, which moves into the name's line
  below `sm`, as on the Saved page today.
- **The end never wraps** under the text: put `ROW` (`flex-nowrap`) on the `Item`.
- **A row that opens keeps only the switch on phones** (saved replies). Edit and Delete move inside, as two
  labelled buttons that split the row, Edit at the right. A solid switch beside two thin icons looks
  unbalanced, and leaves little room for the text.
- **Badges wrap under a long name** instead of squeezing it: put `TITLE`
  (`flex-wrap gap-y-1.5`) on the `ItemTitle`. Names and one-line descriptions (an email)
  cut off; longer text wraps.
- **The end sits on the row's first line**, in the top corner, short row or tall.
  `ListRowActions` does this, so a row that grows on a phone keeps its buttons in place.

Tables (staff Ratings, the audit logs) keep their own buttons.

## Feedback

Toasts (`toast.add`):

| When | Title |
| --- | --- |
| A form saved with a Save button | "Saved" |
| A setting that saves the moment it changes | The new state: "Weeks now start on Sunday", "Timezone set to Europe/Paris" |
| Created | "*Thing* added" |
| Removed or deleted | "Removed *name*" or "Deleted *name*" |
| Failed | "Couldn't *verb*", with the error as the description |
| Copied | "Copied *thing*" ("Copied the Server Hub link", "Copied Lavender"), with the value as the description when it's short |

**Loading new data on the same page.** When a tab, period or arrow asks for new data, keep what's
there until the new data arrives. Never swap it for a skeleton.
- `useKeepWhileLoading(data, pick)` (`lib/use-keep-while-loading.ts`) returns the last answer, what
  it was for (`shownFor`), and whether the next one is on its way (`updating`). Label the content
  from `shownFor` or from the answer itself, not from the new pick, so old numbers never pass as
  the new tab's.
- The picked tab changes at once. After 300ms, `UpdatingSpinner` shows beside the content's label and
  `UPDATING_TEXT` mutes the old numbers (`components/app/updating.tsx`). A quick answer shows neither.
- Put `aria-busy={updating}` on the card, and `role="status"` on the label, so a screen reader hears
  the new one.
- Nothing above the content moves. Keep space for controls that come and go (`invisible`, not
  removed), start a new line on phones after a label that changes length, and call
  `useHoldScroll(data)` (`hooks/use-hold-scroll.ts`) when the new content can be shorter.
- Skeletons are for the first load only, as tall as the content they stand in for when that's known.
- A pick kept in the URL uses `window.history.replaceState`, so it doesn't wait for the server.

## Copying

Anything people will paste somewhere else (a link, a code, a hex, a token, a font name,
artwork) gets a copy control. They all use `components/app/copy-button.tsx`, so they
look and answer the same way: the copy icon (`Copy01Icon`) turns into a check
(`Tick02Icon`) for two seconds, and a "Copied" toast says what was copied.

| What | Use |
| --- | --- |
| Beside a Download or other outline button | `CopyButton`: outline, says "Copy", then "Copied" |
| Beside a label, for the text under it | `CopyButton iconOnly`: ghost icon button with a tooltip |
| A short value shown on its own (a token, a class list, a font name) | `CopyValue`: the value itself, with a small icon after it. Pass the text styles it replaces in `className` |
| A color | `Swatch` (`app/brand/swatch.tsx`): the color is the button and copies its hex |
| Anything else | `useCopy()`, for your own button (the Server Hub link uses it) |

- Copy what's shown, in the form people paste. A see-through color shows "#FFFFFF at 10%"
  and copies `#FFFFFF1A`, so it pastes into CSS. A token shows `--border` and copies
  `var(--border)` (`CopyValue copy=...`), with a tooltip saying so.
- The accessible name starts with "Copy" and says what: "Copy the logo image", "Copy var(--border)".
- Images copy as PNG (`content={{ image: src }}`), the one image type every clipboard
  takes. Where a browser can't copy images, the button turns off with a tooltip that
  says to download it instead. Copying a non-PNG file (the favicon's ICO) copies a PNG
  of it.
- Say how to copy in the section's description when the whole area is the control
  ("Click or tap a color to copy its hex").

## Things someone's role can't change

When a role can see a setting but not change it (a staff viewer on Limits, anyone but the
owner on AI models):
- The control stays where it is, turned off, so the page reads the same for everyone.
- Wrap it in `DisabledReason` (`components/app/staff-role.tsx`): a tooltip that names the
  role and what it can't do ("Viewers can't change limits."). A disabled control gets no
  hover or focus, so the wrapper carries the tooltip.
- Links and buttons whose only job is a change ("Go back to it", "Set for one server") go
  away instead of turning off.
- The page's intro says it once, in words, and names what can't change ("You're a viewer,
  so you can see these limits and AI settings but can't change them."). The tooltip only
  shows on hover or focus, so the intro is the reason everyone sees.
- One reason per place. A card that only some roles can change (AI models, owner only)
  says so under its title, but not to someone the intro has already told.

The backend checks the role on every change too; the UI only explains it.

**When Otto can't post.** If Discord refuses a post Otto makes on its own (a live alert,
a scheduled summary, a tracker announcement), it's recorded in
`postFailures` and shown with `PostProblems` (`components/app/post-problems.tsx`): a
warning Alert naming the channel and how to allow what Otto is missing there. Overview shows
every problem, each with a link to the page that fixes it; a feature's page passes
`feature` to show only its own. A new feature that posts on its own calls
`notePostFailure` and `notePostSuccess` (`convex/lib/postFailures.ts`) around the post.
Only channels a manager picks count: reminders go where members set them, so a refused
one falls back to a DM instead of showing here.

**When Otto needs a permission.** The Discord permissions Otto asks for live in one list,
`packages/backend/convex/lib/permissions.ts`. When a feature needs a new one, add an
entry there with the feature it's for and when a server needs it (`relevant`), and
nothing else. The invite link, the README link, the bot's own links, the "Update
permissions" button on Otto's "can't do that here" replies and the dashboard's "Otto
needs more permissions" banner (`PermissionNotice`, at the top of every server page) all
read that list. The banner only lists what Otto's role is missing and the server needs,
and goes away once the bot reports the new permissions. A new `relevant` rule is one
case in `ruleApplies` (`convex/guilds.ts`), from data the backend already has. Where Otto
says it's missing a permission, use `missingPermissionReply` (`apps/bot/src/core/permissions.ts`)
so the reply says who can approve it and carries the button. That's only for permissions
on Otto's role; a channel's own settings (like Send Messages in one channel) can't be
fixed by re-authorizing, so those get no button. They say what to do instead, in the
one sentence from `allowOttoText` (`convex/lib/postProblems.ts`): "Open #live's
settings, go to Permissions, and allow Otto's role to Send Messages and Embed Links."
Use it, or `cantPostInText` and `channelNeedsText`, in bot replies and the dashboard
alike, and name the exact permissions that are missing.

## Feature switches

A feature a server turns on or off is a `Card variant="plain"` with a `CardTitle`, a
`CardDescription` and a `Switch` in `CardAction`. Settings inside it are horizontal
Fields with switches. If it sends anything to an AI provider, its description says so.

**AI features have one main switch**, at the top of Settings → AI. It's off until a server admin turns
it on, and says what gets sent. Each part keeps its own switch under it, dimmed while the main one is
off. Turning it off and on again keeps what the server opted out of. A new part goes in `AI_PARTS`
(`convex/lib/aiFeatures.ts`), and features read `aiSettings`, never the guild's own fields. Tools an
admin starts themselves (Ask Otto, "Write with AI") aren't part of it.

**How Otto sounds is one setting**, Personality, on the same tab. AI jokes and answers go through
`withPersonality` (`convex/lib/claude.ts`). Summaries stay neutral.

## AI buttons

Ghost, `size="xs"`, `AiMagicIcon`:

- **"Write with AI"**, then **"Try another"**, fills in a text field.
  When it has to read something first (the channels a personality draft learns from), the button opens
  that under the label, and "Write a draft" sits beside what gets read and sent. A draft fills an empty
  field. If the field has their own words, it waits above it with "Keep mine" and "Replace mine".
- **"Suggest with AI"** adds items to a list (like trigger phrases).
- **"Build with AI"** opens a box under the field's label to describe what you want in
  plain words, then fills the field (a tracker's pattern). Its button says "Build", then
  "Try another" for the same description. Example messages it writes join the tracker's
  test messages, where each one passes or fails as the phrases and pattern change.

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
- People who can manage Otto are "server admins" everywhere, in Discord and on the website. Only the
  Access page says "Bot managers", since that's where they're chosen.
- Aim for one short sentence per setting. Add a second when it could change someone's choice:
  what's sent or kept, a limit, a needed permission, or what they'd lose. This is a guide, not
  a limit: go longer when a setting needs it (Rating buttons explains what Otto keeps).

## Notifications

When something should tell a server's managers (Otto can't do something a person would
want to know about and act on, and it didn't happen while they were looking), it's a
notification. Don't make a new alert on the page, and don't DM from the feature.

- **The list is one file.** `convex/lib/notifications.ts` has `NOTICE_KINDS`. A new event
  type is one entry: a label and how often it can come (shown on the DM switch), whether
  the notices channel and DMs can carry it, and `build`, which turns the event's data
  into `{ title, body, path }`. Add the kind to `vNoticeKind` in `schema.ts` too.
- **Raise it from the write.** In the mutation where the thing happens, call
  `raiseNotice(ctx, { guildId, kind, key, data })` (`convex/lib/noticeCenter.ts`). `key`
  is one problem ("postFailure:liveAlerts:<channel>"), so a problem that keeps happening
  is one row. The same key inside a day does nothing; after a day it alerts again and
  shows "(2 times)". If the problem fixes itself, call `resolveNotice` and its rows get
  a Fixed badge and drop out of the count. Pass `signature` when a change to the notice
  should alert at once (a new missing permission).
- **For people, not managers**: when an event is about named people (everyone who saved a
  message from a server), the kind's `audience` is `members` and the write calls
  `raiseUserNotices(ctx, { guildId, kind, key, data, userIds })` in batches (`NOTICE_USER_BATCH`,
  scheduled), with the event in the `key` so each person gets one row per event. A notice can
  set its own `href` (like `/me/saved`) and a `resolved` text for when `resolveUserNotices`
  marks it Fixed. `dmDefault` is on only for a one-time, useful heads-up; everything else is
  off until someone turns it on.
- **Limits** call `noteLimitReached` right after the use that reaches the cap, never on a
  refusal: a refusal throws, which would undo the notice.
- **It reaches** the server's managers who've used the dashboard recently (at most 25),
  one row each, kept in step with their unread count. A `members` kind reaches the people
  the event names instead. People drop out of a manager kind when Discord says they've lost
  Manage Server (their member notices stay).
- **Delivery is opt-in and throttled.** The notices channel (a manager's choice, off until
  picked) gets one short message per problem, at most five an hour. A DM only goes to
  someone who turned that kind on, at most one an hour, and Otto checks with Discord that
  they still manage the server first. A failed post in the notices channel makes no
  notification, so it can't loop.
- **Wording.** The title is a sentence saying what happened ("Otto can't post live
  alerts"). The body says what to do. No names in the title (a channel has no name in
  the backend); Discord's version can mention the channel (`discord`).
- **Where it shows.** Under the bell (`NotificationBell`, in `AppShell`, every area) and
  on `/account/notifications`. The pages a notice is about keep their own alert, and add
  `NoticesChannelLine`: one muted line saying where Otto also posts it, linking to the
  Notices channel card in Settings, which links back to Notifications.

## Checking a design

Before a page ships, look at it at 1280px and at 390px, in dark and light mode. Every design
PR uses `pnpm shots` for this, on demo data (`docs/demo-mode.md`): it takes the four shots of
each page, and `pnpm shots --publish <pr>` puts them in the PR. A new backend query a page uses
gets a fixture in `apps/web/lib/demo/fixtures.ts` in the same PR, and a state a design needs
(empty, an error) becomes a demo scenario. On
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
