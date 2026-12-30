/**
 * Talk to Otto: what "@Otto …" questions get when no built-in command matches.
 *
 * 0. Member replies: saved replies only chosen members set off. The bot tries
 *    them on @Otto messages no command matched, and they win when they fire
 *    (see `fireMemberReply`). Otherwise the message is handled as below.
 * 1. Saved replies: answers a server wrote, matched by phrase with no AI.
 * 2. AI answers, if the server turned them on: Claude answers with the last
 *    few messages in the channel for context, up to two images from the
 *    question and the message it replies to, and the server's saved replies if its managers
 *    agreed. Limited per person and per server.
 * 3. Otherwise the bot shows its help, as before.
 *
 * Questions, messages and images go to Claude for that one answer; only who
 * asked and when is stored, for the limits.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { aiSettings } from "./lib/aiFeatures";
import { audit } from "./lib/audit";
import { answerQuestion, claudeConfigured } from "./lib/claude";
import { DiscordApiError, discordRequest, userAvatarUrl } from "./lib/discord";
import { botAction, botMutation, botQuery, fail, getGuild, managerAction, managerMutation, managerQuery } from "./lib/functions";
import { isOwner, limit } from "./lib/limits";
import { noteLimitReached } from "./lib/noticeCenter";
import { matchText } from "./lib/pattern";
import {
  cleanMemberName,
  cleanTriggers,
  isMemberReply,
  matchReply,
  MEMBER_REPLY,
  memberReplyCandidates,
  pickVariant,
  REPLY_LIMITS,
  replyVariants,
  cleanAlternatives,
} from "./lib/replies";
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
    alternatives: reply.alternatives ?? [],
    enabled: reply.enabled,
    updatedAt: reply.updatedAt,
    members: reply.members ?? [],
    chance: reply.chance,
    cooldownMinutes: reply.cooldownMinutes,
  };
}

export type PublicReply = ReturnType<typeof publicReply>;

async function repliesOf(ctx: { db: Parameters<typeof getGuild>[0]["db"] }, guildId: string) {
  return await ctx.db
    .query("savedReplies")
    .withIndex("by_guild", (q) => q.eq("guildId", guildId))
    .collect();
}

/** Delete a saved reply and when it last fired. */
export async function deleteReply(ctx: MutationCtx, reply: Doc<"savedReplies">) {
  const fire = await ctx.db
    .query("replyFires")
    .withIndex("by_reply", (q) => q.eq("replyId", reply._id))
    .unique();
  if (fire) await ctx.db.delete(fire._id);
  await ctx.db.delete(reply._id);
}

const vMember = v.object({ userId: v.string(), name: v.string() });

/** Deduped members with tidy names, or a reason they can't be saved. */
function cleanMembers(members: { userId: string; name: string }[]) {
  const seen = new Set<string>();
  const out: { userId: string; name: string }[] = [];
  for (const m of members) {
    const userId = m.userId.trim();
    if (!/^\d{15,25}$/.test(userId)) fail("INVALID", "That member doesn't look right. Pick them again.");
    if (seen.has(userId)) continue;
    seen.add(userId);
    out.push({ userId, name: cleanMemberName(m.name) || "Unknown member" });
  }
  if (out.length > MEMBER_REPLY.members) fail("INVALID", `A reply can have up to ${MEMBER_REPLY.members} chosen members.`);
  return out;
}

function wholeNumber(value: number | undefined, fallback: number, min: number, max: number, what: string) {
  const n = value ?? fallback;
  if (!Number.isInteger(n) || n < min || n > max) fail("INVALID", `Pick a ${what} from the list.`);
  return n;
}

// ------------------------------------------------------------ dashboard

/** The server's saved replies (by name) and its AI answer settings. */
export const list = managerQuery({
  args: {},
  handler: async (ctx, { guildId }) => {
    const replies = (await repliesOf(ctx, guildId)).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    );
    const ai = aiSettings(ctx.guild);
    return {
      replies: replies.map(publicReply),
      max: await limit(ctx, "savedRepliesPerServer", guildId),
      aiAnswers: ai.aiAnswers,
      aiAnswersUseReplies: ai.aiAnswersUseReplies,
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
    /** More ways to say it, up to 9. The reply above is the first. */
    alternatives: v.optional(v.array(v.string())),
    enabled: v.optional(v.boolean()),
    /** Only these members set it off. Empty or missing = anyone, by phrase. */
    members: v.optional(v.array(vMember)),
    /** Member replies: reply 1 in this many times. */
    chance: v.optional(v.number()),
    /** Member replies: minutes before it can fire again. */
    cooldownMinutes: v.optional(v.number()),
  },
  handler: async (ctx, { guildId, replyId, ...input }) => {
    const name = input.name.replace(/\s+/g, " ").trim();
    const triggers = cleanTriggers(input.triggers);
    const text = input.reply.trim();
    const members = cleanMembers(input.members ?? []);
    const forMembers = members.length > 0;
    if (!name) fail("INVALID", "Give the reply a name.");
    if (name.length > REPLY_LIMITS.name) fail("INVALID", `Keep the name to ${REPLY_LIMITS.name} characters or fewer.`);
    // A member reply can answer anything its members say to Otto, so phrases are optional there.
    if (triggers.length === 0 && !forMembers) fail("INVALID", "Add at least one phrase to listen for.");
    if (!text) fail("INVALID", "Write the reply.");
    if (text.length > REPLY_LIMITS.reply) {
      fail("INVALID", `Discord messages can be ${REPLY_LIMITS.reply} characters at most. This one is ${text.length}.`);
    }
    const more = cleanAlternatives(text, input.alternatives ?? []);
    if (!more.ok) fail("INVALID", more.message);
    const alternatives = more.value.length > 0 ? more.value : undefined;

    // Everyone's replies don't keep member settings, so switching back leaves nothing hidden behind.
    const who = forMembers
      ? {
          members,
          forMembers: true,
          chance: wholeNumber(input.chance, MEMBER_REPLY.defaultChance, 1, MEMBER_REPLY.maxChance, "chance"),
          cooldownMinutes: wholeNumber(
            input.cooldownMinutes,
            MEMBER_REPLY.defaultCooldownMinutes,
            0,
            MEMBER_REPLY.maxCooldownMinutes,
            "wait",
          ),
        }
      : { members: undefined, forMembers: undefined, chance: undefined, cooldownMinutes: undefined };

    const now = Date.now();
    if (replyId) {
      const existing = await ctx.db.get(replyId);
      if (!existing || existing.guildId !== guildId) fail("NOT_FOUND", "That reply doesn't exist anymore.");
      await ctx.db.patch(replyId, {
        name,
        triggers,
        reply: text,
        alternatives,
        enabled: input.enabled ?? existing.enabled,
        updatedAt: now,
        ...who,
      });
      await audit(ctx, guildId, ctx.actor, "reply.update", name);
      return replyId;
    }

    const max = await limit(ctx, "savedRepliesPerServer", guildId);
    const count = (await repliesOf(ctx, guildId)).length;
    if (count >= max) fail("LIMIT", `This server can have ${max} saved replies. Delete one to add another.`);
    await noteLimitReached(ctx, guildId, "savedRepliesPerServer", max, count + 1);
    const id = await ctx.db.insert("savedReplies", {
      guildId,
      name,
      triggers,
      reply: text,
      ...(alternatives ? { alternatives } : {}),
      enabled: input.enabled ?? true,
      updatedAt: now,
      ...(forMembers ? who : {}),
    });
    await audit(ctx, guildId, ctx.actor, "reply.create", name);
    return id;
  },
});

export const setEnabled = managerMutation({
  args: { replyId: v.id("savedReplies"), enabled: v.boolean() },
  handler: async (ctx, { guildId, replyId, enabled }) => {
    const reply = await ctx.db.get(replyId);
    if (!reply || reply.guildId !== guildId) fail("NOT_FOUND", "That reply doesn't exist anymore.");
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
    await deleteReply(ctx, reply);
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
    // Member replies are the bot's to send (`fireMemberReply`), and often jokes: not facts for the AI.
    const replies = (await repliesOf(ctx, guildId)).filter((r) => r.enabled && !isMemberReply(r));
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
          ? `counts messages that ${matchText({ phrases: trackerPhrases(t), pattern: t.pattern })}`
          : trackerKind(t) === "soundboard"
            ? `counts who plays ${(t.sounds ?? []).length ? (t.sounds ?? []).map((s) => `"${s.name}"`).join(" or ") : "soundboard sounds"} most in voice channels`
            : trackerKind(t) === "emojiUse"
            ? `counts who uses ${trackerEmojis(t).map((e) => e.emojiDisplay).join(" or ")} in messages most`
            : `counts ${trackerEmojis(t).map((e) => e.emojiDisplay).join(" or ")} reactions`;
      const about = t.description ? ` ${t.description.replace(/\s+/g, " ").slice(0, 200)}` : "";
      return `Tracker ${t.emojiDisplay} ${t.name}: ${how}. Leaderboard: /${t.key}.${about}`;
    });
    const ai = aiSettings(guild);
    setup.push(ai.summaries ? "AI summaries are on: /summarize." : "AI summaries are off in this server.");
    return {
      name: guild.name,
      setup,
      aiAnswers: ai.aiAnswers,
      useReplies: ai.aiAnswersUseReplies,
      replies: replies.map((r) => ({
        id: r._id,
        name: r.name,
        triggers: r.triggers,
        reply: r.reply,
        // Only the count: the text is picked in `pickSaved`, so the bot's answer has one source of truth.
        extraReplies: r.alternatives?.length ?? 0,
        enabled: true,
      })),
    };
  },
});

/**
 * Count a saved reply that was sent, for the staff Usage page. With
 * `replyId` (given only for a reply with variations) it also picks which
 * variation to send, never the one it sent last, and returns its text. Null
 * means send the reply's own text (one variation, or the reply is gone).
 */
export const countSaved = internalMutation({
  args: { replyId: v.optional(v.id("savedReplies")) },
  handler: async (ctx, { replyId }): Promise<string | null> => {
    await countUse(ctx, "saved reply");
    if (!replyId) return null;
    const reply = await ctx.db.get(replyId);
    if (!reply) return null;
    return await pickAndRemember(ctx, reply);
  },
});

/**
 * One of a reply's variations, never the same as last time. Replies with one
 * variation skip the lookup. The last choice is kept in `replyFires`, not on
 * the reply: patching `savedReplies` would resend the bot's live list of
 * member replies every time one fires, and Convex functions keep nothing in
 * memory from one call to the next. It's one small row per reply that has
 * variations, read and written only when one is sent.
 */
async function pickAndRemember(ctx: MutationCtx, reply: Doc<"savedReplies">): Promise<string> {
  const variants = replyVariants(reply);
  if (variants.length <= 1) return variants[0];
  const fire = await ctx.db
    .query("replyFires")
    .withIndex("by_reply", (q) => q.eq("replyId", reply._id))
    .unique();
  const picked = pickVariant(variants.length, fire?.lastVariant);
  // `at` is the member-reply cooldown clock, which only `fireMemberReply` moves. 0 = never fired.
  if (fire) await ctx.db.patch(fire._id, { lastVariant: picked });
  else await ctx.db.insert("replyFires", { replyId: reply._id, at: 0, lastVariant: picked });
  return variants[picked];
}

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
    const usageId = await ctx.db.insert("aiAnswerUsage", { guildId, userId, at: now });
    await noteLimitReached(ctx, guildId, "aiAnswersPerDay", perDay, today.length + 1);
    return usageId;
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

const vImage = v.object({ url: v.string(), width: v.number(), height: v.number() });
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
    /** The images attached to the question. */
    questionImages: v.optional(v.array(vImage)),
    /** The images in the message they replied to. */
    replyingToImages: v.optional(v.array(vImage)),
  },
  handler: async (ctx, args): Promise<Answer> => {
    const server = await ctx.runQuery(internal.replies.forAnswer, { guildId: args.guildId });
    if (!server) return { kind: "none" };
    const question = args.question.slice(0, 1000);

    const match = matchReply(question, server.replies);
    if (match) {
      const picked = await ctx.runMutation(internal.replies.countSaved, {
        replyId: match.reply.extraReplies > 0 ? match.reply.id : undefined,
      });
      return { kind: "saved", text: picked ?? match.reply.reply, name: match.reply.name };
    }
    if (!server.aiAnswers || !claudeConfigured()) return { kind: "none" };

    const usageId = await ctx.runMutation(internal.replies.reserve, { guildId: args.guildId, userId: args.userId });
    try {
      const line = (l: typeof vLine.type) =>
        `${l.name}${l.bot ? " (bot)" : ""}: ${l.text.replace(/\s+/g, " ").slice(0, ANSWER_CONTEXT.chars)}`.trimEnd();
      const text = await answerQuestion({
        server: server.name,
        channel: args.channelName,
        asker: args.askerName,
        question,
        recent: args.recent.slice(-ANSWER_CONTEXT.messages).map(line),
        replyingTo: args.replyingTo && line(args.replyingTo),
        questionImages: args.questionImages,
        replyingToImages: args.replyingToImages,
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

// ------------------------------------------------------------ member replies

/**
 * Every turned-on member reply, by server, for the bot to keep live. The bot
 * checks these on each @Otto message with no request, and only asks
 * `fireMemberReply` when the author is one of a reply's members.
 */
export const memberRepliesForBot = botQuery({
  args: {},
  handler: async (ctx) => {
    const rows = (
      await ctx.db
        .query("savedReplies")
        .withIndex("by_for_members_guild", (q) => q.eq("forMembers", true))
        .collect()
    ).filter((r) => r.enabled && isMemberReply(r));
    const byGuild = new Map<string, { id: Id<"savedReplies">; members: { userId: string; name: string }[]; triggers: string[]; enabled: true }[]>();
    for (const r of rows) {
      const list = byGuild.get(r.guildId) ?? [];
      list.push({ id: r._id, members: r.members ?? [], triggers: r.triggers, enabled: true });
      byGuild.set(r.guildId, list);
    }
    const out: { guildId: string; replies: NonNullable<ReturnType<typeof byGuild.get>> }[] = [];
    for (const [guildId, replies] of byGuild) {
      if ((await getGuild(ctx, guildId))?.active) out.push({ guildId, replies });
    }
    return out;
  },
});

/**
 * Someone @mentioned Otto and no command matched: send a member reply if one
 * of theirs is ready.
 * Checks it's theirs, its phrases, its cooldown, then rolls its chance, best
 * match first. Returns the reply to post, or null to handle the message as
 * usual (help, feedback, a saved reply, an AI answer). When one fires, the
 * member's saved name is brought up to date with `name`, their display name.
 */
export const fireMemberReply = botMutation({
  args: { guildId: v.string(), userId: v.string(), text: v.string(), name: v.optional(v.string()) },
  handler: async (ctx, { guildId, userId, text, name }): Promise<{ text: string; name: string } | null> => {
    const guild = await getGuild(ctx, guildId);
    if (!guild?.active) return null;
    const candidates = memberReplyCandidates(text.slice(0, 1000), userId, await repliesOf(ctx, guildId));
    const now = Date.now();
    for (const reply of candidates) {
      const fire = await ctx.db
        .query("replyFires")
        .withIndex("by_reply", (q) => q.eq("replyId", reply._id))
        .unique();
      const cooldownMs = (reply.cooldownMinutes ?? 0) * 60_000;
      if (fire && now - fire.at < cooldownMs) continue;
      const chance = reply.chance ?? 1;
      if (chance > 1 && Math.random() >= 1 / chance) continue;

      // With variations, send one that isn't the last one sent. Remember it with the cooldown clock, in one write.
      const variants = replyVariants(reply);
      const picked = variants.length > 1 ? pickVariant(variants.length, fire?.lastVariant) : undefined;
      const lastVariant = picked === undefined ? {} : { lastVariant: picked };
      if (fire) await ctx.db.patch(fire._id, { at: now, ...lastVariant });
      else await ctx.db.insert("replyFires", { replyId: reply._id, at: now, ...lastVariant });
      await countUse(ctx, "member reply");
      if (name) await renameMemberOnReplies(ctx, guildId, userId, name);
      return { text: variants[picked ?? 0], name: reply.name };
    }
    return null;
  },
});

/**
 * Save `userId`'s current name on every one of the server's member replies
 * that lists them, on or off. Only replies whose saved name differs are
 * written. Returns how many changed.
 */
async function renameMemberOnReplies(ctx: MutationCtx, guildId: string, userId: string, name: string) {
  const clean = cleanMemberName(name);
  if (!clean) return 0;
  const rows = await ctx.db
    .query("savedReplies")
    .withIndex("by_for_members_guild", (q) => q.eq("forMembers", true).eq("guildId", guildId))
    .collect();
  let changed = 0;
  for (const row of rows) {
    const members = row.members ?? [];
    if (!members.some((m) => m.userId === userId && m.name !== clean)) continue;
    await ctx.db.patch(row._id, { members: members.map((m) => (m.userId === userId ? { ...m, name: clean } : m)) });
    changed++;
  }
  return changed;
}

/**
 * A member's display name changed in Discord. The bot only calls this when
 * its live list shows a saved name that's out of date, so most name changes
 * cost nothing.
 */
export const renameMember = botMutation({
  args: { guildId: v.string(), userId: v.string(), name: v.string() },
  handler: async (ctx, { guildId, userId, name }) => renameMemberOnReplies(ctx, guildId, userId, name),
});

type ApiGuildMember = {
  nick?: string | null;
  user: { id: string; username: string; global_name?: string | null; avatar?: string | null; bot?: boolean };
};

/**
 * Find members for the member picker, by the start of their name or nickname
 * (Discord's search), or by user id. Bots are left out.
 */
export const searchMembers = managerAction({
  args: { query: v.string() },
  handler: async (ctx, { guildId, query }) => {
    const q = query.trim().replace(/^@/, "").slice(0, 100);
    if (!q) return [];
    let found: ApiGuildMember[];
    try {
      if (/^\d{15,25}$/.test(q)) {
        found = [await discordRequest<ApiGuildMember>(`/guilds/${guildId}/members/${q}`)];
      } else {
        const params = new URLSearchParams({ query: q, limit: "10" });
        found = await discordRequest<ApiGuildMember[]>(`/guilds/${guildId}/members/search?${params}`);
      }
    } catch (error) {
      if (error instanceof DiscordApiError && error.status === 404) return [];
      throw error;
    }
    return found
      .filter((m) => !m.user.bot)
      .map((m) => ({
        userId: m.user.id,
        name: m.nick || m.user.global_name || m.user.username,
        username: m.user.username,
        avatarUrl: userAvatarUrl(m.user),
      }));
  },
});
