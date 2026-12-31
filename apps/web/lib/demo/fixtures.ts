import { api } from "@repo/backend/convex/_generated/api"
import type { Id } from "@repo/backend/convex/_generated/dataModel"
import { AI_PART_KEYS, aiChoices, aiSettings, aiUndecided } from "@repo/backend/convex/lib/aiFeatures"
import { bucketForDate, bucketLabel, localDate, type Period } from "@repo/backend/convex/lib/periods"

import { action, DemoError, mutation, paginate, query } from "./registry"
import type { Tracker } from "./types"
import { avatar, PEOPLE, VIEWER } from "./people"
import type { DemoGuild, DemoMatchup, DemoWorld } from "./world"

/**
 * A fixture for every backend function the dashboard's pages call, except the staff
 * area's (`fixtures-staff.ts`). See `registry.ts` for how they're typed, and
 * `docs/demo-mode.md` for how to add one.
 *
 * A fixture is a function of the demo world, so a mutation can change what a query
 * returns next. Keep them short: the point is a page that looks full, not a backend.
 */

// ------------------------------------------------------------------ helpers

const MINUTE = 60_000

/** The server a page asked for. An unknown id is a typo in the URL, so say so. */
export function guild(world: DemoWorld, guildId: string): DemoGuild {
  const found = world.guilds.find((g) => g.guildId === guildId)
  if (!found) {
    const known = world.guilds.map((g) => `${g.name}: ${g.guildId}`).join(", ")
    throw new DemoError(`No demo server with id ${guildId}. The demo servers are ${known}.`)
  }
  return found
}

const managed = (world: DemoWorld) => world.guilds.filter((g) => g.canManage)

const PERIOD_SCALE: Record<Period, number> = { all: 1, year: 0.8, month: 0.34, week: 0.12, day: 0.03 }
const TRACKER_BASE = [140, 360, 90, 40, 120, 40]
/** Trackers whose order is flipped, so the people with the most kudos have the fewest penalties. */
const FLIPPED = [3, 5]
/** The signed-in person does better on some trackers than others, so ranks differ. */
const VIEWER_BOOST = [1, 2.1, 0.6, 2.4, 1.3]

/** How many times each person counted on a tracker in a period, most first. Only a few people count in a day. */
function standings(g: DemoGuild, t: Tracker, period: Period) {
  const base = TRACKER_BASE[g.trackers.indexOf(t)] ?? 50
  const flipped = FLIPPED.includes(g.trackers.indexOf(t))
  return g.people
    .map((person, i) => {
      const { weight } = flipped ? g.people[g.people.length - 1 - i] : person
      const boost = person.id === VIEWER.id ? (VIEWER_BOOST[g.trackers.indexOf(t)] ?? 1) : 1
      return { person, count: Math.max(1, Math.round(base * weight * boost * PERIOD_SCALE[period])) }
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, period === "day" ? 3 : undefined)
}

const publicTracker = (t: Tracker) => ({
  key: t.key,
  name: t.name,
  description: t.description,
  kind: t.kind,
  emojiDisplay: t.emojiDisplay,
  emojiImageUrl: t.emojiImageUrl,
  emojis: t.emojis,
  showTopReactors: t.showTopReactors,
  showTopSounds: t.kind === "soundboard",
})

type Lead = { side: "first" | "second" | null; lead: number }

function leadOf(first: number, second: number, secondWeight: number): Lead {
  const difference = first - second * secondWeight
  return { side: difference > 0 ? "first" : difference < 0 ? "second" : null, lead: Math.abs(difference) }
}

const matchupTracker = (g: DemoGuild, trackerId: string) => g.trackers.find((t) => t._id === trackerId)

function publicMatchup(g: DemoGuild, m: DemoMatchup) {
  const side = (trackerId: string) => {
    const t = matchupTracker(g, trackerId)
    if (!t) throw new DemoError(`${m.name} uses a tracker that isn't in the demo.`)
    return { key: t.key, name: t.name, emojiDisplay: t.emojiDisplay, emojiImageUrl: t.emojiImageUrl }
  }
  return {
    key: m.key,
    name: m.name,
    description: m.description,
    emojiDisplay: m.emojiDisplay,
    emojiImageUrl: m.emojiImageUrl,
    secondWeight: m.secondWeight,
    first: side(m.firstTrackerId),
    second: side(m.secondTrackerId),
  }
}

const shownMatchups = (g: DemoGuild) =>
  g.matchups.filter(
    (m) => m.enabled && [m.firstTrackerId, m.secondTrackerId].every((t) => matchupTracker(g, t)?.enabled)
  )

/** Where everyone lands between two trackers in a period, biggest lead first on each side. */
function matchupBoard(
  g: DemoGuild,
  m: Pick<DemoMatchup, "firstTrackerId" | "secondTrackerId" | "secondWeight">,
  period: Period,
  limit: number
) {
  const countsOf = (trackerId: string) => {
    const t = matchupTracker(g, trackerId)
    return new Map((t ? standings(g, t, period) : []).map((s) => [s.person.id, s.count]))
  }
  const first = countsOf(m.firstTrackerId)
  const second = countsOf(m.secondTrackerId)
  const people = g.people
    .filter((p) => first.has(p.id) || second.has(p.id))
    .map((person) => {
      const counts = { first: first.get(person.id) ?? 0, second: second.get(person.id) ?? 0 }
      return { person, ...counts, ...leadOf(counts.first, counts.second, m.secondWeight) }
    })
    .sort((a, b) => b.lead - a.lead)
  const sideOf = (side: "first" | "second", weight: number) => {
    const total = people.reduce((sum, p) => sum + p[side], 0)
    const on = people.filter((p) => p.side === side)
    return {
      total,
      points: total * weight,
      members: on.length,
      entries: on.slice(0, limit).map((p) => ({
        rank: on.findIndex((x) => x.lead === p.lead) + 1,
        userId: p.person.id,
        displayName: p.person.name,
        username: p.person.username,
        avatarUrl: p.person.avatarUrl,
        first: p.first,
        second: p.second,
        lead: p.lead,
      })),
    }
  }
  return {
    first: sideOf("first", 1),
    second: sideOf("second", m.secondWeight),
    even: people.filter((p) => p.side === null).length,
  }
}

/** The sounds on the demo soundboard, most played first, with each one's share of the plays. */
const DEMO_SOUNDS = [
  { id: "1000000000000000701", name: "airhorn", emoji: "📣", share: 0.34 },
  { id: "1000000000000000702", name: "sad trombone", emoji: "🎺", share: 0.22 },
  { id: "1", name: "quack", emoji: "🦆", share: 0.17 },
  { id: "1000000000000000703", name: "rimshot", emoji: undefined, share: 0.11 },
  { id: "other", name: "Sounds from other servers", emoji: undefined, share: 0.08 },
]

function bucketOf(world: DemoWorld, g: DemoGuild, period: Period, date?: string) {
  const day = date ? undefined : localDate(world.now, g.settings.timezone)
  const bucket = date ?? bucketForDate(period, day!, g.settings.weekStart)
  return { bucket, label: bucketLabel(period, bucket) }
}

/** Apply the fields an update sent. Missing and `undefined` ones are left alone. */
function patch<T extends object>(target: T, changes: Record<string, unknown>, skip: string[] = []) {
  for (const [key, value] of Object.entries(changes)) {
    if (value !== undefined && !skip.includes(key) && key !== "bot" && key !== "guildId") {
      ;(target as Record<string, unknown>)[key] = value
    }
  }
}

let counter = 0
const newId = (prefix: string) => `demo_${prefix}_${Date.now().toString(36)}_${counter++}`

const emojiFromText = (text: string) => {
  const custom = /^<a?:(\w+):(\d+)>$/.exec(text.trim())
  return custom ? { emoji: custom[2], emojiDisplay: text.trim() } : { emoji: text.trim(), emojiDisplay: text.trim() }
}

// ------------------------------------------------------------------ account

query(api.auth.isAuthenticated, (_args, world) => world.signedIn)

query(api.users.me, (_args, world) => (world.signedIn ? world.viewer : null))

query(api.member.theme, (_args, world) => (world.signedIn ? { theme: world.theme } : null))
mutation(api.member.setTheme, ({ theme }, world) => {
  world.theme = theme
  return null
})

query(api.member.settings, (_args, world) => (world.signedIn ? world.memberSettings : null))
mutation(api.member.updateSettings, (changes, world) => {
  patch(world.memberSettings, changes)
  if (changes.timezone !== undefined) world.memberSettings.timezoneSource = changes.timezone === null ? null : "chosen"
  return null
})
// null means nothing changed, so the page doesn't say "Your timezone is ...".
mutation(api.member.adoptDeviceTimezone, () => null)

query(api.member.favorites, (_args, world) => world.favorites)
mutation(api.member.setFavorite, ({ guildId, favorite }, world) => {
  world.favorites = favorite
    ? [...new Set([...world.favorites, guildId])]
    : world.favorites.filter((id) => id !== guildId)
  return null
})
mutation(api.member.setMode, ({ mode }, world) => {
  world.viewer.mode = mode
  return null
})
mutation(api.member.setLastGuild, () => null)

// ------------------------------------------------------------------ servers

query(api.access.myServers, (_args, world) =>
  world.guilds.map((g) => ({
    guildId: g.guildId,
    name: g.name,
    iconUrl: g.iconUrl,
    canManage: g.canManage,
    hubOpen: g.hubOpen,
    favorite: world.favorites.includes(g.guildId),
  }))
)

query(api.access.managedGuilds, (_args, world) =>
  managed(world).map((g) => ({ guildId: g.guildId, name: g.name, iconUrl: g.iconUrl }))
)

query(api.access.manageHome, (_args, world) => {
  const first = managed(world)[0]
  return first ? { checked: true, guildId: first.guildId } : null
})

action(api.access.myGuilds, (_args, world) =>
  world.guilds.map((g) => ({
    guildId: g.guildId,
    name: g.name,
    iconUrl: g.iconUrl,
    canManage: g.canManage,
    isAdmin: g.isAdmin,
    leaderboardVisibility: g.settings.leaderboardVisibility,
  }))
)

action(api.access.refreshGuild, ({ guildId }, world) => {
  const g = guild(world, guildId)
  return { isMember: true, canManage: g.canManage, isAdmin: g.isAdmin }
})

action(api.access.guildResources, ({ guildId }, world) => guild(world, guildId).resources)

query(api.guilds.joined, ({ guildId }, world) => world.guilds.some((g) => g.guildId === guildId))

query(api.serverList.addable, (_args, world) =>
  world.signedIn
    ? {
        fetchedAt: world.now,
        guilds: [
          { id: "1000000000000000801", name: "Board Game Barn" },
          { id: "1000000000000000802", name: "Night Owls" },
        ],
      }
    : null
)
mutation(api.serverList.begin, () => null)
action(api.serverList.complete, (_args, world) => ({ count: world.guilds.length }))
action(api.serverList.completeInstall, () => null)

// ------------------------------------------------------------------ settings

query(api.guilds.getSettings, ({ guildId }, world) => {
  const g = guild(world, guildId)
  return { ...g.settings, ...aiSettings(g.ai), viewer: { discordId: world.viewer.discordId, isAdmin: g.isAdmin } }
})

mutation(api.guilds.updateSettings, ({ guildId, publicLeaderboard, ...changes }, world) => {
  const g = guild(world, guildId)
  for (const key of ["aiFeatures", ...AI_PART_KEYS] as const) {
    if (changes[key] !== undefined) g.ai = { ...aiChoices(g.ai), [key]: changes[key] }
  }
  patch(g.settings, changes)
  if (publicLeaderboard !== undefined) g.settings.leaderboardVisibility = publicLeaderboard ? "public" : "managers"
  return { changed: true }
})

query(api.guilds.listLimits, ({ guildId }, world) => guild(world, guildId).limits)

query(api.guilds.permissionNotices, ({ guildId }, world) => guild(world, guildId).missingPermissions)

query(api.postFailures.list, ({ guildId, feature }, world) =>
  guild(world, guildId).postFailures.filter((p) => !feature || p.feature === feature)
)

query(api.guilds.auditLog, ({ guildId, paginationOpts }, world) =>
  paginate(guild(world, guildId).audit, paginationOpts)
)

query(api.guildData.pendingDeletion, ({ guildId }, world) => guild(world, guildId).pendingDeletion)
mutation(api.guildData.deleteData, (_args, world) => ({ purgeAt: world.now + 30 * 24 * 60 * MINUTE }))

// ------------------------------------------------------------------ overview and leaderboards

query(api.guilds.overview, ({ guildId }, world) => {
  const g = guild(world, guildId)
  const { label } = bucketOf(world, g, "week")
  return {
    weekLabel: label,
    trackerCount: g.trackers.length,
    askAboutAi: aiUndecided(g.ai),
    boards: g.trackers
      .filter((t) => t.enabled)
      .slice(0, 3)
      .map((tracker) => ({
        tracker,
        top: standings(g, tracker, "week")
          .slice(0, 3)
          .map(({ person, count }) => ({
            count,
            userId: person.id,
            displayName: person.name,
            avatarUrl: person.avatarUrl,
          })),
      })),
    alertCount: g.streams.length,
    live: g.streams
      .filter((s) => s.source?.isLive)
      .map((s) => ({
        login: s.source!.login,
        platform: s.source!.platform,
        displayName: s.source!.displayName,
        avatarUrl: s.source!.avatarUrl,
        url: s.source!.liveUrl,
      })),
    leaderboardVisibility: g.settings.leaderboardVisibility,
    recent: g.audit.slice(0, 5).map((a) => ({
      _id: a._id,
      at: a.at,
      action: a.action,
      details: a.details,
      actor: { userId: a.actorId, displayName: a.actorName ?? "Someone", avatarUrl: a.actorAvatarUrl },
    })),
  }
})

query(api.leaderboards.get, ({ guildId, tracker: key, period, date, limit, view }, world) => {
  const g = guild(world, guildId)
  const t = g.trackers.find((x) => x.key === key)
  if (!t) throw new DemoError(`No tracker "${key}" in ${g.name}.`)
  const { bucket, label } = bucketOf(world, g, period, date)
  const multi = t.emojis.length > 1
  const rows = standings(g, t, period).slice(0, limit ?? 25)
  const showSounds = view === "sounds" && t.kind === "soundboard"
  const plays = rows.reduce((sum, r) => sum + r.count, 0)
  return {
    tracker: publicTracker(t),
    view: showSounds ? "sounds" : view === "reactors" ? "reactors" : "top",
    catchingUp: false,
    period,
    bucket,
    label,
    leaderboardVisibility: g.settings.leaderboardVisibility,
    entries: rows.map(({ person, count }, i) => ({
      rank: i + 1,
      userId: person.id,
      count,
      displayName: person.name,
      username: person.username,
      avatarUrl: person.avatarUrl,
      emojis: multi
        ? t.emojis.map((e, n) => ({
            emoji: e.emoji,
            count: n === 0 ? Math.ceil(count * 0.7) : Math.floor(count * 0.4),
          }))
        : undefined,
    })),
    sounds: showSounds
      ? DEMO_SOUNDS.slice(0, limit ?? 25).map((s, i) => ({
          rank: i + 1,
          id: s.id,
          name: s.name,
          emoji: s.emoji,
          count: Math.round(plays * s.share),
          players: rows.slice(0, 3).map(({ person, count }, n) => ({
            userId: person.id,
            displayName: person.name,
            avatarUrl: person.avatarUrl,
            count: Math.max(1, Math.round(count * s.share * (1 - n * 0.2))),
          })),
        }))
      : null,
    emojiTotals: multi
      ? t.emojis.map((e, n) => ({
          emoji: e.emoji,
          count: Math.round(rows.reduce((sum, r) => sum + r.count, 0) * (n === 0 ? 0.7 : 0.4)),
        }))
      : null,
  }
})

query(api.leaderboards.matchup, ({ guildId, matchup: key, period, date, limit }, world) => {
  const g = guild(world, guildId)
  const m = shownMatchups(g).find((x) => x.key === key)
  if (!m) throw new DemoError(`No matchup "${key}" in ${g.name}.`)
  return {
    matchup: publicMatchup(g, m),
    period,
    ...bucketOf(world, g, period, date),
    leaderboardVisibility: g.settings.leaderboardVisibility,
    ...matchupBoard(g, m, period, limit ?? 25),
  }
})

query(api.leaderboards.leaderboardGuild, ({ guildId }, world) => {
  const g = world.guilds.find((x) => x.guildId === guildId)
  if (!g) return null
  if (!world.signedIn && g.settings.leaderboardVisibility !== "public") {
    return { access: "signin" as const, visibility: g.settings.leaderboardVisibility, name: g.name, iconUrl: g.iconUrl }
  }
  return {
    access: "ok" as const,
    visibility: g.settings.leaderboardVisibility,
    guildId: g.guildId,
    name: g.name,
    iconUrl: g.iconUrl,
    timezone: g.settings.timezone,
    weekStart: g.settings.weekStart,
    trackers: g.trackers.filter((t) => t.enabled).map(publicTracker),
    matchups: shownMatchups(g).map((m) => publicMatchup(g, m)),
    canManage: g.canManage,
    viewer: world.signedIn ? { discordId: world.viewer.discordId, isMember: true } : null,
  }
})

query(api.leaderboards.userStats, ({ guildId, userId }, world) => {
  const g = guild(world, guildId)
  const person = g.people.find((p) => p.id === userId) ?? VIEWER
  return {
    userId,
    displayName: person.name,
    avatarUrl: person.avatarUrl,
    stats: g.trackers.map((t) => {
      const count = (period: Period) => standings(g, t, period).find((s) => s.person.id === person.id)?.count ?? 0
      return {
        tracker: publicTracker(t),
        counts: {
          all: count("all"),
          year: count("year"),
          month: count("month"),
          week: count("week"),
          day: count("day"),
        },
      }
    }),
    matchups: shownMatchups(g).map((m) => {
      const lead = (period: Period) => {
        const count = (trackerId: string) =>
          standings(g, matchupTracker(g, trackerId)!, period).find((s) => s.person.id === person.id)?.count ?? 0
        return leadOf(count(m.firstTrackerId), count(m.secondTrackerId), m.secondWeight)
      }
      return {
        matchup: publicMatchup(g, m),
        leads: { all: lead("all"), year: lead("year"), month: lead("month"), week: lead("week"), day: lead("day") },
      }
    }),
  }
})

// Used for link previews on the server, which can't run in demo mode's browser client.
query(api.leaderboards.preview, ({ guildId }, world) => {
  const g = guild(world, guildId)
  return { board: null, visibility: "public" as const, name: g.name, iconUrl: g.iconUrl }
})

query(api.member.home, ({ period }, world) => {
  if (!world.signedIn) return null
  const label = bucketLabel(period, bucketForDate(period, localDate(world.now, "America/Chicago"), "monday"))
  return {
    hidden: world.memberSettings.hideFromLeaderboards,
    servers: world.guilds.map((g) => {
      const base = {
        guildId: g.guildId,
        name: g.name,
        iconUrl: g.iconUrl,
        canManage: g.canManage,
        hubOpen: g.hubOpen,
        favorite: world.favorites.includes(g.guildId),
      }
      const trackers = g.trackers.filter((t) => t.enabled)
      if (trackers.length === 0) return { ...base, label: null, boards: [] }
      return {
        ...base,
        label,
        boards: trackers.map((t) => {
          const rows = standings(g, t, period)
          const index = rows.findIndex((r) => r.person.id === VIEWER.id)
          const t2 = {
            key: t.key,
            name: t.name,
            kind: t.kind,
            emojiDisplay: t.emojiDisplay,
            emojiImageUrl: t.emojiImageUrl,
          }
          return world.memberSettings.hideFromLeaderboards || index < 0
            ? { count: 0, rank: null, tracker: t2 }
            : { count: rows[index].count, rank: index + 1, tracker: t2 }
        }),
      }
    }),
  }
})

const TOP_EMOJI = [
  { emoji: "😂", display: "😂", count: 412 },
  { emoji: "❤️", display: "❤️", count: 305 },
  { emoji: "🙌", display: "🙌", count: 241 },
  { emoji: "🔥", display: "🔥", count: 188 },
  { emoji: "👀", display: "👀", count: 133 },
  { emoji: "🎉", display: "🎉", count: 96 },
]
const topEmojis = (world: DemoWorld, guildId: string, period: Period, limit?: number) => {
  const g = guild(world, guildId)
  const scale = g.trackers.length === 0 ? 0 : PERIOD_SCALE[period]
  return {
    period,
    label: bucketLabel(period, bucketForDate(period, localDate(world.now, g.settings.timezone), g.settings.weekStart)),
    emojis: TOP_EMOJI.slice(0, limit ?? 6)
      .map((e) => ({ ...e, imageUrl: undefined, count: Math.round(e.count * scale) }))
      .filter((e) => e.count > 0),
  }
}
query(api.emojiStats.top, ({ guildId, period, limit }, world) => topEmojis(world, guildId, period, limit))
query(api.emojiStats.topForManager, ({ guildId, period, limit }, world) => topEmojis(world, guildId, period, limit))

// ------------------------------------------------------------------ trackers

query(api.trackers.list, ({ guildId }, world) => guild(world, guildId).trackers)

query(api.trackers.summary, ({ guildId, trackerId }, world) => {
  const g = guild(world, guildId)
  const t = g.trackers.find((x) => x._id === trackerId)
  const rows = t ? standings(g, t, "all") : []
  return {
    total: rows.reduce((sum, r) => sum + r.count, 0),
    people: rows.length,
    emojis:
      t && t.emojis.length > 1
        ? t.emojis.map((e, n) => ({
            emoji: e.emoji,
            count: Math.round(rows.reduce((s, r) => s + r.count, 0) * (n === 0 ? 0.7 : 0.4)),
          }))
        : null,
  }
})

mutation(api.trackers.create, ({ guildId, ...input }, world) => {
  const g = guild(world, guildId)
  const emoji = emojiFromText(input.emoji ?? input.emojis?.[0] ?? "⭐")
  const created: Tracker = {
    _id: newId("tracker") as Id<"trackers">,
    key:
      input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "tracker",
    name: input.name,
    description: input.description,
    kind: input.kind ?? "reaction",
    phrase: input.phrase,
    phrases: input.phrases ?? [],
    pattern: input.pattern ?? null,
    testMessages: input.testMessages ?? [],
    emojis: (input.emojis?.length ? input.emojis : [emoji.emojiDisplay]).map(emojiFromText),
    matchCase: input.matchCase ?? false,
    countReactions: input.countReactions ?? false,
    sounds: input.sounds ?? [],
    voiceSeat: input.voiceSeat ?? null,
    ...emoji,
    emojiImageUrl: undefined,
    access: input.access ?? "everyone",
    roleIds: input.roleIds ?? [],
    allowSelf: input.allowSelf ?? false,
    pileOns: false,
    channelMode: input.channelMode ?? "all",
    channelIds: input.channelIds ?? [],
    announce: null,
    announceError: undefined,
    showTopReactors: false,
    topReactorsCatchingUp: false,
    enabled: true,
  }
  g.trackers.push(created)
  return created
})

mutation(api.trackers.update, ({ guildId, trackerId, emoji, emojis, announce, ...changes }, world) => {
  const g = guild(world, guildId)
  const t = g.trackers.find((x) => x._id === trackerId)
  if (!t) throw new DemoError("That tracker isn't in the demo.")
  patch(t, changes)
  if (announce !== undefined) t.announce = announce
  if (emojis?.length) {
    t.emojis = emojis.map(emojiFromText)
    Object.assign(t, t.emojis[0])
  } else if (emoji) {
    Object.assign(t, emojiFromText(emoji))
    t.emojis = [emojiFromText(emoji), ...t.emojis.slice(1)]
  }
  return t
})

mutation(api.trackers.remove, ({ guildId, trackerId }, world) => {
  const g = guild(world, guildId)
  g.trackers = g.trackers.filter((t) => t._id !== trackerId)
  g.matchups = g.matchups.filter((m) => m.firstTrackerId !== trackerId && m.secondTrackerId !== trackerId)
  return null
})

query(api.matchups.list, ({ guildId }, world) => {
  const g = guild(world, guildId)
  return g.matchups.map((m) => ({
    ...m,
    ...publicMatchup(g, m),
    waitingFor: [m.firstTrackerId, m.secondTrackerId]
      .map((t) => matchupTracker(g, t))
      .filter((t) => t && !t.enabled)
      .map((t) => t!.name),
  }))
})
query(api.matchups.preview, ({ guildId, ...sides }, world) => matchupBoard(guild(world, guildId), sides, "all", 3))
mutation(api.matchups.create, ({ guildId, emoji, ...input }, world) => {
  const key = input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")
  const matchupId = newId("matchup") as Id<"matchups">
  guild(world, guildId).matchups.push({
    _id: matchupId,
    key,
    name: input.name,
    description: input.description || undefined,
    emojiDisplay: emoji,
    emojiImageUrl: undefined,
    firstTrackerId: input.firstTrackerId,
    secondTrackerId: input.secondTrackerId,
    secondWeight: input.secondWeight,
    enabled: true,
  })
  return { matchupId, key }
})
mutation(api.matchups.update, ({ guildId, matchupId, emoji, ...changes }, world) => {
  const m = guild(world, guildId).matchups.find((x) => x._id === matchupId)
  if (!m) throw new DemoError("That matchup isn't in the demo.")
  patch(m, changes)
  if (emoji) m.emojiDisplay = emoji
  return null
})
mutation(api.matchups.remove, ({ guildId, matchupId }, world) => {
  const g = guild(world, guildId)
  g.matchups = g.matchups.filter((m) => m._id !== matchupId)
  return null
})

query(api.backfill.latest, ({ guildId }, world) => guild(world, guildId).backfills)
query(api.backfill.allowance, ({ guildId }, world) => {
  guild(world, guildId)
  return { perWeek: 3, left: 2, maxMessages: 20000, nextAt: null }
})
mutation(api.backfill.start, () => newId("backfill") as Id<"backfills">)
mutation(api.backfill.cancel, () => null)

// ------------------------------------------------------------------ live alerts

query(api.streams.list, ({ guildId }, world) => guild(world, guildId).streams)

action(api.streams.add, ({ guildId, url, channelId, pingRoleIds, pingRoleId, template }, world) => {
  const g = guild(world, guildId)
  const login =
    url
      .replace(/^https?:\/\/(www\.)?/, "")
      .split("/")
      .filter(Boolean)
      .pop()
      ?.replace(/^@/, "") || "demo_streamer"
  const displayName = login.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
  const platform = url.includes("youtube") ? ("youtube" as const) : ("twitch" as const)
  g.streams.push({
    _id: newId("stream") as Id<"streamSubscriptions">,
    channelId,
    pingRoleIds: pingRoleIds ?? (pingRoleId ? [pingRoleId] : []),
    template,
    createdAt: world.now,
    source: {
      platform,
      login,
      displayName,
      avatarUrl: avatar(displayName[0] ?? "S", 190),
      isLive: false,
      lastLiveAt: undefined,
      url,
      liveUrl: url,
    },
  })
  return { displayName, login, platform, alreadyFollowing: false }
})

mutation(api.streams.update, ({ guildId, subscriptionId, channelId, pingRoleIds, pingRoleId, template }, world) => {
  const s = guild(world, guildId).streams.find((x) => x._id === subscriptionId)
  if (s) {
    if (channelId) s.channelId = channelId
    if (pingRoleIds) s.pingRoleIds = pingRoleIds
    if (pingRoleId !== undefined) s.pingRoleIds = pingRoleId ? [pingRoleId] : []
    if (template !== undefined) s.template = template ?? undefined
  }
  return null
})

mutation(api.streams.remove, ({ guildId, subscriptionId }, world) => {
  const g = guild(world, guildId)
  const gone = g.streams.find((s) => s._id === subscriptionId)
  g.streams = g.streams.filter((s) => s._id !== subscriptionId)
  return { displayName: gone?.source?.displayName }
})

mutation(api.streams.moveAll, ({ guildId, channelId }, world) => {
  const g = guild(world, guildId)
  g.streams.forEach((s) => (s.channelId = channelId))
  return { moved: g.streams.length }
})

// ------------------------------------------------------------------ summaries

query(api.autoSummaries.list, ({ guildId }, world) => {
  const g = guild(world, guildId)
  return { ...g.summaries, summariesOn: aiSettings(g.ai).summaries }
})

action(
  api.autoSummaries.save,
  ({ guildId, scheduleId, channelId, postChannelIds, frequency, hour, weekday, minMessages }, world) => {
    const g = guild(world, guildId)
    const existing = g.summaries.schedules.find((s) => s._id === scheduleId)
    if (existing) {
      Object.assign(existing, {
        channelId,
        postChannelIds,
        frequency,
        hour,
        weekday,
        minMessages: minMessages ?? existing.minMessages,
      })
      return { scheduleId: existing._id }
    }
    const created = {
      _id: newId("summary") as Id<"summarySchedules">,
      channelId,
      postChannelIds,
      frequency,
      hour,
      weekday,
      minMessages: minMessages ?? 20,
      enabled: true,
      nextRunAt: world.now + 24 * 60 * MINUTE,
      running: false,
      lastRun: null,
    }
    g.summaries.schedules.push(created)
    return { scheduleId: created._id }
  }
)

mutation(api.autoSummaries.setEnabled, ({ guildId, scheduleId, enabled }, world) => {
  const s = guild(world, guildId).summaries.schedules.find((x) => x._id === scheduleId)
  if (s) s.enabled = enabled
  return null
})

mutation(api.autoSummaries.remove, ({ guildId, scheduleId }, world) => {
  const g = guild(world, guildId)
  g.summaries.schedules = g.summaries.schedules.filter((s) => s._id !== scheduleId)
  return null
})

// ------------------------------------------------------------------ saved replies

query(api.replies.list, ({ guildId }, world) => {
  const g = guild(world, guildId)
  const { aiAnswers, aiAnswersUseReplies } = aiSettings(g.ai)
  return { ...g.replies, aiAnswers, aiAnswersUseReplies }
})

mutation(
  api.replies.save,
  (
    {
      guildId,
      replyId,
      name,
      triggers,
      reply,
      alternatives,
      enabled,
      chance,
      cooldownMinutes,
      members,
      anyMessage = false,
      repliesBeforeRest,
      aiAdapts = false,
      channelMode = "all",
      channelIds = [],
    },
    world
  ) => {
    const g = guild(world, guildId)
    const existing = g.replies.replies.find((r) => r._id === replyId)
    // The server trims them and drops empty ones and repeats of the first reply.
    const extra = [...new Set((alternatives ?? []).map((t) => t.trim()))].filter((t) => t && t !== reply.trim())
    if (existing) {
      Object.assign(existing, {
        name,
        triggers,
        reply,
        alternatives: extra,
        enabled: enabled ?? existing.enabled,
        chance,
        cooldownMinutes,
        members: members ?? [],
        anyMessage,
        repliesBeforeRest,
        aiAdapts,
        channelMode,
        channelIds,
        updatedAt: world.now,
      })
      return existing._id
    }
    const created = {
      _id: newId("reply") as Id<"savedReplies">,
      name,
      triggers,
      reply,
      alternatives: extra,
      enabled: enabled ?? true,
      updatedAt: world.now,
      members: members ?? [],
      chance,
      cooldownMinutes,
      anyMessage,
      repliesBeforeRest,
      aiAdapts,
      channelMode,
      channelIds,
    }
    g.replies.replies = [created, ...g.replies.replies]
    return created._id
  }
)

mutation(api.replies.setEnabled, ({ guildId, replyId, enabled }, world) => {
  const r = guild(world, guildId).replies.replies.find((x) => x._id === replyId)
  if (r) r.enabled = enabled
  return null
})

mutation(api.replies.remove, ({ guildId, replyId }, world) => {
  const g = guild(world, guildId)
  g.replies.replies = g.replies.replies.filter((r) => r._id !== replyId)
  return null
})

action(api.replies.searchMembers, ({ query: text }) =>
  PEOPLE.filter((p) => `${p.name} ${p.username}`.toLowerCase().includes(text.trim().toLowerCase())).map((p) => ({
    userId: p.id,
    name: p.name,
    username: p.username,
    avatarUrl: p.avatarUrl,
  }))
)

// ------------------------------------------------------------------ Ask Otto and AI helpers

query(api.agent.current, ({ guildId }, world) => {
  guild(world, guildId)
  return { conversation: null, perDay: 20, usedToday: 2, nextAt: null, available: true }
})
query(api.agent.get, () => null)
mutation(api.agent.start, () => newId("conversation") as Id<"agentConversations">)

const PERSONALITY_DRAFTS = [
  "Keep it short and lowercase, with barely any punctuation. Tease people dryly, use slang like lmao, and add a skull emoji when something goes wrong.",
  "Write one line at a time, without capitals. Be dry and deadpan, swear lightly, and laugh at yourself as fast as you roast anyone else.",
]
action(api.personalityDraft.write, ({ current }) => ({
  description: PERSONALITY_DRAFTS.find((draft) => draft !== current)!,
}))
action(api.aiHelpers.replyTriggers, () => ({
  phrases: ["when's the stream", "what time is the stream", "stream today"],
}))
action(api.aiHelpers.replyVariations, () => ({
  replies: [
    "Tuesday and Thursday at 7pm Central. Come hang out! 🎮",
    "Catch us live on Tuesdays and Thursdays, 7pm Central. Changes land in #live.",
    "Stream nights are Tuesday and Thursday, 7pm Central. See you there.",
  ],
}))
action(api.aiHelpers.trackerDescription, ({ name }) => ({
  description: `Counts every time someone earns a ${name}. Totals reset each period, so there's always a new race.`,
}))
action(api.aiHelpers.trackerPattern, () => ({
  pattern: "\\b(thank(s| you)|thx)\\b",
  examples: [
    { text: "Thank you for the help!", shouldCount: true, counts: true },
    { text: "thanks a lot", shouldCount: true, counts: true },
    { text: "that is wrong", shouldCount: false, counts: false },
  ],
}))

// ------------------------------------------------------------------ notifications

const sorted = (world: DemoWorld) => [...world.notices].sort((a, b) => b.lastAt - a.lastAt)

query(api.notifications.unreadCount, (_args, world) => world.notices.filter((n) => !n.read && !n.fixed).length)
query(api.notifications.recent, (_args, world) => sorted(world).slice(0, 8))
query(api.notifications.list, ({ unreadOnly, paginationOpts }, world) =>
  paginate(
    sorted(world).filter((n) => !unreadOnly || !n.read),
    paginationOpts
  )
)
query(api.notifications.preferences, (_args, world) => (world.signedIn ? world.noticePrefs : null))

mutation(api.notifications.markRead, ({ id }, world) => {
  const n = world.notices.find((x) => x._id === id)
  if (n) n.read = true
  return null
})
mutation(api.notifications.markUnread, ({ id }, world) => {
  const n = world.notices.find((x) => x._id === id)
  if (n) n.read = false
  return null
})
mutation(api.notifications.markAllRead, (_args, world) => {
  world.notices.forEach((n) => (n.read = true))
  return null
})
mutation(api.notifications.setDm, ({ kind, on }, world) => {
  const k = world.noticePrefs.kinds.find((x) => x.kind === kind)
  if (k) k.dm = on
  return null
})

// ------------------------------------------------------------------ saved messages

query(api.saved.list, ({ guildId, search, paginationOpts }, world) => {
  const text = search?.trim().toLowerCase()
  const items = world.saved.filter(
    (m) =>
      (!guildId || m.guildId === guildId) &&
      (!text || `${m.content} ${m.authorName} ${m.guildName}`.toLowerCase().includes(text))
  )
  return paginate(items, paginationOpts)
})
mutation(api.saved.remove, ({ id }, world) => {
  world.saved = world.saved.filter((m) => m._id !== id)
  return null
})
action(api.saved.refreshMedia, () => ({ refreshed: 0, failed: 0 }))

// ------------------------------------------------------------------ feedback

query(api.feedback.filingFromDashboard, () => ({ addedToExisting: false }))
mutation(api.feedback.submitFromDashboard, () => newId("feedback") as Id<"feedback">)
