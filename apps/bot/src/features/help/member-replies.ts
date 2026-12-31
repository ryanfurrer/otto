/**
 * Member replies: saved replies only chosen members set off by @mentioning
 * Otto. Every server's list is kept live from Convex, so checking a mention
 * costs no request unless its author is one of a reply's members.
 */
import type { Client, GuildMember, Message, PartialGuildMember, User } from "discord.js";
import type { FunctionReturnType } from "convex/server";
import { cleanMemberName, memberReplyCandidates } from "@repo/backend/convex/lib/replies";
import { api, convex, convexLive, recordUse, secret } from "../../core/convex";
import { canReplyIn } from "../../core/permissions";
import { reportError } from "../../core/report";

type LiveReply = FunctionReturnType<typeof api.replies.memberRepliesForBot>[number]["replies"][number];

const byGuild = new Map<string, LiveReply[]>();
let started = false;

function start() {
  if (started) return;
  started = true;
  convexLive().onUpdate(
    api.replies.memberRepliesForBot,
    { secret: secret() },
    (guilds) => {
      byGuild.clear();
      for (const g of guilds) byGuild.set(g.guildId, g.replies);
    },
    (error) => reportError("Member reply subscription failed", error),
  );
}

/**
 * Runs on @Otto messages no command matched, before the fallback. Posts a
 * member reply and returns true when one fires; returns false (cooling down,
 * missed its chance, or none for this person) so the message is handled as
 * usual.
 */
export async function memberReply(message: Message<true>, text: string): Promise<boolean> {
  start();
  // Any-message replies had their turn before this (chat-replies.ts).
  const replies = byGuild.get(message.guildId)?.filter((r) => !r.anyMessage);
  if (!replies || memberReplyCandidates(text, message.author.id, replies).length === 0) return false;
  if (!canReplyIn(message.channel)) return false;
  try {
    const fired = await convex().mutation(api.replies.fireMemberReply, {
      secret: secret(),
      guildId: message.guildId,
      userId: message.author.id,
      text,
      // Free to check: the message has the member. Sent only when the saved name is out of date.
      name: nameToSave(message.guildId, message.author.id, message.member?.displayName),
    });
    if (!fired) return false;
    recordUse("mention:member reply");
    await message.reply({ content: fired.text, allowedMentions: { parse: [], repliedUser: false } });
    return true;
  } catch (error) {
    // A member reply is a bonus: if it fails, answer the message normally.
    reportError("Member reply failed", error);
    return false;
  }
}

/**
 * `name`, cleaned, when the server's live member replies list `userId` under
 * a different name; otherwise undefined. No request: it reads the live list.
 */
function nameToSave(guildId: string, userId: string, name: string | undefined) {
  const clean = name && cleanMemberName(name);
  if (!clean) return undefined;
  const stale = byGuild.get(guildId)?.some((r) => r.members.some((m) => m.userId === userId && m.name !== clean));
  return stale ? clean : undefined;
}

/**
 * Keep a member's saved name current when their display name changes. Most
 * updates (roles, avatars, people on no member reply) stop at the live list
 * and cost nothing.
 */
export async function refreshMemberName(member: GuildMember | PartialGuildMember) {
  if (member.partial || member.user.bot) return;
  const name = nameToSave(member.guild.id, member.id, member.displayName);
  if (!name) return;
  try {
    await convex().mutation(api.replies.renameMember, {
      secret: secret(),
      guildId: member.guild.id,
      userId: member.id,
      name,
    });
  } catch (error) {
    reportError("Couldn't update a member reply's saved name", error);
  }
}

/**
 * Someone changed their own name (not a server nickname). Discord tells the
 * bot once, so check each server whose member replies list them. A member the
 * bot hasn't cached arrives as GuildMemberAvailable instead.
 */
export async function refreshUserName(client: Client, user: User) {
  for (const [guildId, replies] of byGuild) {
    if (!replies.some((r) => r.members.some((m) => m.userId === user.id))) continue;
    const member = client.guilds.cache.get(guildId)?.members.cache.get(user.id);
    if (member) await refreshMemberName(member);
  }
}

/** Start listening when the bot starts, so the first mention already has the list. */
export function watchMemberReplies() {
  start();
}
