/**
 * Reaction events -> tracker counts and emoji stats. Convex decides which
 * tracker (if any) the emoji belongs to and whether the reactor may use it.
 * 🔖 is a personal action: it saves the message to the reactor's saved board.
 */
import {
  Events,
  type GuildMember,
  type Message,
  type MessageReaction,
  type PartialMessageReaction,
  type PartialUser,
  type User,
} from "discord.js";
import { trimEmbeds } from "@repo/backend/convex/lib/media";
import { voteFor } from "@repo/backend/convex/lib/ratings";
import { api, convex, memberAuth, secret } from "../../core/convex";
import { inOrder } from "../../core/in-order";
import { removeReplacedReaction } from "../../core/ratings";
import { reportError } from "../../core/report";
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

/** The emoji that saves a message to your saved board (saved.ts). */
const SAVE_EMOJI = "🔖";

/** An embed's own text, which can mention people too. */
function embedText(embed: { title?: string; description?: string }) {
  return [embed.title, embed.description].filter(Boolean).join("\n");
}

/** Each id the text mentions with `<@id>` (or `<@!id>`), `<#id>` or `<@&id>`, once. */
function mentionedIds(text: string, pattern: RegExp) {
  return [...new Set([...text.matchAll(pattern)].map((m) => m[1]!))];
}

/**
 * Names for the people, channels and roles a saved message mentions, so the
 * board can show "@Sam" instead of `<@123>`. From Discord's own list of the
 * message's mentions, or the server's cache for embed text. Ones Otto can't
 * name are left out, and the board shows them the way Discord does when it
 * can't either.
 */
function mentionNames(message: Message<true>, text: string) {
  const { guild } = message;
  const users = mentionedIds(text, /<@!?(\d+)>/g).flatMap((id) => {
    const member = message.mentions.members?.get(id) ?? guild.members.cache.get(id);
    const user = message.mentions.users.get(id) ?? message.client.users.cache.get(id);
    const name = member?.displayName ?? user?.displayName;
    return name ? [{ id, name }] : [];
  });
  const channels = mentionedIds(text, /<#(\d+)>/g).flatMap((id) => {
    const channel = guild.channels.cache.get(id);
    return channel ? [{ id, name: channel.name }] : [];
  });
  const roles = mentionedIds(text, /<@&(\d+)>/g).flatMap((id) => {
    const role = message.mentions.roles.get(id) ?? guild.roles.cache.get(id);
    return role ? [{ id, name: role.name, color: role.color ? role.hexColor : undefined }] : [];
  });
  return { users, channels, roles };
}

/** What kind of file an attachment is, from its content type. */
function fileKind(contentType: string | null): "image" | "video" | "audio" | "file" {
  const type = contentType?.split("/")[0];
  return type === "image" || type === "video" || type === "audio" ? type : "file";
}

async function save(message: Message<true>, user: User) {
  const author = message.member ?? (await message.guild.members.fetch(message.author.id).catch(() => null));
  const channel = message.channel;
  const embeds = trimEmbeds(message.embeds.map((embed) => embed.data));
  // The board shows embeds itself. Without any it can show, the first embed's
  // text stands in for the message's (bot posts often have no text of their own).
  const fallback = message.embeds[0] ? embedText(message.embeds[0].data) : "";
  const text = message.content || (embeds.length > 0 ? "" : fallback);
  const result = await convex().mutation(api.saved.saveFromBot, {
    secret: secret(),
    guildId: message.guildId,
    channelId: message.channelId,
    channelName: "name" in channel ? channel.name : undefined,
    messageId: message.id,
    userId: user.id,
    author: {
      id: message.author.id,
      name: author?.displayName ?? message.author.displayName,
      avatarUrl: (author ?? message.author).displayAvatarURL({ size: 64 }),
    },
    content: text,
    attachments: message.attachments.size,
    files: message.attachments.map((file) => ({
      name: file.name,
      kind: fileKind(file.contentType),
      url: file.url,
      width: file.width ?? undefined,
      height: file.height ?? undefined,
    })),
    mentions: mentionNames(message, [text, ...embeds.map(embedText)].join("\n")),
    embeds,
    postedAt: message.createdTimestamp,
  });
  if (result.status === "saved") console.log(`${user.username} saved a message`);
}

async function resolve(reaction: MessageReaction | PartialMessageReaction) {
  if (reaction.partial) reaction = await reaction.fetch();
  const message = reaction.message.partial ? await reaction.message.fetch() : reaction.message;
  return { reaction, message };
}

/** One person's reactions on one message are handled in the order Discord sent them. */
const queue = inOrder();
const queueKey = (messageId: string, userId: string) => `${messageId}:${userId}`;

const added = on(Events.MessageReactionAdd, (rawReaction, rawUser) => {
  if (rawUser.bot || !rawReaction.message.guildId) return;
  return queue(queueKey(rawReaction.message.id, rawUser.id), () => countReaction(rawReaction, rawUser));
});

async function countReaction(
  rawReaction: MessageReaction | PartialMessageReaction,
  rawUser: User | PartialUser,
) {
  const { reaction, message } = await resolve(rawReaction);
  if (!message.inGuild() || message.system) return;
  const user = rawUser.partial ? await (rawUser as PartialUser).fetch() : (rawUser as User);

  // Saving works on any message, Otto's and other bots' included.
  if (!reaction.emoji.id && reaction.emoji.name === SAVE_EMOJI) {
    await save(message, user).catch((error) => reportError("Couldn't save a message", error));
  }
  // 👍/👎 on Otto's own AI replies from before the rating buttons rate them
  // (ratings.ts ignores replies with buttons). Otto's own reactions never get
  // here: bots are skipped above.
  const vote = voteFor(emojiKey(reaction.emoji));
  if (vote && message.author.id === message.client.user.id) {
    // One reaction per person: if this replaced their other vote, take that reaction off when allowed.
    await convex()
      .mutation(api.ratings.vote, { secret: secret(), messageId: message.id, userId: user.id, vote })
      .then((result) => result.replaced && removeReplacedReaction(message, user.id, result.replaced))
      .catch((error) => reportError("Couldn't count a rating", error));
  }
  if (message.author.bot) return;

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
    emojiInfo: reaction.emoji.id
      ? { name: reaction.emoji.name ?? undefined, animated: reaction.emoji.animated ?? false }
      : undefined,
  });
  if (result.counted.length > 0) {
    console.log(`${user.username} → ${message.author.username}: ${result.counted.join(", ")}`);
  }
}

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

/**
 * Someone's reaction came off: take back the point they gave. Discord sends
 * the same event when a mod removes one person's reaction, so that can't be
 * told apart. Clearing all reactions (or all of one emoji) is always a mod or
 * a bot, so there's no handler for those and the points stay.
 */
const removed = on(Events.MessageReactionRemove, (reaction, user) => {
  const guildId = reaction.message.guildId;
  if (user.bot || !guildId) return;
  return queue(queueKey(reaction.message.id, user.id), () => uncountReaction(reaction, user, guildId));
});

async function uncountReaction(
  reaction: MessageReaction | PartialMessageReaction,
  user: User | PartialUser,
  guildId: string,
) {
  if (!reaction.emoji.id && reaction.emoji.name === SAVE_EMOJI) {
    await convex()
      .mutation(api.saved.unsaveFromBot, { secret: secret(), userId: user.id, messageId: reaction.message.id })
      .catch((error) => reportError("Couldn't un-save a message", error));
  }
  if (!reaction.emoji.id && (await hasOtherVariant(reaction, user.id))) return;
  // Taking a rating back. The message may not be cached, so the author can't
  // always be checked; unvote ignores messages that aren't rated replies.
  const vote = voteFor(emojiKey(reaction.emoji));
  if (vote && (reaction.message.partial || reaction.message.author.id === reaction.client.user.id)) {
    await convex()
      .mutation(api.ratings.unvote, { secret: secret(), messageId: reaction.message.id, userId: user.id, vote })
      .catch((error) => reportError("Couldn't take back a rating", error));
  }
  await convex().mutation(api.trackers.removeReaction, {
    secret: secret(),
    guildId,
    emoji: emojiKey(reaction.emoji),
    messageId: reaction.message.id,
    reactorId: user.id,
  });
}

export const reactionEvents = [added, removed];
