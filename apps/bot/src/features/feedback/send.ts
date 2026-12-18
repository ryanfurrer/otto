import type { Message } from "discord.js";
import { api, convex, secret } from "../../core/convex";
import { ADDED_TO_EXISTING } from "./follow";
import { authorName, loadMembers } from "../../core/members";
import { KIND_NAME, type Kind } from "./intent";

/**
 * The few messages people sent before a quoted one, oldest first, so Claude
 * can tell what it's about when it writes the issue up. Messages by bots are
 * left out (the backend drops any marked `bot` too), so it reads a few extra
 * to still find `count`. Skipped if they can't be read.
 */
export async function contextBefore(message: Message, count = 4) {
  const before = await message.channel.messages.fetch({ before: message.id, limit: count * 3 }).catch(() => null);
  const kept = [...(before?.values() ?? [])]
    .reverse()
    .filter((m) => !m.system && !m.author.bot)
    .slice(-count);
  // Server nicknames for these authors and the quoted message's.
  if (message.inGuild()) await loadMembers(message.guild, [message, ...kept]);
  if (!before) return undefined;
  return kept.map((m) => ({ authorName: authorName(m), content: quotedText(m).slice(0, 400) }));
}

/** The message's text, with notes for what text can't carry. */
export function quotedText(message: Message) {
  const parts = [message.content];
  for (const a of message.attachments.values()) parts.push(`[attachment: ${a.name}]`);
  for (const e of message.embeds) if (e.title || e.url) parts.push(`[embed: ${e.title ?? e.url}]`);
  return parts.filter(Boolean).join("\n") || "[no text]";
}

/**
 * Send feedback someone said in a message, with the message they replied to
 * (if any) quoted. Returns the feedback's id, for `followFiling`.
 */
export async function sendFromMessage(message: Message<true>, kind: Kind, note: string, replied?: Message | null) {
  // First, so it loads the server nicknames the quote uses too.
  const context = replied ? await contextBefore(replied) : undefined;
  return convex().mutation(api.feedback.submitFromBot, {
    secret: secret(),
    guildId: message.guildId,
    userId: message.author.id,
    userName: authorName(message),
    kind,
    note: note.slice(0, 1000),
    messageId: replied?.id,
    quote: replied
      ? {
          authorName: authorName(replied),
          content: quotedText(replied),
          url: replied.url,
        }
      : undefined,
    context,
  });
}

function included(withReplied: boolean) {
  return withReplied
    ? "your Discord name, this server's name, and the message you replied to with a few before it"
    : "your Discord name and this server's name";
}

/** Otto's thanks once it's sent, saying what went along. */
export function sentText(kind: Kind, withReplied: boolean) {
  return `Thanks! I sent your ${KIND_NAME[kind]} to the people who make Otto.\n-# It includes ${included(withReplied)}.`;
}

/** The thanks once it went onto a request that's already open. */
export function addedText(withReplied: boolean) {
  return `${ADDED_TO_EXISTING}\n-# It includes ${included(withReplied)}.`;
}
