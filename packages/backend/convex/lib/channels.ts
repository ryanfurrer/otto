/**
 * Channel filters: a tracker counts everywhere (default), only in chosen
 * channels, or everywhere except chosen ones. A chosen id can be a channel or
 * a category; threads follow their parent channel. Shared by Convex and the bot.
 */
export type ChannelMode = "all" | "only" | "except";

export const MAX_FILTER_CHANNELS = 50;

export type ChannelFilter = { channelMode?: ChannelMode; channelIds?: string[] };

/**
 * Whether a tracker counts in a channel. `path` is the channel and what it sits
 * in, innermost first: [thread, parent channel, category] or [channel, category].
 */
export function countsInChannel(filter: ChannelFilter, path: string[]): boolean {
  const mode = filter.channelMode ?? "all";
  if (mode === "all") return true;
  const chosen = filter.channelIds ?? [];
  const hit = path.some((id) => chosen.includes(id));
  return mode === "only" ? hit : !hit;
}
