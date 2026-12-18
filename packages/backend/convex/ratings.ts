/**
 * Ratings on Otto's AI replies (see lib/ratings.ts). An AI reply is
 * registered when it's posted; after that, each 👍 or 👎 someone adds to it
 * is one vote, which they can change or take back. Counts are kept on the
 * reply and per day, so the staff Ratings page reads a handful of rows.
 *
 * Who voted is kept only so a vote can change or come off, and only for
 * VOTER_DAYS after the reply was posted (clearOldVoters, daily). After that
 * the reply keeps its counts and new votes don't count. The staff page shows
 * counts, never voters.
 *
 * Servers can turn rating reactions off in their settings (on by default).
 * Every eligible reply gets them while it's on: there's no sampling. Turning
 * it off takes Otto's own 👍 and 👎 off its replies that are still open for
 * voting (removeOwnReactions). While it's off, votes people leave on older
 * replies don't count, and taking a reaction off changes nothing. Turning it
 * back on only rates new replies.
 */
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { aiChoice } from "./aiUsage";
import { ANSWER_PROMPT, SUMMARY_PROMPT } from "./lib/claude";
import { DiscordApiError, discordRequest } from "./lib/discord";
import { botMutation, getGuild } from "./lib/functions";
import {
  promptVersion,
  RATING_EMOJI,
  reactionPath,
  type RatedFeature,
  type Vote,
  VOTER_DAYS,
  vRatedFeature,
  vVote,
} from "./lib/ratings";
import { usageDay } from "./lib/usage";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The model behind each rated feature. */
const MODELS: Record<RatedFeature, string> = {
  summary: SUMMARY_PROMPT.model,
  "scheduled summary": SUMMARY_PROMPT.model,
  "ai answer": ANSWER_PROMPT.model,
};

/**
 * The version of each feature's prompt: a hash of everything that shapes the
 * reply (model, limits, effort, system prompt, the user message's template),
 * so any change gets its own row on the Ratings page by itself.
 */
export const PROMPT_VERSIONS: Record<RatedFeature, string> = {
  summary: promptVersion(SUMMARY_PROMPT),
  "scheduled summary": promptVersion(SUMMARY_PROMPT),
  "ai answer": promptVersion(ANSWER_PROMPT),
};

/** Whether Otto adds rating reactions in a server. On unless a manager turned it off. */
export function ratingReactionsOn(guild: { ratingReactions?: boolean } | null) {
  return guild?.ratingReactions ?? true;
}

/** Replies of a deleted server sit under an archive key until they're erased; they take no votes. */
const archived = (reply: Doc<"ratedReplies">) => reply.guildId.startsWith("archived:");

type Change = { replies?: number; up?: number; down?: number };

/** Add to the day's counts for a reply's feature, prompt and model. */
async function addToDay(
  ctx: MutationCtx,
  reply: Pick<Doc<"ratedReplies">, "postedAt" | "feature" | "prompt" | "model">,
  change: Change,
) {
  const day = usageDay(reply.postedAt);
  const row = await ctx.db
    .query("ratingDaily")
    .withIndex("by_day_feature_prompt", (q) =>
      q.eq("day", day).eq("feature", reply.feature).eq("prompt", reply.prompt).eq("model", reply.model),
    )
    .unique();
  const next = {
    replies: (row?.replies ?? 0) + (change.replies ?? 0),
    up: Math.max(0, (row?.up ?? 0) + (change.up ?? 0)),
    down: Math.max(0, (row?.down ?? 0) + (change.down ?? 0)),
  };
  if (row) await ctx.db.patch(row._id, next);
  else await ctx.db.insert("ratingDaily", { day, feature: reply.feature, prompt: reply.prompt, model: reply.model, ...next });
}

const registerArgs = {
  messageId: v.string(),
  guildId: v.string(),
  channelId: v.string(),
  feature: vRatedFeature,
};

/**
 * Register a reply people can rate. `rate` says whether to add the 👍 and 👎:
 * false when the server turned rating reactions off, and nothing's recorded.
 */
async function registerReply(
  ctx: MutationCtx,
  args: { messageId: string; guildId: string; channelId: string; feature: RatedFeature },
): Promise<{ rate: boolean }> {
  if (!ratingReactionsOn(await getGuild(ctx, args.guildId))) return { rate: false };
  const existing = await ctx.db
    .query("ratedReplies")
    .withIndex("by_message", (q) => q.eq("messageId", args.messageId))
    .unique();
  if (existing) return { rate: true };
  const reply = {
    ...args,
    ...(await promptFor(ctx, args.feature)),
    postedAt: Date.now(),
    up: 0,
    down: 0,
  };
  await ctx.db.insert("ratedReplies", reply);
  await addToDay(ctx, reply, { replies: 1 });
  return { rate: true };
}

/**
 * The prompt version and model for a new reply. AI answers use the model and
 * effort staff picked, so changing those starts a new version too.
 */
async function promptFor(ctx: MutationCtx, feature: RatedFeature) {
  if (feature !== "ai answer") return { prompt: PROMPT_VERSIONS[feature], model: MODELS[feature] };
  const choice = await aiChoice(ctx, "aiAnswer");
  return { prompt: promptVersion({ ...ANSWER_PROMPT, ...choice }), model: choice.model };
}

/** The bot posted an AI reply people can rate. */
export const register = botMutation({ args: registerArgs, handler: registerReply });

/** The same, for replies Convex posts itself (scheduled summaries). */
export const registerPosted = internalMutation({ args: registerArgs, handler: registerReply });

/** How a vote changes the counts. */
function delta(vote: Vote | null, sign: 1 | -1): Change {
  if (!vote) return {};
  return vote === "up" ? { up: sign } : { down: sign };
}

/**
 * Someone reacted 👍 or 👎 to one of Otto's messages. Only rated replies
 * count, and a person has one vote per reply: their latest. `replaced` is the
 * vote it replaced, so the bot can take that reaction off if it's allowed to.
 */
export const vote = botMutation({
  args: { messageId: v.string(), userId: v.string(), vote: vVote },
  handler: async (ctx, args): Promise<{ counted: boolean; replaced?: Vote }> => {
    const reply = await ctx.db
      .query("ratedReplies")
      .withIndex("by_message", (q) => q.eq("messageId", args.messageId))
      .unique();
    if (!reply || reply.votersClearedAt !== undefined || archived(reply)) return { counted: false };
    if (!ratingReactionsOn(await getGuild(ctx, reply.guildId))) return { counted: false };
    const existing = await ctx.db
      .query("replyVotes")
      .withIndex("by_message_user", (q) => q.eq("messageId", args.messageId).eq("userId", args.userId))
      .unique();
    if (existing?.vote === args.vote) return { counted: true };

    const now = Date.now();
    if (existing) await ctx.db.patch(existing._id, { vote: args.vote, at: now });
    else await ctx.db.insert("replyVotes", { messageId: args.messageId, userId: args.userId, vote: args.vote, at: now });

    const change = { ...delta(existing?.vote ?? null, -1), ...delta(args.vote, 1) };
    await ctx.db.patch(reply._id, {
      up: Math.max(0, reply.up + (change.up ?? 0)),
      down: Math.max(0, reply.down + (change.down ?? 0)),
      ...(args.vote === "down" ? { lastDownAt: now } : {}),
    });
    await addToDay(ctx, reply, change);
    return existing ? { counted: true, replaced: existing.vote } : { counted: true };
  },
});

/**
 * Someone took their 👍 or 👎 off. Their vote only comes off if it was that
 * one: someone who reacted both ways and takes the older one off keeps their
 * latest vote.
 */
export const unvote = botMutation({
  args: { messageId: v.string(), userId: v.string(), vote: vVote },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("replyVotes")
      .withIndex("by_message_user", (q) => q.eq("messageId", args.messageId).eq("userId", args.userId))
      .unique();
    if (!existing || existing.vote !== args.vote) return;
    const reply = await ctx.db
      .query("ratedReplies")
      .withIndex("by_message", (q) => q.eq("messageId", args.messageId))
      .unique();
    // A deleted server's replies keep their votes until they're erased with them.
    if (reply && archived(reply)) return;
    // With rating reactions off, the counts stay as they were.
    if (reply && !ratingReactionsOn(await getGuild(ctx, reply.guildId))) return;
    await ctx.db.delete(existing._id);
    if (!reply) return;
    const change = delta(args.vote, -1);
    await ctx.db.patch(reply._id, {
      up: Math.max(0, reply.up + (change.up ?? 0)),
      down: Math.max(0, reply.down + (change.down ?? 0)),
    });
    await addToDay(ctx, reply, change);
  },
});

const UNREACT_BATCH = 25;

/**
 * A server turned rating reactions off: start taking Otto's 👍 and 👎 off its
 * replies there that are still open for voting (posted within VOTER_DAYS).
 */
export async function startRemovingReactions(ctx: MutationCtx, guildId: string) {
  await ctx.scheduler.runAfter(0, internal.ratings.removeOwnReactions, {
    guildId,
    after: Date.now() - VOTER_DAYS * DAY_MS,
    cursor: null,
  });
}

/**
 * The next batch of a server's replies still open for voting, oldest first.
 * Null once rating reactions are back on, which stops the removal.
 */
export const openReplies = internalQuery({
  args: { guildId: v.string(), after: v.number(), cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { guildId, after, cursor }) => {
    if (ratingReactionsOn(await getGuild(ctx, guildId))) return null;
    const page = await ctx.db
      .query("ratedReplies")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId).gte("postedAt", after))
      .paginate({ cursor, numItems: UNREACT_BATCH });
    return {
      replies: page.page
        .filter((reply) => reply.votersClearedAt === undefined)
        .map((reply) => ({ channelId: reply.channelId, messageId: reply.messageId })),
      cursor: page.continueCursor,
      done: page.isDone,
    };
  },
});

/**
 * Take Otto's own 👍 and 👎 off one batch of replies, then schedule the next.
 * Removing its own reaction needs no Manage Messages, and other people's
 * reactions stay. One request at a time, and discordRequest waits out rate
 * limits. Deleted messages and channels Otto can't reach anymore are skipped.
 */
export const removeOwnReactions = internalAction({
  args: { guildId: v.string(), after: v.number(), cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, args): Promise<void> => {
    const batch = await ctx.runQuery(internal.ratings.openReplies, args);
    if (!batch) return;
    for (const { channelId, messageId } of batch.replies) {
      for (const emoji of [RATING_EMOJI.up, RATING_EMOJI.down]) {
        try {
          await discordRequest(`/channels/${channelId}/messages/${messageId}/reactions/${reactionPath(emoji)}/@me`, {
            method: "DELETE",
          });
        } catch (error) {
          if (error instanceof DiscordApiError && (error.status === 403 || error.status === 404)) break;
          console.warn(`Couldn't take Otto's rating reaction off ${messageId}`, error);
        }
      }
    }
    if (!batch.done) {
      await ctx.scheduler.runAfter(1000, internal.ratings.removeOwnReactions, { ...args, cursor: batch.cursor });
    }
  },
});

const CLEAR_BATCH = 50;
const VOTES_BATCH = 500;

/**
 * Daily: forget who voted on replies posted more than VOTER_DAYS ago. Their
 * counts stay on the reply and the day; new votes on them no longer count.
 */
export const clearOldVoters = internalMutation({
  args: {},
  handler: async (ctx): Promise<void> => {
    const now = Date.now();
    const replies = await ctx.db
      .query("ratedReplies")
      .withIndex("by_voters_cleared", (q) =>
        q.eq("votersClearedAt", undefined).lt("postedAt", now - VOTER_DAYS * DAY_MS),
      )
      .take(CLEAR_BATCH);
    let more = replies.length === CLEAR_BATCH;
    for (const reply of replies) {
      const votes = await ctx.db
        .query("replyVotes")
        .withIndex("by_message_user", (q) => q.eq("messageId", reply.messageId))
        .take(VOTES_BATCH);
      for (const row of votes) await ctx.db.delete(row._id);
      if (votes.length === VOTES_BATCH) more = true;
      else await ctx.db.patch(reply._id, { votersClearedAt: now });
    }
    if (more) await ctx.scheduler.runAfter(0, internal.ratings.clearOldVoters, {});
  },
});

/** The label every rating had before prompt versions were hashes. */
export const OLD_PROMPT = "summary-1";
const RELABEL_BATCH = 200;

/**
 * One-off, after the deploy that made prompt versions hashes: ratings still
 * labeled "summary-1" get their feature's current version, since the setup
 * behind them hasn't changed. Otherwise the Ratings page shows two versions
 * of the same prompt. Day rows that meet one under the new version are added
 * into it. Running it again changes nothing.
 *
 * Run once after the prod deploy: `npx convex run --prod ratings:relabelOldPrompts`
 */
export const relabelOldPrompts = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { cursor }): Promise<{ replies: number; days: number; done: boolean }> => {
    const page = await ctx.db.query("ratedReplies").paginate({ cursor: cursor ?? null, numItems: RELABEL_BATCH });
    let replies = 0;
    for (const reply of page.page) {
      if (reply.prompt !== OLD_PROMPT) continue;
      await ctx.db.patch(reply._id, { prompt: PROMPT_VERSIONS[reply.feature] });
      replies++;
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.ratings.relabelOldPrompts, { cursor: page.continueCursor });
      return { replies, days: 0, done: false };
    }

    // Day rows: one per day, feature, prompt and model, so there are few of them.
    let days = 0;
    for (const row of await ctx.db.query("ratingDaily").collect()) {
      if (row.prompt !== OLD_PROMPT) continue;
      const prompt = PROMPT_VERSIONS[row.feature];
      const current = await ctx.db
        .query("ratingDaily")
        .withIndex("by_day_feature_prompt", (q) =>
          q.eq("day", row.day).eq("feature", row.feature).eq("prompt", prompt).eq("model", row.model),
        )
        .unique();
      if (current) {
        await ctx.db.patch(current._id, {
          replies: current.replies + row.replies,
          up: current.up + row.up,
          down: current.down + row.down,
        });
        await ctx.db.delete(row._id);
      } else {
        await ctx.db.patch(row._id, { prompt });
      }
      days++;
    }
    return { replies, days, done: true };
  },
});
