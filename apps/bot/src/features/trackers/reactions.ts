/**
 * Reaction events -> tracker counts. Convex decides which tracker (if any)
 * the emoji belongs to and whether the reactor may use it.
 */
import {
  Events,
  type GuildMember,
  type MessageReaction,
  type PartialMessageReaction,
  type PartialUser,
  type User,
} from "discord.js";
import { api, convex, memberAuth, secret } from "../../core/convex";
import { on } from "../../core/types";
import { channelPath } from "./shared";

/** Custom emoji id, or the unicode emoji minus variation selectors and skin tones (🙌🏽 → 🙌). */
function emojiKey(emoji: { id: string | null; name: string | null }) {
  return emoji.id ?? (emoji.name ?? "").replace(/[\u{FE0E}\u{FE0F}\u{1F3FB}-\u{1F3FF}]/gu, "");
}

function profile(user: User, member: GuildMember | null) {
  return {
    userId: user.id,
    username: user.username,
    displayName: member?.displayName ?? user.displayName,
    avatarUrl: (member ?? user).displayAvatarURL({ size: 128 }),
  };
}

async function resolve(reaction: MessageReaction | PartialMessageReaction) {
  if (reaction.partial) reaction = await reaction.fetch();
  const message = reaction.message.partial ? await reaction.message.fetch() : reaction.message;
  return { reaction, message };
}

const added = on(Events.MessageReactionAdd, async (rawReaction, rawUser) => {
  if (rawUser.bot || !rawReaction.message.guildId) return;
  const { reaction, message } = await resolve(rawReaction);
  if (!message.inGuild() || message.author.bot || message.system) return;

  const user = rawUser.partial ? await (rawUser as PartialUser).fetch() : (rawUser as User);
  const reactor = await message.guild.members.fetch(user.id);
  const target = message.member ?? (await message.guild.members.fetch(message.author.id).catch(() => null));

  const result = await convex().mutation(api.trackers.recordReaction, {
    secret: secret(),
    guildId: message.guildId,
    emoji: emojiKey(reaction.emoji),
    messageId: message.id,
    channelId: message.channelId,
    channelPath: channelPath(message.channel),
    reactor: (({ userId, isAdmin, roleIds }) => ({ userId, isAdmin, roleIds }))(memberAuth(reactor)),
    targetId: message.author.id,
    profiles: [profile(user, reactor), profile(message.author, target)],
  });
  if (result.counted.length > 0) {
    console.log(`${user.username} → ${message.author.username}: ${result.counted.join(", ")}`);
  }
});

/** Whether the user still has another skin tone of the same emoji on the message. */
async function hasOtherVariant(reaction: MessageReaction | PartialMessageReaction, userId: string) {
  const key = emojiKey(reaction.emoji);
  const message = reaction.message.partial ? await reaction.message.fetch() : reaction.message;
  for (const other of message.reactions.cache.values()) {
    if (other.emoji.id || other.emoji.name === reaction.emoji.name || emojiKey(other.emoji) !== key) continue;
    const users = await other.users.fetch();
    if (users.has(userId)) return true;
  }
  return false;
}

const removed = on(Events.MessageReactionRemove, async (reaction, user) => {
  if (user.bot || !reaction.message.guildId) return;
  if (!reaction.emoji.id && (await hasOtherVariant(reaction, user.id))) return;
  await convex().mutation(api.trackers.removeReaction, {
    secret: secret(),
    guildId: reaction.message.guildId,
    emoji: emojiKey(reaction.emoji),
    messageId: reaction.message.id,
    reactorId: user.id,
  });
});

const clearedAll = on(Events.MessageReactionRemoveAll, async (message) => {
  if (!message.guildId) return;
  await convex().mutation(api.trackers.removeMessageReactions, {
    secret: secret(),
    guildId: message.guildId,
    messageId: message.id,
  });
});

const clearedEmoji = on(Events.MessageReactionRemoveEmoji, async (reaction) => {
  if (!reaction.message.guildId) return;
  await convex().mutation(api.trackers.removeMessageReactions, {
    secret: secret(),
    guildId: reaction.message.guildId,
    messageId: reaction.message.id,
    emoji: emojiKey(reaction.emoji),
  });
});

export const reactionEvents = [added, removed, clearedAll, clearedEmoji];
