# Ratings and Not-useful answers

Otto puts 👍 Useful and 👎 Not useful buttons under its AI replies. Each server can turn them
off with the **Rating buttons** switch on Settings (on by default; the stored field is
`ratingReactions`). The code is `convex/ratings.ts` and `apps/bot/src/core/ratings.ts`.

- **Counts.** Votes are counted on the reply and per UTC day, per feature, prompt version,
  model and effort (`ratingDaily`). Who voted is forgotten 7 days after the reply was posted.
  The staff Ratings page reads the counts, never voters. The "AI answer versions" table there
  shows a Useful rate per version only after 30 votes (`MIN_VERSION_VOTES`).
- **Kept Not-useful answers (FB-131).** The same switch decides whether Otto keeps the text of
  an AI answer that gets a Not-useful vote: only AI answers (not summaries or Ask Otto drafts),
  only when the switch is on as the vote lands. `ratings.press` says `keep` on the first
  Not-useful vote; the bot then reads the answer (the message the buttons are on) and the
  question (the message Otto replied to) and sends them to `keptAnswers.keep`. Nothing is stored
  while an answer is open for voting, and nothing around the question is read: not the channel's
  messages, not the message the asker replied to. Convex strips mention tokens and the asker's
  names (`scrubText` in `lib/keptAnswers.ts`, names are sent only for that and never stored) and
  caps the question at 500 and the answer at 2,000 characters.
- **How long.** Staff review each one on the staff Ratings page (Needs prompt fix, Needs saved reply,
  Ignore). Any of the three deletes the text at once and adds to an anonymous per-day count
  (`keptAnswerOutcomes`). Unreviewed rows are deleted 30 days after they were kept
  (`keptAnswers.prune`, daily), when the last Not-useful vote comes off, and with the server's
  data (`GUILD_TABLES` in `guildData.ts`; deleting a server's data deletes them at once).
- **Where it's said.** The Rating buttons card on Settings, the Privacy Policy (AI features,
  How long we keep it), and a one-time bell notice for existing servers (`notUsefulKept`).
  Change `KEPT_DAYS` in `lib/keptAnswers.ts` and all of them follow except the Privacy Policy's
  prose, which says 30 days in words.
