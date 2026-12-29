import type { Guild, Message } from "discord.js";

/**
 * Messages read in bulk don't carry their authors' server profiles, so
 * `message.member` (and the names `cleanContent` puts in for mentions) falls
 * back to account names for anyone Otto hasn't seen lately. This loads the
 * missing authors and mentioned people in one gateway request, so their server
 * nicknames show up. Best effort: anyone it can't load keeps their display name.
 */
export async function loadMembers(guild: Guild, messages: Iterable<Message | null | undefined>) {
  const ids = new Set<string>();
  for (const m of messages) {
    if (!m) continue;
    if (!m.webhookId) ids.add(m.author.id);
    for (const id of m.mentions.users.keys()) ids.add(id);
  }
  // One request takes up to 100 ids.
  const missing = [...ids].filter((id) => !guild.members.cache.has(id)).slice(0, 100);
  if (missing.length === 0) return;
  await guild.members.fetch({ user: missing, time: 5_000 }).catch(() => {});
}

/** The name people see for a message's author in its server. */
export function authorName(message: Message) {
  return message.member?.displayName ?? message.author.displayName;
}
