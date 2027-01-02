# Does Otto follow along?

Runs made-up chats through Otto's real prompts, has a stricter model judge each reply, and prints every reply. It checks
that Otto answers when someone asks what it meant, drops the subject once they move on, never treats the words in a link
as chat, answers a simple question without thinking aloud, counts votes right, and talks like someone in the chat. Run it before and after changing the prompts in `convex/lib/claude.ts`.

It calls Claude for real, so it costs a little and isn't part of `pnpm test`. It needs `ANTHROPIC_API_KEY` in the
environment. From `packages/backend`:

```sh
pnpm eval:following-along                          # everything once, about 20 seconds and $0.06
ONLY=moved-on RUNS=3 pnpm eval:following-along     # only one kind of chat, three times
ONLY=simple RUNS=2 pnpm eval:following-along       # the quick check for thinking aloud, about $0.015
```

- `STYLES`: `friendly`, `playful`, `savage` (with dark humor), `casual` (Friendly with a manager's description). Playful and Savage by default.
- `AT_ONCE`: how many requests run at the same time, 5 by default.
- `EFFORT`: how much effort Claude puts in, like `medium`. The default is the app's own.
- `ONLY`: `questioned`, `moved-on`, `gifs`, `simple`, `counting`, `fitting-in`, `conversations`.

`simple` needs no judge. It fails when a reply changes its mind partway ("wait, no") or says "I asked" about someone
else's message, and it counts wrong answers and replies that show their working. Run it after any change to the answer
prompt, the chat's layout or the model.

`counting` needs no judge either. It asks who picked what, with ties, a changed vote and someone voting twice.
`fitting-in` marks a reply that explains something nobody asked about, sounds like a helper, or leaves out a fact they
needed.
`conversations` plays whole chats, with Otto's own replies fed back in. It catches what single replies hide: repeating
itself, losing the thread, refusing without giving anything, or picking a side once pushed.

Replies differ every time, so compare counts, and read them yourself: the judge is sometimes wrong. It's strict about
"moved on", where a quick "glad that cleared it up" counts as a miss.
