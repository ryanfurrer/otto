import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { claudeConfigured } from "./lib/claude";
import { AI_PART_KEYS, AI_PARTS, aiChoices, aiSettings, aiUndecided } from "./lib/aiFeatures";
import { MAX_PERSONALITY_NOTES, PERSONALITIES, personalityOf, vPersonality } from "./lib/personality";
import { topRows } from "./lib/boards";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { audit } from "./lib/audit";
import { botMutation, fail, getGuild, managerMutation, managerQuery } from "./lib/functions";
import { bucketForDate, bucketLabel, isValidTimezone, localDate, vWeekStart } from "./lib/periods";
import { sourceUrl } from "./lib/streams";
import { isOwner, limit, type LimitKey } from "./lib/limits";
import { raiseNotice, resolveNotice } from "./lib/noticeCenter";
import { NOTICE_LEFT_DELAY_MS } from "./lib/notifications";
import { missingPermissions, type OttoPermission, type PermissionRule } from "./lib/permissions";
import { leaderboardVisibility, type LeaderboardVisibility } from "./lib/visibility";
import { startRemovingReactions } from "./ratings";
import { MAX_MATCHUPS } from "./lib/matchups";
import { MAX_TRACKERS, publicTracker } from "./trackers";
import { vLeaderboardVisibility } from "./schema";

const VISIBILITY_LABELS: Record<LeaderboardVisibility, string> = {
  public: "public",
  members: "members only",
  managers: "admins only",
};

export const DEFAULT_TIMEZONE = "America/Chicago";

/** Seed a guild the first time the bot sees it, so it works with zero setup. */
export async function seedGuild(ctx: MutationCtx, guildId: string) {
  const now = Date.now();
  await ctx.db.insert("trackers", {
    guildId,
    key: "kudos",
    name: "Kudos",
    emoji: "🙌",
    emojiDisplay: "🙌",
    access: "everyone",
    roleIds: [],
    allowSelf: false,
    enabled: true,
    createdAt: now,
  });
  await ctx.db.insert("trackers", {
    guildId,
    key: "bans",
    name: "Bans",
    emoji: "🔨",
    emojiDisplay: "🔨",
    // Only bot managers until someone picks roles.
    access: "roles",
    roleIds: [],
    allowSelf: false,
    enabled: true,
    createdAt: now,
  });
}

const vGuildInfo = v.object({
  guildId: v.string(),
  name: v.string(),
  iconUrl: v.optional(v.string()),
});

async function upsertGuild(
  ctx: MutationCtx,
  info: { guildId: string; name: string; iconUrl?: string },
) {
  const existing = await ctx.db
    .query("guilds")
    .withIndex("by_guildId", (q) => q.eq("guildId", info.guildId))
    .unique();
  if (existing) {
    if (existing.name !== info.name) {
      // Saved messages search by server name: rewrite theirs, in batches.
      await ctx.scheduler.runAfter(0, internal.saved.fillGuildSearchText, { guildId: info.guildId });
    }
    if (!existing.active && existing.leftAt !== undefined) {
      // Back: whoever was told Otto left, and is waiting out the erase, is told it's back.
      await ctx.scheduler.runAfter(0, internal.saved.resolveServerLeft, { guildId: info.guildId, leftAt: existing.leftAt });
    }
    await ctx.db.patch(existing._id, {
      name: info.name,
      iconUrl: info.iconUrl,
      active: true,
      // Back within 30 days: the clock to erase its data resets.
      leftAt: undefined,
    });
    return false;
  }
  await ctx.db.insert("guilds", {
    ...info,
    active: true,
    timezone: DEFAULT_TIMEZONE,
    weekStart: "monday",
    managerRoleIds: [],
    leaderboardVisibility: "public",
    joinedAt: Date.now(),
  });
  await seedGuild(ctx, info.guildId);
  return true;
}

/**
 * Otto is out of this server: stop serving it and start the clock that erases
 * its data (`guildData.purgeLeft`). Already out keeps its first time, so
 * hearing about it twice (removed from the dashboard, then Discord's event)
 * doesn't push the date back.
 */
export async function markLeft(ctx: MutationCtx, guild: Doc<"guilds">) {
  const leftAt = guild.active ? Date.now() : (guild.leftAt ?? Date.now());
  await ctx.db.patch(guild._id, { active: false, leftAt });
  // Only the first time (hearing about it twice tells no one twice). Everyone who saved a message from it hears about it.
  if (guild.active) {
    await ctx.scheduler.runAfter(NOTICE_LEFT_DELAY_MS, internal.saved.notifyServerLeft, { guildId: guild.guildId, leftAt });
  }
}

/** Bot joined a server, or a server changed its name/icon. */
export const syncFromBot = botMutation({
  args: { guild: vGuildInfo },
  handler: async (ctx, { guild }) => {
    return { created: await upsertGuild(ctx, guild) };
  },
});

/** On startup: upsert every guild the bot is in, deactivate the rest. */
export const syncAllFromBot = botMutation({
  args: { guilds: v.array(vGuildInfo) },
  handler: async (ctx, { guilds }) => {
    const present = new Set(guilds.map((g) => g.guildId));
    for (const guild of guilds) await upsertGuild(ctx, guild);
    for (const row of await ctx.db.query("guilds").collect()) {
      if (row.active && !present.has(row.guildId)) {
        await markLeft(ctx, row);
      }
    }
  },
});

/** Bot was removed. Keep the data in case it's re-added. */
export const leaveFromBot = botMutation({
  args: { guildId: v.string() },
  handler: async (ctx, { guildId }) => {
    const existing = await ctx.db
      .query("guilds")
      .withIndex("by_guildId", (q) => q.eq("guildId", guildId))
      .unique();
    if (!existing) return;
    await markLeft(ctx, existing);
    // Nobody can open a server Otto isn't in, so it comes off everyone's favorites.
    await ctx.scheduler.runAfter(0, internal.member.dropLeftFavorites, { guildId });
  },
});

export const getSettings = managerQuery({
  args: {},
  handler: async (ctx) => {
    const { guild, actor } = ctx;
    const personality = personalityOf(guild);
    return {
      guildId: guild.guildId,
      name: guild.name,
      iconUrl: guild.iconUrl,
      timezone: guild.timezone,
      weekStart: guild.weekStart,
      managerRoleIds: guild.managerRoleIds,
      leaderboardVisibility: leaderboardVisibility(guild),
      personalActions: guild.personalActions ?? true,
      ...aiSettings(guild),
      personality: personality.preset,
      darkHumor: guild.darkHumor ?? false,
      personalityNotes: personality.notes ?? "",
      aiPerDay: await limit(ctx, "aiAnswersPerDay", guild.guildId),
      liveAlertChannelId: guild.liveAlertChannelId ?? null,
      noticesChannelId: guild.noticesChannelId ?? null,
      viewer: { discordId: actor.discordId, isAdmin: actor.isAdmin },
    };
  },
});

export const updateSettings = managerMutation({
  args: {
    timezone: v.optional(v.string()),
    weekStart: v.optional(vWeekStart),
    leaderboardVisibility: v.optional(vLeaderboardVisibility),
    /** Older bots: true = public, false = managers only. */
    publicLeaderboard: v.optional(v.boolean()),
    managerRoleIds: v.optional(v.array(v.string())),
    /** The main switch. The parts below can only change while it's on. */
    aiFeatures: v.optional(v.boolean()),
    /** AI summaries on or off. */
    summaries: v.optional(v.boolean()),
    /** Personal reaction actions (🔖 saves a message) on or off. */
    personalActions: v.optional(v.boolean()),
    /** AI answers for "@Otto …" questions no saved reply covers. */
    aiAnswers: v.optional(v.boolean()),
    /** Whether AI answers may read the server's saved replies. */
    aiAnswersUseReplies: v.optional(v.boolean()),
    /** 👍 Useful and 👎 Not useful buttons on Otto's AI replies so people can rate them. The name is from when they were reactions. */
    ratingReactions: v.optional(v.boolean()),
    /** Claude writes up this server's feedback before it's filed. */
    feedbackWriteUps: v.optional(v.boolean()),
    /** How Otto sounds in jokes and AI answers. */
    personality: v.optional(vPersonality),
    /** Jokes about death and Otto's own misery, with a personality that offers them. */
    darkHumor: v.optional(v.boolean()),
    /** A server admin's own words about how Otto should sound; empty clears it. */
    personalityNotes: v.optional(v.string()),
    /** Where new live alerts post by default; null clears it. */
    liveAlertChannelId: v.optional(v.union(v.string(), v.null())),
    /** Where Otto posts about things it can't do here; null turns it off. */
    noticesChannelId: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, { guildId, ...changes }) => {
    const { guild, actor } = ctx;
    const patch: Partial<typeof guild> = {};
    const notes: string[] = [];

    if (changes.timezone !== undefined && changes.timezone !== guild.timezone) {
      if (!isValidTimezone(changes.timezone)) {
        fail("INVALID", `"${changes.timezone}" isn't a valid IANA timezone, e.g. America/Chicago.`);
      }
      patch.timezone = changes.timezone;
      notes.push(`timezone → ${changes.timezone}`);
    }
    if (changes.weekStart !== undefined && changes.weekStart !== guild.weekStart) {
      patch.weekStart = changes.weekStart;
      notes.push(`week starts → ${changes.weekStart}`);
    }
    const visibility =
      changes.leaderboardVisibility ??
      (changes.publicLeaderboard === undefined ? undefined : changes.publicLeaderboard ? "public" : "managers");
    if (visibility !== undefined && visibility !== leaderboardVisibility(guild)) {
      patch.leaderboardVisibility = visibility;
      patch.publicLeaderboard = undefined;
      notes.push(`leaderboard → ${VISIBILITY_LABELS[visibility]}`);
    }
    if (changes.managerRoleIds !== undefined) {
      // Manager roles can't grant themselves more: only real admins edit this.
      if (!actor.isAdmin) {
        fail("FORBIDDEN", "Only the server owner and members with Administrator or Manage Server can change manager roles.");
      }
      patch.managerRoleIds = [...new Set(changes.managerRoleIds)].slice(0, 25);
      notes.push(`manager roles → ${patch.managerRoleIds.length}`);
    }
    if (changes.personalActions !== undefined && changes.personalActions !== (guild.personalActions ?? true)) {
      patch.personalActions = changes.personalActions;
      notes.push(`personal actions → ${changes.personalActions ? "on" : "off"}`);
    }
    const ai = aiChoices(guild);
    const nextAi = { ...ai };
    if (changes.aiFeatures !== undefined && (changes.aiFeatures !== ai.aiFeatures || aiUndecided(guild))) {
      nextAi.aiFeatures = changes.aiFeatures;
      Object.assign(patch, nextAi);
      notes.push(`AI features → ${changes.aiFeatures ? "on" : "off"}`);
    }
    for (const part of AI_PART_KEYS) {
      const on = changes[part];
      if (on === undefined || on === ai[part]) continue;
      if (!nextAi.aiFeatures) fail("NOT_ENABLED", "AI features are off in this server. Turn them on first.");
      nextAi[part] = on;
      Object.assign(patch, nextAi);
      notes.push(`${AI_PARTS[part]} → ${on ? "on" : "off"}`);
    }
    const personality = personalityOf(guild);
    const personalityNotes = changes.personalityNotes?.trim();
    const newPreset = changes.personality !== undefined && changes.personality !== personality.preset;
    const newNotes = personalityNotes !== undefined && personalityNotes !== (personality.notes ?? "");
    const newDarkHumor = changes.darkHumor !== undefined && changes.darkHumor !== (guild.darkHumor ?? false);
    if ((newPreset || newDarkHumor || newNotes) && !nextAi.aiFeatures) {
      fail("NOT_ENABLED", "AI features are off in this server. Turn them on first.");
    }
    if (newPreset) {
      patch.personality = changes.personality;
      notes.push(`personality → ${PERSONALITIES[changes.personality!]}`);
    }
    if (newDarkHumor) {
      patch.darkHumor = changes.darkHumor;
      notes.push(`dark humor → ${changes.darkHumor ? "on" : "off"}`);
    }
    if (newNotes) {
      if (personalityNotes.length > MAX_PERSONALITY_NOTES) {
        fail("INVALID", `Keep the personality description to ${MAX_PERSONALITY_NOTES} characters or fewer.`);
      }
      patch.personalityNotes = personalityNotes || undefined;
      notes.push(`personality description → ${personalityNotes ? "updated" : "removed"}`);
    }
    if (
      changes.liveAlertChannelId !== undefined &&
      (changes.liveAlertChannelId ?? undefined) !== guild.liveAlertChannelId
    ) {
      const channelId = changes.liveAlertChannelId ?? undefined;
      if (channelId !== undefined && !/^\d{17,20}$/.test(channelId)) fail("INVALID", "That isn't a channel.");
      patch.liveAlertChannelId = channelId;
      notes.push(`live alert channel → ${channelId ? `<#${channelId}>` : "none"}`);
    }
    if (changes.noticesChannelId !== undefined && (changes.noticesChannelId ?? undefined) !== guild.noticesChannelId) {
      const channelId = changes.noticesChannelId ?? undefined;
      if (channelId !== undefined && !/^\d{17,20}$/.test(channelId)) fail("INVALID", "That isn't a channel.");
      patch.noticesChannelId = channelId;
      notes.push(`notices channel → ${channelId ? `<#${channelId}>` : "off"}`);
    }
    if (notes.length === 0) return { changed: false };

    await ctx.db.patch(guild._id, patch);
    await audit(ctx, guildId, actor, "settings.update", notes.join(", "));

    // Bucket boundaries moved: recount from the raw events.
    if (patch.timezone !== undefined || patch.weekStart !== undefined) {
      await ctx.scheduler.runAfter(0, internal.trackers.rebuildGuild, { guildId });
    }
    // Rating off: Otto takes the buttons (or its own 👍 and 👎) off recent replies.
    if (aiSettings(guild).ratingReactions && !aiSettings({ ...guild, ...patch }).ratingReactions) await startRemovingReactions(ctx, guildId);
    return { changed: true };
  },
});

export const auditLog = managerQuery({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { guildId, paginationOpts }) => {
    const result = await ctx.db
      .query("auditLog")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .order("desc")
      .paginate({ ...paginationOpts, numItems: Math.min(paginationOpts.numItems, 100) });
    const rows = result.page;
    const actors = await Promise.all(
      [...new Set(rows.map((r) => r.actorId))].map(async (id) => [
        id,
        await ctx.db
          .query("discordUsers")
          .withIndex("by_userId", (q) => q.eq("userId", id))
          .unique(),
      ] as const),
    );
    const byId = new Map(actors);
    return {
      ...result,
      page: rows.map((r) => ({
        _id: r._id,
        at: r.at,
        action: r.action,
        details: r.details,
        source: r.source,
        actorId: r.actorId,
        actorName: byId.get(r.actorId)?.displayName,
        actorAvatarUrl: byId.get(r.actorId)?.avatarUrl,
      })),
    };
  },
});

/**
 * The limits in force for this server and this person, for the "N of M"
 * under each list and the limits pages mention. They're the same values the
 * backend enforces, so a staff change shows up here. `null` means no limit
 * for this person: the owner skips the limits that the backend lets them skip.
 */
export const listLimits = managerQuery({
  args: {},
  handler: async (ctx, { guildId }) => {
    const owner = isOwner(ctx.actor.discordId);
    const skippable = async (key: LimitKey) => (owner ? null : await limit(ctx, key, guildId));
    return {
      trackers: MAX_TRACKERS,
      matchups: MAX_MATCHUPS,
      liveAlerts: await skippable("liveAlertChannels"),
      /** Roles one live alert can ping. */
      pingRoles: await skippable("liveAlertPingRoles"),
      summaries: await skippable("schedulesPerServer"),
      /** Channels one scheduled summary can post in. */
      postChannels: await skippable("schedulePostChannels"),
      /** Summaries the server can make a day, from /summarize and the Summarize app. */
      summariesPerDay: await skippable("summariesPerDay"),
      /** Seconds between one person's summaries. */
      summaryCooldownSeconds: await skippable("summaryCooldownSeconds"),
      replies: await limit(ctx, "savedRepliesPerServer", guildId),
    };
  },
});

/**
 * The server's home page: this week's top members per tracker, who's live,
 * and recent changes.
 */
export const overview = managerQuery({
  args: {},
  handler: async (ctx, { guildId }) => {
    const { guild } = ctx;
    const trackers = await ctx.db
      .query("trackers")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .collect();
    const week = bucketForDate("week", localDate(Date.now(), guild.timezone), guild.weekStart);

    const boards = await Promise.all(
      trackers
        .filter((t) => t.enabled)
        .map(async (t) => {
          const rows = await topRows(ctx, t._id, "week", week, 3);
          return { tracker: publicTracker(t), top: rows.map((r) => ({ userId: r.userId, count: r.count })) };
        }),
    );

    const subs = await ctx.db
      .query("streamSubscriptions")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .collect();
    const sources = await Promise.all(subs.map((s) => ctx.db.get(s.sourceId)));
    const live = sources
      .filter((s) => s !== null && s.isLive)
      .map((s) => ({
        login: s!.login,
        platform: s!.platform,
        displayName: s!.displayName,
        avatarUrl: s!.avatarUrl,
        url:
          s!.platform === "youtube" && s!.liveVideoId
            ? `https://www.youtube.com/watch?v=${s!.liveVideoId}`
            : sourceUrl(s!),
      }));

    const recent = await ctx.db
      .query("auditLog")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .order("desc")
      .take(5);

    const userIds = new Set([
      ...boards.flatMap((b) => b.top.map((e) => e.userId)),
      ...recent.map((r) => r.actorId),
    ]);
    const profiles = new Map(
      (
        await Promise.all(
          [...userIds].map((userId) =>
            ctx.db
              .query("discordUsers")
              .withIndex("by_userId", (q) => q.eq("userId", userId))
              .unique(),
          ),
        )
      )
        .filter((p) => p !== null)
        .map((p) => [p!.userId, p!]),
    );
    const person = (userId: string) => ({
      userId,
      displayName: profiles.get(userId)?.displayName ?? "Unknown user",
      avatarUrl: profiles.get(userId)?.avatarUrl,
    });

    return {
      weekLabel: bucketLabel("week", week),
      trackerCount: trackers.length,
      boards: boards.map((b) => ({ ...b, top: b.top.map((e) => ({ ...person(e.userId), count: e.count })) })),
      alertCount: subs.length,
      live,
      leaderboardVisibility: leaderboardVisibility(guild),
      askAboutAi: aiUndecided(guild) && claudeConfigured(),
      recent: recent.map((r) => ({
        _id: r._id,
        at: r.at,
        action: r.action,
        details: r.details,
        actor: person(r.actorId),
      })),
    };
  },
});

/** Whether Otto is in a server. The "just added" page waits on this. */
export const joined = query({
  args: { guildId: v.string() },
  handler: async (ctx, { guildId }) => {
    const guild = await getGuild(ctx, guildId);
    return guild?.active ?? false;
  },
});

/**
 * The bot reports Otto's role-level permissions (not channel overrides) when it
 * starts, joins a server, and when its role changes. Only changes are sent.
 */
export const reportBotPermissions = botMutation({
  args: { guildId: v.string(), permissions: v.string() },
  handler: async (ctx, { guildId, permissions }) => {
    if (!/^\d{1,20}$/.test(permissions)) fail("INVALID", "Permissions should be Discord's number as a string.");
    const guild = await getGuild(ctx, guildId);
    if (!guild || guild.botPermissions === permissions) return;
    await ctx.db.patch(guild._id, { botPermissions: permissions });
    // Managers hear about missing permissions, and about them coming back.
    const missing = await relevantMissing(ctx, { ...guild, botPermissions: permissions }, undefined);
    if (missing.length === 0) {
      await resolveNotice(ctx, guildId, PERMISSIONS_KEY);
      return;
    }
    const labels = missing.map((p) => p.label);
    await raiseNotice(ctx, {
      guildId,
      kind: "missingPermissions",
      key: PERMISSIONS_KEY,
      data: { labels },
      signature: labels.join(","),
    });
  },
});

/** The one notification for a server's missing permissions. */
const PERMISSIONS_KEY = "permissions";

/** Whether a server needs the permissions that belong to `rule` (see lib/permissions.ts). */
async function ruleApplies(
  ctx: QueryCtx,
  guild: Doc<"guilds">,
  rule: PermissionRule,
  context: "askOtto" | undefined,
) {
  switch (rule) {
    case "always":
      return true;
    case "alerts":
      return !!(await ctx.db
        .query("streamSubscriptions")
        .withIndex("by_guild", (q) => q.eq("guildId", guild.guildId))
        .first());
    case "soundboard":
      return !!(await ctx.db
        .query("trackers")
        .withIndex("by_guild", (q) => q.eq("guildId", guild.guildId))
        .filter((q) => q.eq(q.field("kind"), "soundboard"))
        .first());
    case "askOtto":
      if (context === "askOtto" || aiSettings(guild).aiAnswers) return true;
      return !!(await ctx.db
        .query("agentConversations")
        .withIndex("by_guild_created", (q) => q.eq("guildId", guild.guildId))
        .first());
  }
}

/**
 * What Otto's role is missing that this server needs, for the dashboard's
 * "Otto needs more permissions" banner. Empty until the bot has reported, and
 * for permissions the server doesn't use yet. The Ask Otto page passes
 * `context: "askOtto"` to show its permissions regardless.
 */
export const permissionNotices = managerQuery({
  args: { context: v.optional(v.literal("askOtto")) },
  handler: async (ctx, { context }) => {
    const missing = await relevantMissing(ctx, ctx.guild, context);
    return missing.map((p) => ({ key: p.key, label: p.label, feature: p.feature }));
  },
});

/** What Otto's role is missing that this server needs (see `permissionNotices`). */
async function relevantMissing(
  ctx: QueryCtx,
  guild: Doc<"guilds">,
  context: "askOtto" | undefined,
): Promise<OttoPermission[]> {
  const applies = new Map<PermissionRule, boolean>();
  const needed: OttoPermission[] = [];
  for (const p of missingPermissions(guild.botPermissions)) {
    if (!applies.has(p.relevant)) applies.set(p.relevant, await ruleApplies(ctx, guild, p.relevant, context));
    if (applies.get(p.relevant)) needed.push(p);
  }
  return needed;
}
