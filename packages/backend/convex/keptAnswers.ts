/**
 * Not-useful AI answers, kept for review (see lib/keptAnswers.ts).
 *
 * When someone presses 👎 Not useful on an AI answer and nothing is kept for
 * it yet, `ratings.press` says `keep`, and the bot reads the answer and the
 * question that was asked (they're the messages it posted and replied to, so
 * nothing is stored while the answer is open for voting) and sends them to
 * `keep`. That checks everything again: an AI answer, someone's Not-useful
 * vote still stands, and the server's rating switch is on. The text goes in
 * with names and mentions removed, and is cut short.
 *
 * It's deleted when staff review it (`staff.reviewKept`), when its last
 * Not-useful vote comes off (ratings.ts), KEPT_DAYS after it was kept
 * (`prune`, daily), and with the server's data (guildData.ts). Only a count of
 * how each one ended is kept, with no server or text on it.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { botMutation, getGuild } from "./lib/functions";
import { ANSWER_MAX, KEPT_DAYS, QUESTION_MAX, scrubText } from "./lib/keptAnswers";
import { countOutcome } from "./lib/keptStore";
import { raiseNotice } from "./lib/noticeCenter";
import { ratingReactionsOn } from "./ratings";

const DAY_MS = 24 * 60 * 60 * 1000;
const PRUNE_BATCH = 200;
const ANNOUNCE_BATCH = 20;

/** The key of the one-time heads-up to managers (a notification per server). */
export const ANNOUNCE_KEY = "notUsefulKept";

/**
 * The bot sends what it read from a Not-useful AI answer and the question it
 * answers. `names` are the asker's names (username, display name, nickname) to
 * take out of the text; they're never stored. Returns whether it was kept.
 */
export const keep = botMutation({
  args: {
    messageId: v.string(),
    /** What the person asked, as written (the message Otto replied to). Empty if Otto can't read it any more. */
    question: v.string(),
    answer: v.string(),
    names: v.array(v.string()),
  },
  handler: async (ctx, args): Promise<{ kept: boolean }> => {
    const reply = await ctx.db
      .query("ratedReplies")
      .withIndex("by_message", (q) => q.eq("messageId", args.messageId))
      .unique();
    // Only an AI answer, still open for voting, that someone currently finds not useful.
    if (!reply || reply.feature !== "ai answer" || reply.down < 1) return { kept: false };
    if (reply.guildId.startsWith("archived:") || reply.votersClearedAt !== undefined) return { kept: false };
    // The switch decides, at the moment of the vote.
    if (!ratingReactionsOn(await getGuild(ctx, reply.guildId))) return { kept: false };
    const existing = await ctx.db
      .query("keptAnswers")
      .withIndex("by_message", (q) => q.eq("messageId", args.messageId))
      .first();
    if (existing) return { kept: false };

    const answer = scrubText(args.answer, args.names, ANSWER_MAX);
    if (!answer) return { kept: false };
    await ctx.db.insert("keptAnswers", {
      guildId: reply.guildId,
      messageId: reply.messageId,
      prompt: reply.prompt,
      model: reply.model,
      ...(reply.effort ? { effort: reply.effort } : {}),
      question: scrubText(args.question, args.names, QUESTION_MAX),
      answer,
      keptAt: Date.now(),
    });
    return { kept: true };
  },
});

/**
 * Daily: delete what's been kept for KEPT_DAYS without being reviewed, and
 * count each as expired. Carries on in another run if a batch filled.
 */
export const prune = internalMutation({
  args: {},
  handler: async (ctx): Promise<void> => {
    const old = await ctx.db
      .query("keptAnswers")
      .withIndex("by_kept", (q) => q.lt("keptAt", Date.now() - KEPT_DAYS * DAY_MS))
      .take(PRUNE_BATCH);
    for (const row of old) await ctx.db.delete(row._id);
    if (old.length > 0) await countOutcome(ctx, "expired", old.length);
    if (old.length === PRUNE_BATCH) await ctx.scheduler.runAfter(0, internal.keptAnswers.prune, {});
  },
});

/**
 * One-off, after the deploy that started keeping Not-useful answers: tell the
 * managers of every server that uses AI answers with rating on, in their bell
 * (no DMs, no post in the notices channel), what changed and where the switch
 * is. A server that was told is skipped, so running it again changes nothing.
 * Servers added after this are told by the switch's own words.
 *
 * Run once after the prod deploy: `npx convex run --prod keptAnswers:announce`
 */
export const announce = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { cursor }): Promise<{ told: number; done: boolean }> => {
    const page = await ctx.db.query("guilds").paginate({ cursor: cursor ?? null, numItems: ANNOUNCE_BATCH });
    let told = 0;
    for (const guild of page.page) {
      if (!guild.active || !guild.aiAnswers || !ratingReactionsOn(guild)) continue;
      const already = await ctx.db
        .query("noticeState")
        .withIndex("by_guild_key", (q) => q.eq("guildId", guild.guildId).eq("key", ANNOUNCE_KEY))
        .unique();
      if (already) continue;
      if (await raiseNotice(ctx, { guildId: guild.guildId, kind: "notUsefulKept", key: ANNOUNCE_KEY, data: { days: KEPT_DAYS } })) {
        told++;
      }
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.keptAnswers.announce, { cursor: page.continueCursor });
      return { told, done: false };
    }
    return { told, done: true };
  },
});
