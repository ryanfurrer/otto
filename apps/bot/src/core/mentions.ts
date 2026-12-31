import { Events, MessageReferenceType, type Client, type Message } from "discord.js";
import { addressedToOtto, routeMention } from "./addressed";
import { recordUse } from "./convex";
import { canReplyIn } from "./permissions";
import { reportError } from "./report";
import type { Feature } from "./types";

/**
 * Is this a reply to one of Otto's messages, and which kind? `conversation` when
 * Otto's message was itself a reply (to a mention or a command), `post` when Otto
 * posted it on its own (a live alert, a scheduled summary, a reminder).
 * Discord sends who wrote the replied-to message even when the reply doesn't ping,
 * so only replies to Otto cost a fetch.
 */
async function repliedToOtto(message: Message<true>, botId: string) {
  if (message.reference?.type !== MessageReferenceType.Default) return null;
  if (message.mentions.repliedUser?.id !== botId) return null;
  const replied = await message.fetchReference().catch(() => null);
  if (!replied) return null;
  return replied.reference || replied.interactionMetadata ? "conversation" : "post";
}

/**
 * One listener for every "@Otto …" message, and for replies to Otto's own
 * messages (with or without the ping). In order (see routeMention):
 * 1. Each feature's `mentions` are tried in order on the text with Otto's
 *    mention removed. A match always wins.
 * 2. An any-message reply may answer (`chatReply`). This one also runs on
 *    messages that aren't to Otto at all.
 * 3. On "@Otto" messages, even mid-message, a member reply may answer
 *    (`mentionMemberReply`).
 * 4. If the message starts with the mention (or is only the mention), speaks to
 *    Otto further in ("… Hey @Otto, is that true?"), or replies to one of Otto's
 *    replies, the fallback runs. Talk about Otto gets nothing more.
 * See addressedToOtto for what counts as a reply, and how replies to Otto's
 * own posts are kept quiet.
 */
export function registerMentions(client: Client, features: Feature[]) {
  const commands = features.flatMap((f) => f.mentions ?? []);
  const fallback = features.find((f) => f.mentionFallback)?.mentionFallback;
  const memberReply = features.find((f) => f.mentionMemberReply)?.mentionMemberReply;
  const chatReply = features.find((f) => f.chatReply)?.chatReply;
  const claims = features.flatMap((f) => (f.claimMessage ? [f.claimMessage] : []));
  if (commands.length === 0 && !fallback && !memberReply && !chatReply && claims.length === 0) return;

  client.on(Events.MessageCreate, async (message: Message) => {
    if (!message.inGuild() || message.author.bot || !client.user) return;
    if (await claimed(message, claims)) return;
    const botId = client.user.id;
    // Otto's own role (the one Discord made when Otto joined) counts as a mention of Otto,
    // since it shows up next to Otto in the @ list.
    const roleId = message.guild.roles.botRoleFor(client.user)?.id;
    const input = { content: message.content, botId, roleId };
    let addressed = addressedToOtto(input);
    if (!addressed && message.reference) {
      addressed = addressedToOtto({ ...input, repliedTo: await repliedToOtto(message, botId) });
    }
    if (!addressed) {
      await chatReply?.(message);
      return;
    }

    const { how, text } = addressed;
    try {
      const route = routeMention(addressed, commands);
      if (route?.command) {
        if (!route.command.worksWithoutReplying && !canReplyIn(message.channel)) return;
        recordUse(`mention:${route.command.name}`);
        await route.command.handle(message, route.match);
        return;
      }
      if (await chatReply?.(message)) return;
      if (!route) return;
      if (route.memberReply && memberReply && (await memberReply(message, text))) return;
      if (!route.fallback || !fallback || how === "post-reply") return;
      recordUse(how === "reply" ? "mention:reply" : "mention:other");
      await fallback(message, text, addressed.asksMidMessage ? "mid-message" : how);
    } catch (error) {
      reportError("Mention handler failed", error, { text: text.slice(0, 80) });
    }
  });
}

/** Did a feature take this message (see Feature.claimMessage)? A failing claim doesn't stop the others. */
async function claimed(message: Message<true>, claims: NonNullable<Feature["claimMessage"]>[]) {
  for (const claim of claims) {
    try {
      if (await claim(message)) return true;
    } catch (error) {
      reportError("Claiming a message failed", error);
    }
  }
  return false;
}
