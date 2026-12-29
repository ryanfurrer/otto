/**
 * Made-up ids the demo world uses. No imports, so `scripts/shots.mjs` can read it too.
 * They look like Discord ids (long digit strings) so nothing treats them oddly.
 */
export const DEMO_IDS = {
  /** "Demo Server": the viewer is its owner. Has the most data. */
  guild: "1000000000000000001",
  /** "Moonlight Club": the viewer manages it through a role, and it has less in it. */
  guild2: "1000000000000000002",
  /** "Pixel Pals": the viewer is only a member. */
  guild3: "1000000000000000003",
  /** The signed-in person ("Mira Vale"). */
  viewer: "1000000000000000100",
} as const

/** What `?demo=<name>` can ask for. The first is the default. */
export const DEMO_SCENARIOS = {
  default: "Everything on, a few notifications, nothing wrong.",
  empty: "A new server: no trackers, alerts, summaries, replies or notifications.",
  problems: "The permissions banner, failed posts, and unread and fixed notifications.",
  limits: "Every list at its limit.",
  member: "Signed in, but only a member: no servers to manage.",
  staff: "An Otto staff admin, with the staff area.",
  "staff-empty": "An Otto staff admin, with no Not-useful answers waiting for review.",
  "signed-out": "Not signed in.",
} as const

export type DemoScenario = keyof typeof DEMO_SCENARIOS
export const DEMO_SCENARIO_NAMES = Object.keys(DEMO_SCENARIOS) as DemoScenario[]
