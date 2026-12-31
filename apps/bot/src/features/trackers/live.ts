/**
 * Every server's enabled trackers, kept live from Convex. Leaderboard commands
 * and phrase and emoji matching read from here, so dashboard edits apply right away
 * and checking a message costs no request at all.
 */
import type { FunctionReturnType } from "convex/server";
import { api, convexLive, secret } from "../../core/convex";
import { reportError } from "../../core/report";

export type LiveGuild = FunctionReturnType<typeof api.trackers.liveForBot>[number];
export type LiveTracker = LiveGuild["trackers"][number];

const byGuild = new Map<string, LiveTracker[]>();
const listeners = new Set<(guilds: LiveGuild[]) => void>();
let latest: LiveGuild[] | undefined;
let started = false;

function start() {
  if (started) return;
  started = true;
  convexLive().onUpdate(
    api.trackers.liveForBot,
    { secret: secret() },
    (guilds) => {
      latest = guilds;
      byGuild.clear();
      for (const g of guilds) byGuild.set(g.guildId, g.trackers);
      for (const listener of listeners) listener(guilds);
    },
    (error) => reportError("Tracker subscription failed", error),
  );
}

/** Call `listener` with every server's trackers now and whenever they change. */
export function watchTrackers(listener: (guilds: LiveGuild[]) => void) {
  listeners.add(listener);
  if (latest) listener(latest);
  start();
}

/** The server's enabled phrase trackers (empty until the first update arrives). */
export function phraseTrackers(guildId: string) {
  start();
  return (byGuild.get(guildId) ?? []).filter((t) => t.kind === "phrase" && (t.phrases.length > 0 || !!t.pattern));
}

/** The emoji the server's enabled emoji use trackers look for in messages (match keys). */
export function usedEmojiKeys(guildId: string) {
  start();
  return (byGuild.get(guildId) ?? []).filter((t) => t.kind === "emojiUse").flatMap((t) => t.emojis);
}

/** Whether the server has any tracker that reads message text: phrase or emoji use. */
export function readsMessages(guildId: string) {
  return phraseTrackers(guildId).length > 0 || usedEmojiKeys(guildId).length > 0;
}

/** The server's enabled soundboard trackers. */
export function soundboardTrackers(guildId: string) {
  start();
  return (byGuild.get(guildId) ?? []).filter((t) => t.kind === "soundboard");
}
