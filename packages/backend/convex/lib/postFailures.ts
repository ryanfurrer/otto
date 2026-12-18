/**
 * For actions that post on Otto's own: note when Discord refuses a post, and
 * when a post to a channel that was failing works again. Never throws, so it
 * can't get in the way of the post itself. See postFailures.ts.
 */
import { internal } from "../_generated/api";
import type { ActionCtx, QueryCtx } from "../_generated/server";
import { botPermissionsInChannel, DiscordApiError } from "./discord";
import { FEATURE_NEEDS, POST_PERMISSIONS, type PostFeature, type PostProblemReason } from "./postProblems";

export type PostTarget = { guildId: string; feature: PostFeature; channelId: string };

/** Discord's error codes for a post Otto isn't allowed to make. Anything else (a hiccup, a bad message) isn't recorded. */
export function postProblemReason(error: unknown): PostProblemReason | null {
  if (!(error instanceof DiscordApiError)) return null;
  switch (error.code) {
    case 50001:
      return "missingAccess";
    case 50013:
      return "missingPermissions";
    case 10003:
      return "unknownChannel";
  }
  // A bare 403 is still a refusal.
  return error.status === 403 ? "missingPermissions" : null;
}

/** Which of a feature's permissions Otto lacks in a channel. Empty when it can't tell. */
export async function missingPermissions(target: PostTarget): Promise<string[]> {
  try {
    const perms = await botPermissionsInChannel(target.guildId, target.channelId);
    if (perms === null) return [];
    return FEATURE_NEEDS[target.feature].filter((name) => (perms & POST_PERMISSIONS[name]) === 0n);
  } catch (error) {
    console.warn(`Couldn't check Otto's permissions in ${target.channelId}`, error);
    return [];
  }
}

/** Channels where a feature is failing in a server, so a sender only clears what's there. */
export async function failingChannels(ctx: Pick<QueryCtx, "db">, guildId: string, feature: PostFeature) {
  const rows = await ctx.db
    .query("postFailures")
    .withIndex("by_guild_feature_channel", (q) => q.eq("guildId", guildId).eq("feature", feature))
    .collect();
  return rows.map((r) => r.channelId);
}

/** A post failed. Records it if Discord refused it, and works out what's missing when it's due. */
export async function notePostFailure(ctx: ActionCtx, target: PostTarget, error: unknown) {
  const reason = postProblemReason(error);
  if (!reason) return;
  // Reminders go where members set them: a deleted channel there is nothing a manager can fix.
  if (reason === "unknownChannel" && target.feature === "reminders") return;
  try {
    const { check } = await ctx.runMutation(internal.postFailures.record, { ...target, reason });
    if (!check) return;
    const missing = await missingPermissions(target);
    await ctx.runMutation(internal.postFailures.setMissing, { ...target, missing });
  } catch (e) {
    console.warn(`Couldn't record a post problem in ${target.channelId}`, e);
  }
}

/**
 * A post worked. `failing` is the channels the sender's context query found
 * failing (`failingChannels`), so a working channel costs no extra write.
 */
export async function notePostSuccess(ctx: ActionCtx, target: PostTarget, failing: readonly string[]) {
  if (!failing.includes(target.channelId)) return;
  try {
    await ctx.runMutation(internal.postFailures.clear, target);
  } catch (e) {
    console.warn(`Couldn't clear a post problem in ${target.channelId}`, e);
  }
}
