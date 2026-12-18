import type { Feature } from "../../core/types";
import { trackerCommands } from "./commands";
import { leaderboardCommands } from "./leaderboards";
import { phraseEvents } from "./phrases";
import { reactionEvents } from "./reactions";
import { soundboardEvents } from "./soundboard";

/**
 * Counters with leaderboards: emoji reactions (kudos, bans), phrases ("ayo wtf"),
 * emoji use (💀) or soundboard sounds. Each tracker gets its own /command.
 */
export const trackers: Feature = {
  name: "trackers",
  commands: trackerCommands,
  guildCommands: leaderboardCommands,
  events: [...reactionEvents, ...phraseEvents, ...soundboardEvents],
};
