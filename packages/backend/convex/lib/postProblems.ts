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

/**
 * What to do when a channel's own settings stop Otto, in one sentence: "Open
 * #live's settings, go to Permissions, and allow Otto's role to Send Messages
 * and Embed Links." Re-authorizing Otto can't fix a channel's settings, so
 * every refusal for one channel says this instead of offering a button.
 * `channel` is how to name it: "#live", "<#123>", "this channel" or "each
 * channel". Left out, it's "the channel".
 */
export function allowOttoText(permissions: readonly string[], channel?: string) {
  return `Open ${channel ?? "the channel"}'s settings, go to Permissions, and allow Otto's role to ${listWords([...permissions])}.`;
}

/** The permissions in a Discord bitfield that Otto needs to post and doesn't have. */
export function missingPostPermissions(bitfield: bigint): PostPermission[] {
  return (Object.keys(POST_PERMISSIONS) as PostPermission[]).filter(
    (name) => (bitfield & POST_PERMISSIONS[name]) !== POST_PERMISSIONS[name],
  );
}

/** "Otto can't post in #live. Open #live's settings, go to Permissions, and allow Otto's role to Send Messages." */
export function cantPostInText(channel: string, missing: readonly string[]) {
  return `Otto can't post in ${channel}. ${allowOttoText(missing, channel)}`;
}

/** The standing note under a channel picker for `feature`: what Otto needs, and where to allow it. */
export function channelNeedsText(feature: PostFeature) {
  return `Otto needs ${listWords(FEATURE_NEEDS[feature])} in the channel. If a post is refused, open the channel's settings, go to Permissions, and allow Otto's role.`;
}

/** "Otto can't post live alerts in #live. Open #live's settings, go to Permissions, and allow Otto's role to Send Messages and Embed Links." */
export function describePostProblem(problem: PostProblemText, channel: string) {
  const what = FEATURE_POSTS[problem.feature];
  if (problem.reason === "unknownChannel") {
    // A deleted channel has no name left to show.
    return `Otto can't post ${what}: a channel it posts in was deleted. Pick another one.`;
  }
  const needs = problem.missing.length > 0 ? problem.missing : FEATURE_NEEDS[problem.feature];
  return `Otto can't post ${what} in ${channel}. ${allowOttoText(needs, channel)}`;
}
