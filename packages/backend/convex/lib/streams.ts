/**
 * Shared by every stream platform: URLs, alert text, delivery, and cleanup
 * when the last server stops following a streamer.
 */
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { ActionCtx, MutationCtx } from "../_generated/server";
import { isAccessError, postMessage } from "./discord";
import { notePostFailure, notePostSuccess } from "./postFailures";
import { type AlertVars, DEFAULT_TEMPLATES, PLATFORM_NAMES, renderTemplate } from "./streamTemplates";
import { youtubeChannelUrl } from "./youtube";
import { reportError } from "./reportError";

export function sourceUrl(source: Pick<Doc<"streamSources">, "platform" | "login">) {
  return source.platform === "youtube" ? youtubeChannelUrl(source.login) : `https://twitch.tv/${source.login}`;
}

/** The roles a subscription pings (the guild id means @everyone). */
export function pingRoles(sub: Pick<Doc<"streamSubscriptions">, "pingRoleId" | "pingRoleIds">) {
  return sub.pingRoleIds ?? (sub.pingRoleId ? [sub.pingRoleId] : []);
}

/** Post an alert to every active server that follows this source. */
export async function deliverAlert(
  ctx: ActionCtx,
  source: Doc<"streamSources">,
  vars: AlertVars,
  embed: Record<string, unknown>,
) {
  const delivery = await ctx.runQuery(internal.streams.deliveryTargets, { sourceId: source._id });
  if (!delivery) return;
  for (const sub of delivery.targets) {
    const text = renderTemplate(sub.template ?? DEFAULT_TEMPLATES[source.platform], vars);
    const roles = pingRoles(sub);
    const isEveryone = roles.includes(sub.guildId);
    const others = roles.filter((id) => id !== sub.guildId);
    const target = { guildId: sub.guildId, feature: "liveAlerts" as const, channelId: sub.channelId };
    const mentions = [...(isEveryone ? ["@everyone"] : []), ...others.map((id) => `<@&${id}>`)];
    try {
      await postMessage(sub.channelId, {
        content: (mentions.length ? `${mentions.join(" ")} ` : "") + text,
        embeds: [embed],
        allowed_mentions: { parse: isEveryone ? ["everyone"] : [], roles: others },
      });
      await notePostSuccess(ctx, target, sub.failing);
    } catch (error) {
      await notePostFailure(ctx, target, error);
      const details = { login: source.login, guildId: sub.guildId, channelId: sub.channelId };
      if (isAccessError(error)) console.warn("Otto can't post a live alert", details, error);
      else await reportError(`${PLATFORM_NAMES[source.platform]} alert failed`, error, details);
    }
  }
}

/** Delete a source nobody follows any more, and stop hearing about it. */
export async function releaseSource(ctx: MutationCtx, source: Doc<"streamSources">) {
  await ctx.db.delete(source._id);
  if (source.platform === "twitch") {
    if (source.eventSubIds.length > 0) {
      await ctx.scheduler.runAfter(0, internal.streams.unsubscribe, { eventSubIds: source.eventSubIds });
    }
    return;
  }
  const videos = await ctx.db
    .query("youtubeVideos")
    .withIndex("by_source", (q) => q.eq("sourceId", source._id))
    .collect();
  for (const video of videos) await ctx.db.delete(video._id);
  await ctx.scheduler.runAfter(0, internal.youtube.unsubscribe, { channelId: source.externalId });
}
