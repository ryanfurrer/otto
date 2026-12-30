/**
 * Ask Otto: a short conversation that ends in a draft tracker, live alert or
 * scheduled summary. Otto asks up to 4 follow-up questions, then proposes a
 * draft; the person reviews it and saves it with the normal create functions
 * (trackers.create, streams.add, autoSummaries.save), so every check those
 * make still applies. Otto never saves anything itself.
 *
 * Works the same from the dashboard and from a Discord thread: both call these
 * as manager functions, the bot with its `bot` auth block.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { internalAction, reportError } from "./lib/reportError";
import { agentStep, MAX_QUESTIONS, type AgentStep } from "./lib/agent";
import { claudeConfigured } from "./lib/claude";
import { fetchGuildResources, type GuildResources } from "./lib/discord";
import { botMutation, botQuery, fail, getGuild, managerMutation, managerQuery } from "./lib/functions";
import { isOwner, limit } from "./lib/limits";
import { noteLimitReached } from "./lib/noticeCenter";
import { countUse } from "./lib/usage";
import { vAgentDraft } from "./schema";

const DAY = 24 * 60 * 60 * 1000;
/** Conversations are kept this long, then deleted. */
const KEEP_MS = 7 * DAY;
const MAX_TEXT = 1000;
/** Most turns in one conversation, so a long back-and-forth can't run up costs. */
const MAX_TURNS = 12;
/** When the bot starts, it posts Otto's replies it missed from this far back at most. */
const RESUME_MS = 30 * 60 * 1000;
const RESUME_MAX = 10;
/** People remembered per thread by tellOnce. Past this, Otto stays quiet for anyone new. */
const MAX_TOLD = 50;

type Draft = typeof vAgentDraft.type;
type Conversation = Doc<"agentConversations">;

function publicConversation(c: Conversation) {
  return {
    _id: c._id,
    userId: c.userId,
    source: c.source,
    threadId: c.threadId,
    status: c.status,
    messages: c.messages,
    questions: c.questions,
    maxQuestions: MAX_QUESTIONS,
    draft: c.draft,
    error: c.error,
    unsupported: c.unsupported ?? false,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

export type PublicConversation = ReturnType<typeof publicConversation>;

function cleanText(text: string) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) fail("INVALID", "Tell Otto what you'd like to set up.");
  if (clean.length > MAX_TEXT) fail("INVALID", `Keep it to ${MAX_TEXT} characters or fewer.`);
  return clean;
}

async function mine(
  ctx: { db: { get: (id: Id<"agentConversations">) => Promise<Conversation | null> } },
  guildId: string,
  actorId: string,
  conversationId: Id<"agentConversations">,
) {
  const c = await ctx.db.get(conversationId);
  if (!c || c.guildId !== guildId) fail("NOT_FOUND", "That conversation is gone. Start a new one.");
  if (c.userId !== actorId) fail("FORBIDDEN", "Only the person who started this conversation can continue it.");
  return c;
}

/** The server's daily limit, how many started in the last 24 hours, and when the oldest of them stops counting. */
async function usage(ctx: QueryCtx, guildId: string, now: number) {
  const max = await limit(ctx, "agentConversationsPerDay", guildId);
  const today = await ctx.db
    .query("agentConversations")
    .withIndex("by_guild_created", (q) => q.eq("guildId", guildId).gte("createdAt", now - DAY))
    .take(max + 1);
  return { max, used: Math.min(today.length, max), nextAt: today[0] ? today[0].createdAt + DAY : null };
}

/** "in about 3 hours", "in a few minutes". */
function inHours(ms: number) {
  const hours = Math.ceil(ms / (60 * 60 * 1000));
  if (ms < 60 * 60 * 1000) return "in a few minutes";
  return hours === 1 ? "in about an hour" : `in about ${hours} hours`;
}

// ------------------------------------------------------------ public

/** Start a conversation with what the person wants. Otto's first reply arrives on `get`. */
export const start = managerMutation({
  args: {
    text: v.string(),
    /** For conversations started with @Otto: the thread Otto made for it. */
    threadId: v.optional(v.string()),
  },
  handler: async (ctx, { guildId, text, threadId }) => {
    if (!claudeConfigured()) fail("NOT_CONFIGURED", "Ask Otto isn't set up on this bot.");
    const clean = cleanText(text);
    const now = Date.now();
    let started: { max: number; used: number } | null = null;
    if (!isOwner(ctx.actor.discordId)) {
      const { max, used, nextAt } = await usage(ctx, guildId, now);
      started = { max, used: used + 1 };
      if (used >= max) {
        // Discord shows <t:…:R> as "in 3 hours"; the dashboard can't, so it gets the words.
        const next = !nextAt
          ? "tomorrow"
          : ctx.actor.source === "discord"
            ? `<t:${Math.ceil(nextAt / 1000)}:R>`
            : inHours(nextAt - now);
        fail(
          "LIMIT",
          max === 0
            ? "Ask Otto is turned off for this server."
            : `This server has started ${max} conversations with Otto in the last 24 hours. The next one can start ${next}.`,
        );
      }
    }
    await countUse(ctx, "ask otto");
    const conversationId = await ctx.db.insert("agentConversations", {
      guildId,
      userId: ctx.actor.discordId,
      source: ctx.actor.source === "discord" ? "discord" : "dashboard",
      threadId,
      status: "thinking",
      ...(threadId ? { waitingSince: now } : {}),
      messages: [{ role: "user", text: clean }],
      questions: 0,
      createdAt: now,
      updatedAt: now,
    });
    if (started) await noteLimitReached(ctx, guildId, "agentConversationsPerDay", started.max, started.used);
    await ctx.scheduler.runAfter(0, internal.agent.step, { conversationId });
    return conversationId;
  },
});

/** Answer Otto's question, or ask for changes to the draft. */
export const reply = managerMutation({
  args: { conversationId: v.id("agentConversations"), text: v.string() },
  handler: async (ctx, { guildId, conversationId, text }) => {
    const c = await mine(ctx, guildId, ctx.actor.discordId, conversationId);
    if (c.status === "thinking") fail("BUSY", "Otto is still thinking. One moment.");
    if (c.status === "saved" || c.status === "closed") fail("INVALID", "This conversation is over. Start a new one.");
    if (c.messages.length >= MAX_TURNS) {
      fail(
        "LIMIT",
        c.draft
          ? "This conversation has reached its message limit. Save the draft and finish it on the dashboard, or start a new conversation."
          : "This conversation has reached its message limit. Start a new one to keep going.",
      );
    }
    const now = Date.now();
    await ctx.db.patch(c._id, {
      status: "thinking",
      error: undefined,
      messages: [...c.messages, { role: "user", text: cleanText(text) }],
      ...(c.threadId ? { waitingSince: now } : {}),
      updatedAt: now,
    });
    await ctx.scheduler.runAfter(0, internal.agent.step, { conversationId });
  },
});

/** A conversation, live. Any manager of the server can read it; only its starter can continue it. */
export const get = managerQuery({
  args: { conversationId: v.id("agentConversations") },
  handler: async (ctx, { guildId, conversationId }) => {
    const c = await ctx.db.get(conversationId);
    if (!c || c.guildId !== guildId) return null;
    return publicConversation(c);
  },
});

/** The conversation in a Discord thread, for the bot. */
export const byThread = managerQuery({
  args: { threadId: v.string() },
  handler: async (ctx, { guildId, threadId }) => {
    const c = await ctx.db
      .query("agentConversations")
      .withIndex("by_thread", (q) => q.eq("threadId", threadId))
      .first();
    if (!c || c.guildId !== guildId) return null;
    return publicConversation(c);
  },
});

/** The person's latest dashboard conversation in this server that isn't over, to pick up where they left off. */
export const current = managerQuery({
  args: {},
  handler: async (ctx, { guildId }) => {
    const latest = await ctx.db
      .query("agentConversations")
      .withIndex("by_user", (q) => q.eq("userId", ctx.actor.discordId))
      .order("desc")
      .take(10);
    const c = latest.find(
      (c) => c.guildId === guildId && c.source === "dashboard" && c.status !== "saved" && c.status !== "closed",
    );
    const now = Date.now();
    const { max, used, nextAt } = await usage(ctx, guildId, now);
    const owner = isOwner(ctx.actor.discordId);
    return {
      conversation: c ? publicConversation(c) : null,
      /** Conversations the server can start a day. Null when this person has no limit (Otto's owner). */
      perDay: owner ? null : max,
      /** Started in the last 24 hours, by anyone in the server. */
      usedToday: used,
      /** At the limit: when the next one can start. */
      nextAt: !owner && used >= max ? nextAt : null,
      available: claudeConfigured(),
    };
  },
});

/** After the draft was saved with the normal create function. */
export const markSaved = managerMutation({
  args: { conversationId: v.id("agentConversations") },
  handler: async (ctx, { guildId, conversationId }) => {
    const c = await mine(ctx, guildId, ctx.actor.discordId, conversationId);
    await ctx.db.patch(c._id, { status: "saved", waitingSince: undefined, updatedAt: Date.now() });
  },
});

/** Start over or close the panel: ends the conversation. */
export const close = managerMutation({
  args: { conversationId: v.id("agentConversations") },
  handler: async (ctx, { guildId, conversationId }) => {
    const c = await mine(ctx, guildId, ctx.actor.discordId, conversationId);
    if (c.status !== "saved") {
      await ctx.db.patch(c._id, { status: "closed", waitingSince: undefined, updatedAt: Date.now() });
    }
  },
});

/**
 * For the bot: who started the conversation in a Discord thread, and whether
 * it's over. Anyone can post in the thread or press its buttons, so the bot
 * looks this up before it knows whether they're allowed to: only the starter
 * may continue, and they still go through the manager functions above.
 */
export const forThread = botQuery({
  args: { guildId: v.string(), threadId: v.string() },
  handler: async (ctx, { guildId, threadId }) => {
    const c = await ctx.db
      .query("agentConversations")
      .withIndex("by_thread", (q) => q.eq("threadId", threadId))
      .first();
    if (!c || c.guildId !== guildId) return null;
    return { _id: c._id, userId: c.userId, status: c.status };
  },
});

/**
 * For the bot: someone other than the starter posted in the thread. True the
 * first time for each person, when Otto tells them only the starter can answer;
 * after that their messages are left alone.
 */
export const tellOnce = botMutation({
  args: { guildId: v.string(), threadId: v.string(), userId: v.string() },
  handler: async (ctx, { guildId, threadId, userId }) => {
    const c = await ctx.db
      .query("agentConversations")
      .withIndex("by_thread", (q) => q.eq("threadId", threadId))
      .first();
    if (!c || c.guildId !== guildId || c.userId === userId) return false;
    const told = c.toldUserIds ?? [];
    if (told.includes(userId) || told.length >= MAX_TOLD) return false;
    await ctx.db.patch(c._id, { toldUserIds: [...told, userId] });
    return true;
  },
});

/**
 * For the bot: take Otto's reply to post in the thread. True once per reply, so
 * the bot posts it only if this says so: a restart, or two things watching the
 * same conversation, can't post it twice. `updatedAt` is the version of the
 * conversation the bot is about to post; an older one gets false.
 */
export const claimReply = botMutation({
  args: { guildId: v.string(), conversationId: v.id("agentConversations"), updatedAt: v.number() },
  handler: async (ctx, { guildId, conversationId, updatedAt }) => {
    const c = await ctx.db.get(conversationId);
    if (!c || c.guildId !== guildId || c.waitingSince === undefined) return false;
    if (c.status === "thinking" || c.updatedAt !== updatedAt) return false;
    await ctx.db.patch(c._id, { waitingSince: undefined });
    return c.status !== "saved" && c.status !== "closed";
  },
});

/**
 * For the bot, when it starts: Discord conversations whose latest reply from
 * Otto hasn't been posted yet, from the last half hour. Otto may still be
 * thinking on some; the bot waits for those.
 */
export const waitingThreads = botQuery({
  args: {},
  handler: async (ctx) => {
    const waiting = await ctx.db
      .query("agentConversations")
      .withIndex("by_waiting", (q) => q.gte("waitingSince", Date.now() - RESUME_MS))
      .order("desc")
      .take(RESUME_MAX);
    return waiting.flatMap((c) =>
      c.threadId && c.status !== "saved" && c.status !== "closed"
        ? [{ _id: c._id, guildId: c.guildId, threadId: c.threadId, userId: c.userId }]
        : [],
    );
  },
});

// ------------------------------------------------------------ the turn

export const context = internalQuery({
  args: { conversationId: v.id("agentConversations") },
  handler: async (ctx, { conversationId }) => {
    const c = await ctx.db.get(conversationId);
    if (!c || c.status !== "thinking") return null;
    const guild = await getGuild(ctx, c.guildId);
    if (!guild?.active) return null;
    const trackers = await ctx.db
      .query("trackers")
      .withIndex("by_guild", (q) => q.eq("guildId", c.guildId))
      .collect();
    return {
      conversation: c,
      server: guild.name,
      timezone: guild.timezone,
      trackers: trackers.map((t) => `${t.emojiDisplay} ${t.name} (/${t.key})`),
      liveAlertChannelId: guild.liveAlertChannelId ?? null,
    };
  },
});

export const record = internalMutation({
  args: {
    conversationId: v.id("agentConversations"),
    status: v.union(v.literal("asking"), v.literal("draft"), v.literal("failed")),
    text: v.optional(v.string()),
    choices: v.optional(v.array(v.string())),
    asked: v.optional(v.boolean()),
    draft: v.optional(vAgentDraft),
    error: v.optional(v.string()),
    unsupported: v.optional(v.boolean()),
  },
  handler: async (ctx, { conversationId, status, text, choices, asked, draft, error, unsupported }) => {
    const c = await ctx.db.get(conversationId);
    if (!c || c.status !== "thinking") return;
    await ctx.db.patch(c._id, {
      status,
      messages: text ? [...c.messages, { role: "otto", text, ...(choices?.length ? { choices } : {}) }] : c.messages,
      questions: c.questions + (asked ? 1 : 0),
      ...(draft ? { draft } : {}),
      error,
      unsupported,
      updatedAt: Date.now(),
    });
  },
});

/** Otto's turn: ask Claude, check what it proposes against the server, record it. */
export const step = internalAction({
  args: { conversationId: v.id("agentConversations") },
  handler: async (ctx, { conversationId }) => {
    const data = await ctx.runQuery(internal.agent.context, { conversationId });
    if (!data) return;
    const c = data.conversation;
    try {
      const resources = await fetchGuildResources(c.guildId);
      const names = namesOf(resources);
      const alertDefault = usableChannel(resources, data.liveAlertChannelId);
      const base = {
        server: data.server,
        timezone: data.timezone,
        channels: names.text,
        roles: names.roles,
        trackers: data.trackers,
        liveAlertChannel: alertDefault?.name,
        questionsLeft: Math.max(0, MAX_QUESTIONS - c.questions),
        messages: c.messages,
      };

      const caller = { ctx, feature: "askOtto" as const, guildId: c.guildId };
      let result = await agentStep(base, caller);
      let checked = check(result, resources, alertDefault?.id);
      if (checked.problem) {
        // One more try with what was wrong, like a channel that doesn't exist.
        result = await agentStep({ ...base, correction: checked.problem }, caller);
        checked = check(result, resources, alertDefault?.id);
      }

      if (result.action === "ask" && base.questionsLeft > 0) {
        await ctx.runMutation(internal.agent.record, {
          conversationId,
          status: "asking",
          text: result.message,
          choices: result.choices,
          asked: true,
        });
      } else if (result.action === "draft" && checked.draft) {
        await ctx.runMutation(internal.agent.record, {
          conversationId,
          status: "draft",
          text: result.message,
          draft: checked.draft,
        });
      } else if (result.action === "cannot") {
        await ctx.runMutation(internal.agent.record, {
          conversationId,
          status: "asking",
          text: result.message,
          unsupported: true,
        });
      } else {
        await ctx.runMutation(internal.agent.record, {
          conversationId,
          status: "asking",
          text:
            checked.problem ??
            "I couldn't put that together. Could you say a bit more about what you'd like, like which channel?",
        });
      }
    } catch (error) {
      const message =
        error instanceof Error && "data" in error
          ? ((error as { data?: { message?: string } }).data?.message ?? "Something went wrong.")
          : "Something went wrong. Try again in a minute.";
      if (!(error instanceof Error && "data" in error)) await reportError("Ask Otto step failed", error);
      await ctx.runMutation(internal.agent.record, { conversationId, status: "failed", error: message });
    }
  },
});

/** Delete conversations older than a week. */
export const prune = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db
      .query("agentConversations")
      .withIndex("by_creation_time", (q) => q.lt("_creationTime", Date.now() - KEEP_MS))
      .take(500);
    for (const row of old) await ctx.db.delete(row._id);
    if (old.length === 500) await ctx.scheduler.runAfter(0, internal.agent.prune, {});
  },
});

// ------------------------------------------------------------ names → ids

/** "#General Chat" and "general-chat" both find #general-chat. */
const key = (name: string) =>
  name
    .replace(/^[#@]/, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-");

function namesOf(resources: GuildResources) {
  return {
    text: resources.channels.map((c) => c.name),
    roles: resources.roles.filter((r) => !r.managed && r.name !== "@everyone").map((r) => r.name),
  };
}

function finder<T extends { id: string; name: string }>(items: T[]) {
  const byKey = new Map(items.map((i) => [key(i.name), i.id]));
  const missing: string[] = [];
  const one = (name: string) => {
    const id = byKey.get(key(name));
    if (!id) missing.push(name);
    return id;
  };
  const many = (names: string[]) => [...new Set(names.map(one).filter((id): id is string => !!id))];
  return { one, many, missing };
}

/**
 * The server's default channel for live alerts, when Otto can post there. A
 * deleted channel, or one Otto can't post in, counts as no default.
 */
function usableChannel(resources: GuildResources, channelId: string | null) {
  const channel = channelId ? resources.channels.find((c) => c.id === channelId) : undefined;
  return channel?.postable ? channel : undefined;
}

const STREAM_URL = /^(https?:\/\/)?(www\.|m\.)?(twitch\.tv|youtube\.com|youtu\.be)\//i;

/**
 * Turn Claude's draft (names) into create arguments (ids). `problem` says what
 * didn't check out, in words Claude or the person can act on.
 */
function check(
  step: AgentStep,
  resources: GuildResources,
  /** Live alerts with no channel post here (the server's default, when Otto can use it). */
  alertChannelId?: string,
): { draft?: Draft; problem?: string } {
  if (step.action !== "draft") return {};
  const roles = resources.roles.filter((r) => !r.managed && r.name !== "@everyone");
  const roleFinder = finder(roles);
  const textFinder = finder(resources.channels);
  // Text channels last, so they win when a voice channel or category has the same name.
  const anyFinder = finder([...resources.allChannels, ...resources.channels]);
  const missing = () => {
    const all = [...roleFinder.missing, ...textFinder.missing, ...anyFinder.missing];
    return all.length ? `These don't exist in the server: ${[...new Set(all)].join(", ")}.` : undefined;
  };

  if (step.tracker) {
    const t = step.tracker;
    const emojis = t.kind === "reaction" ? t.reaction_emojis.filter(Boolean).slice(0, 10) : [t.emoji].filter(Boolean);
    const phrases = t.kind === "phrase" ? t.phrases.map((p) => p.trim()).filter(Boolean).slice(0, 10) : [];
    const channelIds = t.channel_mode === "all" ? [] : anyFinder.many(t.channels);
    const roleIds = t.access === "roles" ? roleFinder.many(t.roles) : [];
    const problem =
      missing() ??
      (!t.name.trim() ? "The tracker needs a name." : undefined) ??
      (emojis.length === 0 ? "The tracker needs an emoji." : undefined) ??
      (t.kind === "phrase" && phrases.length === 0 ? "A phrase tracker needs at least one phrase." : undefined) ??
      (t.channel_mode !== "all" && channelIds.length === 0 ? "Pick at least one channel." : undefined) ??
      (t.access === "roles" && roleIds.length === 0 ? "Pick at least one role." : undefined);
    if (problem) return { problem };
    return {
      draft: {
        kind: "tracker",
        name: t.name.trim().slice(0, 50),
        trackerKind: t.kind,
        emojis,
        phrases,
        channelMode: t.channel_mode,
        channelIds,
        access: t.access,
        roleIds,
      },
    };
  }

  if (step.alert) {
    const a = step.alert;
    const channelId = a.channel.trim() ? textFinder.one(a.channel) : alertChannelId;
    const pingRoleIds = roleFinder.many(a.ping_roles);
    const problem =
      missing() ?? (!STREAM_URL.test(a.url.trim()) ? "The live alert needs a Twitch or YouTube channel link." : undefined);
    if (problem || !channelId) return { problem: problem ?? "Pick a channel to post in." };
    return { draft: { kind: "alert", url: a.url.trim(), channelId, pingRoleIds } };
  }

  if (step.summary) {
    const s = step.summary;
    const channelId = textFinder.one(s.channel);
    const postChannelIds = textFinder.many(s.post_channels).slice(0, 5);
    const problem = missing();
    if (problem || !channelId) return { problem: problem ?? "Pick a channel to summarize." };
    return {
      draft: {
        kind: "summary",
        channelId,
        postChannelIds,
        frequency: s.frequency,
        hour: Math.min(23, Math.max(0, s.hour)),
        weekday: s.frequency === "weekly" ? Math.min(6, Math.max(0, s.weekday)) : undefined,
        minMessages: Math.min(500, Math.max(1, s.min_messages || 10)),
      },
    };
  }
  return { problem: "The draft was empty." };
}
