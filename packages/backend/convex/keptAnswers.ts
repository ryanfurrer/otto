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
 * Every Monday `weeklyReview` has Claude group what's waiting into themes, and
 * reminds Otto's owner to look.
 *
 * It's deleted when staff review it (`staff.reviewKept`), when its last
 * Not-useful vote comes off (ratings.ts), KEPT_DAYS after it was kept
 * (`prune`, daily), and with the server's data (guildData.ts). Only a count of
 * how each one ended is kept, with no server or text on it.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery } from "./_generated/server";
import { aiSettings } from "./lib/aiFeatures";
import { internalAction, reportError } from "./lib/reportError";
import { claudeConfigured, findAnswerThemes } from "./lib/claude";
import { botMutation, getGuild } from "./lib/functions";
import {
  ANSWER_MAX,
  KEPT_DAYS,
  MAX_THEMES,
  MIN_THEME_ANSWERS,
  QUESTION_MAX,
  REVIEW_MAX,
  scrubText,
} from "./lib/keptAnswers";
import { countOutcome, deleteKept } from "./lib/keptStore";
import { raiseNotice } from "./lib/noticeCenter";
import { dmOwner } from "./notify";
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
    for (const row of old) await deleteKept(ctx, row);
    if (old.length > 0) await countOutcome(ctx, "expired", old.length);
    if (old.length === PRUNE_BATCH) await ctx.scheduler.runAfter(0, internal.keptAnswers.prune, {});
  },
});

// ------------------------------------------------------------ the weekly review

/** Whether any of these is still waiting, so an issue isn't filed twice for the same answers. */
export const anyWaiting = internalQuery({
  args: { ids: v.array(v.id("keptAnswers")) },
  returns: v.boolean(),
  handler: async (ctx, { ids }) => {
    for (const id of ids) if (await ctx.db.get(id)) return true;
    return false;
  },
});

/** The answers waiting for review, the ones closest to being deleted first. `more` when there are others. */
export const waiting = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("keptAnswers").withIndex("by_kept").order("asc").take(REVIEW_MAX + 1);
    return {
      answers: rows
        .slice(0, REVIEW_MAX)
        .map(({ _id, question, answer, keptAt }) => ({ id: _id, question, answer, keptAt })),
      more: rows.length > REVIEW_MAX,
    };
  },
});

/** Replace last week's themes. Answers deleted while Claude was reading are left out. Returns how many themes stand. */
export const saveThemes = internalMutation({
  args: {
    themes: v.array(
      v.object({ title: v.string(), problem: v.string(), fix: v.string(), answerIds: v.array(v.id("keptAnswers")) }),
    ),
  },
  returns: v.number(),
  handler: async (ctx, { themes }) => {
    for (const old of await ctx.db.query("answerThemes").take(MAX_THEMES)) {
      const rows = await ctx.db
        .query("keptAnswers")
        .withIndex("by_theme", (q) => q.eq("themeId", old._id))
        .take(REVIEW_MAX);
      for (const row of rows) await ctx.db.patch(row._id, { themeId: undefined });
      await ctx.db.delete(old._id);
    }
    let saved = 0;
    for (const { answerIds, ...theme } of themes) {
      const rows = (await Promise.all(answerIds.map((id) => ctx.db.get(id)))).filter((row) => row !== null);
      if (rows.length < MIN_THEME_ANSWERS) continue;
      const themeId = await ctx.db.insert("answerThemes", theme);
      for (const row of rows) await ctx.db.patch(row._id, { themeId });
      saved++;
    }
    return saved;
  },
});

/**
 * Weekly: Claude groups the waiting answers into themes for the staff Ratings
 * page, and Otto DMs its owner that they're waiting. Nothing waiting, no DM.
 * If Claude can't do it, last week's themes stay and the DM still goes out.
 */
export const weeklyReview = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const { answers, more } = await ctx.runQuery(internal.keptAnswers.waiting, {});
    if (answers.length === 0) return null;

    let themes = 0;
    if (answers.length >= MIN_THEME_ANSWERS && claudeConfigured()) {
      try {
        const found = await findAnswerThemes(answers, { ctx, feature: "answerReview" });
        themes = await ctx.runMutation(internal.keptAnswers.saveThemes, {
          themes: found.map(({ answers: positions, ...theme }) => ({
            ...theme,
            answerIds: positions.map((i) => answers[i].id),
          })),
        });
      } catch (error) {
        await reportError("Grouping the Not-useful answers failed", error);
      }
    }

    const count = more ? `More than ${REVIEW_MAX}` : String(answers.length);
    const deletedAt = Math.floor((answers[0].keptAt + KEPT_DAYS * DAY_MS) / 1000);
    const one = answers.length === 1;
    await dmOwner(ctx, {
      about: "Not-useful answers",
      lines: [
        `${count} AI ${one ? "answer" : "answers"} marked Not useful ${one ? "is" : "are"} waiting for your review.`,
        ...(themes === 1 ? ["Claude found a problem several of them share, and suggested a fix."] : []),
        ...(themes > 1 ? [`Claude found ${themes} problems several of them share, and suggested a fix for each.`] : []),
        `Otto deletes ${one ? "it" : "the oldest one"} <t:${deletedAt}:R> if nobody reviews it.`,
      ],
      link: { label: one ? "Review it" : "Review them", page: "/staff/ratings" },
    });
    return null;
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
      if (!guild.active || !aiSettings(guild).aiAnswers || !ratingReactionsOn(guild)) continue;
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
