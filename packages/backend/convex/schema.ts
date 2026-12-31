import { defineSchema, defineTable } from "convex/server";
import { v, type Validator } from "convex/values";
import { vAiChoice, vAiFeature } from "./lib/aiCost";
import { vFeedbackWriteUp } from "./lib/feedbackIssue";
import { vBucket, vPeriod, vWeekStart } from "./lib/periods";
import { vPersonality } from "./lib/personality";
import { vRatedFeature, vVote } from "./lib/ratings";
import type { PostFeature } from "./lib/postProblems";
import type { NoticeKind } from "./lib/notifications";

export const vTrackerAccess = v.union(v.literal("everyone"), v.literal("roles"));
export const vActorSource = v.union(v.literal("discord"), v.literal("dashboard"));
/**
 * What a tracker counts: emoji reactions a message gets ("reaction", points go
 * to the author), a phrase in messages ("phrase"), an emoji people use in
 * their messages ("emojiUse", points go to whoever uses it), or soundboard
 * sounds played in voice channels ("soundboard", points go to whoever plays them).
 */
export const vTrackerKind = v.union(
  v.literal("reaction"),
  v.literal("phrase"),
  v.literal("emojiUse"),
  v.literal("soundboard"),
);
/** A soundboard sound a tracker counts: its id, and its name and emoji for showing it. */
export const vSound = v.object({ id: v.string(), name: v.string(), emoji: v.optional(v.string()) });
/**
 * Where Otto sits in voice for a soundboard tracker: one voice channel a
 * manager picks, or "busiest" to follow the busiest voice channel it counts in.
 */
export const vVoiceSeat = v.union(v.literal("busiest"), v.object({ channelId: v.string() }));
/** Who can open a server's leaderboard. See lib/visibility.ts. */
export const vLeaderboardVisibility = v.union(v.literal("public"), v.literal("members"), v.literal("managers"));
/** How often a scheduled summary runs. */
export const vFrequency = v.union(v.literal("daily"), v.literal("weekly"));
/** Which side of the dashboard someone last used: managing servers, or their own member area. */
export const vMode = v.union(v.literal("manage"), v.literal("member"));
/** Something Otto posts on its own. See lib/postProblems.ts. */
export const vPostFeature = v.union(
  v.literal("liveAlerts"),
  v.literal("summaries"),
  v.literal("announcements"),
) satisfies Validator<PostFeature>;
/** What a notification is about. The list and the words are in lib/notifications.ts. */
export const vNoticeKind = v.union(
  v.literal("missingPermissions"),
  v.literal("postFailure"),
  v.literal("limitReached"),
  v.literal("savedMessagesLeft"),
  v.literal("notUsefulKept"),
) satisfies Validator<NoticeKind>;
export const vPostProblemReason = v.union(
  v.literal("missingAccess"),
  v.literal("missingPermissions"),
  v.literal("unknownChannel"),
);
/** Where a reminder goes off: by DM, or in the channel it was set in. */
export const vReminderDeliver = v.union(v.literal("dm"), v.literal("channel"));
/** Who sees Otto's "Okay! I'll remind you" reply to /remind and Remind me about this. */
export const vReminderConfirm = v.union(v.literal("me"), v.literal("everyone"));
/** Light, dark, or whatever their device uses. */
export const vTheme = v.union(v.literal("system"), v.literal("light"), v.literal("dark"));

/** How the last scheduled summary went. */
export const vSummaryRun = v.union(
  v.object({ status: v.literal("posted"), at: v.number(), messageCount: v.number() }),
  v.object({ status: v.literal("skipped"), at: v.number(), messageCount: v.number() }),
  v.object({ status: v.literal("failed"), at: v.number(), error: v.string() }),
);

/** Where a tracker counts: everywhere, only in `channelIds`, or everywhere except them. */
export const vChannelMode = v.union(v.literal("all"), v.literal("only"), v.literal("except"));

/** What Ask Otto proposes: the create arguments for one of these, with Discord ids. */
export const vAgentDraft = v.union(
  v.object({
    kind: v.literal("tracker"),
    name: v.string(),
    description: v.optional(v.string()),
    trackerKind: vTrackerKind,
    /** Reaction trackers: the emojis that count. Phrase trackers: the one shown next to its name. */
    emojis: v.array(v.string()),
    phrases: v.array(v.string()),
    channelMode: vChannelMode,
    channelIds: v.array(v.string()),
    access: vTrackerAccess,
    roleIds: v.array(v.string()),
  }),
  v.object({
    kind: v.literal("alert"),
    url: v.string(),
    channelId: v.string(),
    pingRoleIds: v.array(v.string()),
  }),
  v.object({
    kind: v.literal("summary"),
    channelId: v.string(),
    postChannelIds: v.array(v.string()),
    frequency: vFrequency,
    hour: v.number(),
    weekday: v.optional(v.number()),
    minMessages: v.number(),
  }),
);
/** Reaction trackers: post in a channel every time a reaction counts. See lib/announce.ts. */
export const vAnnounce = v.object({
  channelId: v.string(),
  /** With {emoji} {name} {target} {reactor} {count} {link}. */
  template: v.string(),
  /** Posted when someone removes their reaction. Missing = DEFAULT_RESCIND_TEMPLATE. */
  rescindTemplate: v.optional(v.string()),
  /** Posted for a pile-on (see `trackers.pileOns`). Missing = DEFAULT_PILE_ON_TEMPLATE. */
  pileOnTemplate: v.optional(v.string()),
  /** Posted when someone takes back a pile-on. Missing = DEFAULT_PILE_ON_RESCIND_TEMPLATE. */
  pileOnRescindTemplate: v.optional(v.string()),
  /** Ping the person who got the point. Default: show their name without pinging. */
  ping: v.boolean(),
  /** Quote the message that got the reaction under the announcement (skipped for private channels). */
  quote: v.optional(v.boolean()),
});
export const vBackfillStatus = v.union(
  v.literal("running"),
  v.literal("done"),
  v.literal("failed"),
  v.literal("cancelled"),
);
/** Where to say a "count past messages" job has finished. */
export const vBackfillAlert = v.union(
  v.object({ type: v.literal("dm"), userId: v.string() }),
  v.object({ type: v.literal("channel"), channelId: v.string() }),
);

/** A file on a saved message: its name and what it is. */
export const vSavedFile = v.object({
  name: v.string(),
  kind: v.union(v.literal("image"), v.literal("video"), v.literal("audio"), v.literal("file")),
  /**
   * Discord's link to it, as Discord gave it when saved. It expires, so the
   * board shows a fresh one from `mediaLinks` (lib/media.ts). Saves before
   * 2026-12-17 don't have it.
   */
  url: v.optional(v.string()),
  /** Images and videos only, so the board can save room for them. */
  width: v.optional(v.number()),
  height: v.optional(v.number()),
});

/** An image or video on a saved embed. */
const vSavedMedia = v.object({
  url: v.string(),
  /** Discord's copy of an image from another site, which the board shows instead (`externalProxy`). */
  proxyUrl: v.optional(v.string()),
  width: v.optional(v.number()),
  height: v.optional(v.number()),
});

/** What the saved board keeps of an embed (link preview, video, bot embed). Trimmed by `trimEmbeds`. */
export const vSavedEmbed = v.object({
  type: v.optional(v.string()),
  url: v.optional(v.string()),
  title: v.optional(v.string()),
  description: v.optional(v.string()),
  color: v.optional(v.number()),
  authorName: v.optional(v.string()),
  providerName: v.optional(v.string()),
  image: v.optional(vSavedMedia),
  thumbnail: v.optional(vSavedMedia),
  video: v.optional(vSavedMedia),
  footerText: v.optional(v.string()),
});

/** Names for what a saved message mentions. */
export const vSavedMentions = v.object({
  users: v.array(v.object({ id: v.string(), name: v.string() })),
  channels: v.array(v.object({ id: v.string(), name: v.string() })),
  roles: v.array(v.object({ id: v.string(), name: v.string(), color: v.optional(v.string()) })),
});

export default defineSchema({
  // ---------------------------------------------------------------- core

  /** Dashboard accounts. Created by Convex Auth on first Discord sign-in. */
  users: defineTable({
    discordId: v.string(),
    username: v.string(),
    name: v.string(),
    avatarUrl: v.string(),
    /** The mode they last used, so they land there next time. Missing = never chosen. */
    mode: v.optional(vMode),
    /** The server they last managed, so admin mode opens on it. */
    lastGuildId: v.optional(v.string()),
    /** Their own timezone, for reminders. Missing = the server's. */
    timezone: v.optional(v.string()),
    /**
     * Where `timezone` came from: "device" (filled in from their browser the first time
     * they used the dashboard), "chosen" (they picked it), or "servers" (they chose each
     * server's timezone, so the dashboard mustn't fill it in). Missing = never set.
     */
    timezoneSource: v.optional(v.union(v.literal("device"), v.literal("chosen"), v.literal("servers"))),
    /** Left off every leaderboard, in every server. */
    hideFromLeaderboards: v.optional(v.boolean()),
    /** Old home of reminder settings, read until they save new ones (see reminderPrefs). */
    reminderDeliver: v.optional(vReminderDeliver),
    /**
     * In a channel, a reminder only says "You have a reminder" with a button
     * that shows it to them alone. Covers DM reminders that fall back to the
     * channel too.
     */
    privateReminders: v.optional(v.boolean()),
    /** Servers they starred. Listed first on /me, /servers and the server switcher. */
    favoriteGuildIds: v.optional(v.array(v.string())),
    /** Their theme, synced to every device they sign in on. Missing = never chosen, so each device keeps its own. */
    theme: v.optional(vTheme),
  })
    .index("by_discordId", ["discordId"])
    .index("by_username", ["username"]),

  /** One row per Discord server the bot has joined. */
  guilds: defineTable({
    guildId: v.string(),
    name: v.string(),
    iconUrl: v.optional(v.string()),
    /** False once the bot is removed. Data is kept in case it comes back. */
    active: v.boolean(),
    timezone: v.string(),
    weekStart: vWeekStart,
    /** Roles that can manage the bot, on top of owner/Administrator/Manage Server. */
    managerRoleIds: v.array(v.string()),
    leaderboardVisibility: v.optional(vLeaderboardVisibility),
    /** Before `leaderboardVisibility`: true = public, false = managers only. */
    publicLeaderboard: v.optional(v.boolean()),
    /**
     * The main switch for every AI feature below. Missing = nobody has chosen, so they're off.
     * Read them through `aiSettings` in lib/aiFeatures.ts, which applies this switch.
     */
    aiFeatures: v.optional(v.boolean()),
    /** AI summaries. Missing = on once AI features are. */
    summaries: v.optional(v.boolean()),
    /** Personal reaction actions (🔖 saves a message). Missing = on. */
    personalActions: v.optional(v.boolean()),
    /** "@Otto …" questions no saved reply covers get an AI answer. Missing = on once AI features are. */
    aiAnswers: v.optional(v.boolean()),
    /** AI answers may read the server's saved replies. Missing = on once AI features are. */
    aiAnswersUseReplies: v.optional(v.boolean()),
    /** Otto adds 👍 and 👎 to its AI replies so people can rate them. Missing = on once AI features are. */
    ratingReactions: v.optional(v.boolean()),
    /** Claude writes up this server's feedback for Otto's developer. Missing = on once AI features are. */
    feedbackWriteUps: v.optional(v.boolean()),
    /** How Otto sounds in jokes and AI answers. Missing = the default. Read it through `personalityOf` in lib/personality.ts. */
    personality: v.optional(vPersonality),
    /** Whether Otto may joke about death and its own misery. Missing = off. Only counts with a preset that offers it. */
    darkHumor: v.optional(v.boolean()),
    /** What a server admin wrote about how Otto should sound, on top of the preset. */
    personalityNotes: v.optional(v.string()),
    /** Where new live alerts post unless a manager picks another channel. Missing = none. */
    liveAlertChannelId: v.optional(v.string()),
    /**
     * Where Otto posts about things it can't do here (missing permissions,
     * refused posts, limits reached). Missing = it doesn't post anywhere.
     */
    noticesChannelId: v.optional(v.string()),
    /**
     * Otto's role-level permissions in this server (Discord's bitfield, as a
     * string), as the bot last reported them. Missing until the bot reports.
     * The dashboard compares it with lib/permissions.ts to show what's missing.
     */
    botPermissions: v.optional(v.string()),
    joinedAt: v.number(),
    /**
     * When Otto left (or was removed from) the server. Set when `active` goes
     * false and cleared when it comes back. The server's data is erased
     * PURGE_AFTER_LEAVING_DAYS after this (`guildData.purgeLeft`). Missing on
     * a server that left before this existed: the daily job stamps it the
     * first time it sees it, so those get their 30 days from then.
     */
    leftAt: v.optional(v.number()),
  })
    .index("by_guildId", ["guildId"])
    .index("by_active_left", ["active", "leftAt"]),

  /**
   * "Delete server data": a soft delete. The server's trackers, alerts, past
   * counting jobs and audit log are moved under `archiveKey` (so nothing that
   * looks up the real guild id sees them) and erased for good at `purgeAt`,
   * unless a manager restores them first.
   */
  guildDeletions: defineTable({
    guildId: v.string(),
    archiveKey: v.string(),
    requestedBy: v.string(),
    requestedAt: v.number(),
    purgeAt: v.number(),
    status: v.union(v.literal("pending"), v.literal("restored"), v.literal("purged")),
    /** Settings at the time, put back on restore. */
    settings: v.object({
      timezone: v.string(),
      weekStart: vWeekStart,
      managerRoleIds: v.array(v.string()),
      leaderboardVisibility: v.optional(vLeaderboardVisibility),
      publicLeaderboard: v.optional(v.boolean()),
      aiFeatures: v.optional(v.boolean()),
      summaries: v.optional(v.boolean()),
      personalActions: v.optional(v.boolean()),
      aiAnswers: v.optional(v.boolean()),
      aiAnswersUseReplies: v.optional(v.boolean()),
      ratingReactions: v.optional(v.boolean()),
      feedbackWriteUps: v.optional(v.boolean()),
      personality: v.optional(vPersonality),
      darkHumor: v.optional(v.boolean()),
      personalityNotes: v.optional(v.string()),
      liveAlertChannelId: v.optional(v.string()),
      noticesChannelId: v.optional(v.string()),
    }),
  }).index("by_guild", ["guildId", "requestedAt"]),

  /** Answers a server wrote for "@Otto …" questions, matched by phrase with no AI. */
  /**
   * Ask Otto: one conversation that sets up one tracker, live alert or
   * scheduled summary. The draft is what the person reviews and saves with the
   * normal create functions; Otto never saves anything itself.
   */
  agentConversations: defineTable({
    guildId: v.string(),
    /** Who started it (Discord id). Only they can continue it. */
    userId: v.string(),
    source: v.union(v.literal("dashboard"), v.literal("discord")),
    /** The Discord thread it runs in, for conversations started with @Otto. */
    threadId: v.optional(v.string()),
    status: v.union(
      v.literal("thinking"),
      v.literal("asking"),
      v.literal("draft"),
      v.literal("saved"),
      v.literal("closed"),
      v.literal("failed"),
    ),
    messages: v.array(
      v.object({
        role: v.union(v.literal("user"), v.literal("otto")),
        text: v.string(),
        choices: v.optional(v.array(v.string())),
      }),
    ),
    /** Follow-up questions Otto has asked. At most 4 before it shows a draft. */
    questions: v.number(),
    draft: v.optional(vAgentDraft),
    /** Shown when status is "failed". */
    error: v.optional(v.string()),
    /** Otto's last reply said it can't do what was asked, so offer to send it as feedback. */
    unsupported: v.optional(v.boolean()),
    /**
     * Discord threads only: set when the person says something, cleared once the
     * bot has taken Otto's reply to post (claimReply). Still set when the bot
     * starts up means the bot restarted before posting it.
     */
    waitingSince: v.optional(v.number()),
    /** Discord threads only: people Otto has told that only the starter can answer (see tellOnce). */
    toldUserIds: v.optional(v.array(v.string())),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_guild_created", ["guildId", "createdAt"])
    .index("by_user", ["userId", "updatedAt"])
    .index("by_thread", ["threadId"])
    .index("by_waiting", ["waitingSince"]),

  savedReplies: defineTable({
    guildId: v.string(),
    /** For managers; members only see the reply. */
    name: v.string(),
    /** Phrases to listen for, matched as whole words ignoring case and punctuation. */
    triggers: v.array(v.string()),
    reply: v.string(),
    /**
     * More ways to say it (up to 9, so 10 with `reply`, which stays the first).
     * Otto picks one at random each time, never the same one twice in a row.
     * Missing = just `reply`.
     */
    alternatives: v.optional(v.array(v.string())),
    enabled: v.boolean(),
    updatedAt: v.number(),
    /**
     * A member reply: only these people set it off, by @mentioning Otto. With
     * no `triggers` it answers anything they say to Otto. Names are for the
     * dashboard: saved with the reply, and refreshed by the bot when it fires
     * or when a member's name changes (`renameMember`).
     */
    members: v.optional(v.array(v.object({ userId: v.string(), name: v.string() }))),
    /**
     * True when `members` is set, so the bot can load every member reply at
     * once, or one server's when a member's name changes.
     */
    forMembers: v.optional(v.boolean()),
    /** Member replies: reply 1 in this many times. Missing = every time. */
    chance: v.optional(v.number()),
    /** Member replies: minutes before it can fire again, server-wide. Missing = no wait. */
    cooldownMinutes: v.optional(v.number()),
    /**
     * True when any message with one of its phrases sets it off, not only
     * messages to Otto. It uses `chance` and `cooldownMinutes` too, and works
     * with or without `members`.
     */
    anyMessage: v.optional(v.boolean()),
    /** Any-message replies: how many it sends before the wait starts. */
    repliesBeforeRest: v.optional(v.number()),
    /** Any-message replies: AI writes one that fits the chat, in the tone of the written ones. */
    aiAdapts: v.optional(v.boolean()),
    /** Any-message replies: where it listens. Missing = everywhere Otto can read. */
    channelMode: v.optional(vChannelMode),
    channelIds: v.optional(v.array(v.string())),
  })
    .index("by_guild", ["guildId"])
    .index("by_for_members_guild", ["forMembers", "guildId"])
    .index("by_any_message", ["anyMessage"]),

  /**
   * When each member reply last fired, for its cooldown, and which variation
   * a reply with several last sent (any saved reply, not only member ones). Kept apart from
   * `savedReplies` so a reply firing doesn't resend the bot's live list.
   */
  replyFires: defineTable({
    replyId: v.id("savedReplies"),
    at: v.number(),
    /** Any-message replies: how many it has sent since its last rest. */
    inARow: v.optional(v.number()),
    /**
     * Which variation went out last, so the next one is different. Only
     * written for replies with variations. Here and not on `savedReplies` for
     * the same reason as `at`: a reply firing shouldn't resend the bot's live list.
     */
    lastVariant: v.optional(v.number()),
  }).index("by_reply", ["replyId"]),

  /** One row per AI answer, for the per-person and per-server limits. Pruned after 2 days. */
  aiAnswerUsage: defineTable({
    guildId: v.string(),
    /** Who asked. Missing for an any-message reply AI adapted: nobody asked, so it counts for the server only. */
    userId: v.optional(v.string()),
    at: v.number(),
  })
    .index("by_guild_at", ["guildId", "at"])
    .index("by_guild_user_at", ["guildId", "userId", "at"])
    .index("by_at", ["at"]),

  /** Display info for people who show up on leaderboards. */
  discordUsers: defineTable({
    userId: v.string(),
    username: v.string(),
    displayName: v.string(),
    avatarUrl: v.optional(v.string()),
    updatedAt: v.number(),
  }).index("by_userId", ["userId"]),

  /** Dashboard permission checks, refreshed from Discord by `access.ts`. */
  /**
   * "Show my servers": a pending Discord authorization for the guilds scope,
   * bound to the dashboard user who started it.
   */
  serverListRequests: defineTable({
    discordId: v.string(),
    state: v.string(),
    redirectUri: v.string(),
    createdAt: v.number(),
  })
    .index("by_state", ["state"])
    .index("by_user", ["discordId"]),

  /** Servers a dashboard user can add Otto to (they own it or have Manage Server), from Discord. */
  serverLists: defineTable({
    discordId: v.string(),
    guilds: v.array(v.object({ id: v.string(), name: v.string(), iconUrl: v.optional(v.string()) })),
    /** Every server they're in, so the dashboard only checks those. Missing on older lists. */
    memberGuildIds: v.optional(v.array(v.string())),
    fetchedAt: v.number(),
  }).index("by_user", ["discordId"]),

  permissionCache: defineTable({
    guildId: v.string(),
    discordId: v.string(),
    /** Missing on rows from before members could view leaderboards. */
    isMember: v.optional(v.boolean()),
    canManage: v.boolean(),
    isAdmin: v.boolean(),
    checkedAt: v.number(),
  })
    .index("by_guild_user", ["guildId", "discordId"])
    .index("by_guild_manage", ["guildId", "canManage"])
    .index("by_user", ["discordId"]),

  auditLog: defineTable({
    guildId: v.string(),
    actorId: v.string(),
    source: vActorSource,
    action: v.string(),
    details: v.optional(v.string()),
    at: v.number(),
  }).index("by_guild", ["guildId", "at"]),

  // ------------------------------------------------------------ trackers

  /**
   * A counter with a leaderboard: reactions with an emoji (kudos, bans) or
   * messages containing a phrase ("ayo wtf").
   */
  trackers: defineTable({
    guildId: v.string(),
    key: v.string(),
    name: v.string(),
    /** What it's for, shown with its leaderboard. Optional. */
    description: v.optional(v.string()),
    /** Missing on trackers made before phrase trackers existed: those are "reaction". */
    kind: v.optional(vTrackerKind),
    /** Phrase trackers: the text to look for, matched as whole words. */
    phrase: v.optional(v.string()),
    /** Phrase trackers: more phrases that count the same as `phrase`. */
    extraPhrases: v.optional(v.array(v.string())),
    /**
     * Phrase trackers: a regular expression to look for, beside the phrases or
     * instead of them (then `phrase` and `extraPhrases` are unset). A message
     * counts once if it says a phrase or matches. Checked for speed before
     * it's saved; see lib/pattern.ts.
     */
    pattern: v.optional(v.string()),
    /**
     * Phrase trackers: messages to try the phrases and pattern on, with
     * whether each should count. From "Build with AI" or typed in. Up to 20
     * (lib/trackerLists.ts). Only the dashboard's tester uses them.
     */
    testMessages: v.optional(v.array(v.object({ text: v.string(), shouldCount: v.boolean() }))),
    /** Phrase trackers: match upper/lower case exactly. Default: ignore case. */
    matchCase: v.optional(v.boolean()),
    /**
     * Reaction and emoji use trackers: the normalized match key (custom emoji
     * id, or the unicode emoji without variation selectors or skin tones).
     * Phrase trackers: the emoji shown next to the name; it isn't matched.
     */
    emoji: v.string(),
    /** How to render it in Discord: "🙌" or "<:kudos:123>". */
    emojiDisplay: v.string(),
    /** CDN image for custom emoji, for the web. */
    emojiImageUrl: v.optional(v.string()),
    /**
     * Reaction and emoji use trackers: more emoji that count the same as
     * `emoji`. The first emoji stays the one shown next to the name.
     */
    extraEmojis: v.optional(
      v.array(v.object({ emoji: v.string(), emojiDisplay: v.string(), emojiImageUrl: v.optional(v.string()) })),
    ),
    /**
     * Emoji use trackers: reacting to someone else's message with the emoji
     * counts too, once per message. Default: only message text counts.
     */
    countReactions: v.optional(v.boolean()),
    /** Soundboard trackers: the sounds that count. Missing or empty = every sound. */
    sounds: v.optional(v.array(vSound)),
    /** Soundboard trackers: where Otto sits in voice to hear sounds. Missing = "busiest". */
    voiceSeat: v.optional(vVoiceSeat),
    /** "everyone", or "roles": only `roleIds` + bot managers. */
    access: vTrackerAccess,
    roleIds: v.array(v.string()),
    allowSelf: v.boolean(),
    /**
     * Reaction trackers: once a message has counted for its author, anyone
     * else who adds the emoji is counted themselves (a pile-on). Missing = off.
     */
    pileOns: v.optional(v.boolean()),
    /** Missing = "all". See lib/channels.ts. */
    channelMode: v.optional(vChannelMode),
    /** Channels or categories for "only" / "except". */
    channelIds: v.optional(v.array(v.string())),
    /** Missing = no announcements. Reaction and emoji use trackers. */
    announce: v.optional(vAnnounce),
    /** Why the last announcement couldn't be posted. Cleared when one works. */
    announceError: v.optional(v.string()),
    /**
     * Reaction trackers: also rank who reacts the most (a "Top reactors" view on
     * its leaderboard). Off by default. See topReactors.ts.
     */
    showTopReactors: v.optional(v.boolean()),
    /**
     * The "Top reactors" counts while `showTopReactors` is on. `run` names the job that
     * fills them in: it clears old rows ("clearing"), then counts every past
     * reaction ("catchingUp") while new ones count as they happen, then it's
     * "ready". See topReactors.ts.
     */
    topReactors: v.optional(
      v.object({
        run: v.number(),
        stage: v.union(v.literal("clearing"), v.literal("catchingUp"), v.literal("ready")),
      }),
    ),
    enabled: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_guild", ["guildId"])
    .index("by_guild_key", ["guildId", "key"]),

  /**
   * Two trackers put side by side (Kudos vs Penalties), with everyone on
   * whichever side they have more points. Nothing is counted for these: boards
   * are worked out from the two trackers' totals. See lib/matchups.ts.
   */
  matchups: defineTable({
    guildId: v.string(),
    /** Its slash command. Shares names with trackers, since theirs are commands too. */
    key: v.string(),
    name: v.string(),
    description: v.optional(v.string()),
    /** The icon beside its name, in the same three fields as a tracker's. */
    emoji: v.string(),
    emojiDisplay: v.string(),
    emojiImageUrl: v.optional(v.string()),
    firstTrackerId: v.id("trackers"),
    secondTrackerId: v.id("trackers"),
    /** How many of the first tracker's points one of the second's is worth. */
    secondWeight: v.number(),
    enabled: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_guild", ["guildId"])
    .index("by_guild_key", ["guildId", "key"]),

  /**
   * One row per counted reaction or message. Source of truth for rebuilding
   * totals. Phrase and emoji use events use the author as both reactor and
   * target; emoji use events from a reaction use the reactor as both, and
   * soundboard events whoever played the sound.
   */
  trackerEvents: defineTable({
    guildId: v.string(),
    trackerId: v.id("trackers"),
    messageId: v.string(),
    channelId: v.string(),
    reactorId: v.string(),
    targetId: v.string(),
    at: v.number(),
    /**
     * Reaction events: the tracker's emoji (match keys) this person reacted
     * with. The count goes away when the last one is removed. Missing on
     * older events, which mean just the tracker's first emoji. Emoji use
     * events: the tracker's emoji the message (or reaction) used.
     */
    emojis: v.optional(v.array(v.string())),
    /** The buckets this event was counted into, so removal undoes exactly that. */
    buckets: v.array(vBucket),
    /** A pile-on, counted against its reactor (see `trackers.pileOns`), so taking it back says so. */
    pileOn: v.optional(v.literal(true)),
    /**
     * Reaction events: the `trackers.topReactors.run` that counted it toward its
     * reactor's "Top reactors" total. Removal only uncounts it there if it matches.
     */
    reactorRun: v.optional(v.number()),
    /**
     * Emoji use trackers: counted from a reaction the person added, not from
     * their message's text. Editing the message never uncounts these.
     */
    reacted: v.optional(v.boolean()),
    /** Soundboard events: the sound that was played. Their `messageId` is made up, so it's unique. */
    soundId: v.optional(v.string()),
    /**
     * Soundboard events: the sound came from another server, so it can't be
     * named reliably. It counts, and shows as "Sounds from other servers" in breakdowns.
     */
    otherSound: v.optional(v.boolean()),
  })
    .index("by_tracker_message_reactor", ["trackerId", "messageId", "reactorId"])
    .index("by_tracker", ["trackerId", "at"]),

  /**
   * "Count past messages" jobs: walk each channel's history, newest first, and
   * count what the tracker would have counted. Safe to repeat: already counted
   * messages are skipped.
   */
  backfills: defineTable({
    guildId: v.string(),
    trackerId: v.id("trackers"),
    status: vBackfillStatus,
    /** Only messages at or after this time; undefined = all history. */
    since: v.optional(v.number()),
    /** Old jobs only. Newer jobs keep the list in `backfillChannels`, so this row stays small. */
    channels: v.optional(v.array(v.object({ id: v.string(), name: v.string() }))),
    /** How many channels to read. Missing on old jobs (use `channels`). */
    channelCount: v.optional(v.number()),
    /** Name of the channel being read, for the dashboard. */
    currentChannel: v.optional(v.string()),
    channelIndex: v.number(),
    /** Message id to continue before, within the current channel. */
    before: v.optional(v.string()),
    scanned: v.number(),
    counted: v.number(),
    /** Stop after reading this many messages. Missing = no limit (Otto's owner, old jobs). */
    maxMessages: v.optional(v.number()),
    /** It reached `maxMessages` before the end. */
    stoppedAtLimit: v.optional(v.boolean()),
    /** Channels the bot couldn't read. */
    skipped: v.array(v.string()),
    error: v.optional(v.string()),
    startedAt: v.number(),
    /** Last progress. A running job that stops updating is treated as stalled. */
    updatedAt: v.number(),
    finishedAt: v.optional(v.number()),
    /** Who started it. Missing on jobs from before alerts existed. */
    startedBy: v.optional(v.string()),
    /** Where to say it's finished. Missing = no alert. */
    alert: v.optional(vBackfillAlert),
    /** Why the alert couldn't be sent. */
    alertError: v.optional(v.string()),
  })
    .index("by_tracker", ["trackerId", "startedAt"])
    .index("by_guild", ["guildId", "startedAt"]),

  /** The channels a backfill reads, in order. Deleted when the job ends. */
  backfillChannels: defineTable({
    backfillId: v.id("backfills"),
    index: v.number(),
    channelId: v.string(),
    name: v.string(),
  }).index("by_backfill", ["backfillId", "index"]),

  /** Precomputed leaderboard rows: one per (tracker, period, bucket, user). */
  trackerTotals: defineTable({
    guildId: v.string(),
    trackerId: v.id("trackers"),
    period: vPeriod,
    bucket: v.string(),
    userId: v.string(),
    count: v.number(),
    /**
     * Reaction and emoji use trackers: how many of `count` used each of the tracker's emoji.
     * One person can react with several of them on one message, which counts
     * once in `count` but once for each emoji here, so these can add up to
     * more. Missing on rows from before breakdowns (see
     * `trackers.fillEmojiBreakdowns`) and on phrase trackers.
     */
    emojis: v.optional(v.array(v.object({ emoji: v.string(), count: v.number() }))),
    /**
     * Soundboard trackers: how many of `count` were each sound, by sound id.
     * Sounds from other servers add up under "other". Adds up to `count`.
     */
    sounds: v.optional(v.array(v.object({ id: v.string(), count: v.number() }))),
  })
    .index("by_board", ["trackerId", "period", "bucket", "count"])
    .index("by_board_user", ["trackerId", "period", "bucket", "userId"])
    .index("by_tracker", ["trackerId"]),

  /**
   * Soundboard sounds Otto has heard played in a server, by id: the server's
   * own and Discord's built-in ones, with the name and emoji they had last.
   * Names the per-sound breakdown on soundboard leaderboards.
   */
  soundboardSounds: defineTable({
    guildId: v.string(),
    soundId: v.string(),
    name: v.string(),
    /** A unicode emoji Discord shows with it. */
    emoji: v.optional(v.string()),
  }).index("by_guild_sound", ["guildId", "soundId"]),

  /**
   * The "Top sounds" side of a soundboard tracker's leaderboard: one row per
   * (tracker, period, bucket, sound), counting its plays. `soundId` is the
   * sound's id, or "other" for sounds Otto can't name (other servers').
   */
  trackerSoundTotals: defineTable({
    guildId: v.string(),
    trackerId: v.id("trackers"),
    period: vPeriod,
    bucket: v.string(),
    soundId: v.string(),
    count: v.number(),
  })
    .index("by_board", ["trackerId", "period", "bucket", "count"])
    .index("by_board_sound", ["trackerId", "period", "bucket", "soundId"])
    .index("by_tracker", ["trackerId"]),

  /**
   * Who played each sound on a soundboard tracker's board: one row per
   * (tracker, period, bucket, sound, player), so "Top sounds" can name the
   * people behind each sound without reading every play.
   */
  trackerSoundPlayers: defineTable({
    guildId: v.string(),
    trackerId: v.id("trackers"),
    period: vPeriod,
    bucket: v.string(),
    soundId: v.string(),
    userId: v.string(),
    count: v.number(),
  })
    .index("by_sound", ["trackerId", "period", "bucket", "soundId", "count"])
    .index("by_sound_user", ["trackerId", "period", "bucket", "soundId", "userId"])
    .index("by_tracker", ["trackerId"]),

  /**
   * The "Top reactors" side of a reaction tracker's leaderboard: one row per
   * (tracker, period, bucket, reactor), counting the reactions they gave. Same
   * shape as `trackerTotals`. Only kept while the tracker's `showTopReactors` is on.
   */
  trackerReactorTotals: defineTable({
    guildId: v.string(),
    trackerId: v.id("trackers"),
    period: vPeriod,
    bucket: v.string(),
    userId: v.string(),
    count: v.number(),
    /** How many of `count` used each of the tracker's emoji. Can add up to more than `count`. */
    emojis: v.optional(v.array(v.object({ emoji: v.string(), count: v.number() }))),
  })
    .index("by_board", ["trackerId", "period", "bucket", "count"])
    .index("by_board_user", ["trackerId", "period", "bucket", "userId"])
    .index("by_tracker", ["trackerId"]),

  /**
   * Reaction and emoji use trackers with more than one emoji: each emoji's uses across
   * everyone on one board (a tracker's period bucket), so leaderboards read
   * one row instead of adding up every person's. Single-emoji trackers keep
   * none: their one emoji's total is the board's. Kept in step with the per-person breakdowns in
   * trackerTotals by `adjustTotals`: always their sum.
   */
  trackerEmojiTotals: defineTable({
    guildId: v.string(),
    trackerId: v.id("trackers"),
    period: vPeriod,
    bucket: v.string(),
    emojis: v.array(v.object({ emoji: v.string(), count: v.number() })),
    /**
     * False while a counted row on the board has no breakdown yet (from
     * before breakdowns), so the sum would come up short. Not shown then.
     */
    complete: v.boolean(),
  }).index("by_board", ["trackerId", "period", "bucket"]),

  // ------------------------------------------------------------- streams

  /** One row per followed streamer, shared by every guild that follows them. */
  streamSources: defineTable({
    platform: v.union(v.literal("twitch"), v.literal("youtube")),
    /** Twitch user id, or YouTube channel id (UC…). */
    externalId: v.string(),
    /** Twitch login, or YouTube handle without the @ (the channel id when there's none). */
    login: v.string(),
    displayName: v.string(),
    avatarUrl: v.optional(v.string()),
    isLive: v.boolean(),
    lastLiveAt: v.optional(v.number()),
    /** Twitch: EventSub subscription ids (stream.online + stream.offline). Empty for YouTube. */
    eventSubIds: v.array(v.string()),
    /** YouTube: the video that's live right now. */
    liveVideoId: v.optional(v.string()),
    /** YouTube: when the WebSub lease ends (unset until the hub confirms). */
    websubExpiresAt: v.optional(v.number()),
  }).index("by_platform_external", ["platform", "externalId"]),

  /** A guild following a streamer: where to post and whom to ping. */
  streamSubscriptions: defineTable({
    guildId: v.string(),
    sourceId: v.id("streamSources"),
    channelId: v.string(),
    /** Older subscriptions: one role to ping. Replaced by `pingRoleIds` when edited. */
    pingRoleId: v.optional(v.string()),
    /** Roles to ping. The guild id means @everyone. */
    pingRoleIds: v.optional(v.array(v.string())),
    template: v.optional(v.string()),
    addedBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_guild", ["guildId"])
    .index("by_source", ["sourceId"])
    .index("by_guild_source", ["guildId", "sourceId"]),

  /** Streams already announced, so retries and duplicates post once. */
  streamAnnouncements: defineTable({
    sourceId: v.id("streamSources"),
    streamId: v.string(),
    at: v.number(),
  }).index("by_source_stream", ["sourceId", "streamId"]),

  /**
   * YouTube videos Otto has looked at, so each is only checked again while it
   * might still go live (upcoming) or end (live). "done" rows stop the feed
   * check from looking them up again.
   */
  youtubeVideos: defineTable({
    sourceId: v.id("streamSources"),
    videoId: v.string(),
    state: v.union(v.literal("upcoming"), v.literal("live"), v.literal("done")),
    scheduledStartAt: v.optional(v.number()),
    /** For upcoming and live videos: when to look again. */
    nextCheckAt: v.number(),
    firstSeenAt: v.number(),
  })
    .index("by_video", ["videoId"])
    .index("by_source", ["sourceId"])
    .index("by_state_next", ["state", "nextCheckAt"]),

  // ----------------------------------------------------------- summaries

  /**
   * One row per AI summary, for cooldowns and the daily limit. Only who and
   * when: message text and summaries are never stored.
   */
  summaryUsage: defineTable({
    guildId: v.string(),
    userId: v.string(),
    at: v.number(),
  })
    .index("by_guild_at", ["guildId", "at"])
    .index("by_guild_user_at", ["guildId", "userId", "at"])
    .index("by_at", ["at"]),

  /**
   * Scheduled summaries: summarize one channel daily or weekly and post the
   * result in one or more channels. Separate from the per-day limit above.
   */
  summarySchedules: defineTable({
    guildId: v.string(),
    /** The channel to summarize. */
    channelId: v.string(),
    /** Where to post it. Empty = the summarized channel itself. */
    postChannelIds: v.array(v.string()),
    frequency: vFrequency,
    /** 0-23 in the server's timezone. */
    hour: v.number(),
    /** Weekly: 0 = Sunday ... 6 = Saturday. */
    weekday: v.optional(v.number()),
    /** Don't post when fewer messages than this came in. */
    minMessages: v.number(),
    enabled: v.boolean(),
    /** When it next runs. Missing while paused. */
    nextRunAt: v.optional(v.number()),
    /** The end of the last summarized stretch; the next one starts here. */
    coveredUntil: v.optional(v.number()),
    /** Set while a run is in progress, so two can't overlap. */
    runningSince: v.optional(v.number()),
    lastRun: v.optional(vSummaryRun),
    createdAt: v.number(),
  })
    .index("by_guild", ["guildId"])
    .index("by_next", ["nextRunAt"]),

  /** One row per AI helper use (e.g. "Write with AI"), for its limits. Only who and when. */
  aiHelperUsage: defineTable({
    guildId: v.string(),
    userId: v.string(),
    at: v.number(),
  })
    .index("by_guild_at", ["guildId", "at"])
    .index("by_guild_user_at", ["guildId", "userId", "at"])
    .index("by_at", ["at"]),

  /**
   * Feedback for Otto's developer (/feedback, Apps → Send as feedback, the
   * dashboard). Each one becomes a Linear issue. Once it's filed, the text is
   * cleared here; the row stays for the daily limit and to skip duplicates.
   */
  feedback: defineTable({
    userId: v.string(),
    userName: v.string(),
    guildId: v.optional(v.string()),
    source: v.union(v.literal("discord"), v.literal("dashboard")),
    kind: v.union(v.literal("idea"), v.literal("improvement"), v.literal("bug"), v.literal("other")),
    note: v.string(),
    /** A Discord message sent as feedback (Apps menu). */
    messageId: v.optional(v.string()),
    quote: v.optional(v.object({ authorName: v.string(), content: v.string(), url: v.string() })),
    /** A few messages before the quoted one, so Claude can tell what it's about. Cleared once filed. */
    context: v.optional(v.array(v.object({ authorName: v.string(), content: v.string() }))),
    /** When Claude was asked to write it up, for the daily caps (feedbackAiPerDay, or per person from the dashboard). */
    writeUpAt: v.optional(v.number()),
    /** Claude's write-up, kept until it's filed so a retry doesn't pay for another. */
    writeUp: v.optional(vFeedbackWriteUp),
    /**
     * Claude's write-ups when it split a list of unrelated items into several issues
     * (one per group). Same as `writeUp`: kept until filed. New write-ups are saved
     * here, even a single one; `writeUp` is only on rows from before.
     */
    writeUps: v.optional(v.array(vFeedbackWriteUp)),
    /**
     * Issues made so far, in the order of the write-ups, while a feedback with
     * several is filed: a retry carries on after them instead of making them again.
     * Cleared once filed.
     */
    filedIssues: v.optional(v.array(v.object({ id: v.string(), identifier: v.string(), url: v.string() }))),
    /**
     * The duplicate check's answer: the open Linear issue that's the same request,
     * or "none". Kept until it's filed so a retry doesn't pay for another check.
     */
    duplicateOf: v.optional(v.union(v.literal("none"), v.object({ issueId: v.string(), url: v.string() }))),
    /** waiting: Linear isn't set up yet, or it failed and will be retried. */
    state: v.union(v.literal("waiting"), v.literal("sent")),
    /** The issue it was filed as, or the existing issue it was added to. */
    linearUrl: v.optional(v.string()),
    /** All the issues it was split into, when more than one (`linearUrl` is the first). */
    linearUrls: v.optional(v.array(v.string())),
    /** Added to an existing issue as a comment, instead of filed as a new one. */
    addedToExisting: v.optional(v.boolean()),
    error: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_user", ["userId", "createdAt"])
    .index("by_message", ["messageId"])
    .index("by_state", ["state"])
    .index("by_write_up", ["writeUpAt"]),

  /** Linear labels Otto made or found for feedback areas, so each is looked up or made once per team. */
  linearLabels: defineTable({
    teamId: v.string(),
    /** Lowercase, like "trackers and leaderboards". */
    name: v.string(),
    labelId: v.string(),
  }).index("by_team_name", ["teamId", "name"]),

  /**
   * A short-lived copy of the Linear team's issues for the staff Issues page:
   * open ones plus those done in the last 14 days. Replaced whole by
   * `issues.refresh`, at most once a minute, so the page doesn't call Linear
   * on every render.
   */
  linearIssues: defineTable({
    issueId: v.string(),
    identifier: v.string(),
    title: v.string(),
    url: v.string(),
    stateName: v.string(),
    /** Linear's state type: triage, backlog, unstarted, started, completed or canceled. */
    stateType: v.string(),
    stateColor: v.optional(v.string()),
    /** 0 none, 1 urgent, 2 high, 3 medium, 4 low (Linear's numbers). */
    priority: v.number(),
    priorityLabel: v.string(),
    labels: v.array(v.object({ name: v.string(), color: v.string() })),
    updatedAt: v.number(),
    completedAt: v.optional(v.number()),
  })
    .index("by_issueId", ["issueId"])
    .index("by_updatedAt", ["updatedAt"]),

  /** One row: when the Issues page last refreshed from Linear, and how it went. */
  linearSync: defineTable({
    /** When a refresh started; another waits a minute after it. */
    startedAt: v.number(),
    /** When the last refresh finished and saved the issues. */
    refreshedAt: v.optional(v.number()),
    /** Why the last refresh failed, cleared by the next one that works. */
    error: v.optional(v.string()),
  }),

  /**
   * A reminder waiting to be sent (/remind, "@Otto remind me"). Deleted once
   * it's sent or cancelled.
   */
  reminders: defineTable({
    guildId: v.string(),
    /** Where it was set. Channel reminders post here. */
    channelId: v.string(),
    userId: v.string(),
    what: v.string(),
    /** A message to link back to, e.g. the one they replied to. */
    linkUrl: v.optional(v.string()),
    deliver: vReminderDeliver,
    /** Who saw Otto's reply. "everyone" means the note is never hidden when it goes off. Missing = set before this was kept. */
    confirm: v.optional(vReminderConfirm),
    dueAt: v.number(),
    createdAt: v.number(),
    scheduledId: v.optional(v.id("_scheduled_functions")),
    /** Already tried again once after Discord failed. */
    retried: v.optional(v.boolean()),
  })
    .index("by_user", ["userId", "dueAt"])
    .index("by_guild", ["guildId"]),

  /**
   * A private reminder that went off in a channel. The channel message only
   * pings them, and the Show button reads it from here, for them alone.
   * Deleted 3 days after it went off, along with the ping.
   */
  heldReminders: defineTable({
    userId: v.string(),
    what: v.string(),
    linkUrl: v.optional(v.string()),
    /** When they set it. */
    setAt: v.number(),
    expiresAt: v.number(),
    /** The ping in the channel, deleted when this expires. */
    channelId: v.optional(v.string()),
    messageId: v.optional(v.string()),
  }),

  /**
   * Someone's reminder settings, by Discord id, so the bot can read them for
   * people who never sign in to the dashboard. Missing fields fall back to the old ones on their account, then to the defaults.
   */
  reminderPrefs: defineTable({
    userId: v.string(),
    /** Where reminders go when they don't say. Default: by DM. */
    deliver: v.optional(vReminderDeliver),
    /** Who sees Otto's reply when they set one. Default: only them. */
    confirm: v.optional(vReminderConfirm),
    /** In a channel, only ping them, with a Show button for the note. Default: off. */
    private: v.optional(v.boolean()),
  }).index("by_user", ["userId"]),

  // -------------------------------------------------------- member area

  /**
   * Messages someone saved with 🔖, for their saved board. The text is copied
   * when they save, so later edits and deletions in Discord don't show here.
   * Saved even before they've signed in to the dashboard, so it's waiting.
   */
  savedMessages: defineTable({
    userId: v.string(),
    guildId: v.string(),
    channelId: v.string(),
    messageId: v.string(),
    channelName: v.optional(v.string()),
    authorId: v.string(),
    authorName: v.string(),
    authorAvatarUrl: v.optional(v.string()),
    content: v.string(),
    /** How many files and images the message had. */
    attachments: v.number(),
    /** Their names and kinds, so the board can list them (saves before 2026-12-17 only have the count). */
    files: v.optional(v.array(vSavedFile)),
    /**
     * Names for the people, channels and roles the text mentions as `<@id>`,
     * `<#id>` and `<@&id>`, as they were when it was saved.
     */
    mentions: v.optional(vSavedMentions),
    /** Its embeds, trimmed (saves before 2026-12-17 don't have them). */
    embeds: v.optional(v.array(vSavedEmbed)),
    /** When the message was posted. */
    postedAt: v.number(),
    savedAt: v.number(),
    /**
     * What the board's search looks in: the text, embeds, mention and file
     * names, the author, the server and the channel (`savedSearchText`).
     * Saves before 2026-12-17 get it from `saved.fillSearchText`.
     */
    searchText: v.optional(v.string()),
  })
    .index("by_user", ["userId", "savedAt"])
    .index("by_user_guild", ["userId", "guildId", "savedAt"])
    .index("by_user_message", ["userId", "messageId"])
    // By server then person: a server's saves, and the next person who saved one (notifyServerLeft).
    .index("by_guild_user", ["guildId", "userId"])
    .searchIndex("search", { searchField: "searchText", filterFields: ["userId", "guildId"] }),

  /**
   * Fresh links to files on saved messages. Discord's links expire after
   * about a day, so the saved board asks Discord for a new one when someone
   * looks and the one it has is about to expire (saved.refreshMedia).
   *
   * One row, keyed `RATE_LIMIT_KEY` (saved.ts), isn't a file: its
   * `retryAt` is when Discord's last 429 on the refresh endpoint ends.
   */
  mediaLinks: defineTable({
    /** The file's CDN path, the same for every link to it (`mediaKey`). */
    key: v.string(),
    /** The freshest link Discord gave. */
    url: v.string(),
    /** When `url` expires. */
    expiresAt: v.number(),
    /** When refreshing it last failed, so the board shows the file's name instead of waiting. */
    failedAt: v.optional(v.number()),
    /**
     * When Otto may ask Discord about it again after that failure: an hour
     * when Discord refused it, about a minute when the failure should pass.
     * The board's "Try again" skips it.
     */
    retryAt: v.optional(v.number()),
  })
    .index("by_key", ["key"])
    .index("by_expires", ["expiresAt"]),

  /** How many messages each person has saved, so saving doesn't read them all to check the limit. */
  savedCounts: defineTable({
    userId: v.string(),
    count: v.number(),
  }).index("by_user", ["userId"]),

  /**
   * Reactions per emoji per server, for "Most-used reactions". Counts only:
   * no record of who reacted or on which message. One row per (period, bucket,
   * emoji), like trackerTotals.
   */
  emojiTotals: defineTable({
    guildId: v.string(),
    period: vPeriod,
    bucket: v.string(),
    emoji: v.string(),
    count: v.number(),
  })
    .index("by_board", ["guildId", "period", "bucket", "count"])
    .index("by_emoji", ["guildId", "period", "bucket", "emoji"]),

  /** How to show an emoji counted in emojiTotals. Custom emoji ids are unique across Discord. */
  emojiInfo: defineTable({
    emoji: v.string(),
    display: v.string(),
    imageUrl: v.optional(v.string()),
  }).index("by_emoji", ["emoji"]),

  /**
   * People whose DMs were closed to Otto, so for a day Otto posts in the
   * channel instead of trying again. Discord gives no way to check first.
   */
  closedDms: defineTable({
    userId: v.string(),
    until: v.number(),
  }).index("by_user", ["userId"]),

  /**
   * Places Otto tried to post on its own (live alerts, scheduled summaries,
   * tracker announcements) but Discord said no. One row per server,
   * feature and channel, counted up while it keeps failing, deleted once a
   * post there works again, and pruned a week after the last failure.
   */
  postFailures: defineTable({
    guildId: v.string(),
    feature: vPostFeature,
    channelId: v.string(),
    reason: vPostProblemReason,
    /** Permission names Otto is missing there, like "Send Messages". Missing or empty = couldn't tell. */
    missing: v.optional(v.array(v.string())),
    /** When Otto last worked out `missing`, so a broken channel isn't checked on every post. */
    checkedAt: v.optional(v.number()),
    firstSeen: v.number(),
    lastSeen: v.number(),
    count: v.number(),
  })
    .index("by_guild_feature_channel", ["guildId", "feature", "channelId"])
    .index("by_lastSeen", ["lastSeen"]),

  /**
   * A server's notices: one row per problem, so Otto knows what it already
   * told people and doesn't repeat it. `alertedAt` is the last time it told
   * them; the same problem inside a day adds nothing, and one that was
   * fixed and comes back alerts at once. See lib/noticeCenter.ts.
   */
  noticeState: defineTable({
    guildId: v.string(),
    /** Like "postFailure:liveAlerts:123" or "limit:aiAnswersPerDay". Unique per server. */
    key: v.string(),
    kind: vNoticeKind,
    /** What the notice said, so a change to it counts as new (the set of missing permissions). */
    signature: v.optional(v.string()),
    /** How many times it has alerted. Shown as "(3 times)". */
    count: v.number(),
    firstAt: v.number(),
    alertedAt: v.number(),
    /** The last time Otto posted it in the server's notices channel. */
    channelPostedAt: v.optional(v.number()),
    /** The problem went away on its own. */
    fixedAt: v.optional(v.number()),
    /**
     * True while a high-severity problem is outstanding. The daily prune skips
     * these, and managers who come back later are shown them.
     */
    holds: v.optional(v.boolean()),
    /** What it says, kept so a manager who comes back can be shown it. */
    title: v.optional(v.string()),
    body: v.optional(v.string()),
    href: v.optional(v.string()),
  })
    .index("by_guild_key", ["guildId", "key"])
    .index("by_guild_posted", ["guildId", "channelPostedAt"])
    .index("by_holds_alerted", ["holds", "alertedAt"]),

  /**
   * One row per person for each thing that came up, so the bell is one read.
   * `key` is the same as the server's `noticeState`. Deleted 30 days after
   * `lastAt` (or after it was fixed), unless it's an outstanding high-severity
   * problem, and the oldest go past 200 per person.
   */
  notifications: defineTable({
    /** The person's Discord id. */
    userId: v.string(),
    kind: vNoticeKind,
    guildId: v.string(),
    key: v.string(),
    /** The words, written when the row is made or updated. */
    title: v.string(),
    body: v.optional(v.string()),
    /** A dashboard path. */
    href: v.string(),
    count: v.number(),
    firstAt: v.number(),
    lastAt: v.number(),
    /** Missing = unread. */
    readAt: v.optional(v.number()),
    /** The problem went away on its own. */
    fixedAt: v.optional(v.number()),
    /** True while a high-severity problem is outstanding: never deleted by the prune, and the last to go past the cap. */
    holds: v.optional(v.boolean()),
  })
    .index("by_user_last", ["userId", "lastAt"])
    .index("by_user_read", ["userId", "readAt"])
    .index("by_user_key", ["userId", "guildId", "key"])
    .index("by_guild_key", ["guildId", "key"])
    .index("by_holds_last", ["holds", "lastAt"]),

  /** The bell's number: one small row per person, kept in step by every write to their notifications. */
  notificationCounts: defineTable({
    userId: v.string(),
    unread: v.number(),
    total: v.number(),
  }).index("by_user", ["userId"]),

  /** Which kinds of notification a person also wants by DM. Missing = off. */
  notificationPrefs: defineTable({
    userId: v.string(),
    dm: v.array(v.object({ kind: vNoticeKind, on: v.boolean() })),
    /** When Otto last DMed them one, so DMs keep a gap. */
    lastDmAt: v.optional(v.number()),
  }).index("by_user", ["userId"]),

  /** When Otto last told someone something it shouldn't repeat often, like "sign in to see your saves". */
  nudges: defineTable({
    userId: v.string(),
    kind: v.string(),
    at: v.number(),
  }).index("by_user_kind", ["userId", "kind"]),

  /** Cached Twitch app access token (single row). */
  twitchAuth: defineTable({
    accessToken: v.string(),
    expiresAt: v.number(),
  }),

  /**
   * Otto staff: people trusted to see the staff area, and (by role) to
   * change limits or manage other staff. The owner (from
   * OTTO_OWNER_DISCORD_ID) gets a row too, for their email and password.
   * `setupCodeHash` is the SHA-256 of a one-time setup code an admin or the
   * owner hands out; staff use it to set their password.
   *
   * Someone who hasn't signed in to the dashboard yet is added as an invite:
   * no `userId` or `discordId`, just `invite`. The first time they sign in
   * with that Discord account, the invite is theirs; setting up fills in
   * `userId` and `discordId` and clears `invite`.
   */
  staff: defineTable({
    userId: v.optional(v.id("users")),
    discordId: v.optional(v.string()),
    /** An unclaimed invite: a Discord user id, or a lowercase username. */
    invite: v.optional(v.string()),
    email: v.string(),
    /** Set once they've chosen a password. */
    passwordSet: v.boolean(),
    /**
     * What they can do: "viewer" sees the staff area and changes nothing,
     * "editor" also changes limits, "admin" also manages staff. Missing means
     * editor, which is what every staff member could do before roles.
     * Ignored on the owner's row.
     */
    role: v.optional(v.union(v.literal("viewer"), v.literal("editor"), v.literal("admin"))),
    setupCodeHash: v.optional(v.string()),
    setupExpiresAt: v.optional(v.number()),
    addedBy: v.string(),
    addedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_email", ["email"])
    .index("by_invite", ["invite"]),

  /**
   * Limits changed from the staff area. No `guildId` = the new default for
   * every server; with one, an override for that server.
   */
  limitOverrides: defineTable({
    key: v.string(),
    guildId: v.optional(v.string()),
    value: v.number(),
    updatedBy: v.string(),
    updatedAt: v.number(),
  })
    .index("by_key_guild", ["key", "guildId"])
    .index("by_guild", ["guildId"]),

  /** What staff changed, newest first on the staff area. */
  staffAudit: defineTable({
    actorId: v.string(),
    action: v.string(),
    details: v.optional(v.string()),
    at: v.number(),
  }).index("by_at", ["at"]),

  /**
   * How much each command and feature is used, across all servers, per UTC
   * day. Counts only: no person or server.
   */
  usageDaily: defineTable({
    day: v.string(),
    feature: v.string(),
    count: v.number(),
  }).index("by_day_feature", ["day", "feature"]),

  /** An AI reply people can rate with Otto's 👍 and 👎 (see lib/ratings.ts). */
  ratedReplies: defineTable({
    messageId: v.string(),
    guildId: v.string(),
    channelId: v.string(),
    feature: vRatedFeature,
    /** The prompt's version and the model, so changes to either can be compared. */
    prompt: v.string(),
    model: v.string(),
    /** The effort the reply was written with (part of the prompt's version too). Missing on older replies. */
    effort: v.optional(v.string()),
    postedAt: v.number(),
    up: v.number(),
    down: v.number(),
    /** When someone last voted it not useful, for the staff list of recent ones. */
    lastDownAt: v.optional(v.number()),
    /**
     * When its voters were cleared, VOTER_DAYS after it was posted. From then
     * on only the counts are kept, and new votes don't count.
     */
    votersClearedAt: v.optional(v.number()),
    /**
     * Posted with 👍 Useful and 👎 Not useful buttons, which are its only
     * votes. Older replies without it are rated with reactions.
     */
    buttons: v.optional(v.boolean()),
  })
    .index("by_message", ["messageId"])
    .index("by_last_down", ["lastDownAt"])
    .index("by_guild", ["guildId", "postedAt"])
    .index("by_voters_cleared", ["votersClearedAt", "postedAt"]),

  /**
   * One person's vote on one rated reply. Kept so a vote can change or come
   * off, and deleted VOTER_DAYS after the reply was posted.
   */
  replyVotes: defineTable({
    messageId: v.string(),
    userId: v.string(),
    vote: vVote,
    at: v.number(),
  }).index("by_message_user", ["messageId", "userId"]),

  /** Ratings per UTC day (the day the reply was posted), feature and prompt, for the staff Ratings page. */
  ratingDaily: defineTable({
    day: v.string(),
    feature: vRatedFeature,
    prompt: v.string(),
    model: v.string(),
    /** The effort of the first reply counted in the row. Missing on older rows. */
    effort: v.optional(v.string()),
    replies: v.number(),
    up: v.number(),
    down: v.number(),
  }).index("by_day_feature_prompt", ["day", "feature", "prompt", "model"]),

  /**
   * An AI answer someone marked Not useful, kept so Otto's developer can see
   * why (the staff Ratings page). The question has names and mentions taken
   * out, and nothing around it is kept. Deleted when staff review it, or
   * KEPT_DAYS after it was kept (ratings.pruneKept), or with the server's data.
   * Only for servers with rating on, and only AI answers.
   */
  keptAnswers: defineTable({
    guildId: v.string(),
    messageId: v.string(),
    prompt: v.string(),
    model: v.string(),
    effort: v.optional(v.string()),
    question: v.string(),
    answer: v.string(),
    keptAt: v.number(),
    /** The theme the last weekly review put it in. Missing = on its own. */
    themeId: v.optional(v.id("answerThemes")),
  })
    .index("by_message", ["messageId"])
    .index("by_guild", ["guildId", "keptAt"])
    .index("by_kept", ["keptAt"])
    .index("by_theme", ["themeId", "keptAt"]),

  /**
   * What several kept answers have in common, written by Claude in the weekly
   * review. Replaced by the next review, and deleted with its answers: a theme
   * never outlives them (lib/keptStore.ts deleteKept).
   */
  answerThemes: defineTable({
    title: v.string(),
    problem: v.string(),
    fix: v.string(),
  }),

  /** How kept answers ended, per UTC day, with no text and no server on them. */
  keptAnswerOutcomes: defineTable({
    day: v.string(),
    fixPrompt: v.number(),
    savedReply: v.number(),
    ignore: v.number(),
    /** Deleted unreviewed after KEPT_DAYS. */
    expired: v.number(),
  }).index("by_day", ["day"]),

  // ----------------------------------------------------------- AI spend

  /**
   * One row per Claude API call: tokens, model and cost, for the monthly
   * budget. Never the text. Pruned after 90 days; `aiSpendMonthly` keeps the totals.
   */
  aiCalls: defineTable({
    at: v.number(),
    feature: vAiFeature,
    model: v.string(),
    guildId: v.optional(v.string()),
    inputTokens: v.number(),
    outputTokens: v.number(),
    cacheReadTokens: v.number(),
    cacheWriteTokens: v.number(),
    /** US dollars. */
    cost: v.number(),
  }).index("by_at", ["at"]),

  /** Totals per calendar month (America/Chicago), feature and model, for the staff Usage page. */
  aiSpendMonthly: defineTable({
    /** YYYY-MM. */
    month: v.string(),
    feature: vAiFeature,
    model: v.string(),
    calls: v.number(),
    inputTokens: v.number(),
    outputTokens: v.number(),
    cacheReadTokens: v.number(),
    cacheWriteTokens: v.number(),
    cost: v.number(),
  }).index("by_month_feature_model", ["month", "feature", "model"]),

  /** Staff's AI choices: one row at most. Missing fields use the defaults in lib/aiCost.ts. */
  aiSettings: defineTable({
    feedbackWriteUp: v.optional(vAiChoice),
    aiAnswer: v.optional(vAiChoice),
    /** US dollars a month. Missing = no budget alert. */
    monthlyBudget: v.optional(v.number()),
    /** The month (YYYY-MM) the owner was last told spend passed 70% of the budget. */
    budgetAlertMonth: v.optional(v.string()),
  }),
});
