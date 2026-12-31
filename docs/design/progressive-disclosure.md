# Progressive disclosure

Showing what someone needs to decide now, and folding the rest where they can find it. One branch
covers every item below, and it ships once the owner is happy with all of them.

## The rule being tested

Show what the thing needs to exist. Fold the rest behind its current value, so nobody has to open
a fold to know what's in it.

It aims at three problems: pages feel busy, creating things feels like work, and new admins get lost.

## Items

| # | Item | State |
| --- | --- | --- |
| 1 | New and Edit reply dialog | Picked: the conversation from In Discord, with the rows from Lines |
| 2 | Saved replies list rows | Picked: Opens, with only the switch on phones |
| 3 | Settings, AI tab | Built: one fold instead of four. No picker, since the tab was already short |
| 4 | Otto's help message in Discord | Picked: one line each, with buttons |

## 1. The reply dialog

A reply needs a phrase and an answer. The dialog showed seven groups of controls for a new reply,
and up to 13 with every option on.

| Option | What shows first | Height, new reply | Height, busiest demo reply |
| --- | --- | --- | --- |
| Current | Everything | 832px | 1,663px |
| Lines | Phrase, reply, and a line per topic with its value | 569px | 721px |
| One line | Phrase, reply, and one summary with an Options button | 469px | 529px |
| In Discord | The conversation itself, with settings opening from their values | 511px | 547px |

Measured in the content of the dialog at 1280 by 800, on demo data. Height shows how much there is to
take in, not whether people find things, so it can't pick the winner alone.

**Picked on 2026-12-31: a mix.** The conversation from In Discord on top, then the rows from Lines. It's
703px tall for the busiest reply. The setting buttons in In Discord weren't clear: with no label, a value
like "Anyone" doesn't say what it answers.

All three new options also:
- name the reply after its first phrase unless someone types a name
- leave out the On switch, since the list row has one
- say what's missing beside the button

## 2. The saved replies list

People come to this list to find a reply, turn it on or off, or edit it. Each row showed up to 20 phrases,
the reply, how many variations it has, its timing and its channels.

| Option | What a row shows | List height, desktop | List height, 390px phone |
| --- | --- | --- | --- |
| Current | Everything, with phrases as chips | 639px | 894px |
| Quiet | Name and reply, and a line only when something's unusual | 460px | 476px |
| Opens | Name and reply. A tap opens the rest | 494px | 494px |
| Script (the departure) | What people say and what Otto answers, with no name or box | 414px | 700px |

Measured on the five demo replies. The new options use the planned list row pattern: Edit on the row,
Delete in the menu.

**Picked on 2026-12-31: Opens.** It's clean up front, and easy to expand when someone needs more
and close when they don't. Otto does so much that it can overwhelm, so anything that eases that counts.

**Revisited for phones.** On a real phone the row felt wrong: the switch, Edit and the menu side by side look
unbalanced, a heavy filled block and then two thin icons. Desktop stays as it was.

| Option on phones | What the closed row has | Edit |
| --- | --- | --- |
| Before | Switch, Edit, menu | One tap |
| Switch | Switch | Open the row, then a labelled button |
| Menu | Switch, menu | Open the menu, then Edit |
| Bare (the departure) | Nothing | Open the row, then a labelled button. The switch is in there too |

**Picked on 2026-12-31: Switch.**

At 320px with 150% text, three controls covered the reply's name. With only the switch, the name wraps beside it.

## 3. The AI tab in Settings

Six switches, each with a sentence or two. Four ended in a "Details" link, so the word was on the page four
times and never said what was behind it: what goes to Anthropic, what's kept, and the limits.

Now one row at the end, "What Otto sends and keeps", lists it all by setting. Someone deciding whether to
trust AI reads one thing, not four. Cut, since other pages say it: how to post summaries on a schedule.

## 4. Otto's help message in Discord

"@Otto help" posted up to eight sections in the channel, admin commands included, for everyone.

| Option | What the message shows |
| --- | --- |
| Before | Everything |
| One line each | The one thing to try per topic. A button explains the rest, only to whoever taps it |
| Pick a topic | A sentence and a menu of topics |
| Just talk to Otto (the departure) | Examples to say, and a button for everything |

**Picked on 2026-12-31: one line each.** The admin button only shows when a server admin asked, and the
bot checks whoever taps it, so other members in the channel can't open it.

## What we learned

Add to this after each item: what we expected, what happened, and what to do differently. A lesson
that holds for a second item moves to [PATTERNS.md](PATTERNS.md).

- **A fold must not hide a problem.** If something inside stops the form from saving, the closed line
  says so in place of its value.
- **A value needs its label.** We expected icons and values to be enough, since they took the least room.
  They weren't clear. The shortest layout lost to the one that could be read.
- **Put the choice that asks for more first.** Picking "Chosen members" opened the member picker under
  the fold. "Who it answers" now comes before "Which messages".
- **Compare parts, not only whole designs.** The best answer was the top of one option and the bottom of
  another. Ask about the parts from the start.
- **Opening isn't enough: it has to be seen.** On a phone, a row near the bottom opened under the Save
  button, so it looked like nothing happened. We had only checked that the row didn't move. Now the page
  scrolls along as it opens (`useRevealGrowth`). Test every opening part at a real phone browser's height
  (390 by 664), not a tall window.
- **No sideways scroll doesn't mean it fits.** The switch covered a name while the page's width was fine.
  Measure whether neighbors overlap, at 320px with 150% text, for every option before it's shown.
- **A screenshot can't show a page zoom.** Fields under 16px zoom the page on iPhones. We found it on a
  real phone, so now it's one rule in `globals.css` for every field.
- **Name a fold for what's in it.** "Details" four times said nothing. One named fold is quieter and easier
  to find.
- **Look at a pick on a real phone before calling it done.** Opens won on what it hides and shows, and
  measured well, but its controls felt wrong in the hand.
- **Hold the top edge still.** A centered dialog grows both ways when a part opens, which moves the
  thing just clicked. `DialogContent anchor="top"` keeps it in place.
- **Test the longest value first.** "Every time, then rests 10 minutes after 5 replies" was cut off in
  the first version of Lines, which defeats the point of showing it.
- **Moving things around moves the first focus too.** With the conversation on top, the dialog opened with
  "Suggest with AI" focused, so a stray Enter would ask the AI. Now it opens in the phrase box, or on the
  dialog itself on phones, which keeps the keyboard down.
