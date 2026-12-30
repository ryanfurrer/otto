/**
 * Any-message replies: saved replies a phrase in any message sets off, with no
 * @Otto. Every server's list is kept live from Convex and phrases are matched
 * here, so a message costs a request only when it has a phrase of a reply that
 * isn't resting. Its text stays in the bot too, unless AI adapts the reply.
 */
import { PermissionFlagsBits, type Message } from "discord.js";
import type { FunctionReturnType } from "convex/server";
import { labelChatLine } from "@repo/backend/convex/lib/aiLabel";
import { chatReplyCandidates } from "@repo/backend/convex/lib/replies";
import { api, convex, convexLive, secret } from "../../core/convex";
import { reportError } from "../../core/report";
import { channelPath, fromMember } from "../trackers/shared";
import { chatContext } from "./answer";

type LiveReply = FunctionReturnType<typeof api.replies.chatRepliesForBot>[number]["replies"][number];

const byGuild = new Map<string, LiveReply[]>();
/** When each resting reply is ready again. */
const restingUntil = new Map<LiveReply["id"], number>();
let started = false;

/** Start listening for the servers' lists. */
export function watchChatReplies() {
  if (started) return;
  started = true;
  convexLive().onUpdate(
    api.replies.chatRepliesForBot,
    { secret: secret() },
    (guilds) => {
      byGuild.clear();
      // An edit may have shortened a rest. Convex keeps the real clock, so asking again is safe.
      restingUntil.clear();
      for (const g of guilds) byGuild.set(g.guildId, g.replies);
    },
    (error) => reportError("Any-message reply subscription failed", error),
  );
}

function canReplyIn(message: Message<true>) {
  const me = message.guild.members.me;
  const send = message.channel.isThread() ? PermissionFlagsBits.SendMessagesInThreads : PermissionFlagsBits.SendMessages;
  return !!me && !!message.channel.permissionsFor(me)?.has([send, PermissionFlagsBits.ReadMessageHistory]);
}

/** The line AI wrote for this moment, the written one if it couldn't, or null to stay quiet. */
async function adapted(message: Message<true>, replyId: LiveReply["id"], written: string) {
  try {
    const [context] = await Promise.all([chatContext(message), message.channel.sendTyping().catch(() => {})]);
    const result = await convex().action(api.replies.adaptChatReply, {
      secret: secret(),
      guildId: message.guildId,
      replyId,
      ...context,
    });
    if (result.kind === "quiet") return null;
    return result.kind === "ai" ? labelChatLine(result.text) : written;
  } catch (error) {
    reportError("Adapting an any-message reply failed", error);
    return written;
  }
}

/** Post the best any-message reply this message sets off. False when none does, or they're all resting. */
export async function chatReply(message: Message<true>): Promise<boolean> {
  const replies = byGuild.get(message.guildId);
  if (!replies || !fromMember(message)) return false;
  const now = Date.now();
  const ready = chatReplyCandidates(
    { text: message.content, userId: message.author.id, channelPath: channelPath(message.channel) },
    replies,
  ).filter((r) => (restingUntil.get(r.id) ?? 0) <= now);
  if (ready.length === 0 || !canReplyIn(message)) return false;
  try {
    const { text, adapt, resting } = await convex().mutation(api.replies.fireChatReply, {
      secret: secret(),
      guildId: message.guildId,
      replyIds: ready.map((r) => r.id),
    });
    for (const { id, until } of resting) restingUntil.set(id, until);
    if (text === null) return false;
    const content = adapt ? await adapted(message, adapt, text) : text;
    if (content === null) return false;
    await message.reply({ content, allowedMentions: { parse: [], repliedUser: false } });
    return true;
  } catch (error) {
    reportError("Any-message reply failed", error);
    return false;
  }
}
