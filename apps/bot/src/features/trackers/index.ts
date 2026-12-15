import type { Feature } from "../../core/types";
import { trackerCommands } from "./commands";
import { leaderboardCommands } from "./leaderboards";
import { phraseEvents } from "./phrases";
import { reactionEvents } from "./reactions";

/** Counters with leaderboards: emoji reactions (kudos, bans) or phrases ("ayo wtf"). Each tracker gets its own /command. */
export const trackers: Feature = {
  name: "trackers",
  commands: trackerCommands,
  guildCommands: leaderboardCommands,
  events: [...reactionEvents, ...phraseEvents],
};
