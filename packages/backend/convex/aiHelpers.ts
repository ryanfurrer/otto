/**
 * Small AI helpers for managers, starting with "Write with AI" for tracker
 * descriptions (dashboard and /tracker describe). Only the tracker's name,
 * emoji, phrases and pattern go to Claude; no members' messages. Limited per server
 * and per person, separately from summaries.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { buildTrackerPattern, claudeConfigured, suggestTriggers, writeTrackerDescription, type BuiltPattern } from "./lib/claude";
import { PATTERN_MAX, PATTERN_REQUEST_MAX } from "./lib/pattern";
import { cleanTriggers, normalizeForMatch, REPLY_LIMITS } from "./lib/replies";
import { fail, managerAction } from "./lib/functions";
import { isOwner, limit } from "./lib/limits";
import { countUse } from "./lib/usage";


const DAY = 24 * 60 * 60 * 1000;

export const reserve = internalMutation({
  args: { guildId: v.string(), userId: v.string() },
  handler: async (ctx, { guildId, userId }) => {
    await countUse(ctx, "ai suggestion");
    // The owner skips the limits, and their uses don't count toward the server's.
    if (isOwner(userId)) return;
    const now = Date.now();
    const cooldownMs = (await limit(ctx, "aiSuggestionCooldownSeconds", guildId)) * 1000;
    const recent = await ctx.db
      .query("aiHelperUsage")
      .withIndex("by_guild_user_at", (q) =>
        q.eq("guildId", guildId).eq("userId", userId).gte("at", now - cooldownMs),
      )
      .first();
    if (recent) fail("COOLDOWN", "One moment. Try again in a few seconds.");
    const perDay = await limit(ctx, "aiSuggestionsPerDay", guildId);
    const today = await ctx.db
      .query("aiHelperUsage")
      .withIndex("by_guild_at", (q) => q.eq("guildId", guildId).gte("at", now - DAY))
      .take(perDay);
    if (today.length >= perDay) {
      fail("LIMIT", `This server has used its ${perDay} AI suggestions for today. Try again tomorrow.`);
    }
    await ctx.db.insert("aiHelperUsage", { guildId, userId, at: now });
  },
});

export const pruneUsage = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db
      .query("aiHelperUsage")
      .withIndex("by_at", (q) => q.lt("at", Date.now() - 2 * DAY))
      .take(1000);
    for (const row of old) await ctx.db.delete(row._id);
  },
});

/** A suggested description from the tracker form's current values. Nothing is saved. */
export const trackerDescription = managerAction({
  args: {
    name: v.string(),
    kind: v.union(v.literal("reaction"), v.literal("phrase"), v.literal("emojiUse"), v.literal("soundboard")),
    emojis: v.array(v.string()),
    /** Phrase trackers: their phrases. Soundboard trackers: the names of the sounds they count. */
    phrases: v.array(v.string()),
    /** Phrase trackers: their pattern, if they have one. */
    pattern: v.optional(v.string()),
    current: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ description: string }> => {
    if (!claudeConfigured()) fail("NOT_CONFIGURED", "AI helpers aren't set up on this bot.");
    const name = args.name.trim().slice(0, 32);
    if (!name) fail("INVALID", "Give the tracker a name first.");
    await ctx.runMutation(internal.aiHelpers.reserve, { guildId: args.guildId, userId: ctx.actor.discordId });
    const description = await writeTrackerDescription({
      name,
      kind: args.kind,
      emojis: args.emojis.slice(0, 10).map((e) => e.slice(0, 64)),
      phrases: args.phrases.slice(0, 10).map((p) => p.slice(0, 100)),
      pattern: args.pattern?.trim().slice(0, PATTERN_MAX) || undefined,
      current: args.current?.slice(0, 200) || undefined,
    }, { ctx, feature: "aiSuggestion", guildId: args.guildId });
    return { description };
  },
});

/** Suggested phrases for a saved reply, leaving out ones it has. Nothing is saved. */
export const replyTriggers = managerAction({
  args: {
    name: v.string(),
    reply: v.string(),
    current: v.array(v.string()),
  },
  handler: async (ctx, args): Promise<{ phrases: string[] }> => {
    if (!claudeConfigured()) fail("NOT_CONFIGURED", "AI helpers aren't set up on this bot.");
    const name = args.name.trim().slice(0, REPLY_LIMITS.name);
    const reply = args.reply.trim().slice(0, REPLY_LIMITS.reply);
    if (!name && !reply) fail("INVALID", "Write the reply first, so the AI knows what it's about.");
    await ctx.runMutation(internal.aiHelpers.reserve, { guildId: args.guildId, userId: ctx.actor.discordId });
    const current = cleanTriggers(args.current);
    const have = new Set(current.map(normalizeForMatch));
    const suggested = await suggestTriggers(
      { name, reply, current },
      { ctx, feature: "aiSuggestion", guildId: args.guildId },
    );
    return { phrases: cleanTriggers(suggested).filter((p) => !have.has(normalizeForMatch(p))) };
  },
});

/**
 * "Build with AI" on a phrase tracker: a pattern from a plain-language
 * description, with example messages and whether each counts. Only the
 * description goes to Claude. Nothing is saved here: the dashboard adds the
 * examples to the tracker's test messages, which save with its form.
 */
export const trackerPattern = managerAction({
  args: {
    description: v.string(),
    matchCase: v.boolean(),
    /** The pattern in the field now, so a second try comes out different. */
    current: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<BuiltPattern> => {
    if (!claudeConfigured()) fail("NOT_CONFIGURED", "AI helpers aren't set up on this bot.");
    const description = args.description.replace(/\s+/g, " ").trim();
    if (description.length < 2) fail("INVALID", "Describe what to count first.");
    if (description.length > PATTERN_REQUEST_MAX) {
      fail("INVALID", `Keep the description under ${PATTERN_REQUEST_MAX} characters.`);
    }
    await ctx.runMutation(internal.aiHelpers.reserve, { guildId: args.guildId, userId: ctx.actor.discordId });
    return await buildTrackerPattern(
      { description, matchCase: args.matchCase, current: args.current?.trim().slice(0, PATTERN_MAX) || undefined },
      { ctx, feature: "aiSuggestion", guildId: args.guildId },
    );
  },
});
