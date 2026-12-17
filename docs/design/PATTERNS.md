# Otto UI patterns

How Otto's pages are built, so a new feature looks and behaves like the rest. Before you
design a feature, check here. If a feature needs something this doesn't cover, decide it
once, add it here, and use it everywhere.

Each pattern names the code that implements it. Use that code rather than copying its
classes.

## Pages

**Widths.** Pages are left-aligned in the admin area and centered in the member and
staff areas.

| Page type | Width | Examples |
| --- | --- | --- |
| A list of things | `max-w-3xl` | Trackers, Live alerts, Summaries, Saved replies |
| Settings | `max-w-2xl` | Settings, Access |
| One thing's settings | `max-w-4xl` | A tracker |
| Tables and logs | `max-w-4xl` | Audit log, staff audit |
| Overview grids | `max-w-5xl` | Overview |

**Header.** The shell shows the page title (h1). Pages don't repeat it. An admin page
starts with an intro paragraph: `max-w-prose text-sm text-muted-foreground`, saying what
the feature does in one or two sentences.

**Spacing.**

| Space between | Gap |
| --- | --- |
| A label and its control | `gap-2` (built into Field) |
| Rows in a list | `gap-4` (built into ItemGroup) |
| Blocks inside a section (intro, list, footer) | `gap-6` |
| Sections of a page | `gap-10` |

**Text trim.** Text blocks use `trim-y` (or `trim-t`/`trim-b`) so padding around text
looks the same as padding beside it. Clamped and truncated text clips with a margin, so
descenders show and the next line doesn't. Never use negative margins to line text up.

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
5. Under the list: "*N* of *M* *things*." in muted text, when there's a limit.

**Row actions** use `RowActions` (`components/app/row-actions.tsx`): icon buttons with
tooltips on wider screens and a ⋯ menu on phones. Order: extra actions, then Edit
(`PencilEdit01Icon`), then Remove or Delete (`Delete02Icon`, destructive). An on/off
switch goes last, as a child with `className="ms-2"`, labelled with the item's name.

**Off.** A turned-off item keeps its place in the list and shows
`<Badge variant="outline">Off</Badge>` after its name.

## Creating and editing

| What | How |
| --- | --- |
| A small thing (a live alert, a scheduled summary) | A Dialog, for both New and Edit |
| A big thing with several topics (a tracker) | A Dialog to create it, then its own page with a card per topic |
| A setting | Saves the moment it changes (switches, segmented controls, pickers) |
| A group of fields that only make sense together | A card with `SaveFooter`: Discard (while there are changes) and Save |

Forms use `Field`, `FieldLabel`, `FieldDescription` and `FieldGroup`. A switch beside its
label uses `Field orientation="horizontal"`.

**Words.** The list button says "New *thing*". The dialog's button says "Add *thing*"
when creating and "Save" when editing.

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

**Chat (Ask Otto, not built yet).** Build it from shadcn's
[AI Elements](https://ui.shadcn.com/docs/ai-elements), in their Base UI versions, added
with the shadcn CLI so the code lives in the app:

- Chat and Message for the conversation.
- Prompt Input for typing.
- Suggestion for Otto's clickable choices.
- Spinner or `shimmer` while Otto thinks.

They take plain props, so they work with Convex queries and don't need the Vercel AI SDK.
The draft Otto proposes is the feature's normal form, filled in, not a chat bubble.

## Links and icons

- A link inside a sentence uses `TEXT_LINK` (`components/app/links.tsx`).
- "All *things* ›" at the end of a heading row uses `MoreLink`. "‹ *Page*" above a
  heading uses `BackLink`.
- Icons are Hugeicons through `Icon`, with a 2px stroke. Add buttons use `Add01Icon`.

## Writing

- Sentence case everywhere.
- Never "·" as a separator. Use muted text, parentheses or a badge.
- A tracker's name always starts with its emoji (`trackerLabel`).
- Say what something does for the person, in plain words.

## Checking a design

Before a page ships, look at it at 1280px and at 390px, in dark and light mode. On
phones, row actions and field actions move under the content
(`ROW_ACTIONS_BELOW_ON_PHONES`, `FIELD_ACTION_BELOW_ON_PHONES`).

## Still to decide

These came out of the [page audit](audit-2026-12-16.md). Each has a suggestion.

1. **Saved replies edit in place**, not in a Dialog. Suggestion: a Dialog, wide enough
   for the Discord preview beside the form, so it matches live alerts and summaries.
2. **Words for creating.** Live alerts say "Add channel" and summaries "Schedule it".
   Suggestion: "New live alert" and "Add summary", per the Words rule above.
3. **Section spacing.** Overview uses `gap-8` and staff Limits `gap-12`/`gap-16`.
   Suggestion: `gap-10` everywhere, unless Limits needs its extra room.
4. **Member pages repeat the title** as an h2, and Member Settings uses bordered cards.
   Suggestion: match the admin pages (no h2, plain cards), unless the member area should
   look different on purpose.
5. **Staff list** is a card with dividers and text buttons. Suggestion: a list with
   `RowActions`, like every other list.
6. **Ghost buttons pulled out to line up** (`MoreLink`, the Overview chevrons, the tracker
   page's tab bar) use negative margins. Suggestion: keep them for ghost buttons whose box
   only shows on hover, with one shared helper, and give the page shell a full-width slot
   for the tab bar.
7. **Paging.** Saved messages use "Show more", the audit logs use Newer and Older.
   Suggestion: keep both. "Show more" for feeds, pages for logs.
8. **List limits.** Trackers and Live alerts don't show "*N* of *M*" or stop at their
   limit, and Summaries has its limit written into the page. Needs one small query for
   the limits, then a shared footer.
