import { Events, type Client, type Message } from "discord.js";
import { recordUse } from "./convex";
import type { Feature } from "./types";

/**
 * One listener for every "@Otto …" message. Each feature's `mentions` are tried
 * in order on the text with Otto's mention removed. If none match and the
 * message starts with the mention (or is only the mention), the fallback runs.
 * Mentions in the middle of other talk that match nothing are left alone.
 * Before any of that, `mentionFirst` (member replies) gets a turn.
 */
export function registerMentions(client: Client, features: Feature[]) {
  const commands = features.flatMap((f) => f.mentions ?? []);
  const fallback = features.find((f) => f.mentionFallback)?.mentionFallback;
  const first = features.find((f) => f.mentionFirst)?.mentionFirst;
  if (commands.length === 0 && !fallback && !first) return;

  client.on(Events.MessageCreate, async (message: Message) => {
    if (!message.inGuild() || message.author.bot || !client.user) return;
    // Otto's own role (the one Discord made when Otto joined) counts as a mention of Otto,
    // since it shows up next to Otto in the @ list.
    const roleId = message.guild.roles.botRoleFor(client.user)?.id;
    const tag = `(?:<@!?${client.user.id}>${roleId ? `|<@&${roleId}>` : ""})`;
    const mention = new RegExp(tag, "g");
    if (!mention.test(message.content)) return;

    const text = message.content.replace(mention, " ").replace(/\s+/g, " ").trim();
    try {
      // Member replies win when they fire; otherwise the message goes on as usual.
      if (first && (await first(message, text))) return;
      for (const command of commands) {
        command.pattern.lastIndex = 0;
        const match = command.pattern.exec(text);
        if (match) {
          recordUse(`mention:${command.name}`);
          await command.handle(message, match);
          return;
        }
      }
      const startsWithMention = new RegExp(`^\\s*${tag}`).test(message.content);
      if (fallback && (startsWithMention || text === "")) {
        recordUse("mention:other");
        await fallback(message, text);
      }
    } catch (error) {
      console.error(`Mention handler failed for "${text.slice(0, 80)}"`, error);
    }
  });
}
