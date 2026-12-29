import { EmbedBuilder, type Guild } from "discord.js";
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../core/convex";

type Conversation = NonNullable<FunctionReturnType<typeof api.agent.get>>;
export type Draft = NonNullable<Conversation["draft"]>;

export const KIND_NAMES = { tracker: "tracker", alert: "live alert", summary: "summary" } as const;

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "9 AM", "12 PM". */
export function hourText(hour: number) {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h} ${hour < 12 ? "AM" : "PM"}`;
}

/** "every day at 9 AM", "every Monday at 9 AM". */
export function scheduleText(draft: { frequency: "daily" | "weekly"; hour: number; weekday?: number }) {
  const day = draft.frequency === "weekly" ? `every ${WEEKDAYS[draft.weekday ?? 1] ?? "Monday"}` : "every day";
  return `${day} at ${hourText(draft.hour)}`;
}

/** "ninja" from https://twitch.tv/ninja, "@name" from a YouTube link. */
export function streamerFrom(url: string) {
  return url.split(/[/?#]/).filter(Boolean).pop() ?? url;
}

const channels = (ids: string[]) => ids.map((id) => `<#${id}>`).join(" ");
const roles = (ids: string[], guildId: string) =>
  ids.map((id) => (id === guildId ? "@everyone" : `<@&${id}>`)).join(" ");

/** Embed titles don't turn <#id> into a link, so they get the name. */
function channelName(guild: Guild, id: string) {
  const channel = guild.channels.cache.get(id);
  return channel ? `#${channel.name}` : "a channel";
}

/** Otto's draft, laid out like the summary Otto shows after setting the same thing up by hand. */
export function draftEmbed(guild: Guild, draft: Draft) {
  const embed = new EmbedBuilder().setColor(0x5865f2);
  if (draft.kind === "tracker") {
    const isPhrase = draft.trackerKind === "phrase";
    embed.setTitle(`${draft.emojis[0] ?? "💬"} ${draft.name} (draft tracker)`.slice(0, 256));
    embed.addFields(
      isPhrase
        ? { name: "Counts messages that say", value: draft.phrases.join(", ").slice(0, 1024) || "(none yet)" }
        : { name: "Counts reactions", value: draft.emojis.join(" ").slice(0, 1024) || "(none yet)" },
      {
        name: "Channels",
        value:
          draft.channelMode === "only"
            ? `Only in ${channels(draft.channelIds)}`
            : draft.channelMode === "except"
              ? `Every channel except ${channels(draft.channelIds)}`
              : "Every channel",
      },
      {
        name: "Who can count",
        // Phrase trackers count whoever says it.
        value: !isPhrase && draft.access === "roles" ? roles(draft.roleIds, guild.id) : "Everyone",
      },
    );
  } else if (draft.kind === "alert") {
    embed.setTitle(`Live alert for ${streamerFrom(draft.url)} (draft)`.slice(0, 256));
    embed.addFields(
      { name: "Streamer", value: draft.url.slice(0, 1024) },
      { name: "Posts in", value: `<#${draft.channelId}>` },
      { name: "Pings", value: draft.pingRoleIds.length ? roles(draft.pingRoleIds, guild.id) : "Nobody" },
    );
  } else {
    const often = draft.frequency === "weekly" ? "Weekly" : "Daily";
    embed.setTitle(`${often} summary of ${channelName(guild, draft.channelId)} (draft)`.slice(0, 256));
    const when = scheduleText(draft);
    embed.addFields(
      { name: "Summarizes", value: `<#${draft.channelId}>` },
      { name: "Posts in", value: draft.postChannelIds.length ? channels(draft.postChannelIds) : `<#${draft.channelId}>` },
      { name: "When", value: `${when.charAt(0).toUpperCase()}${when.slice(1)} (server timezone)` },
      { name: "Skips", value: `When there are fewer than ${draft.minMessages} new messages` },
    );
  }
  return embed;
}
