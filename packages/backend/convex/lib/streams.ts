/**
 * Shared by every stream platform: URLs, alert text, delivery, and cleanup
 * when the last server stops following a streamer.
 */
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { ActionCtx, MutationCtx } from "../_generated/server";
import { DiscordApiError, postMessage } from "./discord";
import { type AlertVars, DEFAULT_TEMPLATES, PLATFORM_NAMES, renderTemplate } from "./streamTemplates";
import { youtubeChannelUrl } from "./youtube";

export function sourceUrl(source: Pick<Doc<"streamSources">, "platform" | "login">) {
  return source.platform === "youtube" ? youtubeChannelUrl(source.login) : `https://twitch.tv/${source.login}`;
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
    const isEveryone = sub.pingRoleId === sub.guildId;
    const ping = sub.pingRoleId ? (isEveryone ? "@everyone " : `<@&${sub.pingRoleId}> `) : "";
    try {
      await postMessage(sub.channelId, {
        content: ping + text,
        embeds: [embed],
        allowed_mentions: isEveryone ? { parse: ["everyone"] } : { roles: sub.pingRoleId ? [sub.pingRoleId] : [] },
      });
    } catch (error) {
      const reason =
        error instanceof DiscordApiError && error.status === 403 ? "missing permission to post" : String(error);
      console.error(
        `${PLATFORM_NAMES[source.platform]} alert for ${source.login} to ${sub.guildId}/${sub.channelId} failed: ${reason}`,
      );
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
