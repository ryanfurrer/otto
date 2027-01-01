/**
 * Ratings on Otto's AI replies (see lib/ratings.ts). An AI reply is
 * registered when it's posted with its 👍 Useful and 👎 Not useful buttons;
 * after that, each press is one vote, which people can switch or take back.
 * Replies from before the buttons were rated with 👍 and 👎 reactions, which
 * still count on them (vote, unvote). Counts are kept on the reply and per
 * day, so the staff Ratings page reads a handful of rows.
 *
 * Who voted is kept only so a vote can change or come off, and only for
 * VOTER_DAYS after the reply was posted (clearOldVoters, daily). After that
 * the reply keeps its counts and new votes don't count. The staff page shows
 * counts, never voters.
 *
 * An AI answer someone marks Not useful is also kept, question and answer
 * with names and mentions removed, for KEPT_DAYS or until staff review it
 * (keptAnswers.ts). The first Not-useful press tells the bot to send the text
 * (`keep` on the press result), since only the bot can read the messages.
 *
 * Servers can turn rating off in their settings (on by default; the stored
 * field is still `ratingReactions`). Every eligible reply gets buttons while
 * it's on: there's no sampling. Turning it off takes the buttons, and Otto's
 * own 👍 and 👎 on older replies, off replies that are still open for voting
 * (removeOwnReactions). While it's off, votes on older replies don't count,
 * and taking one back changes nothing. Turning it back on only rates new
 * replies.
 */
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { aiSettings, type StoredAi } from "./lib/aiFeatures";
import { internalAction } from "./lib/reportError";
import { aiChoice } from "./aiUsage";
import { vAiEffort, type AiEffort } from "./lib/aiCost";
import { ANSWER_PROMPT, SUMMARY_PROMPT } from "./lib/claude";
import { DiscordApiError, discordRequest } from "./lib/discord";
import { botMutation, botQuery, getGuild } from "./lib/functions";
import {
  type PressResult,
  promptVersion,
  RATING_EMOJI,
  reactionPath,
  type RatedFeature,
  type Vote,
  VOTER_DAYS,
  vRatedFeature,
  vVote,
  withoutRatingRow,
} from "./lib/ratings";
import { dropKept, hasKept } from "./lib/keptStore";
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

/** Whether Otto lets people rate its AI replies in a server. */
export function ratingReactionsOn(guild: StoredAi | null) {
  return aiSettings(guild).ratingReactions;
}

/** Replies of a deleted server sit under an archive key until they're erased; they take no votes. */
const archived = (reply: Doc<"ratedReplies">) => reply.guildId.startsWith("archived:");

type Change = { replies?: number; up?: number; down?: number };

/** Add to the day's counts for a reply's feature, prompt and model. */
async function addToDay(
  ctx: MutationCtx,
  reply: Pick<Doc<"ratedReplies">, "postedAt" | "feature" | "prompt" | "model" | "effort">,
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
  if (row) await ctx.db.patch(row._id, { ...next, ...(row.effort === undefined && reply.effort ? { effort: reply.effort } : {}) });
  else {
    await ctx.db.insert("ratingDaily", {
      day,
      feature: reply.feature,
      prompt: reply.prompt,
      model: reply.model,
      ...(reply.effort ? { effort: reply.effort } : {}),
      ...next,
    });
  }
}

/** Whether to put rating buttons on a reply about to be posted in a server. */
export const buttonsOn = botQuery({
  args: { guildId: v.string() },
  handler: async (ctx, { guildId }) => ratingReactionsOn(await getGuild(ctx, guildId)),
});

/** The same, for replies Convex posts itself (scheduled summaries). */
export const buttonsOnFor = internalQuery({
  args: { guildId: v.string() },
  handler: async (ctx, { guildId }) => ratingReactionsOn(await getGuild(ctx, guildId)),
});

const registerArgs = {
  messageId: v.string(),
  guildId: v.string(),
  channelId: v.string(),
  feature: vRatedFeature,
  /** Posted with rating buttons. Without it, Otto rates the reply with reactions, as it used to. */
  buttons: v.optional(v.boolean()),
  /** What an AI answer was written with, when that can differ from staff's pick: a GIF needs more effort. */
  effort: v.optional(vAiEffort),
};

/**
 * Register a reply people can rate. `rate` is false when the server turned
 * rating off, and nothing's recorded.
 */
async function registerReply(
  ctx: MutationCtx,
  { buttons, effort, ...args }: { messageId: string; guildId: string; channelId: string; feature: RatedFeature; buttons?: boolean; effort?: AiEffort },
): Promise<{ rate: boolean }> {
  if (!ratingReactionsOn(await getGuild(ctx, args.guildId))) return { rate: false };
  const existing = await ctx.db
    .query("ratedReplies")
    .withIndex("by_message", (q) => q.eq("messageId", args.messageId))
    .unique();
  if (existing) return { rate: true };
  const reply = {
    ...args,
    ...(await promptFor(ctx, args.feature, effort)),
    postedAt: Date.now(),
    up: 0,
    down: 0,
    ...(buttons ? { buttons: true } : {}),
  };
  await ctx.db.insert("ratedReplies", reply);
  await addToDay(ctx, reply, { replies: 1 });
  return { rate: true };
}

/**
 * The prompt version and model for a new reply. AI answers use the model and
 * effort staff picked, so changing those starts a new version too.
 */
async function promptFor(ctx: MutationCtx, feature: RatedFeature, used?: AiEffort) {
  if (feature !== "ai answer") {
    return { prompt: PROMPT_VERSIONS[feature], model: MODELS[feature], effort: SUMMARY_PROMPT.effort };
  }
  const picked = await aiChoice(ctx, "aiAnswer");
  const choice = { ...picked, effort: used ?? picked.effort };
  return { prompt: promptVersion({ ...ANSWER_PROMPT, ...choice }), model: choice.model, effort: choice.effort };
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

const replyFor = (ctx: MutationCtx, messageId: string) =>
  ctx.db
    .query("ratedReplies")
    .withIndex("by_message", (q) => q.eq("messageId", messageId))
    .unique();

const voteOf = (ctx: MutationCtx, messageId: string, userId: string) =>
  ctx.db
    .query("replyVotes")
    .withIndex("by_message_user", (q) => q.eq("messageId", messageId).eq("userId", userId))
    .unique();

/**
 * Change someone's vote on a reply from `existing` to `next` (null: no vote),
 * and the counts with it. Returns the reply's new counts.
 */
async function changeVote(
  ctx: MutationCtx,
  reply: Doc<"ratedReplies">,
  userId: string,
  existing: Doc<"replyVotes"> | null,
  next: Vote | null,
) {
  const now = Date.now();
  if (!next) {
    if (existing) await ctx.db.delete(existing._id);
  } else if (existing) {
    await ctx.db.patch(existing._id, { vote: next, at: now });
  } else {
    await ctx.db.insert("replyVotes", { messageId: reply.messageId, userId, vote: next, at: now });
  }
  const change = { ...delta(existing?.vote ?? null, -1), ...delta(next, 1) };
  const counts = {
    up: Math.max(0, reply.up + (change.up ?? 0)),
    down: Math.max(0, reply.down + (change.down ?? 0)),
  };
  await ctx.db.patch(reply._id, { ...counts, ...(next === "down" ? { lastDownAt: now } : {}) });
  await addToDay(ctx, reply, change);
  // The last Not-useful vote came off: nobody is saying this answer missed, so what was kept goes.
  if (existing?.vote === "down" && counts.down === 0) await dropKept(ctx, reply.messageId);
  return counts;
}

/**
 * Someone reacted 👍 or 👎 to one of Otto's messages. Only rated replies
 * count, and a person has one vote per reply: their latest. `replaced` is the
 * vote it replaced, so the bot can take that reaction off if it's allowed to.
 * Replies with rating buttons take votes only from the buttons, so reactions
 * on them are just reactions.
 */
export const vote = botMutation({
  args: { messageId: v.string(), userId: v.string(), vote: vVote },
  handler: async (ctx, args): Promise<{ counted: boolean; replaced?: Vote }> => {
    const reply = await replyFor(ctx, args.messageId);
    if (!reply || reply.buttons || reply.votersClearedAt !== undefined || archived(reply)) return { counted: false };
    if (!ratingReactionsOn(await getGuild(ctx, reply.guildId))) return { counted: false };
    const existing = await voteOf(ctx, args.messageId, args.userId);
    if (existing?.vote === args.vote) return { counted: true };
    await changeVote(ctx, reply, args.userId, existing, args.vote);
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
    const existing = await voteOf(ctx, args.messageId, args.userId);
    if (!existing || existing.vote !== args.vote) return;
    const reply = await replyFor(ctx, args.messageId);
    if (!reply) {
      await ctx.db.delete(existing._id);
      return;
    }
    // A button vote never comes off with a reaction.
    if (reply.buttons) return;
    // A deleted server's replies keep their votes until they're erased with them.
    if (archived(reply)) return;
    // With rating off, the counts stay as they were.
    if (!ratingReactionsOn(await getGuild(ctx, reply.guildId))) return;
    await changeVote(ctx, reply, args.userId, existing, null);
  },
});

/**
 * A rating button press, or its Undo. `decide` picks the person's vote from
 * the one they have now. Presses count on the same replies reactions did:
 * rated, still open for voting, in a server with rating on.
 */
async function pressOn(
  ctx: MutationCtx,
  args: { messageId: string; userId: string },
  decide: (current: Vote | null) => Vote | null,
): Promise<PressResult> {
  const reply = await replyFor(ctx, args.messageId);
  if (!reply || archived(reply)) return { status: "unknown" };
  if (reply.votersClearedAt !== undefined) return { status: "closed" };
  if (!ratingReactionsOn(await getGuild(ctx, reply.guildId))) return { status: "off" };
  const existing = await voteOf(ctx, args.messageId, args.userId);
  const previous = existing?.vote ?? null;
  const next = decide(previous);
  const counts =
    next === previous ? { up: reply.up, down: reply.down } : await changeVote(ctx, reply, args.userId, existing, next);
  // A Not-useful vote on an AI answer nothing was kept for yet: the bot sends the text (keptAnswers.keep).
  const keep = next === "down" && reply.feature === "ai answer" && !(await hasKept(ctx, args.messageId));
  return { status: "counted", vote: next, previous, ...counts, ...(keep ? { keep: true as const } : {}) };
}

/**
 * Someone pressed 👍 Useful or 👎 Not useful under a reply. One vote per
 * person: pressing the other button switches it, and pressing the same one
 * again takes it back. Returns the new counts for the buttons' labels.
 */
export const press = botMutation({
  args: { messageId: v.string(), userId: v.string(), vote: vVote },
  handler: (ctx, args) => pressOn(ctx, args, (current) => (current === args.vote ? null : args.vote)),
});

/** Undo after a press: put someone's vote back to what it was (null: no vote). */
export const setVote = botMutation({
  args: { messageId: v.string(), userId: v.string(), vote: v.union(vVote, v.null()) },
  handler: (ctx, args) => pressOn(ctx, args, () => args.vote),
});

const UNREACT_BATCH = 25;

/**
 * A server turned rating off: start taking the rating buttons (or, on older
 * replies, Otto's 👍 and 👎) off its replies there that are still open for
 * voting (posted within VOTER_DAYS).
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
 * Null once rating is back on, which stops the removal.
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
        .map((reply) => ({ channelId: reply.channelId, messageId: reply.messageId, buttons: reply.buttons ?? false })),
      cursor: page.continueCursor,
      done: page.isDone,
    };
  },
});

/**
 * Take the rating buttons off one batch of replies, then schedule the next.
 * Older replies rated with reactions lose Otto's own 👍 and 👎 instead:
 * removing its own reaction needs no Manage Messages, and other people's
 * reactions stay. One request at a time, and discordRequest waits out rate
 * limits. Deleted messages and channels Otto can't reach anymore are skipped.
 */
export const removeOwnReactions = internalAction({
  args: { guildId: v.string(), after: v.number(), cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, args): Promise<void> => {
    const batch = await ctx.runQuery(internal.ratings.openReplies, args);
    if (!batch) return;
    for (const { channelId, messageId, buttons } of batch.replies) {
      if (buttons) {
        await removeButtons(channelId, messageId);
        continue;
      }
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

/** Take the rating row off one of Otto's messages, keeping its other rows (like a summary's link). */
async function removeButtons(channelId: string, messageId: string) {
  const path = `/channels/${channelId}/messages/${messageId}`;
  try {
    const message = await discordRequest<{ components?: { type: number }[] }>(path);
    const components = withoutRatingRow(message.components ?? []);
    if (components) await discordRequest(path, { method: "PATCH", body: { components } });
  } catch (error) {
    if (error instanceof DiscordApiError && (error.status === 403 || error.status === 404)) return;
    console.warn(`Couldn't take the rating buttons off ${messageId}`, error);
  }
}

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
