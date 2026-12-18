/**
 * The pages demo mode covers: every dashboard page, with the demo scenario that signs in
 * the right person for it. `fixtures.test.ts` checks each one is a real page and that the
 * backend functions the pages call all have fixtures, and `pnpm shots --check` opens every
 * one of them in a browser and fails on any error. No imports, so `scripts/shots.mjs` reads it too.
 *
 * `{guild}` is the id of "Demo Server" (see ids.ts).
 */
export const DEMO_ROUTES: { route: string; page: string; scenario?: string }[] = [
  // Public and sign-in
  { route: "/", page: "app/page.tsx" },
  { route: "/servers", page: "app/servers/page.tsx" },
  { route: "/hub/{guild}", page: "app/hub/[guildId]/page.tsx" },
  { route: "/terms", page: "app/terms/page.tsx" },
  { route: "/privacy", page: "app/privacy/page.tsx" },
  // Manage area, for a server
  { route: "/g/{guild}", page: "app/g/[guildId]/page.tsx" },
  { route: "/g/{guild}/ask", page: "app/g/[guildId]/ask/page.tsx" },
  { route: "/g/{guild}/leaderboards", page: "app/g/[guildId]/leaderboards/page.tsx" },
  { route: "/g/{guild}/trackers", page: "app/g/[guildId]/trackers/page.tsx" },
  { route: "/g/{guild}/trackers/kudos", page: "app/g/[guildId]/trackers/[trackerKey]/page.tsx" },
  { route: "/g/{guild}/streams", page: "app/g/[guildId]/streams/page.tsx" },
  { route: "/g/{guild}/summaries", page: "app/g/[guildId]/summaries/page.tsx" },
  { route: "/g/{guild}/replies", page: "app/g/[guildId]/replies/page.tsx" },
  { route: "/g/{guild}/settings", page: "app/g/[guildId]/settings/page.tsx" },
  { route: "/g/{guild}/access", page: "app/g/[guildId]/access/page.tsx" },
  { route: "/g/{guild}/audit", page: "app/g/[guildId]/audit/page.tsx" },
  // Member area
  { route: "/me", page: "app/me/page.tsx" },
  { route: "/me/saved", page: "app/me/saved/page.tsx" },
  // Account settings
  { route: "/account", page: "app/account/page.tsx" },
  { route: "/account/notifications", page: "app/account/notifications/page.tsx" },
  // Otto staff area
  { route: "/staff", page: "app/staff/page.tsx", scenario: "staff" },
  { route: "/staff/audit", page: "app/staff/audit/page.tsx", scenario: "staff" },
  { route: "/staff/issues", page: "app/staff/issues/page.tsx", scenario: "staff" },
  { route: "/staff/limits", page: "app/staff/limits/page.tsx", scenario: "staff" },
  { route: "/staff/people", page: "app/staff/people/page.tsx", scenario: "staff" },
  { route: "/staff/ratings", page: "app/staff/ratings/page.tsx", scenario: "staff" },
  { route: "/staff/usage", page: "app/staff/usage/page.tsx", scenario: "staff" },
]
