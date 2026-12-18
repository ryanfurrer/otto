/**
 * Every limit staff can change, in one place. Each has a default; staff can
 * set a new default for every server and, where it's per server, an override
 * for one server (the `limitOverrides` table). The owner skips them all, and
 * the owner's own use doesn't count toward a server's daily caps.
 */
import type { QueryCtx } from "../_generated/server";
import { optionalEnv } from "./env";

/**
 * Write-ups one person can get a day for feedback from the dashboard. That's
 * product support, so no server switch or staff cap applies; this keeps spam
 * from running up the AI bill. Not a staff limit, so not in LIMITS.
 */
export const DASHBOARD_WRITE_UPS_PER_DAY = 10;

export type LimitDef = {
  group: string;
  label: string;
  /** How it's counted, shown under the label. */
  help: string;
  default: number;
  /** Shown after the number, like "a day" or "seconds". */
  unit: string;
  /** Can a server get its own value? */
  perServer: boolean;
  min: number;
  max: number;
};

export const LIMITS = {
  summariesPerDay: {
    group: "AI summaries",
    label: "Summaries a server can make a day",
    help: "In any 24 hours, from /summarize and the Summarize app.",
    default: 50,
    unit: "a day",
    perServer: true,
    min: 0,
    max: 10_000,
  },
  summaryCooldownSeconds: {
    group: "AI summaries",
    label: "Seconds between one person's summaries",
    help: "Per person, in each server.",
    default: 30,
    unit: "seconds",
    perServer: true,
    min: 0,
    max: 3600,
  },
  schedulesPerServer: {
    group: "Scheduled summaries",
    label: "Scheduled summaries a server can have",
    help: "Daily and weekly summaries set up with /auto-summary or the dashboard.",
    default: 10,
    unit: "schedules",
    perServer: true,
    min: 0,
    max: 200,
  },
  schedulePostChannels: {
    group: "Scheduled summaries",
    label: "Channels one scheduled summary can post in",
    help: "Per scheduled summary.",
    default: 5,
    unit: "channels",
    perServer: true,
    min: 1,
    max: 25,
  },
  scheduleRunNowMinutes: {
    group: "Scheduled summaries",
    label: "Minutes between \"Run now\"s",
    help: "Per scheduled summary.",
    default: 10,
    unit: "minutes",
    perServer: true,
    min: 0,
    max: 1440,
  },
  liveAlertChannels: {
    group: "Live alerts",
    label: "Twitch and YouTube channels a server can follow",
    help: "Per server.",
    default: 50,
    unit: "channels",
    perServer: true,
    min: 0,
    max: 1000,
  },
  liveAlertPingRoles: {
    group: "Live alerts",
    label: "Roles one alert can ping",
    help: "Per alert.",
    default: 5,
    unit: "roles",
    perServer: true,
    min: 0,
    max: 25,
  },
  aiSuggestionsPerDay: {
    group: "AI suggestions",
    label: "AI suggestions a server can make a day",
    help: "In any 24 hours, like \"Write with AI\" for tracker descriptions.",
    default: 50,
    unit: "a day",
    perServer: true,
    min: 0,
    max: 10_000,
  },
  aiSuggestionCooldownSeconds: {
    group: "AI suggestions",
    label: "Seconds between one person's AI suggestions",
    help: "Per person, in each server.",
    default: 5,
    unit: "seconds",
    perServer: true,
    min: 0,
    max: 3600,
  },
  savedRepliesPerServer: {
    group: "Saved replies",
    label: "Saved replies a server can have",
    help: "Answers managers write for common @Otto questions.",
    default: 50,
    unit: "replies",
    perServer: true,
    min: 0,
    max: 500,
  },
  agentConversationsPerDay: {
    group: "Ask Otto",
    label: "Ask Otto conversations a server can start a day",
    help: "In any 24 hours. Each conversation sets up one tracker, live alert or scheduled summary.",
    default: 20,
    unit: "a day",
    perServer: true,
    min: 0,
    max: 500,
  },
  aiAnswersPerDay: {
    group: "AI answers",
    label: "AI answers a server can get a day",
    help: "In any 24 hours, for @Otto questions no saved reply covers.",
    default: 100,
    unit: "a day",
    perServer: true,
    min: 0,
    max: 10_000,
  },
  aiAnswersPerPerson: {
    group: "AI answers",
    label: "AI answers one person can get a day",
    help: "Per person, in each server, in any 24 hours.",
    default: 10,
    unit: "a day",
    perServer: true,
    min: 0,
    max: 1000,
  },
  aiAnswerCooldownSeconds: {
    group: "AI answers",
    label: "Seconds between one person's AI answers",
    help: "Per person, in each server.",
    default: 20,
    unit: "seconds",
    perServer: true,
    min: 0,
    max: 3600,
  },
  backfillsPerWeek: {
    group: "Counting past messages",
    label: "Times a server can count past messages a week",
    help: "In any 7 days. Runs that read fewer than 1,000 messages don't count.",
    default: 3,
    unit: "a week",
    perServer: true,
    min: 0,
    max: 100,
  },
  backfillMaxMessages: {
    group: "Counting past messages",
    label: "Messages one count can read",
    help: "It stops there and keeps what it found.",
    default: 250_000,
    unit: "messages",
    perServer: true,
    min: 1_000,
    max: 5_000_000,
  },
  feedbackPerDay: {
    group: "Feedback",
    label: "Feedback one person can send a day",
    help: "Per person, across every server, in any 24 hours.",
    default: 5,
    unit: "a day",
    perServer: false,
    min: 0,
    max: 1000,
  },
  feedbackAiPerDay: {
    group: "Feedback",
    label: "Feedback Claude writes up a day",
    help: `Across every server, in any 24 hours. 0 turns it off. A server also has to turn on Feedback write-ups in its settings. Feedback from the dashboard doesn't count. Each person gets up to ${DASHBOARD_WRITE_UPS_PER_DAY} of those a day.`,
    default: 0,
    unit: "a day",
    perServer: false,
    min: 0,
    max: 1000,
  },
  remindersPerPerson: {
    group: "Reminders",
    label: "Reminders one person can have waiting",
    help: "Per person, across every server.",
    default: 25,
    unit: "reminders",
    perServer: false,
    min: 0,
    max: 1000,
  },
} satisfies Record<string, LimitDef>;

export type LimitKey = keyof typeof LIMITS;
export const LIMIT_KEYS = Object.keys(LIMITS) as LimitKey[];

export function isLimitKey(key: string): key is LimitKey {
  return key in LIMITS;
}

/** Otto's owner, from OTTO_OWNER_DISCORD_ID. Skips every limit. */
export function isOwner(discordId: string | null | undefined): boolean {
  const owner = optionalEnv("OTTO_OWNER_DISCORD_ID");
  return !!owner && !!discordId && discordId === owner;
}

/**
 * The limit in force: the server's override, else the staff-set default,
 * else the built-in default.
 */
export async function limit(ctx: { db: QueryCtx["db"] }, key: LimitKey, guildId?: string): Promise<number> {
  if (guildId && LIMITS[key].perServer) {
    const server = await ctx.db
      .query("limitOverrides")
      .withIndex("by_key_guild", (q) => q.eq("key", key).eq("guildId", guildId))
      .unique();
    if (server) return server.value;
  }
  const all = await ctx.db
    .query("limitOverrides")
    .withIndex("by_key_guild", (q) => q.eq("key", key).eq("guildId", undefined))
    .unique();
  return all?.value ?? LIMITS[key].default;
}
