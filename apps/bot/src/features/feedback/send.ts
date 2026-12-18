import type { Message } from "discord.js";
import { api, convex, secret } from "../../core/convex";
import { KIND_NAME, type Kind } from "./intent";

/**
 * The few messages people sent before a quoted one, oldest first, so Claude
 * can tell what it's about when it writes the issue up. Messages by bots are
 * left out (the backend drops any marked `bot` too), so it reads a few extra
 * to still find `count`. Skipped if they can't be read.
 */
export async function contextBefore(message: Message, count = 4) {
  const before = await message.channel.messages.fetch({ before: message.id, limit: count * 3 }).catch(() => null);
  if (!before) return undefined;
  return [...before.values()]
    .reverse()
    .filter((m) => !m.system && !m.author.bot)
    .slice(-count)
    .map((m) => ({
      authorName: m.member?.displayName ?? m.author.displayName,
      content: quotedText(m).slice(0, 400),
    }));
}

/** The message's text, with notes for what text can't carry. */
export function quotedText(message: Message) {
  const parts = [message.content];
  for (const a of message.attachments.values()) parts.push(`[attachment: ${a.name}]`);
  for (const e of message.embeds) if (e.title || e.url) parts.push(`[embed: ${e.title ?? e.url}]`);
  return parts.filter(Boolean).join("\n") || "[no text]";
}

/** Send feedback someone said in a message, with the message they replied to (if any) quoted. */
export async function sendFromMessage(message: Message<true>, kind: Kind, note: string, replied?: Message | null) {
  await convex().mutation(api.feedback.submitFromBot, {
    secret: secret(),
    guildId: message.guildId,
    userId: message.author.id,
    userName: message.member?.displayName ?? message.author.displayName,
    kind,
    note: note.slice(0, 1000),
    messageId: replied?.id,
    quote: replied
      ? {
          authorName: replied.member?.displayName ?? replied.author.displayName,
          content: quotedText(replied),
          url: replied.url,
        }
      : undefined,
    context: replied ? await contextBefore(replied) : undefined,
  });
}

/** Otto's thanks once it's sent, saying what went along. */
export function sentText(kind: Kind, withReplied: boolean) {
  const included = withReplied
    ? "your Discord name, this server's name, and the message you replied to with a few before it"
    : "your Discord name and this server's name";
  return `Thanks! I sent your ${KIND_NAME[kind]} to the people who make Otto.\n-# It includes ${included}.`;
}
