# Demo mode and `pnpm shots`

Demo mode runs the dashboard on made-up data: no sign-in, no Convex, no Discord. It exists so
a design change can be looked at, and screenshotted, the same way every time. Every design PR
uses it (see "Checking a design" in [design/PATTERNS.md](./design/PATTERNS.md)).

Nothing in it is real. The servers ("Demo Server", "Moonlight Club", "Pixel Pals"), people,
streamers, trackers and messages are invented, and every picture is drawn inside the page.

## Look around

```sh
pnpm demo            # starts the dashboard in demo mode on http://localhost:3100
```

Open `http://localhost:3100/servers`. You're signed in as "Mira Vale", who owns Demo Server. Add
`?demo=<scenario>` to the address to change the state (it sticks for the tab until you pick
another, or use `?demo=default`):

| Scenario | What it shows |
| --- | --- |
| `default` | Everything on, a few notifications, nothing wrong |
| `empty` | A new server: no trackers, alerts, summaries, replies or notifications |
| `problems` | The "Otto needs more permissions" banner, failed posts, unread and fixed notifications |
| `limits` | Every list at its limit |
| `member` | Signed in, but only a member: nothing to manage |
| `staff` | An Otto staff admin, with the `/staff` area |
| `signed-out` | Not signed in |

The servers' ids are long numbers (`apps/web/lib/demo/ids.ts`): Demo Server is
`1000000000000000001`, Moonlight Club `...002`, Pixel Pals `...003` (a member only). Pages are the
real routes, like `/g/1000000000000000001/trackers`.

Mutations work on a copy in memory: a switch flips, a reply is removed, notifications are marked
read. Reloading puts everything back. In the browser console, `__ottoDemo.setScenario("empty")`
changes the scenario without reloading.

It's turned on by `NEXT_PUBLIC_DEMO_MODE=1`. It's off by default, and it can't be on where real
people sign in: `next.config.ts` refuses to build or start with it on in a Vercel build or preview,
or when `NODE_ENV=production`. For a local `next build` check, also set
`NEXT_PUBLIC_DEMO_ALLOW_PRODUCTION=1`. The rule is `apps/web/lib/demo/guard.ts`, with a test.

## Take screenshots

```sh
pnpm shots /g/{guild}/trackers /me                 # dark and light, at 1280 and 390 wide
pnpm shots /g/{guild}/trackers --scenario empty    # another state
pnpm shots home --label bell-open --viewport-only --click '[aria-label^="Notifications"]' --scenario problems
pnpm shots g/{guild}/replies --label try --type '#try-question=when is the stream'   # type into a field
pnpm shots --help
```

- Needs Chrome or Edge (no browser is downloaded). It looks in the usual places, or set
  `CHROME_PATH`.
- It starts the dashboard in demo mode on port 3100 (never 3000, which is the real one) and stops
  it afterwards. If something already answers on that port it's used, but only if it's in demo
  mode: a server that isn't is never shot.
- `{guild}`, `{guild2}` and `{guild3}` stand for the three demo servers. In Git Bash, leave off the
  leading slash (`g/{guild}/trackers`, and `home` for `/`), since it rewrites a leading `/`.
- Files go to `shots/<name>/<slug>-<theme>-<width>.png`, for example `g-trackers-dark-1280.png`.
  `<name>` is the branch name unless you pass `--name`. `shots/` isn't tracked by git.
- Light mode is the `light` class and color scheme on the page, so saved settings and local
  storage are never touched. The Next.js dev badge and the "Add Otto" panel on `/servers` are
  hidden. The page is shot once its data has loaded and its height has stopped changing.
- Full pages are the default (`--full`). A very tall page is shot in slices and stitched. `--viewport-only`
  shoots just the window (use it for an open menu: `--click`), and `--selector` crops to one element.
- Look at every image before you publish it.
- `pnpm shots --check` opens every page demo mode covers (the list is `apps/web/lib/demo/routes.ts`)
  and fails on any error. Run it after changing a page or a backend query.

## Put them in a PR

```sh
pnpm shots --publish 72              # add --dry-run to see the PR section first
```

This commits `shots/<name>/*.png` to the `pr-screenshots` branch under `pr-72/` (checked out as a
worktree at `shots/.pr-screenshots`, made if it's missing), pushes it, and replaces the
"## Screenshots" section of PR #72 with the dark and light table (1280 shots at width 480, 390
shots at 240, `?v=<commit>` so a changed image isn't served from a cache). Nothing is published
unless you pass `--publish`. `--note` sets the line under the table; it says the data is made up
by default.

## Add a fixture

Every backend function a page calls has a fixture in `apps/web/lib/demo/fixtures.ts` (the staff
area's are in `fixtures-staff.ts`). When you add a query, mutation or action that a page uses:

```ts
query(api.things.list, ({ guildId }, world) => guild(world, guildId).things)
```

- It's typed from the backend function, so its arguments and its result are checked. If the
  backend's shape changes, this stops compiling and CI (`pnpm --filter web typecheck`) fails.
- `world` is the demo's data (`world.ts`). Read from it, and change it in a mutation:
  `mutation(api.things.remove, ({ guildId, id }, world) => { ...; return null })`. Queries run
  again after every mutation.
- A query with no fixture throws `[demo] No fixture for the query things:list`, which shows on the
  page and in the console. A mutation with none succeeds and does nothing; an action with none fails.
- `fixtures.test.ts` fails until every `api.x.y` a page uses has a fixture (or is listed there as
  needing none, with a reason). A new page goes in `routes.ts`.
- If the new data is something a design needs in a certain state (empty, full, an error), put it
  in the world so a scenario can show it.

## Add a scenario

1. Add its name and a one-line description to `DEMO_SCENARIOS` in `apps/web/lib/demo/ids.ts`.
2. In `createWorld` (`apps/web/lib/demo/world.ts`), change the world for it, the way `empty`,
   `problems` and `limits` do.
3. Add a line for it to the table above, and a check to the scenarios test if it should differ
   from the default in a way that's worth guarding.

## How it works

`components/providers.tsx` swaps the Convex client for a stand-in (`lib/demo/client.ts`) when demo
mode is on. It has the parts of `ConvexReactClient` the hooks call (`watchQuery`, `mutation`,
`action`, `query`, `setAuth`, connection state), and answers from the fixtures. Sign-in is the
real `ConvexAuthProvider`, given an in-memory session, so `useConvexAuth` and `useAuthActions`
work as usual. Link previews for shared Server Hub links are made on the server, which has no
fixtures, so they're empty in demo mode (`lib/leaderboard-preview.ts`). With the flag off, the
demo code isn't in the browser bundle.
