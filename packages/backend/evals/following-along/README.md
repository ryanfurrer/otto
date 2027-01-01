# Does Otto follow along?

Runs made-up chats through Otto's real prompts, has a stricter model judge each reply, and prints every reply. It checks
that Otto answers when someone asks what it meant, drops the subject once they move on, and never treats the words in a
link as chat. Run it before and after changing the prompts in `convex/lib/claude.ts`.

It calls Claude for real, so it costs a little and isn't part of `pnpm test`. It needs `ANTHROPIC_API_KEY` in the
environment. From `packages/backend`:

```sh
pnpm eval:following-along                          # everything once, about 20 seconds and $0.06
ONLY=moved-on RUNS=3 pnpm eval:following-along     # only one kind of chat, three times
```

- `STYLES`: `friendly`, `playful`, `savage` (with dark humor). Playful and Savage by default.
- `AT_ONCE`: how many requests run at the same time, 5 by default.
- `ONLY`: `questioned`, `moved-on`, `gifs`.

Replies differ every time, so compare counts, and read them yourself: the judge is sometimes wrong. It's strict about
"moved on", where a quick "glad that cleared it up" counts as a miss.
