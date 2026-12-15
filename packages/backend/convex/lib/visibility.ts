/**
 * Who can open a server's leaderboard: anyone with the link, signed-in
 * members of the server, or bot managers only.
 */
export type LeaderboardVisibility = "public" | "members" | "managers";

/** Servers set up before this setting existed have only the old public on/off switch. */
export function leaderboardVisibility(guild: {
  leaderboardVisibility?: LeaderboardVisibility;
  publicLeaderboard?: boolean;
}): LeaderboardVisibility {
  return guild.leaderboardVisibility ?? (guild.publicLeaderboard === false ? "managers" : "public");
}
