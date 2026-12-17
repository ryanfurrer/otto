/**
 * Ratings on Otto's AI replies (see lib/ratings.ts). An AI reply is
 * registered when it's posted; after that, each 👍 or 👎 someone adds to it
 * is one vote, which they can change or take back. Counts are kept on the
 * reply and per day, so the staff Ratings page reads a handful of rows.
 *
 * Only who voted is kept, so a vote can change or come off; the staff page
 * shows counts, never voters.
 */
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { SUMMARY_MODEL } from "./lib/claude";
import { botMutation } from "./lib/functions";
import { PROMPT_VERSIONS, type RatedFeature, type Vote, vRatedFeature, vVote } from "./lib/ratings";
import { usageDay } from "./lib/usage";

/** The model behind each rated feature. */
const MODELS: Record<RatedFeature, string> = {
  summary: SUMMARY_MODEL,
  "scheduled summary": SUMMARY_MODEL,
};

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

async function registerReply(
  ctx: MutationCtx,
  args: { messageId: string; guildId: string; channelId: string; feature: RatedFeature },
) {
  const existing = await ctx.db
    .query("ratedReplies")
    .withIndex("by_message", (q) => q.eq("messageId", args.messageId))
    .unique();
  if (existing) return;
  const reply = {
    ...args,
    prompt: PROMPT_VERSIONS[args.feature],
    model: MODELS[args.feature],
    postedAt: Date.now(),
    up: 0,
    down: 0,
  };
  await ctx.db.insert("ratedReplies", reply);
  await addToDay(ctx, reply, { replies: 1 });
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
 * count, and a person has one vote per reply: their latest.
 */
export const vote = botMutation({
  args: { messageId: v.string(), userId: v.string(), vote: vVote },
  handler: async (ctx, args): Promise<{ counted: boolean }> => {
    const reply = await ctx.db
      .query("ratedReplies")
      .withIndex("by_message", (q) => q.eq("messageId", args.messageId))
      .unique();
    if (!reply) return { counted: false };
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
    return { counted: true };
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
    await ctx.db.delete(existing._id);
    const reply = await ctx.db
      .query("ratedReplies")
      .withIndex("by_message", (q) => q.eq("messageId", args.messageId))
      .unique();
    if (!reply) return;
    const change = delta(args.vote, -1);
    await ctx.db.patch(reply._id, {
      up: Math.max(0, reply.up + (change.up ?? 0)),
      down: Math.max(0, reply.down + (change.down ?? 0)),
    });
    await addToDay(ctx, reply, change);
  },
});
