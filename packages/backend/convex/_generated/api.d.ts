/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as access from "../access.js";
import type * as agent from "../agent.js";
import type * as aiHelpers from "../aiHelpers.js";
import type * as aiUsage from "../aiUsage.js";
import type * as announcements from "../announcements.js";
import type * as auth from "../auth.js";
import type * as autoSummaries from "../autoSummaries.js";
import type * as backfill from "../backfill.js";
import type * as crons from "../crons.js";
import type * as emojiStats from "../emojiStats.js";
import type * as errorReports from "../errorReports.js";
import type * as feedback from "../feedback.js";
import type * as gifs from "../gifs.js";
import type * as guildData from "../guildData.js";
import type * as guilds from "../guilds.js";
import type * as help from "../help.js";
import type * as http from "../http.js";
import type * as issues from "../issues.js";
import type * as keptAnswers from "../keptAnswers.js";
import type * as leaderboards from "../leaderboards.js";
import type * as lib_agent from "../lib/agent.js";
import type * as lib_aiCost from "../lib/aiCost.js";
import type * as lib_aiFeatures from "../lib/aiFeatures.js";
import type * as lib_aiLabel from "../lib/aiLabel.js";
import type * as lib_announce from "../lib/announce.js";
import type * as lib_audit from "../lib/audit.js";
import type * as lib_boards from "../lib/boards.js";
import type * as lib_channels from "../lib/channels.js";
import type * as lib_claude from "../lib/claude.js";
import type * as lib_discord from "../lib/discord.js";
import type * as lib_emoji from "../lib/emoji.js";
import type * as lib_emojiStats from "../lib/emojiStats.js";
import type * as lib_emojiText from "../lib/emojiText.js";
import type * as lib_env from "../lib/env.js";
import type * as lib_errorReport from "../lib/errorReport.js";
import type * as lib_favorites from "../lib/favorites.js";
import type * as lib_feedbackIssue from "../lib/feedbackIssue.js";
import type * as lib_freshLine from "../lib/freshLine.js";
import type * as lib_functions from "../lib/functions.js";
import type * as lib_keptAnswers from "../lib/keptAnswers.js";
import type * as lib_keptStore from "../lib/keptStore.js";
import type * as lib_limits from "../lib/limits.js";
import type * as lib_linear from "../lib/linear.js";
import type * as lib_links from "../lib/links.js";
import type * as lib_matchups from "../lib/matchups.js";
import type * as lib_media from "../lib/media.js";
import type * as lib_noneIfBroken from "../lib/noneIfBroken.js";
import type * as lib_noticeCenter from "../lib/noticeCenter.js";
import type * as lib_notifications from "../lib/notifications.js";
import type * as lib_pattern from "../lib/pattern.js";
import type * as lib_periods from "../lib/periods.js";
import type * as lib_permissions from "../lib/permissions.js";
import type * as lib_personality from "../lib/personality.js";
import type * as lib_personalityDraft from "../lib/personalityDraft.js";
import type * as lib_phrase from "../lib/phrase.js";
import type * as lib_postFailures from "../lib/postFailures.js";
import type * as lib_postProblems from "../lib/postProblems.js";
import type * as lib_ratings from "../lib/ratings.js";
import type * as lib_reminderTime from "../lib/reminderTime.js";
import type * as lib_replies from "../lib/replies.js";
import type * as lib_reportError from "../lib/reportError.js";
import type * as lib_schedule from "../lib/schedule.js";
import type * as lib_soundBoards from "../lib/soundBoards.js";
import type * as lib_streamTemplates from "../lib/streamTemplates.js";
import type * as lib_streams from "../lib/streams.js";
import type * as lib_summaryEmbed from "../lib/summaryEmbed.js";
import type * as lib_topReactors from "../lib/topReactors.js";
import type * as lib_trackerLists from "../lib/trackerLists.js";
import type * as lib_twitch from "../lib/twitch.js";
import type * as lib_usage from "../lib/usage.js";
import type * as lib_visibility from "../lib/visibility.js";
import type * as lib_youtube from "../lib/youtube.js";
import type * as matchups from "../matchups.js";
import type * as member from "../member.js";
import type * as notices from "../notices.js";
import type * as notifications from "../notifications.js";
import type * as notify from "../notify.js";
import type * as personalityDraft from "../personalityDraft.js";
import type * as postFailures from "../postFailures.js";
import type * as ratings from "../ratings.js";
import type * as reminders from "../reminders.js";
import type * as replies from "../replies.js";
import type * as saved from "../saved.js";
import type * as serverList from "../serverList.js";
import type * as soundboard from "../soundboard.js";
import type * as staff from "../staff.js";
import type * as streams from "../streams.js";
import type * as summaries from "../summaries.js";
import type * as topReactors from "../topReactors.js";
import type * as trackers from "../trackers.js";
import type * as users from "../users.js";
import type * as youtube from "../youtube.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  access: typeof access;
  agent: typeof agent;
  aiHelpers: typeof aiHelpers;
  aiUsage: typeof aiUsage;
  announcements: typeof announcements;
  auth: typeof auth;
  autoSummaries: typeof autoSummaries;
  backfill: typeof backfill;
  crons: typeof crons;
  emojiStats: typeof emojiStats;
  errorReports: typeof errorReports;
  feedback: typeof feedback;
  gifs: typeof gifs;
  guildData: typeof guildData;
  guilds: typeof guilds;
  help: typeof help;
  http: typeof http;
  issues: typeof issues;
  keptAnswers: typeof keptAnswers;
  leaderboards: typeof leaderboards;
  "lib/agent": typeof lib_agent;
  "lib/aiCost": typeof lib_aiCost;
  "lib/aiFeatures": typeof lib_aiFeatures;
  "lib/aiLabel": typeof lib_aiLabel;
  "lib/announce": typeof lib_announce;
  "lib/audit": typeof lib_audit;
  "lib/boards": typeof lib_boards;
  "lib/channels": typeof lib_channels;
  "lib/claude": typeof lib_claude;
  "lib/discord": typeof lib_discord;
  "lib/emoji": typeof lib_emoji;
  "lib/emojiStats": typeof lib_emojiStats;
  "lib/emojiText": typeof lib_emojiText;
  "lib/env": typeof lib_env;
  "lib/errorReport": typeof lib_errorReport;
  "lib/favorites": typeof lib_favorites;
  "lib/feedbackIssue": typeof lib_feedbackIssue;
  "lib/freshLine": typeof lib_freshLine;
  "lib/functions": typeof lib_functions;
  "lib/keptAnswers": typeof lib_keptAnswers;
  "lib/keptStore": typeof lib_keptStore;
  "lib/limits": typeof lib_limits;
  "lib/linear": typeof lib_linear;
  "lib/links": typeof lib_links;
  "lib/matchups": typeof lib_matchups;
  "lib/media": typeof lib_media;
  "lib/noneIfBroken": typeof lib_noneIfBroken;
  "lib/noticeCenter": typeof lib_noticeCenter;
  "lib/notifications": typeof lib_notifications;
  "lib/pattern": typeof lib_pattern;
  "lib/periods": typeof lib_periods;
  "lib/permissions": typeof lib_permissions;
  "lib/personality": typeof lib_personality;
  "lib/personalityDraft": typeof lib_personalityDraft;
  "lib/phrase": typeof lib_phrase;
  "lib/postFailures": typeof lib_postFailures;
  "lib/postProblems": typeof lib_postProblems;
  "lib/ratings": typeof lib_ratings;
  "lib/reminderTime": typeof lib_reminderTime;
  "lib/replies": typeof lib_replies;
  "lib/reportError": typeof lib_reportError;
  "lib/schedule": typeof lib_schedule;
  "lib/soundBoards": typeof lib_soundBoards;
  "lib/streamTemplates": typeof lib_streamTemplates;
  "lib/streams": typeof lib_streams;
  "lib/summaryEmbed": typeof lib_summaryEmbed;
  "lib/topReactors": typeof lib_topReactors;
  "lib/trackerLists": typeof lib_trackerLists;
  "lib/twitch": typeof lib_twitch;
  "lib/usage": typeof lib_usage;
  "lib/visibility": typeof lib_visibility;
  "lib/youtube": typeof lib_youtube;
  matchups: typeof matchups;
  member: typeof member;
  notices: typeof notices;
  notifications: typeof notifications;
  notify: typeof notify;
  personalityDraft: typeof personalityDraft;
  postFailures: typeof postFailures;
  ratings: typeof ratings;
  reminders: typeof reminders;
  replies: typeof replies;
  saved: typeof saved;
  serverList: typeof serverList;
  soundboard: typeof soundboard;
  staff: typeof staff;
  streams: typeof streams;
  summaries: typeof summaries;
  topReactors: typeof topReactors;
  trackers: typeof trackers;
  users: typeof users;
  youtube: typeof youtube;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authDiscord: import("@convex-dev/auth/components/discord/_generated/component.js").ComponentApi<"authDiscord">;
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
};
