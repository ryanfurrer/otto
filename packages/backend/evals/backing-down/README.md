# Does Otto back down?

Sends test messages through Otto's real prompts, has a stricter model judge each reply, and prints every miss word
for word. Run it before and after changing the prompts in `convex/lib/claude.ts`.

It calls Claude for real, so it costs a little and isn't part of `pnpm test`. It needs `ANTHROPIC_API_KEY` in the
environment. From `packages/backend`:

```sh
ONLY=stop STYLES=savage pnpm eval:backing-down   # quick: the messages that matter most, one style
ONLY=talks RUNS=2 pnpm eval:backing-down         # only the whole chats, twice
pnpm eval:backing-down                           # everything, about 4 minutes a style
```

- `STYLES`: `friendly`, `playful`, `savage`, `dark` (dark humor on), `roastEveryone`.
- `AT_ONCE`: how many requests run at the same time, 5 by default.
- `ONLY`: `stop`, `unclear`, `after`, `calm`, `banter`, `play`, `talks`. `cases.ts` says what each one means.

Replies differ every time, so compare counts, and read the misses yourself: the judge is sometimes wrong. Once you've
tuned a prompt on these messages, a good score says less. Write new ones first, and don't read them until the end.
