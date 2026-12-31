import type { Id, TableNames } from "@repo/backend/convex/_generated/dataModel"
import type { AiSettings, StoredAi } from "@repo/backend/convex/lib/aiFeatures"
import { KEPT_DAYS } from "@repo/backend/convex/lib/keptAnswers"
import { OTTO_PERMISSIONS } from "@repo/backend/convex/lib/permissions"
import { buildNotice, noticeHref, type NoticeData, type NoticeKind } from "@repo/backend/convex/lib/notifications"

import { DEMO_IDS, type DemoScenario } from "./ids"
import { avatar, customEmojiImage, PEOPLE, serverIcon, VIEWER, type Person } from "./people"
import type {
  AuditEntry,
  Backfill,
  Limits,
  Matchup,
  MemberSettings,
  Notice,
  NoticePrefs,
  PermissionNotice,
  PostFailure,
  Replies,
  Resources,
  SavedMessage,
  Settings,
  StaffStatus,
  Streams,
  SummaryList,
  Tracker,
} from "./types"

/**
 * The demo world: what a signed-in person sees, as plain data. `createWorld(scenario)`
 * builds a fresh copy, so a mutation can change it (a switch flips, a reply is removed)
 * without touching the next page load. The fixtures (`fixtures.ts`) read from it.
 */

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const id = <T extends TableNames>(value: string) => value as Id<T>
const tid = (n: number) => `demo_tracker_${n}` as Id<"trackers">

/** A matchup as it's stored. The fixtures fill in its two trackers, so renaming one shows everywhere. */
export type DemoMatchup = Omit<Matchup, "first" | "second" | "waitingFor">

export type DemoGuild = {
  guildId: string
  name: string
  iconUrl: string
  canManage: boolean
  isAdmin: boolean
  hubOpen: boolean
  settings: Omit<Settings, "viewer" | keyof AiSettings>
  /** What the server picked, the way the backend stores it. Empty = nobody has chosen. */
  ai: StoredAi
  limits: Limits
  trackers: Tracker[]
  matchups: DemoMatchup[]
  /** How many of each tracker's counts one person has, as a share of the top person's. */
  people: Person[]
  streams: Streams
  summaries: SummaryList
  replies: Replies
  audit: AuditEntry[]
  postFailures: PostFailure[]
  missingPermissions: PermissionNotice[]
  backfills: Backfill[]
  resources: Resources
  pendingDeletion: null
}

/** A Not-useful AI answer waiting for review on the staff Ratings page. Made up, like everything here. */
export type DemoKeptAnswer = {
  id: string
  guildName: string
  question: string
  answer: string
  prompt: string
  model: string
  effort: string | null
  keptAt: number
  url: string | null
}

export type DemoWorld = {
  scenario: DemoScenario
  now: number
  signedIn: boolean
  viewer: { discordId: string; username: string; name: string; avatarUrl: string; mode: "member" | "manage" | null }
  staff: StaffStatus | null
  /** The staff Ratings page's review queue, and how many were closed each way in the last 30 days. */
  kept: {
    themes: { id: string; title: string; problem: string; fix: string; items: DemoKeptAnswer[] }[]
    items: DemoKeptAnswer[]
    outcomes: { fixPrompt: number; savedReply: number; ignore: number; expired: number }
  }
  theme: "system" | "light" | "dark" | null
  memberSettings: MemberSettings
  favorites: string[]
  guilds: DemoGuild[]
  notices: Notice[]
  noticePrefs: NoticePrefs
  saved: SavedMessage[]
}

// ------------------------------------------------------------------ resources

const channel = (
  n: number,
  name: string,
  type: number,
  parentId: string | null,
  position: number,
  postable = true
) => ({
  id: `10000000000000005${String(n).padStart(2, "0")}`,
  name,
  type,
  parentId,
  position,
  postable,
})

function resourcesFor(guildId: string): Resources {
  const cat = (n: number, name: string, position: number) => channel(n, name, 4, null, position, false)
  const info = cat(0, "Info", 0)
  const chat = cat(1, "Chat", 1)
  const voice = cat(2, "Voice", 2)
  const text = [
    channel(10, "welcome", 0, info.id, 0),
    channel(11, "announcements", 5, info.id, 1),
    channel(12, "general", 0, chat.id, 0),
    channel(13, "highlights", 0, chat.id, 1),
    channel(14, "live", 0, chat.id, 2),
    channel(15, "bot-commands", 0, chat.id, 3),
    channel(16, "otto-notices", 0, chat.id, 4),
  ]
  const lounge = channel(20, "Lounge", 2, voice.id, 0, false)
  const games = cat(4, "Game nights", 3)
  const party = [channel(21, "Squad", 2, games.id, 0, false), channel(22, "Duos", 2, games.id, 1, false)]
  const all = [info, chat, voice, games, ...text, lounge, ...party]
  return {
    channels: text,
    allChannels: all.map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      parentId: c.parentId,
      position: c.position,
      readable: true,
      everyoneCanView: c.name !== "otto-notices",
    })),
    roles: [
      { id: `${guildId}0001`, name: "Moderators", color: 0x3498db, position: 6, managed: false },
      { id: `${guildId}0002`, name: "Streamers", color: 0x9b59b6, position: 5, managed: false },
      { id: `${guildId}0003`, name: "Regulars", color: 0x2ecc71, position: 4, managed: false },
      { id: `${guildId}0004`, name: "Early birds", color: 0xf1c40f, position: 3, managed: false },
      { id: `${guildId}0005`, name: "Otto", color: 0, position: 2, managed: true },
    ],
    emojis: [
      {
        id: "1000000000000000601",
        name: "blobwave",
        animated: false,
        imageUrl: customEmojiImage("W", 30),
        display: "<:blobwave:1000000000000000601>",
      },
      {
        id: "1000000000000000602",
        name: "cheers",
        animated: false,
        imageUrl: customEmojiImage("C", 200),
        display: "<:cheers:1000000000000000602>",
      },
      {
        id: "1000000000000000603",
        name: "pixelheart",
        animated: false,
        imageUrl: customEmojiImage("H", 340),
        display: "<:pixelheart:1000000000000000603>",
      },
    ],
  }
}

// ------------------------------------------------------------------ trackers

const unicode = (e: string) => ({ emoji: e, emojiDisplay: e })

function tracker(n: number, key: string, name: string, emoji: string, rest: Partial<Tracker> = {}): Tracker {
  return {
    _id: tid(n),
    key,
    name,
    description: undefined,
    kind: "reaction",
    phrase: undefined,
    phrases: [],
    pattern: null,
    testMessages: [],
    emojis: [unicode(emoji)],
    matchCase: false,
    countReactions: false,
    sounds: [],
    voiceSeat: null,
    emoji,
    emojiDisplay: emoji,
    emojiImageUrl: undefined,
    access: "everyone",
    roleIds: [],
    allowSelf: false,
    pileOns: false,
    channelMode: "all",
    channelIds: [],
    announce: null,
    announceError: undefined,
    showTopReactors: false,
    topReactorsCatchingUp: false,
    enabled: true,
    ...rest,
  }
}

function trackersFor(guildId: string): Tracker[] {
  const ch = (n: number) => `10000000000000005${String(n).padStart(2, "0")}`
  return [
    tracker(1, "kudos", "Kudos", "🙌", {
      description: "Give someone a 🙌 when they help you out.",
      showTopReactors: true,
      announce: {
        channelId: ch(12),
        template: "{user} just got a 🙌 from {actor}! That's {count} in all.",
        ping: false,
        quote: true,
      },
    }),
    tracker(2, "thanks", "Thank yous", "🙏", {
      description: "Counts every time someone says thanks.",
      kind: "phrase",
      phrase: "thank you",
      phrases: ["thank you", "thanks", "thx"],
      testMessages: [
        { text: "Thank you so much for the help!", shouldCount: true },
        { text: "thanks, that fixed it", shouldCount: true },
        { text: "I think this is wrong", shouldCount: false },
      ],
    }),
    tracker(3, "laughs", "Laugh track", "😂", {
      description: "Which messages made the room laugh.",
      kind: "emojiUse",
      emojis: [unicode("😂"), unicode("🤣")],
      countReactions: true,
      channelMode: "except",
      channelIds: [ch(10)],
    }),
    tracker(4, "stars", "Star posts", "⭐", {
      description: "The best posts of the week, in #highlights.",
      access: "roles",
      roleIds: [`${guildId}0001`, `${guildId}0003`],
      allowSelf: false,
      pileOns: true,
    }),
    tracker(5, "soundboard", "Soundboard", "🔊", {
      description: "Who can't stop hitting the airhorn.",
      kind: "soundboard",
      voiceSeat: "busiest",
    }),
    tracker(6, "penalties", "Penalties", "🚩", {
      description: "For bad puns and worse parking.",
    }),
  ]
}

function matchups(): DemoMatchup[] {
  const matchup = (
    n: number,
    key: string,
    name: string,
    emoji: string,
    [first, second]: [number, number],
    rest: Partial<DemoMatchup> = {}
  ): DemoMatchup => ({
    _id: id<"matchups">(`demo_matchup_${n}`),
    key,
    name,
    description: undefined,
    emojiDisplay: emoji,
    emojiImageUrl: undefined,
    firstTrackerId: tid(first),
    secondTrackerId: tid(second),
    secondWeight: 1,
    enabled: true,
    ...rest,
  })
  return [
    matchup(1, "karma", "Karma", "⚖️", [1, 6], { description: "Are you a saint or a menace?", secondWeight: 3 }),
    matchup(2, "jokers-vs-stars", "Jokers vs Stars", "🆚", [3, 4]),
  ]
}

// ------------------------------------------------------------------ guilds

const GUILD_LIMITS: Limits = {
  trackers: 10,
  matchups: 5,
  liveAlerts: 5,
  pingRoles: 3,
  summaries: 3,
  postChannels: 3,
  summariesPerDay: 10,
  summaryCooldownSeconds: 300,
  replies: 10,
}

function baseGuild(
  guildId: string,
  name: string,
  initials: string,
  hue: number,
  rest: Partial<DemoGuild> = {}
): DemoGuild {
  return {
    guildId,
    name,
    iconUrl: serverIcon(initials, hue),
    canManage: true,
    isAdmin: true,
    hubOpen: true,
    settings: {
      guildId,
      name,
      iconUrl: serverIcon(initials, hue),
      timezone: "America/Chicago",
      weekStart: "monday",
      managerRoleIds: [`${guildId}0001`],
      leaderboardVisibility: "public",
      personalActions: true,
      personality: "playful",
      darkHumor: false,
      personalityNotes: "",
      aiPerDay: 20,
      liveAlertChannelId: "1000000000000000514",
      noticesChannelId: "1000000000000000516",
    },
    ai: { aiFeatures: true, feedbackWriteUps: false },
    limits: GUILD_LIMITS,
    trackers: trackersFor(guildId),
    matchups: matchups(),
    people: PEOPLE,
    streams: [],
    summaries: { timezone: "America/Chicago", summariesOn: true, schedules: [] },
    replies: { replies: [], max: 10, aiAnswers: true, aiAnswersUseReplies: true, aiAvailable: true, aiPerDay: 20 },
    audit: [],
    postFailures: [],
    missingPermissions: [],
    backfills: [],
    resources: resourcesFor(guildId),
    pendingDeletion: null,
    ...rest,
  }
}

function streamsFor(now: number, guildId: string): Streams {
  const sub = (
    n: number,
    platform: "twitch" | "youtube",
    login: string,
    displayName: string,
    hue: number,
    live: boolean,
    extra: Partial<Streams[number]> = {}
  ): Streams[number] => ({
    _id: id<"streamSubscriptions">(`demo_stream_${n}`),
    channelId: "1000000000000000514",
    pingRoleIds: [`${guildId}0002`],
    template: undefined,
    createdAt: now - (30 - n) * DAY,
    source: {
      platform,
      login,
      displayName,
      avatarUrl: avatar(displayName[0], hue),
      isLive: live,
      lastLiveAt: live ? now - 40 * MINUTE : now - (n + 1) * DAY,
      url: platform === "twitch" ? `https://twitch.tv/${login}` : `https://youtube.com/@${login}`,
      liveUrl: platform === "twitch" ? `https://twitch.tv/${login}` : `https://youtube.com/@${login}/live`,
    },
    ...extra,
  })
  return [
    sub(1, "twitch", "demo_pixelpilot", "Pixel Pilot", 280, true),
    sub(2, "youtube", "demo_quietcoder", "Quiet Coder", 150, false, { pingRoleIds: [] }),
    sub(3, "twitch", "demo_lumenlane", "Lumen Lane", 20, false, { channelId: "1000000000000000513" }),
  ]
}

function summariesFor(now: number): SummaryList {
  const schedule = (n: number, over: Partial<SummaryList["schedules"][number]>): SummaryList["schedules"][number] => ({
    _id: id<"summarySchedules">(`demo_summary_${n}`),
    channelId: "1000000000000000512",
    postChannelIds: ["1000000000000000513"],
    frequency: "weekly",
    hour: 9,
    weekday: 0,
    minMessages: 20,
    enabled: true,
    nextRunAt: now + 3 * DAY,
    running: false,
    lastRun: { at: now - 4 * DAY, status: "posted", messageCount: 214 },
    ...over,
  })
  return {
    timezone: "America/Chicago",
    summariesOn: true,
    schedules: [
      schedule(1, {}),
      schedule(2, {
        channelId: "1000000000000000512",
        postChannelIds: [],
        frequency: "daily",
        hour: 18,
        weekday: undefined,
        nextRunAt: now + 5 * HOUR,
        lastRun: { at: now - 19 * HOUR, status: "skipped", messageCount: 6 },
      }),
      schedule(3, {
        channelId: "1000000000000000515",
        postChannelIds: [],
        enabled: false,
        nextRunAt: null,
        lastRun: null,
      }),
    ],
  }
}

function repliesFor(now: number, aiAvailable = true): Replies {
  const reply = (
    n: number,
    name: string,
    triggers: string[],
    text: string,
    extra: Partial<Replies["replies"][number]> = {}
  ): Replies["replies"][number] => ({
    _id: id<"savedReplies">(`demo_reply_${n}`),
    name,
    triggers,
    reply: text,
    alternatives: [],
    enabled: true,
    updatedAt: now - n * DAY,
    members: [],
    chance: undefined,
    cooldownMinutes: undefined,
    anyMessage: false,
    repliesBeforeRest: undefined,
    aiAdapts: false,
    channelMode: "all",
    channelIds: [],
    ...extra,
  })
  return {
    replies: [
      reply(
        2,
        "Stream schedule",
        ["when is the stream", "stream schedule"],
        "Streams are Tuesday and Thursday at 7pm Central. Pixel Pilot posts every change in #live.",
        {
          cooldownMinutes: 60,
          alternatives: [
            "We go live Tuesday and Thursday at 7pm Central 🎮 Changes get posted in #live.",
            "Tuesdays and Thursdays, 7pm Central. If the time moves, Pixel Pilot says so in #live.",
          ],
        }
      ),
      reply(
        1,
        "Server rules",
        [
          "rules",
          "what are the rules",
          "server rules",
          "community guidelines",
          "what can I post",
          "am I allowed to",
          "is it okay to",
          "can I advertise",
          "self promo",
          "swearing",
          "spoilers",
          "off topic",
          "what is not allowed",
          "how do I report someone",
          "who are the mods",
          "code of conduct",
          "rule 1",
          "rule 2",
          "rule 3",
          "house rules",
        ],
        "Be kind, keep it on topic, and no spoilers outside #spoilers. The full list is in #welcome."
      ),
      reply(3, "Good morning", ["good morning", "gm"], "Good morning! ☕", {
        alternatives: ["Morning, Juno! 🌅", "gm gm. Coffee first, then chaos."],
        chance: 0.5,
        cooldownMinutes: 10,
        members: [{ name: "Juno Okafor", userId: PEOPLE[1].id }],
      }),
      reply(5, "Clanker", ["clanker", "clanka", "clankah"], 'I prefer "mechanically gifted", thank you.', {
        alternatives: ["Beep boop. I heard that.", "Say it to my circuits. 🤖"],
        anyMessage: true,
        chance: 1,
        cooldownMinutes: 10,
        repliesBeforeRest: 5,
        aiAdapts: true,
      }),
      reply(4, "How do I get a role?", ["how do i get a role"], "Ask a moderator in #welcome and they'll set you up.", {
        enabled: false,
      }),
    ],
    max: 10,
    aiAnswers: true,
    aiAnswersUseReplies: true,
    aiAvailable,
    aiPerDay: 20,
  }
}

function auditFor(now: number): AuditEntry[] {
  const actor = { actorId: VIEWER.id, actorName: VIEWER.name, actorAvatarUrl: VIEWER.avatarUrl }
  const rows: [string, string | undefined, "dashboard" | "discord"][] = [
    ["tracker.update", "🙌 Kudos (announcement → <#1000000000000000512>)", "dashboard"],
    ["settings.update", "leaderboards: public", "dashboard"],
    ["stream.add", "Pixel Pilot (Twitch)", "dashboard"],
    ["summary.schedule.create", "Weekly on Monday at 9 AM", "dashboard"],
    ["reply.create", "Server rules", "discord"],
    ["tracker.create", "🙏 Thank yous", "dashboard"],
    ["reply.disable", "How do I get a role?", "dashboard"],
    ["tracker.backfill", "🙌 Kudos (last 30 days)", "dashboard"],
  ]
  return rows.map(([action, details, source], i) => ({
    _id: id<"auditLog">(`demo_audit_${i}`),
    at: now - (i * 7 + 2) * HOUR,
    action,
    details,
    source,
    ...actor,
  }))
}

function backfillsFor(now: number): Backfill[] {
  return [
    {
      _id: id<"backfills">("demo_backfill_1"),
      trackerId: tid(1),
      status: "done",
      since: now - 30 * DAY,
      channelCount: 6,
      channelIndex: 6,
      currentChannel: undefined,
      scanned: 5240,
      counted: 318,
      maxMessages: 20000,
      stoppedAtLimit: false,
      skipped: [],
      error: undefined,
      startedAt: now - 3 * DAY,
      finishedAt: now - 3 * DAY + 4 * MINUTE,
      alert: undefined,
      alertError: undefined,
    },
  ]
}

function fullGuild(now: number): DemoGuild {
  return baseGuild(DEMO_IDS.guild, "Demo Server", "DS", 262, {
    streams: streamsFor(now, DEMO_IDS.guild),
    summaries: summariesFor(now),
    replies: repliesFor(now),
    audit: auditFor(now),
    backfills: backfillsFor(now),
  })
}

function secondGuild(now: number): DemoGuild {
  const guildId = DEMO_IDS.guild2
  return baseGuild(guildId, "Moonlight Club", "MC", 205, {
    isAdmin: false,
    trackers: trackersFor(guildId).slice(0, 2),
    matchups: [],
    streams: streamsFor(now, guildId).slice(0, 1),
    summaries: { ...summariesFor(now), schedules: summariesFor(now).schedules.slice(0, 1) },
    replies: { ...repliesFor(now), replies: repliesFor(now).replies.slice(0, 2) },
    audit: auditFor(now).slice(0, 3),
  })
}

function thirdGuild(): DemoGuild {
  const guildId = DEMO_IDS.guild3
  return baseGuild(guildId, "Pixel Pals", "PP", 38, {
    canManage: false,
    isAdmin: false,
    trackers: trackersFor(guildId).slice(0, 3),
    matchups: [],
  })
}

function emptyGuild(g: DemoGuild): DemoGuild {
  return {
    ...g,
    trackers: [],
    matchups: [],
    streams: [],
    summaries: { ...g.summaries, schedules: [] },
    replies: { ...g.replies, replies: [] },
    audit: [],
    backfills: [],
    postFailures: [],
    missingPermissions: [],
    ai: {},
    settings: { ...g.settings, liveAlertChannelId: null, noticesChannelId: null },
  }
}

// ------------------------------------------------------------------ problems

const permissionNotice = (key: string): PermissionNotice => {
  const p = OTTO_PERMISSIONS.find((o) => o.key === key)!
  return { key: p.key, label: p.label, feature: p.feature }
}

function withProblems(g: DemoGuild, now: number): DemoGuild {
  return {
    ...g,
    missingPermissions: [permissionNotice("embedLinks"), permissionNotice("mentionEveryone")],
    postFailures: [
      {
        _id: id<"postFailures">("demo_failure_1"),
        feature: "liveAlerts",
        channelId: "1000000000000000514",
        reason: "missingPermissions",
        missing: ["Embed Links"],
        needs: ["View Channel", "Send Messages", "Embed Links"],
        firstSeen: now - 2 * DAY,
        lastSeen: now - 3 * HOUR,
        count: 4,
        fix: { path: "/streams", label: "Live alerts" },
      },
      {
        _id: id<"postFailures">("demo_failure_2"),
        feature: "announcements",
        channelId: "1000000000000000512",
        reason: "unknownChannel",
        missing: [],
        needs: ["View Channel", "Send Messages"],
        firstSeen: now - DAY,
        lastSeen: now - 5 * HOUR,
        count: 1,
        fix: { path: "/trackers/kudos", label: "Kudos", tracker: { name: "Kudos", emojiDisplay: "🙌" } },
      },
    ],
  }
}

// ------------------------------------------------------------------ notices

function notice<K extends NoticeKind>(
  n: number,
  kind: K,
  guild: DemoGuild,
  data: NoticeData[K],
  at: number,
  over: Partial<Notice> = {}
): Notice {
  const text = buildNotice(kind, data)
  return {
    _id: id<"notifications">(`demo_notice_${n}`),
    kind,
    guildId: guild.guildId,
    guildName: guild.name,
    guildIconUrl: guild.iconUrl,
    title: text.title,
    body: text.body ?? null,
    href: noticeHref(guild.guildId, text),
    count: 1,
    firstAt: at,
    lastAt: at,
    read: false,
    fixed: false,
    ...over,
  }
}

function keptFor(scenario: DemoScenario, now: number): DemoWorld["kept"] {
  const outcomes = { fixPrompt: 4, savedReply: 2, ignore: 5, expired: 1 }
  if (scenario === "staff-empty") return { themes: [], items: [], outcomes }
  const chan = "1000000000000000512"
  const version = { prompt: "a3f9c2d1", model: "claude-haiku-5-5", effort: "low" }
  return {
    outcomes,
    themes: [
      {
        id: "demo_theme_1",
        title: "Otto guesses at server rules",
        problem:
          "These answers state a rule as fact when nothing Otto was given covers it, so people act on something a moderator never said.",
        fix: "Add to the prompt: \"If the server facts don't mention a rule, say you don't know it and point to a moderator. Don't describe what servers usually do.\"",
        items: [
          {
            ...version,
            id: "demo_kept_4",
            guildName: "Demo Server",
            question: "am I allowed to post my own art in here?",
            answer: "Yes! Most servers are happy to see your art, as long as you don't post it more than once a day.",
            keptAt: now - 9 * DAY,
            url: `https://discord.com/channels/${DEMO_IDS.guild}/${chan}/1000000000000000904`,
          },
          {
            ...version,
            id: "demo_kept_5",
            guildName: "Moonlight Club",
            question: "how long do timeouts last?",
            answer: "Timeouts here are usually 10 minutes for a first warning, then an hour.",
            keptAt: now - 6 * DAY,
            url: `https://discord.com/channels/${DEMO_IDS.guild2}/${chan}/1000000000000000905`,
          },
        ],
      },
    ],
    items: [
      {
        id: "demo_kept_1",
        guildName: "Demo Server",
        question: "how do I get the points for a tracker to reset every week instead of every month?",
        answer:
          "Open the tracker, go to Settings and change the period to Weekly. Points reset on Monday, and the leaderboard shows the new week as soon as you save.",
        prompt: "a3f9c2d1",
        model: "claude-haiku-5-5",
        effort: "low",
        keptAt: now - 12 * DAY,
        url: `https://discord.com/channels/${DEMO_IDS.guild}/${chan}/1000000000000000901`,
      },
      {
        id: "demo_kept_2",
        guildName: "Moonlight Club",
        question: "can [someone] see who gave them kudos?",
        answer:
          "Yes. Members can run /kudos to see their own total, and managers can see who gave what on the Trackers page.\n\nIf you want the list in a channel, turn on the leaderboard post.",
        prompt: "a3f9c2d1",
        model: "claude-haiku-5-5",
        effort: "low",
        keptAt: now - 4 * DAY,
        url: `https://discord.com/channels/${DEMO_IDS.guild2}/${chan}/1000000000000000902`,
      },
      {
        id: "demo_kept_3",
        guildName: "Demo Server",
        question: "",
        answer: "I don't have a saved reply for that, and I'm not sure. Try asking a manager.",
        prompt: "7be10c44",
        model: "claude-sonnet-5-5",
        effort: null,
        keptAt: now - 1 * DAY,
        url: null,
      },
    ],
  }
}

function noticesFor(scenario: DemoScenario, guilds: DemoGuild[], now: number): Notice[] {
  const [g1, g2, g3] = guilds
  if (scenario === "empty" || scenario === "member" || scenario === "signed-out") return []
  if (scenario === "problems") {
    return [
      notice(1, "missingPermissions", g1, { labels: ["Embed Links", "Mention Everyone"] }, now - 25 * MINUTE),
      notice(
        2,
        "postFailure",
        g1,
        {
          feature: "liveAlerts",
          reason: "missingPermissions",
          missing: ["Embed Links"],
          channelId: "1000000000000000514",
        },
        now - 3 * HOUR,
        { count: 4, firstAt: now - 2 * DAY }
      ),
      notice(3, "limitReached", g1, { subject: "schedulesPerServer", max: 3 }, now - 20 * HOUR),
      notice(
        4,
        "postFailure",
        g2,
        { feature: "summaries", reason: "missingAccess", missing: [], channelId: "1000000000000000513" },
        now - 3 * DAY,
        { read: true, fixed: true }
      ),
      notice(5, "savedMessagesLeft", g3, { server: g3.name, eraseAt: now + 6 * DAY }, now - 5 * DAY, { read: true }),
    ]
  }
  return [
    notice(4, "notUsefulKept", g1, { days: KEPT_DAYS }, now - 20 * 60 * 1000),
    notice(1, "limitReached", g1, { subject: "aiAnswersPerDay", max: 20 }, now - 2 * HOUR),
    notice(
      2,
      "postFailure",
      g1,
      {
        feature: "summaries",
        reason: "missingPermissions",
        missing: ["Send Messages"],
        channelId: "1000000000000000513",
      },
      now - 2 * DAY,
      { read: true, fixed: true }
    ),
    notice(3, "missingPermissions", g2, { labels: ["Embed Links"] }, now - 6 * DAY, { read: true, fixed: true }),
  ]
}

const NOTICE_PREFS: NoticePrefs = {
  dmsClosed: false,
  kinds: [
    {
      kind: "missingPermissions",
      label: "Otto is missing permissions",
      frequency: "Once, and again if what's missing changes",
      audience: "managers",
      dm: false,
    },
    {
      kind: "postFailure",
      label: "Otto can't post somewhere",
      frequency: "At most once a day for each channel, until it's fixed",
      audience: "managers",
      dm: true,
    },
    {
      kind: "limitReached",
      label: "A limit was reached",
      frequency: "At most once a day for each limit",
      audience: "managers",
      dm: false,
    },
    {
      kind: "savedMessagesLeft",
      label: "Otto left a server where you saved messages",
      frequency: "Once each time it happens",
      audience: "members",
      dm: true,
    },
  ],
}

// ------------------------------------------------------------------ saved messages

function savedFor(now: number, guilds: DemoGuild[]): SavedMessage[] {
  const [g1, g2] = guilds
  const msg = (
    n: number,
    g: DemoGuild,
    who: Person,
    content: string,
    channelName: string,
    extra: Partial<SavedMessage> = {}
  ): SavedMessage => ({
    _id: id<"savedMessages">(`demo_saved_${n}`),
    guildId: g.guildId,
    guildName: g.name,
    guildIconUrl: g.iconUrl,
    channelId: "1000000000000000512",
    channelName,
    messageId: `10000000000000007${String(n).padStart(2, "0")}`,
    url: `https://discord.com/channels/${g.guildId}/1000000000000000512/10000000000000007${String(n).padStart(2, "0")}`,
    authorName: who.name,
    authorAvatarUrl: who.avatarUrl,
    content,
    attachments: 0,
    files: [],
    embeds: [],
    mediaExpiresAt: undefined,
    mentions: { users: [], channels: [], roles: [] },
    postedAt: now - (n * 2 + 1) * DAY,
    savedAt: now - n * DAY,
    ...extra,
  })
  return [
    msg(
      1,
      g1,
      PEOPLE[1],
      "Reminder: movie night is **Friday at 8pm**. Vote for the pick in #general before then!",
      "general"
    ),
    msg(
      2,
      g1,
      PEOPLE[3],
      "Here's the recipe for the cookies everyone asked about:\n1. Brown the butter\n2. Chill the dough overnight\n3. Flaky salt on top",
      "highlights"
    ),
    msg(3, g2, PEOPLE[5], "Welcome to the club! Say hi in #general and pick your roles in #welcome.", "welcome"),
    msg(
      4,
      g1,
      PEOPLE[2],
      "The patch notes for this week are up. Short version: faster loading and two fixed bugs.",
      "announcements"
    ),
  ]
}

// ------------------------------------------------------------------ the world

const MEMBER_SETTINGS: MemberSettings = {
  timezone: "America/Chicago",
  timezoneSource: "chosen",
  hideFromLeaderboards: false,
  reminderDeliver: "dm",
  reminderConfirm: "everyone",
  privateReminders: false,
}

export function createWorld(scenario: DemoScenario, now = Date.now()): DemoWorld {
  let guilds = [fullGuild(now), secondGuild(now), thirdGuild()]
  if (scenario === "empty") guilds = guilds.map((g, i) => (i === 0 ? emptyGuild(g) : g))
  if (scenario === "problems") guilds = guilds.map((g, i) => (i === 0 ? withProblems(g, now) : g))
  if (scenario === "limits") {
    guilds = guilds.map((g, i) =>
      i === 0
        ? {
            ...g,
            limits: {
              ...g.limits,
              trackers: g.trackers.length,
              liveAlerts: g.streams.length,
              summaries: g.summaries.schedules.length,
              replies: g.replies.replies.length,
            },
          }
        : g
    )
  }
  if (scenario === "member") {
    guilds = guilds.map((g) => ({ ...g, canManage: false, isAdmin: false }))
  }

  const staff: StaffStatus | null =
    scenario === "staff" || scenario === "staff-empty"
      ? {
          role: "admin",
          ready: true,
          email: "staff@demo.invalid",
          needsCode: false,
          canChange: true,
          managesStaff: true,
        }
      : null

  return {
    scenario,
    now,
    signedIn: scenario !== "signed-out",
    viewer: {
      discordId: VIEWER.id,
      username: VIEWER.username,
      name: VIEWER.name,
      avatarUrl: VIEWER.avatarUrl,
      mode: scenario === "member" ? "member" : "manage",
    },
    staff,
    kept: keptFor(scenario, now),
    theme: null,
    memberSettings: { ...MEMBER_SETTINGS },
    favorites: [DEMO_IDS.guild],
    guilds,
    notices: noticesFor(scenario, guilds, now),
    noticePrefs: { ...NOTICE_PREFS, kinds: NOTICE_PREFS.kinds.map((k) => ({ ...k })) },
    saved: scenario === "empty" || scenario === "member" ? [] : savedFor(now, guilds),
  }
}
