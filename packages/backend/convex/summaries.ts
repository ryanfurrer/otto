/**
 * AI summaries of a channel's recent messages (/summarize, Apps → Summarize
 * from here, @Otto summarize). Servers opt in. Messages are read from Discord
 * and sent to Claude for this one request; only who asked and when is stored,
 * for cooldowns and the daily limit.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, type ActionCtx } from "./_generated/server";
import { aiSettings } from "./lib/aiFeatures";
import { claudeConfigured, summarizeTranscript } from "./lib/claude";
import { DiscordApiError, discordRequest } from "./lib/discord";
import { botAction, fail, getGuild } from "./lib/functions";
import { allowOttoText } from "./lib/postProblems";
import { isOwner, limit } from "./lib/limits";
import { noteLimitReached } from "./lib/noticeCenter";
import { countUse } from "./lib/usage";

export const SUMMARY_LIMITS = {
  /** Most messages one summary reads. */
  maxMessages: 500,
  /** Default when nothing else is asked for. */
  defaultMessages: 100,
  // Per-day and cooldown limits are in lib/limits.ts, where staff can change them.
};

const DAY = 24 * 60 * 60 * 1000;
/** Characters of one message kept in the transcript. */
const MAX_MESSAGE_CHARS = 1500;
/** Most people one summary looks up by server nickname. Anyone past this keeps their display name. */
const MAX_NAME_LOOKUPS = 100;
/** Member lookups running at once. */
const NAME_LOOKUP_CONCURRENCY = 5;
/** Default messages and replies. Everything else is a system message (joins, pins). */
const TEXT_TYPES = new Set([0, 19]);

export type ApiUser = { id: string; username: string; global_name?: string | null; bot?: boolean };
export type ApiMessage = {
  id: string;
  type: number;
  content: string;
  timestamp: string;
  author: ApiUser;
  mentions?: ApiUser[];
  attachments?: { filename: string }[];
  embeds?: { title?: string; url?: string }[];
  sticker_items?: { name: string }[];
  poll?: { question?: { text?: string } };
  message_reference?: { message_id?: string };
  /** Set on webhook posts: the author is the webhook, not a member. */
  webhook_id?: string;
};
type ApiMember = { nick?: string | null };

// ------------------------------------------------------------ limits

/** Check the server's opted in and the limits allow it, then record the use. */
export const reserve = internalMutation({
  args: { guildId: v.string(), userId: v.string() },
  handler: async (ctx, { guildId, userId }) => {
    const guild = await getGuild(ctx, guildId);
    if (!guild?.active) fail("NOT_FOUND", "Otto isn't set up in this server.");
    if (!aiSettings(guild).summaries) {
      fail(
        "NOT_ENABLED",
        "AI summaries are off in this server. A server admin can turn them on in the dashboard's Settings.",
      );
    }
    await countUse(ctx, "summary");
    // The owner skips the limits, and their summaries don't count toward the server's.
    if (isOwner(userId)) return { usageId: null, guildName: guild.name };
    const now = Date.now();
    const cooldownMs = (await limit(ctx, "summaryCooldownSeconds", guildId)) * 1000;
    const recent = await ctx.db
      .query("summaryUsage")
      .withIndex("by_guild_user_at", (q) =>
        q.eq("guildId", guildId).eq("userId", userId).gte("at", now - cooldownMs),
      )
      .first();
    if (recent) {
      const wait = Math.ceil((recent.at + cooldownMs - now) / 1000);
      fail("COOLDOWN", `You just made a summary. Try again in ${wait} ${wait === 1 ? "second" : "seconds"}.`);
    }
    const perDay = await limit(ctx, "summariesPerDay", guildId);
    const today = await ctx.db
      .query("summaryUsage")
      .withIndex("by_guild_at", (q) => q.eq("guildId", guildId).gte("at", now - DAY))
      .take(perDay);
    if (today.length >= perDay) {
      const reopens = Math.floor(((today[0]?.at ?? now) + DAY) / 1000);
      fail(
        "LIMIT",
        perDay === 0
          ? "Summaries are paused for this server."
          : `This server has used its ${perDay} summaries for the day. The next one frees up <t:${reopens}:R>.`,
      );
    }
    const usageId = await ctx.db.insert("summaryUsage", { guildId, userId, at: now });
    await noteLimitReached(ctx, guildId, "summariesPerDay", perDay, today.length + 1);
    return { usageId, guildName: guild.name };
  },
});

/** The summary failed before it was made: give the use back. */
export const release = internalMutation({
  args: { usageId: v.id("summaryUsage") },
  handler: async (ctx, { usageId }) => {
    if (await ctx.db.get(usageId)) await ctx.db.delete(usageId);
  },
});

export const pruneUsage = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db
      .query("summaryUsage")
      .withIndex("by_at", (q) => q.lt("at", Date.now() - 2 * DAY))
      .take(1000);
    for (const row of old) await ctx.db.delete(row._id);
  },
});

// ------------------------------------------------------------ reading

function byId(a: ApiMessage, b: ApiMessage) {
  return a.id.length - b.id.length || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function accessError(error: unknown): never {
  if (error instanceof DiscordApiError && error.status === 403) {
    fail(
      "NO_ACCESS",
      `Otto can't read this channel's history. ${allowOttoText(["View Channel", "Read Message History"], "this channel")}`,
    );
  }
  if (error instanceof DiscordApiError && error.status === 404) {
    fail("NOT_FOUND", "I couldn't find that channel or message. It may have been deleted.");
  }
  throw error;
}

/** The newest `limit` messages, optionally only those after `since`. Oldest first. */
export async function fetchRecent(channelId: string, limit: number, since?: number) {
  const out: ApiMessage[] = [];
  let before: string | undefined;
  let capped = false;
  for (;;) {
    const page = await discordRequest<ApiMessage[]>(
      `/channels/${channelId}/messages?limit=100${before ? `&before=${before}` : ""}`,
    ).catch(accessError);
    let reachedStart = page.length < 100;
    for (const message of page) {
      if (since !== undefined && Date.parse(message.timestamp) < since) {
        reachedStart = true;
        break;
      }
      if (out.length >= limit) {
        capped = true;
        reachedStart = true;
        break;
      }
      out.push(message);
    }
    if (reachedStart || page.length === 0) break;
    before = page[page.length - 1].id;
  }
  return { messages: out.reverse(), capped };
}

/** `fromId` and up to `limit - 1` messages after it. Oldest first. */
async function fetchFrom(channelId: string, fromId: string, limit: number) {
  const first = await discordRequest<ApiMessage>(`/channels/${channelId}/messages/${fromId}`).catch(accessError);
  const out = [first];
  let after = fromId;
  let capped = false;
  for (;;) {
    const page = (
      await discordRequest<ApiMessage[]>(`/channels/${channelId}/messages?limit=100&after=${after}`).catch(
        accessError,
      )
    ).sort(byId);
    for (const message of page) {
      if (out.length >= limit) {
        capped = true;
        break;
      }
      out.push(message);
    }
    if (capped || page.length < 100) break;
    after = page[page.length - 1].id;
  }
  return { messages: out, capped };
}

// ------------------------------------------------------------ names

/** User id → the name people see in this server. */
export type Names = Map<string, string>;

function nameOf(user: ApiUser | undefined, names: Names) {
  if (!user) return "someone";
  return names.get(user.id) || user.global_name || user.username;
}

/**
 * The name each author and mentioned person goes by in this server: their
 * server nickname, then their display name, then their username. Messages read
 * through the API don't carry nicknames, so this looks each person up once
 * (up to MAX_NAME_LOOKUPS). Anyone who can't be looked up, like someone who
 * left, keeps their display name.
 */
export async function serverNames(guildId: string, messages: ApiMessage[]): Promise<Names> {
  const ids = new Set<string>();
  for (const m of messages) {
    if (!m.webhook_id) ids.add(m.author.id);
    for (const u of m.mentions ?? []) ids.add(u.id);
  }
  const queue = [...ids].slice(0, MAX_NAME_LOOKUPS);
  const names: Names = new Map();
  const worker = async () => {
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      const member = await discordRequest<ApiMember>(`/guilds/${guildId}/members/${id}`, {
        rateLimitRetries: 1,
      }).catch(() => undefined);
      if (member?.nick) names.set(id, member.nick);
    }
  };
  await Promise.all(Array.from({ length: Math.min(NAME_LOOKUP_CONCURRENCY, queue.length) }, worker));
  return names;
}

/** Message text with Discord markup turned into plain words. */
function plainText(message: ApiMessage, names: Names = new Map()) {
  const parts: string[] = [];
  const text = message.content
    .replace(/<@!?(\d+)>/g, (_, id: string) => `@${nameOf(message.mentions?.find((u) => u.id === id), names)}`)
    .replace(/<@&\d+>/g, "@role")
    .replace(/<#\d+>/g, "#channel")
    .replace(/<a?:(\w+):\d+>/g, ":$1:")
    .replace(/<t:(\d+)(?::\w)?>/g, (_, s: string) => new Date(Number(s) * 1000).toISOString())
    .replace(/\s+/g, " ")
    .trim();
  if (text) parts.push(text.length > MAX_MESSAGE_CHARS ? `${text.slice(0, MAX_MESSAGE_CHARS)}…` : text);
  for (const a of message.attachments ?? []) parts.push(`[attachment: ${a.filename}]`);
  for (const s of message.sticker_items ?? []) parts.push(`[sticker: ${s.name}]`);
  for (const e of message.embeds ?? []) if (e.title) parts.push(`[link: ${e.title}]`);
  if (message.poll?.question?.text) parts.push(`[poll: ${message.poll.question.text}]`);
  return parts.join(" ");
}

// ------------------------------------------------------------ summarize

const vMode = v.union(
  v.object({ kind: v.literal("recent"), count: v.optional(v.number()), sinceMinutes: v.optional(v.number()) }),
  v.object({ kind: v.literal("from"), messageId: v.string() }),
);

export type SummaryResult = {
  overview: string;
  topics: { title: string; summary: string; links: string[] }[];
  messageCount: number;
  /** More messages matched than one summary reads; the newest (or earliest, for "from") were used. */
  capped: boolean;
  firstAt: number;
  lastAt: number;
  firstUrl: string;
  lastUrl: string;
};

/** The messages worth summarizing: members' text and replies, minus `skipUserId` (Otto itself). */
export function readable(messages: ApiMessage[], skipUserId?: string) {
  return messages.filter((m) => TEXT_TYPES.has(m.type) && m.author.id !== skipUserId && plainText(m) !== "");
}

/** The numbered transcript Claude reads: "[3] Ana: [replying to 1] sounds good". */
export function transcriptOf(messages: ApiMessage[], names: Names) {
  const number = new Map(messages.map((m, i) => [m.id, i + 1]));
  return messages
    .map((m, i) => {
      const replyTo = m.message_reference?.message_id && number.get(m.message_reference.message_id);
      const reply = replyTo ? ` [replying to ${replyTo}]` : "";
      const bot = m.author.bot ? " (bot)" : "";
      return `[${i + 1}] ${nameOf(m.author, names)}${bot}:${reply} ${plainText(m, names)}`;
    })
    .join("\n");
}

/** Summarize `messages` (oldest first, not empty) with Claude, linking topics to their messages. */
export async function summarizeMessages(
  messages: ApiMessage[],
  capped: boolean,
  where: { guildId: string; channelId: string; server: string; channel: string },
  ctx: Pick<ActionCtx, "runQuery" | "runMutation">,
  feature: "summary" | "scheduledSummary" = "summary",
): Promise<SummaryResult> {
  const transcript = transcriptOf(messages, await serverNames(where.guildId, messages));
  const summary = await summarizeTranscript(
    transcript,
    { server: where.server, channel: where.channel },
    { ctx, feature, guildId: where.guildId },
  );
  const link = (m: ApiMessage) => `https://discord.com/channels/${where.guildId}/${where.channelId}/${m.id}`;
  return {
    overview: summary.overview.trim(),
    topics: summary.topics.slice(0, 6).map((topic) => ({
      title: topic.title.trim().slice(0, 200),
      summary: topic.summary.trim().slice(0, 900),
      links: [...new Set(topic.messages)]
        .filter((n) => n >= 1 && n <= messages.length)
        .slice(0, 3)
        .map((n) => link(messages[n - 1])),
    })),
    messageCount: messages.length,
    capped,
    firstAt: Date.parse(messages[0].timestamp),
    lastAt: Date.parse(messages[messages.length - 1].timestamp),
    firstUrl: link(messages[0]),
    lastUrl: link(messages[messages.length - 1]),
  };
}

export const summarize = botAction({
  args: {
    guildId: v.string(),
    channelId: v.string(),
    userId: v.string(),
    mode: vMode,
    /** Leave this account's messages out (Otto's own, so it doesn't summarize itself). */
    skipUserId: v.optional(v.string()),
  },
  handler: async (ctx, { guildId, channelId, userId, mode, skipUserId }): Promise<SummaryResult> => {
    if (!claudeConfigured()) {
      fail("NOT_CONFIGURED", "AI summaries aren't set up on this bot yet (missing the AI provider key).");
    }
    // The channel has to be in this server.
    const channel = await discordRequest<{ id: string; name?: string; guild_id?: string }>(
      `/channels/${channelId}`,
    ).catch(accessError);
    if (channel.guild_id !== guildId) fail("NOT_FOUND", "That channel isn't in this server.");

    const { usageId, guildName } = await ctx.runMutation(internal.summaries.reserve, { guildId, userId });
    try {
      const max = SUMMARY_LIMITS.maxMessages;
      const fetched =
        mode.kind === "from"
          ? await fetchFrom(channelId, mode.messageId, max)
          : mode.count !== undefined
            ? await fetchRecent(channelId, Math.min(Math.max(1, Math.floor(mode.count)), max))
            : mode.sinceMinutes !== undefined
              ? await fetchRecent(channelId, max, Date.now() - mode.sinceMinutes * 60 * 1000)
              : await fetchRecent(channelId, SUMMARY_LIMITS.defaultMessages);
      // Only worth mentioning when the range asked for had more than one summary reads.
      const capped = fetched.capped && (mode.kind === "from" || mode.sinceMinutes !== undefined);

      const messages = readable(fetched.messages, skipUserId);
      if (messages.length === 0) {
        const pickedTime = mode.kind === "recent" && mode.sinceMinutes !== undefined;
        fail("EMPTY", pickedTime ? "There's nothing to summarize from that time." : "There's nothing to summarize there.");
      }
      return await summarizeMessages(messages, capped, {
        guildId,
        channelId,
        server: guildName,
        channel: channel.name ?? "channel",
      }, ctx);
    } catch (error) {
      if (usageId) await ctx.runMutation(internal.summaries.release, { usageId });
      throw error;
    }
  },
});
