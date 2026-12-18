/**
 * Post problems: places Otto tried to post on its own but Discord said no.
 * Shared by the backend (which records them) and the dashboard (which shows
 * them), so this file has no server code in it.
 */

/**
 * The things Otto posts on its own, without someone asking right then, in a
 * channel a manager picked. Reminders aren't here: members pick their channels,
 * and a refused one falls back to a DM.
 */
export const POST_FEATURES = ["liveAlerts", "summaries", "announcements"] as const;
export type PostFeature = (typeof POST_FEATURES)[number];

/**
 * Why a post failed, from Discord's error code:
 * 50001 Missing Access, 50013 Missing Permissions, 10003 Unknown Channel.
 */
export type PostProblemReason = "missingAccess" | "missingPermissions" | "unknownChannel";

/** Channel permissions Otto can need to post, with their Discord bits. */
export const POST_PERMISSIONS = {
  "View Channel": 1n << 10n,
  "Send Messages": 1n << 11n,
  "Embed Links": 1n << 14n,
} as const;
export type PostPermission = keyof typeof POST_PERMISSIONS;

/** What each feature needs in the channel it posts in. */
export const FEATURE_NEEDS: Record<PostFeature, PostPermission[]> = {
  liveAlerts: ["View Channel", "Send Messages", "Embed Links"],
  summaries: ["View Channel", "Send Messages", "Embed Links"],
  announcements: ["View Channel", "Send Messages", "Embed Links"],
};

/** "live alerts", for "Otto can't post live alerts in #live". */
export const FEATURE_POSTS: Record<PostFeature, string> = {
  liveAlerts: "live alerts",
  summaries: "scheduled summaries",
  announcements: "tracker announcements",
};

/** "A", "A and B", "A, B and C". */
export function listWords(words: string[]) {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

export type PostProblemText = {
  feature: PostFeature;
  reason: PostProblemReason;
  /** The permissions it's missing. Empty when Otto couldn't tell: then it names everything the feature needs. */
  missing: string[];
};

/** "Otto can't post live alerts in #live: it needs Send Messages and Embed Links." */
export function describePostProblem(problem: PostProblemText, channel: string) {
  const what = FEATURE_POSTS[problem.feature];
  if (problem.reason === "unknownChannel") {
    // A deleted channel has no name left to show.
    return `Otto can't post ${what}: a channel it posts in was deleted. Pick another one.`;
  }
  const needs = problem.missing.length > 0 ? problem.missing : FEATURE_NEEDS[problem.feature];
  return `Otto can't post ${what} in ${channel}: it needs ${listWords(needs)} there.`;
}
