/**
 * Member replies: saved replies only chosen members set off by @mentioning
 * Otto. Every server's list is kept live from Convex, so checking a mention
 * costs no request unless its author is one of a reply's members.
 */
import type { Message } from "discord.js";
import type { FunctionReturnType } from "convex/server";
import { memberReplyCandidates } from "@repo/backend/convex/lib/replies";
import { api, convex, convexLive, recordUse, secret } from "../../core/convex";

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
    (error) => console.error("Member reply subscription failed", error),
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
  const replies = byGuild.get(message.guildId);
  if (!replies || memberReplyCandidates(text, message.author.id, replies).length === 0) return false;
  try {
    const fired = await convex().mutation(api.replies.fireMemberReply, {
      secret: secret(),
      guildId: message.guildId,
      userId: message.author.id,
      text,
    });
    if (!fired) return false;
    recordUse("mention:member reply");
    await message.reply({ content: fired.text, allowedMentions: { parse: [], repliedUser: false } });
    return true;
  } catch (error) {
    // A member reply is a bonus: if it fails, answer the message normally.
    console.error("Member reply failed", error);
    return false;
  }
}

/** Start listening when the bot starts, so the first mention already has the list. */
export function watchMemberReplies() {
  start();
}
