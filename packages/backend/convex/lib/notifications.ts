/**
 * Notifications: what Otto tells a server's managers when something isn't
 * working, in one typed list.
 *
 * Add an event type by adding one entry to `NOTICE_KINDS`: its label and what
 * it respects, and `build`, which turns the event's data into the words. The
 * center (`raiseNotice` in lib/noticeCenter.ts) does the rest: a row in each
 * manager's bell, a post in the server's notices channel if there is one, and a
 * DM for managers who asked for them. Add the kind to `vNoticeKind` in
 * schema.ts too.
 *
 * Plain functions only (no Convex imports), so the dashboard can use it.
 */
import { allowOttoText, describePostProblem, FEATURE_POSTS, listWords, type PostFeature, type PostProblemReason } from "./postProblems";

const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

/** The same problem raised again inside this long adds nothing. After it, it alerts again and counts up. */
export const NOTICE_REPEAT_MS = DAY_MS;
/**
 * Rows are deleted this long after they last came up, or after they were
 * fixed. A problem that's still outstanding and "high" is never deleted (see
 * `NoticeSeverity`).
 */
export const NOTICE_RETENTION_MS = 30 * DAY_MS;
/** Rows kept per person, oldest dropped first. */
export const NOTICE_MAX_PER_PERSON = 200;
/** Managers a notification fans out to. Only people who've used the dashboard are in the list at all. */
export const NOTICE_MAX_RECIPIENTS = 25;
/**
 * Someone whose manager check is older than this isn't told about new things
 * (they haven't opened the dashboard in a while). When they come back, they're
 * shown the high-severity problems that are still outstanding.
 */
export const NOTICE_MANAGER_FRESH_MS = 14 * DAY_MS;
/** At most this many posts an hour to a server's notices channel, across every problem. */
export const NOTICE_CHANNEL_POSTS_PER_HOUR = 5;
/** At least this long between two DMs to one person. The rest stay in the bell. */
export const NOTICE_DM_GAP_MS = HOUR_MS;

/** What a notice says, and where it goes. */
export type NoticeText = {
  /** A sentence saying what happened. Plain, so the dashboard can wrap it. */
  title: string;
  /** What to do about it. */
  body?: string;
  /** The server's page that fixes it, like "streams" ("" is the Overview). */
  path: string;
  /** The words for Discord, when they differ (a channel is a mention there, and has no name here). */
  discord?: string;
  /** Add an Update permissions button to Otto's post in the notices channel. */
  updatePermissions?: boolean;
};

/**
 * How much a kind matters, set here by us and never shown or chosen by the
 * people who get it.
 *
 * - `high`: a problem that stays broken until someone fixes it (Otto can't post,
 *   it's missing a permission). It stays in the bell until it's fixed, however
 *   long that takes, and a manager who comes back after a long time sees it.
 * - `normal`: comes and goes by itself (a daily limit). It's deleted
 *   `NOTICE_RETENTION_MS` after it last came up.
 *
 * Add a level only when a kind needs different handling from these two.
 */
export type NoticeSeverity = "high" | "normal";

export type NoticeKindDef<D> = {
  severity: NoticeSeverity;
  /** Shown on the settings card. */
  label: string;
  /** How often it can come, shown under the DM switch. */
  frequency: string;
  /** The notices channel can carry it. */
  channel: boolean;
  /** People can ask for it by DM. Off for everyone until they do. */
  dm: boolean;
  build: (data: D) => NoticeText;
};

function kind<D>(def: NoticeKindDef<D>) {
  return def;
}

// ------------------------------------------------------------ limits

/**
 * What a limit counts, for "This server reached its limit of 10 scheduled
 * summaries". `daily` ones free up as the day passes; the others need
 * something deleted. `path` is the page that shows the list.
 */
export const LIMIT_SUBJECTS = {
  aiAnswersPerDay: { noun: "AI answers", daily: true, path: "settings" },
  summariesPerDay: { noun: "AI summaries", daily: true, path: "summaries" },
  agentConversationsPerDay: { noun: "Ask Otto conversations", daily: true, path: "ask" },
  trackers: { noun: "trackers", daily: false, path: "trackers" },
  liveAlertChannels: { noun: "live alert channels", daily: false, path: "streams" },
  schedulesPerServer: { noun: "scheduled summaries", daily: false, path: "summaries" },
  savedRepliesPerServer: { noun: "saved replies", daily: false, path: "replies" },
} as const satisfies Record<string, { noun: string; daily: boolean; path: string }>;
export type LimitSubject = keyof typeof LIMIT_SUBJECTS;

// ------------------------------------------------------------ kinds

/** Where each post feature is fixed on the dashboard. */
const POST_FEATURE_PATHS: Record<PostFeature, string> = {
  liveAlerts: "streams",
  summaries: "summaries",
  announcements: "trackers",
};

export const NOTICE_KINDS = {
  missingPermissions: kind<{ labels: string[] }>({
    severity: "high",
    label: "Otto is missing permissions",
    frequency: "Once when it's found, again if the list changes",
    channel: true,
    dm: true,
    build: ({ labels }) => ({
      title: "Otto needs more permissions",
      body: `Missing: ${listWords(labels)}. Someone with Manage Server can update them.`,
      path: "",
      updatePermissions: true,
    }),
  }),
  postFailure: kind<{ feature: PostFeature; reason: PostProblemReason; missing: string[]; channelId: string }>({
    severity: "high",
    label: "Otto can't post somewhere",
    frequency: "Once per channel until it's fixed, then a reminder each day it's still broken",
    channel: true,
    dm: true,
    build: ({ feature, reason, missing, channelId }) => {
      const what = FEATURE_POSTS[feature];
      const deleted = reason === "unknownChannel";
      const needs = missing.length > 0 ? missing : undefined;
      return {
        title: deleted ? `Otto can't post ${what}: a channel was deleted` : `Otto can't post ${what}`,
        body: deleted
          ? "Pick another channel."
          : needs
            ? allowOttoText(needs)
            : "It's missing a permission in the channel. Open the channel's settings and go to Permissions.",
        path: POST_FEATURE_PATHS[feature],
        discord: describePostProblem({ feature, reason, missing }, `<#${channelId}>`),
      };
    },
  }),
  limitReached: kind<{ subject: LimitSubject; max: number }>({
    severity: "normal",
    label: "A limit was reached",
    frequency: "Once per limit, then a reminder after a day if it's reached again",
    channel: true,
    dm: true,
    build: ({ subject, max }) => {
      const { noun, daily, path } = LIMIT_SUBJECTS[subject];
      return daily
        ? {
            title: `This server used all ${max} ${noun} it gets a day`,
            body: "More free up as the day passes.",
            path,
          }
        : {
            title: `This server is at its limit of ${max} ${noun}`,
            body: "Delete one to add another.",
            path,
          };
    },
  }),
} satisfies Record<string, NoticeKindDef<never>>;

export type NoticeKind = keyof typeof NOTICE_KINDS;
export const NOTICE_KIND_NAMES = Object.keys(NOTICE_KINDS) as NoticeKind[];
/** What each kind's event carries. */
export type NoticeData = { [K in NoticeKind]: Parameters<(typeof NOTICE_KINDS)[K]["build"]>[0] };

export function isNoticeKind(value: string): value is NoticeKind {
  return value in NOTICE_KINDS;
}

export function buildNotice<K extends NoticeKind>(kindName: K, data: NoticeData[K]): NoticeText {
  // Each entry's build takes its own kind's data; the kind name ties the two together.
  const def = NOTICE_KINDS[kindName] as unknown as NoticeKindDef<NoticeData[K]>;
  return def.build(data);
}

/** A notice's dashboard link, from the server and the page that fixes it. */
export function noticeHref(guildId: string, path: string) {
  return path ? `/g/${guildId}/${path}` : `/g/${guildId}`;
}
