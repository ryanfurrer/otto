/**
 * Talk to Otto: what "@Otto …" questions get when no built-in command matches.
 * Any-message replies also answer messages that never mention Otto, and get the
 * first try at ones that do (see `fireChatReply`).
 *
 * 0. Member replies: saved replies only chosen members set off. The bot tries
 *    them on @Otto messages no command matched, and they win when they fire
 *    (see `fireMemberReply`). Otherwise the message is handled as below.
 * 1. Saved replies: answers a server wrote, matched by phrase with no AI.
 * 2. AI answers, if the server turned them on: Claude answers with the last
 *    few messages in the channel for context, up to two images or GIFs from the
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
import type { AiEffort } from "./lib/aiCost";
import { audit } from "./lib/audit";
import { adaptReply, answerQuestion, banter, claudeConfigured } from "./lib/claude";
import { linksAsNotes } from "./lib/links";
import { personalityOf } from "./lib/personality";
import { DiscordApiError, discordRequest, userAvatarUrl } from "./lib/discord";
import { botAction, botMutation, botQuery, fail, getGuild, managerAction, managerMutation, managerQuery } from "./lib/functions";
import { isOwner, limit } from "./lib/limits";
import { noteLimitReached } from "./lib/noticeCenter";
import { matchText } from "./lib/pattern";
import {
  CHAT_REPLY,
  cleanMemberName,
  cleanTriggers,
  isMemberReply,
  matchReply,
  MEMBER_REPLY,
  memberReplyCandidates,
  normalizeForMatch,
  pickVariant,
  REPLY_LIMITS,
  replyVariants,
  cleanAlternatives,
  sliceUnits,
} from "./lib/replies";
import { countUse } from "./lib/usage";
import { vChannelMode } from "./schema";
import { checkChannels, trackerEmojis, trackerKind, trackerPhrases } from "./trackers";

const DAY = 24 * 60 * 60 * 1000;
/** Most recent messages an AI answer reads, and how far back. */
export const ANSWER_CONTEXT = { messages: 10, minutes: 30, chars: 600, replyToChars: 60, saidBefore: 50 } as const;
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
    anyMessage: reply.anyMessage ?? false,
    repliesBeforeRest: reply.repliesBeforeRest,
    aiAdapts: reply.aiAdapts ?? false,
    channelMode: reply.channelMode ?? ("all" as const),
    channelIds: reply.channelIds ?? [],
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
    /** Member and any-message replies: reply 1 in this many times. */
    chance: v.optional(v.number()),
    /** Member and any-message replies: minutes before it can fire again. */
    cooldownMinutes: v.optional(v.number()),
    /** Any message with a phrase sets it off, not only messages to Otto. */
    anyMessage: v.optional(v.boolean()),
    /** Any-message replies: how many it sends before it rests. */
    repliesBeforeRest: v.optional(v.number()),
    /** Any-message replies: AI writes one that fits the chat, in the tone of these. */
    aiAdapts: v.optional(v.boolean()),
    /** Any-message replies: where it listens. */
    channelMode: v.optional(vChannelMode),
    channelIds: v.optional(v.array(v.string())),
  },
  handler: async (ctx, { guildId, replyId, ...input }) => {
    const name = input.name.replace(/\s+/g, " ").trim();
    const triggers = cleanTriggers(input.triggers);
    const text = input.reply.trim();
    const members = cleanMembers(input.members ?? []);
    const forMembers = members.length > 0;
    const anyMessage = input.anyMessage ?? false;
    if (!name) fail("INVALID", "Give the reply a name.");
    if (name.length > REPLY_LIMITS.name) fail("INVALID", `Keep the name to ${REPLY_LIMITS.name} characters or fewer.`);
    // A member reply can answer anything its members say to Otto, so phrases are optional there.
    if (triggers.length === 0 && (!forMembers || anyMessage)) fail("INVALID", "Add at least one phrase to listen for.");
    if (!text) fail("INVALID", "Write the reply.");
    if (text.length > REPLY_LIMITS.reply) {
      fail("INVALID", `Discord messages can be ${REPLY_LIMITS.reply} characters at most. This one is ${text.length}.`);
    }
    const more = cleanAlternatives(text, input.alternatives ?? []);
    if (!more.ok) fail("INVALID", more.message);
    const alternatives = more.value.length > 0 ? more.value : undefined;

    // Settings a reply doesn't use aren't kept, so switching back leaves nothing hidden behind.
    const defaults = anyMessage ? CHAT_REPLY : MEMBER_REPLY;
    const paced = forMembers || anyMessage;
    const channels = anyMessage ? checkChannels(input.channelMode ?? "all", input.channelIds, "A reply") : undefined;
    const settings = {
      members: forMembers ? members : undefined,
      forMembers: forMembers || undefined,
      chance: paced ? wholeNumber(input.chance, defaults.defaultChance, 1, MEMBER_REPLY.maxChance, "chance") : undefined,
      cooldownMinutes: paced
        ? wholeNumber(
            input.cooldownMinutes,
            defaults.defaultCooldownMinutes,
            anyMessage ? CHAT_REPLY.minCooldownMinutes : 0,
            MEMBER_REPLY.maxCooldownMinutes,
            "wait",
          )
        : undefined,
      anyMessage: anyMessage || undefined,
      repliesBeforeRest: anyMessage
        ? wholeNumber(input.repliesBeforeRest, CHAT_REPLY.defaultInARow, 1, CHAT_REPLY.maxInARow, "number of replies")
        : undefined,
      aiAdapts: (anyMessage && input.aiAdapts) || undefined,
      channelMode: channels?.channelMode,
      channelIds: channels?.channelIds,
    };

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
        ...settings,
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
      ...settings,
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
    // Member replies are the bot's to send (`fireMemberReply`).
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
      personality: personalityOf(guild),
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
        anyMessage: r.anyMessage ?? false,
        variants: replyVariants(r),
        channelMode: r.channelMode,
        channelIds: r.channelIds,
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

/** The server's AI answers in the last day, up to its limit. */
async function usedToday(ctx: MutationCtx, guildId: string, now: number) {
  const perDay = await limit(ctx, "aiAnswersPerDay", guildId);
  const today = await ctx.db
    .query("aiAnswerUsage")
    .withIndex("by_guild_at", (q) => q.eq("guildId", guildId).gte("at", now - DAY))
    .take(perDay);
  return { perDay, today };
}

/** Check the limits allow an AI answer, then record it. Null id = the owner, who skips them. */
export const reserve = internalMutation({
  args: {
    guildId: v.string(),
    userId: v.string(),
    /** Replying to Otto is a back-and-forth, so it skips the wait between answers. It still counts. */
    noWait: v.optional(v.boolean()),
  },
  handler: async (ctx, { guildId, userId, noWait }): Promise<Id<"aiAnswerUsage"> | null> => {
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
    if (!noWait && mine[0] && mine[0].at > now - cooldownMs) {
      const wait = Math.ceil((mine[0].at + cooldownMs - now) / 1000);
      fail("COOLDOWN", `One moment. Ask me again in ${wait} ${wait === 1 ? "second" : "seconds"}.`);
    }
    if (mine.length >= perPerson) {
      const reopens = Math.floor((mine[mine.length - 1].at + DAY) / 1000);
      fail("LIMIT", `You've asked me ${perPerson} questions today. Ask again <t:${reopens}:R>.`);
    }

    const { perDay, today } = await usedToday(ctx, guildId, now);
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

const vImage = v.object({ url: v.string(), width: v.number(), height: v.number(), gif: v.optional(v.boolean()) });
const vReplyTo = v.object({
  /** Otto said it. */
  own: v.optional(v.boolean()),
  /** Left out when the message isn't among the ones Claude reads. */
  name: v.optional(v.string()),
  text: v.optional(v.string()),
});
const vLine = v.object({
  name: v.string(),
  text: v.string(),
  bot: v.optional(v.boolean()),
  /** Otto said it. */
  own: v.optional(v.boolean()),
  /** Otto said it joining in on a chat, in words AI wrote. */
  chatLine: v.optional(v.boolean()),
  /** The message it answers, if it's a reply. */
  replyTo: v.optional(vReplyTo),
});

const oneLine = (text: string) => linksAsNotes(text).replace(/\s+/g, " ").trim();

/** Whose message a reply answers, and how it starts: "Sam, “we lost by one…”", "you", "an earlier message". */
function answered({ own, name, text }: typeof vReplyTo.type) {
  const whose = own ? "you" : (name ?? "an earlier message");
  const words = oneLine(text ?? "");
  const start = sliceUnits(words, ANSWER_CONTEXT.replyToChars);
  return words ? `${whose}, “${start.trimEnd()}${start === words ? "" : "…"}”` : whose;
}

/** A message as Claude reads it: "Sam: hello", "Otto (you): hi", "Ana (replying to Sam, “hello”): [posted a GIF]". */
export function lineText({ name, text, bot, own, replyTo }: typeof vLine.type) {
  const notes = [own ? "you" : bot ? "bot" : "", replyTo ? `replying to ${answered(replyTo)}` : ""].filter(Boolean);
  return `${name}${notes.length ? ` (${notes.join(", ")})` : ""}: ${sliceUnits(oneLine(text), ANSWER_CONTEXT.chars)}`.trimEnd();
}

/** What Claude reads of the channel, and what Otto said there. `saidBefore` is only compared with its drafts here. */
function chatContext({ recent, saidBefore = [] }: { recent: (typeof vLine.type)[]; saidBefore?: string[] }) {
  const read = recent.slice(-ANSWER_CONTEXT.messages);
  return {
    recent: read.map(lineText),
    said: read.filter((line) => line.own).map((line) => line.text),
    saidBefore: saidBefore.slice(0, ANSWER_CONTEXT.saidBefore),
  };
}

/** Whether `text` is one of the server's own any-message replies, word for word. */
function isWrittenJoke(text: string, replies: { anyMessage: boolean; variants: string[] }[]) {
  const said = normalizeForMatch(text);
  return replies.some((r) => r.anyMessage && r.variants.some((variant) => normalizeForMatch(variant) === said));
}

export type Answer =
  | { kind: "saved"; text: string; name: string }
  /** `effort` is what it was written with, for its rating (`ratings.register`). */
  | { kind: "ai"; text: string; effort: AiEffort }
  /** A line back to someone who's only chatting or joking with Otto. */
  | { kind: "banter"; text: string }
  /** Say nothing at all: a limit notice would spoil the joke. */
  | { kind: "quiet" }
  /** Nothing to say: the bot shows its help. */
  | { kind: "none" };

/** Whether a question gets an AI answer, which is when the bot should wait for a GIF's preview. */
export const getsAiAnswer = botQuery({
  args: { guildId: v.string(), channelPath: v.optional(v.array(v.string())), question: v.string() },
  handler: async (ctx, { guildId, channelPath, question }) => {
    const guild = await getGuild(ctx, guildId);
    if (!guild?.active || !aiSettings(guild).aiAnswers || !claudeConfigured()) return false;
    return !matchReply(question.slice(0, 1000), await repliesOf(ctx, guildId), channelPath);
  },
});

/**
 * Answer an "@Otto …" question the built-in commands didn't handle. The bot
 * sends what it read of the channel, so nothing here calls Discord.
 */
export const answer = botAction({
  args: {
    guildId: v.string(),
    channelName: v.string(),
    /** The channel and what it sits in, for replies that only listen in some channels. */
    channelPath: v.optional(v.array(v.string())),
    userId: v.string(),
    askerName: v.string(),
    question: v.string(),
    /** Recent messages in the channel, oldest first, not including the question. */
    recent: v.array(vLine),
    /** Otto's own chat lines from before `recent`. Never sent to Claude or stored. */
    saidBefore: v.optional(v.array(v.string())),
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
    const match = matchReply(args.question.slice(0, 1000), server.replies, args.channelPath);
    if (match) {
      const picked = await ctx.runMutation(internal.replies.countSaved, {
        replyId: match.reply.extraReplies > 0 ? match.reply.id : undefined,
      });
      return { kind: "saved", text: picked ?? match.reply.reply, name: match.reply.name };
    }
    if (!server.aiAnswers || !claudeConfigured()) return { kind: "none" };
    const question = sliceUnits(linksAsNotes(args.question), 1000);

    const { guildId, userId, replyingTo } = args;
    const joke = replyingTo?.own && (replyingTo.chatLine || isWrittenJoke(replyingTo.text, server.replies));
    let usageId: Id<"aiAnswerUsage"> | null;
    try {
      usageId = await ctx.runMutation(internal.replies.reserve, { guildId, userId, noWait: replyingTo?.own });
    } catch (error) {
      if (joke) return { kind: "quiet" };
      throw error;
    }
    // A comeback can't look at pictures, so a joke about one goes straight to an answer, which can.
    if (joke && !args.questionImages?.length) {
      const moment = {
        server: server.name,
        personality: server.personality,
        channel: args.channelName,
        asker: args.askerName,
        message: question,
        ...chatContext(args),
        joke: linksAsNotes(replyingTo.text),
      };
      const line = await banter(moment, { ctx, feature: "chatReply", guildId }).catch((error) => {
        console.warn("Playing along failed; answering normally", error);
        return null;
      });
      if (line) return { kind: "banter", text: line };
    }
    try {
      const { text, chatting, effort } = await answerQuestion({
        server: server.name,
        personality: server.personality,
        channel: args.channelName,
        asker: args.askerName,
        question,
        ...chatContext(args),
        replyingTo: args.replyingTo && lineText(args.replyingTo),
        questionImages: args.questionImages,
        replyingToImages: args.replyingToImages,
        // Any-message replies are often jokes, so they aren't facts for the AI.
        facts: server.useReplies ? factsFrom(server.replies.filter((r) => !r.anyMessage)) : [],
        setup: server.setup,
      }, { ctx, feature: "aiAnswer", guildId: args.guildId });
      return chatting ? { kind: "banter", text } : { kind: "ai", text, effort };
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
    const byGuild = new Map<string, { id: Id<"savedReplies">; members: { userId: string; name: string }[]; triggers: string[]; enabled: true; anyMessage: boolean }[]>();
    for (const r of rows) {
      const list = byGuild.get(r.guildId) ?? [];
      list.push({ id: r._id, members: r.members ?? [], triggers: r.triggers, enabled: true, anyMessage: r.anyMessage ?? false });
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
    // Any-message replies had their turn before this (`fireChatReply`).
    const replies = (await repliesOf(ctx, guildId)).filter((r) => !r.anyMessage);
    for (const reply of memberReplyCandidates(text.slice(0, 1000), userId, replies)) {
      const result = await fireIfReady(ctx, reply);
      if (result.sent === undefined) continue;
      await countUse(ctx, "member reply");
      if (name) await renameMemberOnReplies(ctx, guildId, userId, name);
      return { text: result.sent, name: reply.name };
    }
    return null;
  },
});

/**
 * Send a reply unless it's resting or misses its chance: picks the text and
 * records it. An any-message reply rests after `repliesBeforeRest` in a row, a
 * member reply after each one. `restingUntil` is set only when it's resting.
 */
async function fireIfReady(
  ctx: MutationCtx,
  reply: Doc<"savedReplies">,
): Promise<{ sent: string } | { sent?: undefined; restingUntil?: number }> {
  const now = Date.now();
  const fire = await ctx.db
    .query("replyFires")
    .withIndex("by_reply", (q) => q.eq("replyId", reply._id))
    .unique();
  const restsAt = reply.anyMessage ? (reply.repliesBeforeRest ?? CHAT_REPLY.defaultInARow) : 1;
  const readyAt = fire ? fire.at + (reply.cooldownMinutes ?? 0) * 60_000 : 0;
  const recent = fire && now < readyAt ? (fire.inARow ?? 1) : 0;
  if (recent >= restsAt) return { restingUntil: readyAt };
  const chance = reply.chance ?? 1;
  if (chance > 1 && Math.random() >= 1 / chance) return {};

  // With variations, send one that isn't the last one sent. Remember it with the cooldown clock, in one write.
  const variants = replyVariants(reply);
  const picked = variants.length > 1 ? pickVariant(variants.length, fire?.lastVariant) : undefined;
  const sent = {
    at: now,
    ...(picked === undefined ? {} : { lastVariant: picked }),
    ...(reply.anyMessage ? { inARow: recent + 1 } : {}),
  };
  if (fire) await ctx.db.patch(fire._id, sent);
  else await ctx.db.insert("replyFires", { replyId: reply._id, ...sent });
  return { sent: variants[picked ?? 0] };
}

// ------------------------------------------------------------ any-message replies

/**
 * Every turned-on any-message reply, by server, for the bot to keep live. The
 * bot matches phrases itself, so message text stays there and most messages
 * cost no request.
 */
export const chatRepliesForBot = botQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("savedReplies")
      .withIndex("by_any_message", (q) => q.eq("anyMessage", true))
      .collect();
    const toReply = (r: Doc<"savedReplies">) => ({
      id: r._id,
      triggers: r.triggers,
      members: r.members,
      enabled: true,
      anyMessage: true,
      channelMode: r.channelMode,
      channelIds: r.channelIds,
    });
    const byGuild = new Map<string, ReturnType<typeof toReply>[]>();
    for (const r of rows) {
      if (r.enabled) byGuild.set(r.guildId, [...(byGuild.get(r.guildId) ?? []), toReply(r)]);
    }
    const out: { guildId: string; replies: ReturnType<typeof toReply>[] }[] = [];
    for (const [guildId, replies] of byGuild) {
      if ((await getGuild(ctx, guildId))?.active) out.push({ guildId, replies });
    }
    return out;
  },
});

/**
 * A message had a phrase of these any-message replies, best match first: send
 * the first one that's ready. The bot did the matching, so the text never gets
 * here. `resting` tells the bot which ones not to ask about until when. With
 * `adapt`, AI should write the line (`adaptChatReply`), and `text` is what to
 * send if it can't.
 */
export const fireChatReply = botMutation({
  args: { guildId: v.string(), replyIds: v.array(v.id("savedReplies")) },
  handler: async (ctx, { guildId, replyIds }) => {
    const resting: { id: Id<"savedReplies">; until: number }[] = [];
    const guild = await getGuild(ctx, guildId);
    if (!guild?.active) return { text: null, resting };
    for (const id of replyIds) {
      const reply = await ctx.db.get(id);
      if (!reply || reply.guildId !== guildId || !reply.enabled || !reply.anyMessage) continue;
      const result = await fireIfReady(ctx, reply);
      if (result.sent !== undefined) {
        await countUse(ctx, "chat reply");
        const adapt = reply.aiAdapts && aiSettings(guild).aiAnswers && claudeConfigured() ? id : undefined;
        return { text: result.sent, adapt, resting };
      }
      if (result.restingUntil) resting.push({ id, until: result.restingUntil });
    }
    return { text: null, resting };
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

/** What adapting a reply needs, once the server's daily AI limit allows it. Null when it shouldn't. */
export const reserveAdapt = internalMutation({
  args: { guildId: v.string(), replyId: v.id("savedReplies") },
  handler: async (ctx, { guildId, replyId }) => {
    const guild = await getGuild(ctx, guildId);
    const reply = await ctx.db.get(replyId);
    if (!guild?.active || !aiSettings(guild).aiAnswers) return null;
    if (!reply || reply.guildId !== guildId || !reply.enabled || !reply.anyMessage || !reply.aiAdapts) return null;
    const now = Date.now();
    const { perDay, today } = await usedToday(ctx, guildId, now);
    if (today.length >= perDay) return null;
    const usageId = await ctx.db.insert("aiAnswerUsage", { guildId, at: now });
    await noteLimitReached(ctx, guildId, "aiAnswersPerDay", perDay, today.length + 1);
    return { usageId, server: guild.name, personality: personalityOf(guild), variants: replyVariants(reply) };
  },
});

/**
 * Write an any-message reply that fits the chat. `fallback` means send the
 * written line instead (AI is off, over its limit or failed), and `quiet`
 * means the moment is wrong for it: send nothing.
 */
export const adaptChatReply = botAction({
  args: {
    guildId: v.string(),
    replyId: v.id("savedReplies"),
    channelName: v.string(),
    askerName: v.string(),
    message: v.string(),
    /** The message it answers, if it's a reply. */
    replyTo: v.optional(vReplyTo),
    /** Recent messages in the channel, oldest first, not including the message. */
    recent: v.array(vLine),
    /** Otto's own chat lines from before `recent`. Never sent to Claude or stored. */
    saidBefore: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args): Promise<{ kind: "ai"; text: string } | { kind: "quiet" } | { kind: "fallback" }> => {
    if (!claudeConfigured()) return { kind: "fallback" };
    const { guildId, replyId } = args;
    const reserved = await ctx.runMutation(internal.replies.reserveAdapt, { guildId, replyId });
    if (!reserved) return { kind: "fallback" };
    try {
      const text = await adaptReply(
        {
          server: reserved.server,
          personality: reserved.personality,
          channel: args.channelName,
          asker: args.askerName,
          message: sliceUnits(linksAsNotes(args.message), 1000),
          replyingTo: args.replyTo && answered(args.replyTo),
          ...chatContext(args),
          variants: reserved.variants,
        },
        { ctx, feature: "chatReply", guildId },
      );
      if (text === null) return { kind: "quiet" };
      // Word for word what a manager wrote isn't AI's.
      const copied = reserved.variants.some((variant) => normalizeForMatch(variant) === normalizeForMatch(text));
      return copied ? { kind: "fallback" } : { kind: "ai", text };
    } catch (error) {
      console.warn("Adapting a reply failed; sending the written one", error);
      await ctx.runMutation(internal.replies.release, { usageId: reserved.usageId });
      return { kind: "fallback" };
    }
  },
});
