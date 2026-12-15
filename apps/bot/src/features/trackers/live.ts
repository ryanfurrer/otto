/**
 * Every server's enabled trackers, kept live from Convex. Leaderboard commands
 * and phrase matching both read from here, so dashboard edits apply right away
 * and checking a message costs no request at all.
 */
import type { FunctionReturnType } from "convex/server";
import { api, convexLive, secret } from "../../core/convex";

export type LiveGuild = FunctionReturnType<typeof api.trackers.liveForBot>[number];
export type LiveTracker = LiveGuild["trackers"][number];

const byGuild = new Map<string, LiveTracker[]>();
const listeners = new Set<(guilds: LiveGuild[]) => void>();
let started = false;

function start() {
  if (started) return;
  started = true;
  convexLive().onUpdate(
    api.trackers.liveForBot,
    { secret: secret() },
    (guilds) => {
      byGuild.clear();
      for (const g of guilds) byGuild.set(g.guildId, g.trackers);
      for (const listener of listeners) listener(guilds);
    },
    (error) => console.error("Tracker subscription failed", error),
  );
}

/** Call `listener` with every server's trackers now and whenever they change. */
export function watchTrackers(listener: (guilds: LiveGuild[]) => void) {
  listeners.add(listener);
  start();
}

/** The server's enabled phrase trackers (empty until the first update arrives). */
export function phraseTrackers(guildId: string) {
  start();
  return (byGuild.get(guildId) ?? []).filter(
    (t): t is LiveTracker & { phrase: string } => t.kind === "phrase" && !!t.phrase,
  );
}
