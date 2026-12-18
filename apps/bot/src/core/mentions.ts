import { Events, type Client, type Message } from "discord.js";
import { recordUse } from "./convex";
import type { Feature } from "./types";

/**
 * One listener for every "@Otto …" message. Each feature's `mentions` are tried
 * in order on the text with Otto's mention removed. If none match and the
 * message starts with the mention (or is only the mention), the fallback runs.
 * Mentions in the middle of other talk that match nothing are left alone.
 */
export function registerMentions(client: Client, features: Feature[]) {
  const commands = features.flatMap((f) => f.mentions ?? []);
  const fallback = features.find((f) => f.mentionFallback)?.mentionFallback;
  const claims = features.flatMap((f) => (f.claimMessage ? [f.claimMessage] : []));
  if (commands.length === 0 && !fallback && claims.length === 0) return;

  client.on(Events.MessageCreate, async (message: Message) => {
    if (!message.inGuild() || message.author.bot || !client.user) return;
    if (await claimed(message, claims)) return;
    // Otto's own role (the one Discord made when Otto joined) counts as a mention of Otto,
    // since it shows up next to Otto in the @ list.
    const roleId = message.guild.roles.botRoleFor(client.user)?.id;
    const tag = `(?:<@!?${client.user.id}>${roleId ? `|<@&${roleId}>` : ""})`;
    const mention = new RegExp(tag, "g");
    if (!mention.test(message.content)) return;

    const text = message.content.replace(mention, " ").replace(/\s+/g, " ").trim();
    try {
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

/** Did a feature take this message (see Feature.claimMessage)? A failing claim doesn't stop the others. */
async function claimed(message: Message<true>, claims: NonNullable<Feature["claimMessage"]>[]) {
  for (const claim of claims) {
    try {
      if (await claim(message)) return true;
    } catch (error) {
      console.error("Claiming a message failed", error);
    }
  }
  return false;
}
