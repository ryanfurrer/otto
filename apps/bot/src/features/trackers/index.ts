import type { Feature } from "../../core/types";
import { trackerCommands } from "./commands";
import { leaderboardCommands } from "./leaderboards";
import { reactionEvents } from "./reactions";

/** Kudos, bans, and any other emoji-reaction counter. Each tracker gets its own /command. */
export const trackers: Feature = {
  name: "trackers",
  commands: trackerCommands,
  guildCommands: leaderboardCommands,
  events: reactionEvents,
};
