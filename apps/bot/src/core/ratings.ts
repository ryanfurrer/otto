/**
 * Ratings on Otto's AI replies (packages/backend/convex/ratings.ts): add 👍
 * and 👎 to a reply people can rate, and keep each person to one reaction.
 */
import { PermissionFlagsBits, type Message } from "discord.js";
import { RATING_EMOJI, type RatedFeature, type Vote, voteFor } from "@repo/backend/convex/lib/ratings";
import { api, convex, secret } from "./convex";

/**
 * Let people rate one of Otto's AI replies: count it on the staff Ratings
 * page and add the "useful" and "not useful" reactions, unless the server
 * turned rating reactions off. Fire and forget: a failure never gets in the
 * way of the reply.
 */
export function makeRateable(message: Message, feature: RatedFeature) {
  if (!message.inGuild()) return;
  void (async () => {
    const { rate } = await convex().mutation(api.ratings.register, {
      secret: secret(),
      messageId: message.id,
      guildId: message.guildId,
      channelId: message.channelId,
      feature,
    });
    if (!rate) return;
    await message.react(RATING_EMOJI.up);
    await message.react(RATING_EMOJI.down);
  })().catch((error) => console.warn(`Couldn't make a ${feature} rateable`, error));
}

/**
 * Someone's new vote replaced their old one: take the old reaction off, so
 * each person shows one. Only with Manage Messages in that channel;
 * otherwise it stays and only the latest counts. Taking it off fires a
 * reaction-removed event, which ratings.unvote ignores since that vote was
 * already replaced.
 */
export async function removeReplacedReaction(message: Message<true>, userId: string, replaced: Vote) {
  const me = message.guild.members.me;
  if (!me || !message.channel.permissionsFor(me)?.has(PermissionFlagsBits.ManageMessages)) return;
  const reaction = message.reactions.cache.find(
    (r) => voteFor(r.emoji.id ?? (r.emoji.name ?? "").replace(/\uFE0F/g, "")) === replaced,
  );
  await reaction?.users.remove(userId);
}
