/**
 * Notifications: what Otto tells a server's managers when something isn't
 * working, in one typed list.
 *
 * Add an event type by adding one entry to `NOTICE_KINDS`: its audience, label and what
 * it respects, and `build`, which turns the event's data into the words. The
 * center (`raiseNotice` in lib/noticeCenter.ts) does the rest: a row in each
 * manager's bell, a post in the server's notices channel if there is one, and a
 * DM for managers who asked for them. Add the kind to `vNoticeKind` in
 * schema.ts too.
 *
 * Plain functions only (no Convex imports), so the dashboard can use it.
 */
import { KEPT_DAYS } from "./keptAnswers";
import { allowOttoText, describePostProblem, FEATURE_POSTS, listWords, type PostFeature, type PostProblemReason } from "./postProblems";

const HOUR_MS = 60 * 60 * 1000;
/** A date for a sentence ("December 18"), in the default timezone since a notice has no one timezone. */
function dateWords(at: number) {
  return new Date(at).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/Chicago" });
}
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
/** People one batch of a member-targeted notice (`raiseUserNotices`) tells. The rest wait for the next batch. */
export const NOTICE_USER_BATCH = 50;
/** The most people one event can notify. A server with more savers than this tells the first this many. */
export const NOTICE_USER_MAX = 5000;
/** How long after Otto leaves a server its savers are told. A flap (a restart that briefly misses a server) never sends anything. */
export const NOTICE_LEFT_DELAY_MS = 5 * 60 * 1000;
/** Gap between the DMs of one batch, so a big server's leave doesn't burst Discord's rate limit. */
export const NOTICE_USER_DM_SPACING_MS = 1500;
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
  /**
   * A dashboard path to open instead of the server's page, like "/me/saved" for
   * a notice that's about the person's own things. Overrides `path`.
   */
  href?: string;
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

/**
 * Who a kind is for.
 *
 * - `managers`: a server's managers who use the dashboard, found from the
 *   server (`raiseNotice`). Its DM is checked with Discord first.
 * - `members`: people named by the event, like everyone who saved a message
 *   from a server (`raiseUserNotices`). They needn't manage anything.
 */
export type NoticeAudience = "managers" | "members";

export type NoticeKindDef<D> = {
  severity: NoticeSeverity;
  audience: NoticeAudience;
  /** Shown on the settings card. */
  label: string;
  /** How often it can come, shown under the DM switch. */
  frequency: string;
  /** The notices channel can carry it. */
  channel: boolean;
  /** People can get it by DM, and turn that on or off on the settings card. */
  dm: boolean;
  /** Whether the DM is on for someone who never chose. Off unless the notice is a one-time, useful heads-up. */
  dmDefault: boolean;
  build: (data: D) => NoticeText;
  /** What the notice says once it's fixed (the problem went away), when "Fixed" alone isn't enough. */
  resolved?: (data: D) => NoticeText;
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
  trackers: { noun: "trackers", daily: false, path: "trackers", clear: "Delete" },
  liveAlertChannels: { noun: "live alert channels", daily: false, path: "streams", clear: "Remove" },
  schedulesPerServer: { noun: "scheduled summaries", daily: false, path: "summaries", clear: "Remove" },
  savedRepliesPerServer: { noun: "saved replies", daily: false, path: "replies", clear: "Delete" },
} as const satisfies Record<string, { noun: string; daily: boolean; path: string; clear?: "Delete" | "Remove" }>;
export type LimitSubject = keyof typeof LIMIT_SUBJECTS;

// ------------------------------------------------------------ kinds

/** Where each post feature is fixed on the dashboard. */
const POST_FEATURE_PATHS: Record<PostFeature, string> = {
  liveAlerts: "streams",
  summaries: "summaries",
  announcements: "trackers",
};

const POST_FEATURE_PAGES: Record<PostFeature, string> = {
  liveAlerts: "Live alerts",
  summaries: "Summaries",
  announcements: "Trackers",
};

export const NOTICE_KINDS = {
  missingPermissions: kind<{ labels: string[] }>({
    severity: "high",
    audience: "managers",
    label: "Otto is missing permissions",
    frequency: "Once when it's found, again if the list changes",
    channel: true,
    dm: true,
    dmDefault: false,
    build: ({ labels }) => ({
      title: "Otto needs more permissions",
      body: `Missing: ${listWords(labels)}. Someone with Manage Server can approve them.`,
      path: "",
      updatePermissions: true,
    }),
  }),
  postFailure: kind<{ feature: PostFeature; reason: PostProblemReason; missing: string[]; channelId: string }>({
    severity: "high",
    audience: "managers",
    label: "Otto can't post somewhere",
    frequency: "Once per channel until it's fixed, then a reminder each day it's still broken",
    channel: true,
    dm: true,
    dmDefault: false,
    build: ({ feature, reason, missing, channelId }) => {
      const what = FEATURE_POSTS[feature];
      const deleted = reason === "unknownChannel";
      const needs = missing.length > 0 ? missing : undefined;
      return {
        title: deleted ? `Otto can't post ${what}: a channel was deleted` : `Otto can't post ${what}`,
        body: deleted
          ? "Pick another channel."
          : (needs
            ? allowOttoText(needs)
            : "It's missing a permission in the channel. Open the channel's settings and go to Permissions.") +
          ` The ${POST_FEATURE_PAGES[feature]} page shows which channel.`,
        path: POST_FEATURE_PATHS[feature],
        discord: describePostProblem({ feature, reason, missing }, `<#${channelId}>`),
      };
    },
  }),
  limitReached: kind<{ subject: LimitSubject; max: number }>({
    severity: "normal",
    audience: "managers",
    label: "A limit was reached",
    frequency: "Once per limit, then a reminder after a day if it's reached again",
    channel: true,
    dm: true,
    dmDefault: false,
    build: ({ subject, max }) => {
      const def: { noun: string; daily: boolean; path: string; clear?: "Delete" | "Remove" } = LIMIT_SUBJECTS[subject];
      const { noun, daily, path, clear = "Delete" } = def;
      return daily
        ? {
            title: `This server used all ${max} ${noun} it gets a day`,
            body: "More free up as the day passes.",
            path,
          }
        : {
            title: `This server is at its limit of ${max} ${noun}`,
            body: `${clear} one to add another.`,
            path,
          };
    },
  }),
  savedMessagesLeft: kind<{ server: string; eraseAt: number }>({
    severity: "normal",
    audience: "members",
    label: "Otto left a server where you saved messages",
    frequency: "Once each time Otto leaves a server you saved messages from",
    channel: false,
    dm: true,
    dmDefault: true,
    build: ({ server, eraseAt }) => ({
      title: `Otto was removed from ${server}`,
      body:
        `Your saved messages stay on your Saved page. On ${dateWords(eraseAt)} Otto erases the server's data unless it's added back. ` +
        "Your saved text stays, but the server's name and picture go and files may stop loading. Open or copy what you need before then.",
      path: "",
      href: "/me/saved",
    }),
    resolved: ({ server }) => ({
      title: `Otto is back in ${server}`,
      body: "Otto won't erase the server's data.",
      path: "",
      href: "/me/saved",
    }),
  }),
  notUsefulKept: kind<{ days: number }>({
    severity: "normal",
    audience: "managers",
    label: "Otto keeps Not-useful AI answers",
    frequency: "Once, when this started",
    channel: false,
    dm: false,
    dmDefault: false,
    build: ({ days }) => ({
      title: "Otto now keeps AI answers members mark Not useful",
      body:
        `Otto keeps the question (names and mentions removed) and its answer for up to ${days} days, so Otto's developer can improve it. ` +
        "Otto's staff review it, with help from Anthropic's Claude. To stop this, turn off Rating buttons in Settings.",
      path: "settings#rating-buttons",
    }),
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

/** What a notice says once it's fixed, for kinds that say more than a Fixed badge. */
export function buildResolved<K extends NoticeKind>(kindName: K, data: NoticeData[K]): NoticeText | undefined {
  const def = NOTICE_KINDS[kindName] as unknown as NoticeKindDef<NoticeData[K]>;
  return def.resolved?.(data);
}

/** A notice's dashboard link: its own `href` when it has one, else the server's page that fixes it. */
export function noticeHref(guildId: string, text: Pick<NoticeText, "path" | "href">) {
  if (text.href) return text.href;
  return text.path ? `/g/${guildId}/${text.path}` : `/g/${guildId}`;
}
