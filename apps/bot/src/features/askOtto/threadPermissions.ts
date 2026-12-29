/**
 * Why Otto can't open a thread in a channel, and what to tell people.
 *
 * Two causes look the same from Discord ("Missing Permissions") but are fixed
 * in different places:
 * - Otto's role lacks the permission. Authorizing Otto again fixes that, so the
 *   reply has the "Update permissions" button and says who can approve it.
 * - The channel's own settings (a permission override) block it. Authorizing
 *   again can't change those, so the reply has no button and says what to do
 *   in the channel's settings instead.
 *
 * This takes plain permission bitfields, not discord.js objects, so it can be
 * tested without a server.
 */
import { PermissionFlagsBits } from "discord.js";
import { allowOttoText } from "@repo/backend/convex/lib/postProblems";
import { missingPermissionReply } from "../../core/permissions";

export const NO_THREADS = "Otto can't open threads here.";

/** What opening a thread off a message takes, by the name Discord shows. */
const THREAD_PERMISSIONS = [
  ["Create Public Threads", PermissionFlagsBits.CreatePublicThreads],
  ["Send Messages in Threads", PermissionFlagsBits.SendMessagesInThreads],
] as const;

const lacks = (bitfield: bigint, bit: bigint) =>
  (bitfield & PermissionFlagsBits.Administrator) !== PermissionFlagsBits.Administrator && (bitfield & bit) !== bit;

/**
 * The reply for a channel Otto can't open a thread in, or undefined when it can.
 *
 * - `role`: Otto's permissions from its role (`guild.members.me.permissions`).
 * - `inChannel`: what Otto can do in this channel, overrides included
 *   (`channel.permissionsFor(me)`).
 * - `channel`: how to name the channel in the reply, like `<#123>`.
 *
 * Either bitfield can be missing when Discord.js can't work it out; then the
 * reply is the role one, with the button, as it always was.
 */
export function threadPermissionProblem(options: {
  guildId: string;
  channel: string;
  role: bigint | undefined;
  inChannel: bigint | undefined;
}) {
  const { guildId, channel, role, inChannel } = options;
  if (inChannel === undefined || role === undefined) return missingPermissionReply(NO_THREADS, guildId);
  // What Otto can't do here, whatever the reason. A role that lacks one an override grants is fine.
  const blocked = THREAD_PERMISSIONS.filter(([, bit]) => lacks(inChannel, bit));
  if (blocked.length === 0) return undefined;
  if (blocked.some(([, bit]) => lacks(role, bit))) return missingPermissionReply(NO_THREADS, guildId);
  const names = blocked.map(([name]) => name);
  return {
    content: `This channel's settings stop Otto from starting a thread. ${allowOttoText(names, channel)}`,
  };
}
