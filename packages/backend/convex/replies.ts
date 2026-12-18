/**
 * Talk to Otto: what "@Otto …" questions get when no built-in command matches.
 *
 * 1. Saved replies: answers a server wrote, matched by phrase with no AI.
 * 2. AI answers, if the server turned them on: Claude answers with the last
 *    few messages in the channel for context, and the server's saved replies
 *    if its managers agreed. Limited per person and per server.
 * 3. Otherwise the bot shows its help, as before.
 *
 * Questions and messages go to Claude for that one answer; only who asked and
 * when is stored, for the limits.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";
import { audit } from "./lib/audit";
import { answerQuestion, claudeConfigured } from "./lib/claude";
import { botAction, fail, getGuild, managerMutation, managerQuery } from "./lib/functions";
import { isOwner, limit } from "./lib/limits";
import { cleanTriggers, matchReply, REPLY_LIMITS } from "./lib/replies";
import { countUse } from "./lib/usage";
import { trackerEmojis, trackerKind, trackerPhrases } from "./trackers";

const DAY = 24 * 60 * 60 * 1000;
/** Most recent messages an AI answer reads, and how far back. */
export const ANSWER_CONTEXT = { messages: 10, minutes: 30, chars: 600 } as const;
/** Most saved-reply text one AI answer reads, so a big FAQ doesn't make every answer expensive. */
const FACTS_CHARS = 12_000;

/** Saved replies for the AI, in order, until FACTS_CHARS. */
function factsFrom(replies: { name: string; reply: string }[]) {
  const facts: { name: string; reply: string }[] = [];
  let total = 0;
  for (const r of replies) {
    total += r.name.length + r.reply.length;
    if (total > FACTS_CHARS) break;
    facts.push({ name: r.name, reply: r.reply });
  }
  return facts;
}

function publicReply(reply: Doc<"savedReplies">) {
  return {
    _id: reply._id,
    name: reply.name,
    triggers: reply.triggers,
    reply: reply.reply,
    enabled: reply.enabled,
    updatedAt: reply.updatedAt,
  };
}

export type PublicReply = ReturnType<typeof publicReply>;

async function repliesOf(ctx: { db: Parameters<typeof getGuild>[0]["db"] }, guildId: string) {
  return await ctx.db
    .query("savedReplies")
    .withIndex("by_guild", (q) => q.eq("guildId", guildId))
    .collect();
}

// ------------------------------------------------------------ dashboard

/** The server's saved replies (by name) and its AI answer settings. */
export const list = managerQuery({
  args: {},
  handler: async (ctx, { guildId }) => {
    const replies = (await repliesOf(ctx, guildId)).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    );
    return {
      replies: replies.map(publicReply),
      max: await limit(ctx, "savedRepliesPerServer", guildId),
      aiAnswers: ctx.guild.aiAnswers ?? false,
      aiAnswersUseReplies: ctx.guild.aiAnswersUseReplies ?? false,
      /** Whether this bot has an AI provider key at all. */
      aiAvailable: claudeConfigured(),
      aiPerDay: await limit(ctx, "aiAnswersPerDay", guildId),
    };
  },
});

/** Create a reply (no `replyId`) or change one. */
export const save = managerMutation({
  args: {
    replyId: v.optional(v.id("savedReplies")),
    name: v.string(),
    triggers: v.array(v.string()),
    reply: v.string(),
    enabled: v.optional(v.boolean()),
  },
  handler: async (ctx, { guildId, replyId, ...input }) => {
    const name = input.name.replace(/\s+/g, " ").trim();
    const triggers = cleanTriggers(input.triggers);
    const text = input.reply.trim();
    if (!name) fail("INVALID", "Give the reply a name.");
    if (name.length > REPLY_LIMITS.name) fail("INVALID", `Keep the name under ${REPLY_LIMITS.name} characters.`);
    if (triggers.length === 0) fail("INVALID", "Add at least one phrase to listen for.");
    if (!text) fail("INVALID", "Write the reply.");
    if (text.length > REPLY_LIMITS.reply) {
      fail("INVALID", `Discord messages can be ${REPLY_LIMITS.reply} characters at most. This one is ${text.length}.`);
    }

    const now = Date.now();
    if (replyId) {
      const existing = await ctx.db.get(replyId);
      if (!existing || existing.guildId !== guildId) fail("NOT_FOUND", "That reply doesn't exist any more.");
      await ctx.db.patch(replyId, {
        name,
        triggers,
        reply: text,
        enabled: input.enabled ?? existing.enabled,
        updatedAt: now,
      });
      await audit(ctx, guildId, ctx.actor, "reply.update", name);
      return replyId;
    }

    const max = await limit(ctx, "savedRepliesPerServer", guildId);
    const count = (await repliesOf(ctx, guildId)).length;
    if (count >= max) fail("LIMIT", `This server can have ${max} saved replies. Delete one to add another.`);
    const id = await ctx.db.insert("savedReplies", {
      guildId,
      name,
      triggers,
      reply: text,
      enabled: input.enabled ?? true,
      updatedAt: now,
    });
    await audit(ctx, guildId, ctx.actor, "reply.create", name);
    return id;
  },
});

export const setEnabled = managerMutation({
  args: { replyId: v.id("savedReplies"), enabled: v.boolean() },
  handler: async (ctx, { guildId, replyId, enabled }) => {
    const reply = await ctx.db.get(replyId);
    if (!reply || reply.guildId !== guildId) fail("NOT_FOUND", "That reply doesn't exist any more.");
    if (reply.enabled === enabled) return;
    await ctx.db.patch(replyId, { enabled, updatedAt: Date.now() });
    await audit(ctx, guildId, ctx.actor, enabled ? "reply.enable" : "reply.disable", reply.name);
  },
});

export const remove = managerMutation({
  args: { replyId: v.id("savedReplies") },
  handler: async (ctx, { guildId, replyId }) => {
    const reply = await ctx.db.get(replyId);
    if (!reply || reply.guildId !== guildId) return;
    await ctx.db.delete(replyId);
    await audit(ctx, guildId, ctx.actor, "reply.delete", reply.name);
  },
});

// ------------------------------------------------------------ answering

/** What answering needs: the server's settings and its turned-on replies. */
export const forAnswer = internalQuery({
  args: { guildId: v.string() },
  handler: async (ctx, { guildId }) => {
    const guild = await getGuild(ctx, guildId);
    if (!guild?.active) return null;
    const replies = (await repliesOf(ctx, guildId)).filter((r) => r.enabled);
    const trackers = (
      await ctx.db
        .query("trackers")
        .withIndex("by_guild", (q) => q.eq("guildId", guildId))
        .collect()
    ).filter((t) => t.enabled);
    // What Otto is set up to do here, so answers about Otto match this server.
    const setup = trackers.map((t) => {
      const how =
        trackerKind(t) === "phrase"
          ? `counts messages that say ${trackerPhrases(t).map((p) => `"${p}"`).join(" or ")}`
          : trackerKind(t) === "soundboard"
            ? `counts who plays ${(t.sounds ?? []).length ? (t.sounds ?? []).map((s) => `"${s.name}"`).join(" or ") : "soundboard sounds"} most in voice channels`
            : trackerKind(t) === "emojiUse"
            ? `counts who uses ${trackerEmojis(t).map((e) => e.emojiDisplay).join(" or ")} in messages most`
            : `counts ${trackerEmojis(t).map((e) => e.emojiDisplay).join(" or ")} reactions`;
      const about = t.description ? ` ${t.description.replace(/\s+/g, " ").slice(0, 200)}` : "";
      return `Tracker ${t.emojiDisplay} ${t.name}: ${how}. Leaderboard: /${t.key}.${about}`;
    });
    setup.push(guild.summaries ? "AI summaries are on: /summarize." : "AI summaries are off in this server.");
    return {
      name: guild.name,
      setup,
      aiAnswers: guild.aiAnswers ?? false,
      useReplies: guild.aiAnswersUseReplies ?? false,
      replies: replies.map((r) => ({ name: r.name, triggers: r.triggers, reply: r.reply, enabled: true })),
    };
  },
});

/** Count a saved reply that was sent, for the staff Usage page. */
export const countSaved = internalMutation({
  args: {},
  handler: async (ctx) => {
    await countUse(ctx, "saved reply");
  },
});

/** Check the limits allow an AI answer, then record it. Null id = the owner, who skips them. */
export const reserve = internalMutation({
  args: { guildId: v.string(), userId: v.string() },
  handler: async (ctx, { guildId, userId }): Promise<Id<"aiAnswerUsage"> | null> => {
    await countUse(ctx, "ai answer");
    if (isOwner(userId)) return null;
    const now = Date.now();

    const cooldownMs = (await limit(ctx, "aiAnswerCooldownSeconds", guildId)) * 1000;
    const perPerson = await limit(ctx, "aiAnswersPerPerson", guildId);
    const mine = await ctx.db
      .query("aiAnswerUsage")
      .withIndex("by_guild_user_at", (q) => q.eq("guildId", guildId).eq("userId", userId).gte("at", now - DAY))
      .order("desc")
      .take(Math.max(perPerson, 1));
    if (mine[0] && mine[0].at > now - cooldownMs) {
      const wait = Math.ceil((mine[0].at + cooldownMs - now) / 1000);
      fail("COOLDOWN", `One moment. Ask me again in ${wait} ${wait === 1 ? "second" : "seconds"}.`);
    }
    if (mine.length >= perPerson) {
      const reopens = Math.floor((mine[mine.length - 1].at + DAY) / 1000);
      fail("LIMIT", `You've asked me ${perPerson} questions today. Ask again <t:${reopens}:R>.`);
    }

    const perDay = await limit(ctx, "aiAnswersPerDay", guildId);
    const today = await ctx.db
      .query("aiAnswerUsage")
      .withIndex("by_guild_at", (q) => q.eq("guildId", guildId).gte("at", now - DAY))
      .take(perDay);
    if (today.length >= perDay) {
      const reopens = Math.floor(((today[0]?.at ?? now) + DAY) / 1000);
      fail(
        "LIMIT",
        perDay === 0
          ? "AI answers are paused in this server."
          : `This server has used its ${perDay} AI answers for today. More free up <t:${reopens}:R>.`,
      );
    }
    return await ctx.db.insert("aiAnswerUsage", { guildId, userId, at: now });
  },
});

/** The answer failed: give the use back. */
export const release = internalMutation({
  args: { usageId: v.id("aiAnswerUsage") },
  handler: async (ctx, { usageId }) => {
    if (await ctx.db.get(usageId)) await ctx.db.delete(usageId);
  },
});

export const pruneUsage = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db
      .query("aiAnswerUsage")
      .withIndex("by_at", (q) => q.lt("at", Date.now() - 2 * DAY))
      .take(1000);
    for (const row of old) await ctx.db.delete(row._id);
  },
});

const vLine = v.object({ name: v.string(), text: v.string(), bot: v.optional(v.boolean()) });

export type Answer =
  | { kind: "saved"; text: string; name: string }
  | { kind: "ai"; text: string }
  /** Nothing to say: the bot shows its help. */
  | { kind: "none" };

/**
 * Answer an "@Otto …" question the built-in commands didn't handle. The bot
 * sends what it read of the channel, so nothing here calls Discord.
 */
export const answer = botAction({
  args: {
    guildId: v.string(),
    channelName: v.string(),
    userId: v.string(),
    askerName: v.string(),
    question: v.string(),
    /** Recent messages in the channel, oldest first, not including the question. */
    recent: v.array(vLine),
    /** The message they replied to, if any. */
    replyingTo: v.optional(vLine),
  },
  handler: async (ctx, args): Promise<Answer> => {
    const server = await ctx.runQuery(internal.replies.forAnswer, { guildId: args.guildId });
    if (!server) return { kind: "none" };
    const question = args.question.slice(0, 1000);

    const match = matchReply(question, server.replies);
    if (match) {
      await ctx.runMutation(internal.replies.countSaved, {});
      return { kind: "saved", text: match.reply.reply, name: match.reply.name };
    }
    if (!server.aiAnswers || !claudeConfigured()) return { kind: "none" };

    const usageId = await ctx.runMutation(internal.replies.reserve, { guildId: args.guildId, userId: args.userId });
    try {
      const line = (l: typeof vLine.type) =>
        `${l.name}${l.bot ? " (bot)" : ""}: ${l.text.replace(/\s+/g, " ").slice(0, ANSWER_CONTEXT.chars)}`;
      const text = await answerQuestion({
        server: server.name,
        channel: args.channelName,
        asker: args.askerName,
        question,
        recent: args.recent.slice(-ANSWER_CONTEXT.messages).map(line),
        replyingTo: args.replyingTo && line(args.replyingTo),
        facts: server.useReplies ? factsFrom(server.replies) : [],
        setup: server.setup,
      }, { ctx, feature: "aiAnswer", guildId: args.guildId });
      return { kind: "ai", text };
    } catch (error) {
      if (usageId) await ctx.runMutation(internal.replies.release, { usageId });
      throw error;
    }
  },
});
