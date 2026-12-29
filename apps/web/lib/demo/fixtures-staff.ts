import { api } from "@repo/backend/convex/_generated/api"
import type { Id } from "@repo/backend/convex/_generated/dataModel"
import { AI_CHOICE_DEFAULTS, AI_FEATURES } from "@repo/backend/convex/lib/aiCost"
import { KEPT_DAYS, MIN_THEME_ANSWERS, MIN_VERSION_VOTES } from "@repo/backend/convex/lib/keptAnswers"
import { LIMIT_KEYS, LIMITS } from "@repo/backend/convex/lib/limits"

import { PEOPLE, VIEWER } from "./people"
import { action, mutation, paginate, query } from "./registry"
import type { DemoKeptAnswer, DemoWorld } from "./world"

/**
 * Fixtures for the Otto staff area (`/staff`). Only the `staff` scenario signs in as staff,
 * so everywhere else `staff.status` is empty and these pages show their "not staff" state.
 */

const DAY = 24 * 60 * 60 * 1000

const days = (world: DemoWorld, count: number) =>
  Array.from({ length: count }, (_, i) => new Date(world.now - (count - 1 - i) * DAY).toISOString().slice(0, 10))

/** A smooth-looking made-up series: `base` a day, with a weekly wobble and a slow climb. */
const series = (count: number, base: number, wobble = 0.3) =>
  Array.from({ length: count }, (_, i) =>
    Math.max(0, Math.round(base * (1 + wobble * Math.sin(i * 0.9) + i / (count * 3))))
  )

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

query(api.staff.status, (_args, world) => world.staff)

query(api.staff.home, (_args, world) => ({
  now: world.now,
  feedback: { count: 3, oldestAt: world.now - 2 * DAY, error: null, canRetry: false },
  atCap: [
    {
      guildId: "1000000000000000001",
      name: "Demo Server",
      what: "scheduled summaries",
      limitKey: "schedulesPerServer",
      used: 3,
      cap: 3,
    },
  ],
  notSetUp: [{ staffId: "demo_staff_3" as Id<"staff">, name: "Dev Patel-Ross", codeExpiresAt: world.now + 2 * DAY }],
  days: days(world, 14),
  servers: { count: 48, addedThisWeek: 3 },
  did: series(14, 220),
  summaries: series(14, 35),
  suggestions: series(14, 12),
  newestServers: [
    { guildId: "1000000000000000001", name: "Demo Server", iconUrl: undefined, addedAt: world.now - 2 * DAY },
    { guildId: "1000000000000000002", name: "Moonlight Club", iconUrl: undefined, addedAt: world.now - 4 * DAY },
    { guildId: "1000000000000000003", name: "Pixel Pals", iconUrl: undefined, addedAt: world.now - 6 * DAY },
  ],
}))
action(api.issues.refresh, () => ({ refreshed: true }))

query(api.staff.people, (_args, world) => ({
  canEdit: true,
  people: [
    {
      name: VIEWER.name,
      username: VIEWER.username,
      avatarUrl: VIEWER.avatarUrl,
      staffId: "demo_staff_1" as Id<"staff">,
      email: "owner@demo.invalid",
      role: "owner" as const,
      isMe: true,
      canManage: false,
      ready: true,
      invited: false,
      codeExpiresAt: null,
      isOwner: true,
    },
    {
      name: PEOPLE[1].name,
      username: PEOPLE[1].username,
      avatarUrl: PEOPLE[1].avatarUrl,
      staffId: "demo_staff_2" as Id<"staff">,
      email: "editor@demo.invalid",
      role: "editor" as const,
      isMe: false,
      canManage: true,
      ready: true,
      invited: false,
      codeExpiresAt: null,
      isOwner: false,
    },
    {
      name: PEOPLE[11].name,
      username: undefined,
      avatarUrl: undefined,
      staffId: "demo_staff_3" as Id<"staff">,
      email: "viewer@demo.invalid",
      role: "viewer" as const,
      isMe: false,
      canManage: true,
      ready: false,
      invited: true,
      codeExpiresAt: world.now + 2 * DAY,
      isOwner: false,
    },
  ],
}))
mutation(api.staff.add, () => ({ code: "DEMO-CODE-0000" }))
mutation(api.staff.newSetupCode, () => ({ code: "DEMO-CODE-0000" }))
mutation(api.staff.setUp, () => ({ ok: true as const }))

query(api.staff.auditLog, ({ paginationOpts }, world) => {
  const actor = { name: VIEWER.name, username: VIEWER.username, avatarUrl: VIEWER.avatarUrl }
  const rows: [string, string | undefined][] = [
    ["limit.update", "Summaries a server can make a day: 50 to 60"],
    ["staff.add", "Dev Patel-Ross (viewer@demo.invalid) as viewer"],
    ["ai.model", "AI answers: claude-haiku-5-5 (low) to claude-sonnet-5-5 (low)"],
    ["staff.role", "Juno Okafor: viewer to editor"],
  ]
  return paginate(
    rows.map(([action, details], i) => ({
      id: `demo_staffaudit_${i}` as Id<"staffAudit">,
      action,
      details,
      at: world.now - (i + 1) * 9 * 60 * 60 * 1000,
      actor,
    })),
    paginationOpts
  )
})

query(api.staff.usage, (_args, world) => {
  const names: [string, number][] = [
    ["save", 40],
    ["ai answer", 55],
    ["summary", 30],
    ["scheduled summary", 14],
    ["reminder", 26],
    ["live alert", 18],
    ["saved reply", 70],
    ["ask otto", 6],
    ["command:tracker", 48],
    ["command:summarize", 21],
    ["app:Summarize from here", 12],
    ["mention:help", 9],
  ]
  return {
    days: days(world, 30),
    features: names
      .map(([feature, base]) => {
        const daily = series(30, base)
        return { feature, today: daily[29], week: sum(daily.slice(23)), month: sum(daily), daily }
      })
      .sort((a, b) => b.month - a.month),
  }
})

query(api.staff.aiSpend, (_args, world) => ({
  month: new Date(world.now).toISOString().slice(0, 7),
  total: 18.42,
  lastMonthTotal: 15.1,
  budget: 40,
  alertShare: 0.8,
  alerted: false,
  rows: [
    {
      feature: "aiAnswer" as const,
      label: AI_FEATURES.aiAnswer,
      model: "claude-haiku-5-5",
      calls: 1840,
      inputTokens: 2_900_000,
      outputTokens: 310_000,
      cost: 9.86,
    },
    {
      feature: "summary" as const,
      label: AI_FEATURES.summary,
      model: "claude-sonnet-5-5",
      calls: 420,
      inputTokens: 1_600_000,
      outputTokens: 120_000,
      cost: 5.1,
    },
    {
      feature: "scheduledSummary" as const,
      label: AI_FEATURES.scheduledSummary,
      model: "claude-sonnet-5-5",
      calls: 160,
      inputTokens: 700_000,
      outputTokens: 52_000,
      cost: 2.31,
    },
    {
      feature: "askOtto" as const,
      label: AI_FEATURES.askOtto,
      model: "claude-haiku-5-5",
      calls: 95,
      inputTokens: 210_000,
      outputTokens: 30_000,
      cost: 0.75,
    },
    {
      feature: "aiSuggestion" as const,
      label: AI_FEATURES.aiSuggestion,
      model: "claude-haiku-5-5",
      calls: 140,
      inputTokens: 90_000,
      outputTokens: 24_000,
      cost: 0.4,
    },
  ],
}))

query(api.staff.aiSettingsView, (_args, world) => ({
  canEdit: world.staff?.role === "owner" || world.staff?.role === "admin",
  available: true,
  models: ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"] as const,
  efforts: ["low", "medium", "high"] as const,
  features: [
    {
      feature: "aiAnswer" as const,
      label: AI_FEATURES.aiAnswer,
      ...AI_CHOICE_DEFAULTS.aiAnswer,
      defaults: AI_CHOICE_DEFAULTS.aiAnswer,
    },
    {
      feature: "feedbackWriteUp" as const,
      label: AI_FEATURES.feedbackWriteUp,
      ...AI_CHOICE_DEFAULTS.feedbackWriteUp,
      defaults: AI_CHOICE_DEFAULTS.feedbackWriteUp,
    },
  ],
  monthlyBudget: 40,
  month: new Date(world.now).toISOString().slice(0, 7),
  spent: 18.42,
}))

query(api.staff.limits, () =>
  LIMIT_KEYS.map((key) => {
    const def = LIMITS[key]
    return {
      key,
      group: def.group,
      label: def.label,
      help: def.help,
      builtIn: def.default,
      unit: def.unit,
      min: def.min,
      max: def.max,
      perServer: def.perServer,
      value: def.default,
      servers:
        key === "schedulesPerServer"
          ? [{ guildId: "1000000000000000001", name: "Demo Server", iconUrl: undefined, value: 3 }]
          : [],
    }
  })
)

query(api.staff.findServers, ({ search }) =>
  [
    { guildId: "1000000000000000001", name: "Demo Server", iconUrl: undefined },
    { guildId: "1000000000000000002", name: "Moonlight Club", iconUrl: undefined },
    { guildId: "1000000000000000003", name: "Pixel Pals", iconUrl: undefined },
  ].filter((g) => g.name.toLowerCase().includes(search.trim().toLowerCase()))
)

const tally = (replies: number, up: number) => ({ replies, up, down: Math.round((replies - up) * 0.6) })

query(api.staff.ratings, (_args, world) => ({
  groups: [
    {
      feature: "ai answer",
      prompt: "answer-v3",
      model: "claude-haiku-5-5",
      month: tally(240, 205),
      week: tally(62, 55),
      lastWeek: tally(58, 47),
      lastDay: new Date(world.now).toISOString().slice(0, 10),
    },
    {
      feature: "summary",
      prompt: "summary-v2",
      model: "claude-sonnet-5-5",
      month: tally(96, 80),
      week: tally(22, 19),
      lastWeek: tally(25, 20),
      lastDay: new Date(world.now - DAY).toISOString().slice(0, 10),
    },
  ],
  notUseful: [
    {
      id: "demo_rated_1" as Id<"ratedReplies">,
      feature: "ai answer" as const,
      prompt: "answer-v3",
      guildName: "Demo Server",
      url: "https://discord.com/channels/1000000000000000001/1000000000000000512/1000000000000000901",
      postedAt: world.now - 2 * DAY,
      lastDownAt: world.now - 2 * DAY,
      up: 0,
      down: 2,
    },
  ],
}))

query(api.staff.ratingTrend, (_args, world) => {
  const weeks = Array.from({ length: 8 }, (_, i) => new Date(world.now - (7 - i) * 7 * DAY).toISOString().slice(0, 10))
  return {
    weeks,
    areas: [
      {
        key: "ai answers" as const,
        label: "AI answers" as const,
        weeks: weeks.map((_, i) => tally(40 + i * 3, 30 + i * 3)),
      },
      { key: "summaries" as const, label: "Summaries" as const, weeks: weeks.map((_, i) => tally(20 + i, 15 + i)) },
    ],
    changes: [
      {
        area: "ai answers" as const,
        day: weeks[4],
        week: weeks[4],
        prompt: "answer-v3",
        model: "claude-haiku-5-5",
        kind: "prompt" as const,
      },
    ],
  }
})

const keptItem = (item: DemoKeptAnswer) => ({
  ...item,
  id: item.id as Id<"keptAnswers">,
  deleteAt: item.keptAt + KEPT_DAYS * DAY,
})

query(api.staff.notUsefulQueue, (_args, world) => ({
  themes: world.kept.themes.map((theme) => ({
    ...theme,
    id: theme.id as Id<"answerThemes">,
    items: theme.items.map(keptItem),
  })),
  items: world.kept.items.map(keptItem),
  more: false,
  keptDays: KEPT_DAYS,
  outcomes: world.kept.outcomes,
  canFile: true,
}))

/** Close kept answers the way the backend does: a theme left with one answer goes, and that answer stands alone. */
function closeKept(world: DemoWorld, ids: string[], outcome: "fixPrompt" | "savedReply" | "ignore") {
  const { kept } = world
  const count = () => kept.items.length + kept.themes.reduce((sum, theme) => sum + theme.items.length, 0)
  const before = count()
  const stays = (item: DemoKeptAnswer) => !ids.includes(item.id)
  const themes = kept.themes.map((theme) => ({ ...theme, items: theme.items.filter(stays) }))
  const isTheme = (theme: { items: DemoKeptAnswer[] }) => theme.items.length >= MIN_THEME_ANSWERS
  kept.themes = themes.filter(isTheme)
  kept.items = [...kept.items.filter(stays), ...themes.filter((theme) => !isTheme(theme)).flatMap((theme) => theme.items)]
  const closed = before - count()
  kept.outcomes[outcome] += closed
  return closed
}

mutation(api.staff.reviewKept, ({ ids, outcome }, world) => ({ reviewed: closeKept(world, ids, outcome) }))

query(api.staff.answerVersions, (_args, world) => {
  const day = (ago: number) => new Date(world.now - ago * DAY).toISOString().slice(0, 10)
  const version = (
    prompt: string,
    model: string,
    effort: string | null,
    firstDay: string,
    lastDay: string,
    replies: number,
    up: number,
    down: number
  ) => ({ prompt, model, effort, firstDay, lastDay, replies, up, down, enough: up + down >= MIN_VERSION_VOTES })
  return {
    days: 90,
    minVotes: MIN_VERSION_VOTES,
    versions: [
      version("7be10c44", "claude-sonnet-5-5", null, day(6), day(0), 21, 11, 6),
      version("a3f9c2d1", "claude-haiku-5-5", "low", day(40), day(0), 188, 150, 31),
      version("5d20b8e7", "claude-haiku-5-5", "low", day(88), day(41), 96, 61, 24),
    ],
  }
})

query(api.issues.list, (_args, world) => ({
  configured: true,
  canFile: true,
  refreshedAt: world.now - 10 * 60 * 1000,
  error: null,
  issues: [
    ["FB-201", "Let managers pick a color for each tracker", "Todo", "unstarted", 3, "Medium", "improvement"],
    ["FB-198", "Leaderboard link previews cut off long names", "In Progress", "started", 2, "High", "bug"],
    ["FB-190", "Add a weekly digest of new members", "In Review", "started", 3, "Medium", "idea"],
    ["FB-180", "Saved replies: allow images", "Done", "completed", 4, "Low", "improvement"],
  ].map(([identifier, title, stateName, stateType, priority, priorityLabel, label], i) => ({
    id: ("demo_issue_" + i) as Id<"linearIssues">,
    url: "https://linear.app/demo/issue/" + identifier,
    updatedAt: world.now - (i + 1) * DAY,
    title: title as string,
    issueId: "demo-issue-" + i,
    identifier: identifier as string,
    stateName: stateName as string,
    stateType: stateType as string,
    priority: priority as number,
    priorityLabel: priorityLabel as string,
    labels: [{ name: label as string, color: "#6e56cf" }],
  })),
}))
action(api.issues.create, ({ title, closes }, world) => {
  if (closes) closeKept(world, closes, "fixPrompt")
  return { identifier: "FB-999", title, url: "https://linear.app/demo/issue/FB-999" }
})
