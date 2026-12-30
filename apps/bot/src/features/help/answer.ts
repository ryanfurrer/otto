import type { Message } from "discord.js";
import type { ratingButtonRow } from "@repo/backend/convex/lib/ratings";
import { labelAnswer, withoutAnswerLabel } from "@repo/backend/convex/lib/aiLabel";
import { messageImages } from "@repo/backend/convex/lib/media";
import { api, convex, errorMessage, secret } from "../../core/convex";
import { authorName, loadMembers } from "../../core/members";
import { makeRateable, ratingRows } from "../../core/ratings";

/** How much of the channel goes along with a question. Matches ANSWER_CONTEXT in the backend. */
const RECENT = { messages: 10, minutes: 30 };

type Line = { name: string; text: string; bot?: boolean };

/** A message as Claude reads it. Without the AI label, so Claude doesn't start writing it too. */
function lineOf(message: Message): Line {
  return {
    name: authorName(message),
    text: withoutAnswerLabel(message.cleanContent.trim()),
    ...(message.author.bot ? { bot: true } : {}),
  };
}

/** The pictures in a message, for Claude to look at. */
function imagesOf(message: Message) {
  return messageImages({
    attachments: [...message.attachments.values()],
    embeds: message.embeds.map((embed) => embed.data),
  });
}

/** Up to 10 messages from the last 30 minutes before `message`, oldest first. */
async function recentMessages(message: Message<true>) {
  const after = Date.now() - RECENT.minutes * 60_000;
  const fetched = await message.channel.messages
    .fetch({ before: message.id, limit: RECENT.messages })
    .catch(() => undefined);
  if (!fetched) return [];
  return [...fetched.values()].filter((m) => m.createdTimestamp >= after).reverse();
}

/** "#general" in an answer becomes a clickable channel link when the server has that channel. */
function linkChannels(message: Message<true>, text: string) {
  return text.replace(/(^|[\s(])#([a-z0-9_-]{1,100})\b/g, (all, before: string, name: string) => {
    const channel = message.guild.channels.cache.find((c) => c.name === name && !c.isThread());
    return channel ? `${before}<#${channel.id}>` : all;
  });
}

/**
 * Answer "@Otto <something>" that no command matched: a saved reply first, then
 * an AI answer if the server turned those on. Returns false when there's no
 * answer, so the caller can show help instead.
 */
export async function answerMention(message: Message<true>, question: string): Promise<boolean> {
  const reply = (content: string, components: ReturnType<typeof ratingButtonRow>[] = []) =>
    message.reply({ content, components, allowedMentions: { parse: [], repliedUser: false } });
  try {
    const referenced = message.reference?.messageId
      ? await message.fetchReference().catch(() => undefined)
      : undefined;
    // Only AI answers get rating buttons; asked now so the answer doesn't wait for it.
    const rows = ratingRows(message.guildId);
    const [fetched] = await Promise.all([
      recentMessages(message),
      message.channel.sendTyping().catch(() => {}),
    ]);
    // Server nicknames for everyone in the context, as authors and in mentions.
    await loadMembers(message.guild, [message, referenced, ...fetched]);
    const recent = fetched.map(lineOf).filter((line) => line.text);
    const replyingTo = referenced && lineOf(referenced);
    const replyingToImages = referenced ? imagesOf(referenced) : [];
    const result = await convex().action(api.replies.answer, {
      secret: secret(),
      guildId: message.guildId,
      channelName: "name" in message.channel ? message.channel.name : "a channel",
      userId: message.author.id,
      askerName: authorName(message),
      question,
      questionImages: imagesOf(message),
      recent,
      ...(replyingTo && (replyingTo.text || replyingToImages.length > 0) ? { replyingTo, replyingToImages } : {}),
    });
    if (result.kind === "none") return false;
    if (result.kind === "ai") {
      // AI answers can be rated like summaries; saved replies are the server's own words.
      const buttons = await rows;
      const posted = await reply(labelAnswer(linkChannels(message, result.text)), buttons);
      if (buttons.length > 0) makeRateable(posted, "ai answer");
    } else {
      await reply(result.text);
    }
    return true;
  } catch (error) {
    await reply(errorMessage(error)).catch(() => {});
    return true;
  }
}
