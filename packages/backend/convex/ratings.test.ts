/**
 * Ratings on Otto's AI replies: one vote per person per reply (their latest),
 * counts on the reply and per day, the per-server switch, prompt versions,
 * forgetting voters, deleting a server's ratings, and the staff Ratings page.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { ANSWER_PROMPT, answerMessage, SUMMARY_PROMPT, summaryMessage } from "./lib/claude";
import {
  canonicalJson,
  parseRatingButton,
  pressReply,
  promptVersion,
  RATING_BUTTON,
  RATING_EMOJI,
  ratingButtonRow,
  reactionPath,
  undoButtonId,
  VOTER_DAYS,
  voteFor,
  withoutRatingRow,
  withRatingCounts,
} from "./lib/ratings";
import { OLD_PROMPT, PROMPT_VERSIONS } from "./ratings";
import { trendWeeks } from "./staff";
import { addGuildWithAi, newBackend, signIn } from "./test.setup";

const SECRET = "test-bot-secret";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-17T15:00:00Z"));
  vi.stubEnv("BOT_SECRET", SECRET);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Backend = ReturnType<typeof newBackend>;

function register(
  t: Backend,
  messageId = "m1",
  feature: "summary" | "scheduled summary" | "ai answer" = "summary",
) {
  return t.mutation(api.ratings.register, {
    secret: SECRET,
    messageId,
    guildId: "g1",
    channelId: "c1",
    feature,
  });
}

const DAY = 24 * 60 * 60 * 1000;

const asAdmin = { secret: SECRET, userId: "42", isAdmin: true, roleIds: [] };

function vote(t: Backend, userId: string, choice: "up" | "down", messageId = "m1") {
  return t.mutation(api.ratings.vote, { secret: SECRET, messageId, userId, vote: choice });
}

function unvote(t: Backend, userId: string, choice: "up" | "down", messageId = "m1") {
  return t.mutation(api.ratings.unvote, { secret: SECRET, messageId, userId, vote: choice });
}

async function reply(t: Backend, messageId = "m1") {
  return await t.run((ctx) =>
    ctx.db
      .query("ratedReplies")
      .withIndex("by_message", (q) => q.eq("messageId", messageId))
      .unique(),
  );
}

async function days(t: Backend) {
  return await t.run((ctx) => ctx.db.query("ratingDaily").collect());
}

test("a registered reply counts votes, on the reply and for its day", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await register(t);
  expect(await vote(t, "u1", "up")).toEqual({ counted: true });
  await vote(t, "u2", "up");
  await vote(t, "u3", "down");

  expect(await reply(t)).toMatchObject({ up: 2, down: 1, prompt: PROMPT_VERSIONS.summary });
  expect(await days(t)).toMatchObject([{ day: "2026-12-17", feature: "summary", replies: 1, up: 2, down: 1 }]);
});

test("each person has one vote: their latest", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await register(t);
  expect(await vote(t, "u1", "up")).toEqual({ counted: true });
  expect(await vote(t, "u1", "up")).toEqual({ counted: true });
  expect(await reply(t)).toMatchObject({ up: 1, down: 0 });

  // The bot is told which vote was replaced, so it can take that reaction off.
  expect(await vote(t, "u1", "down")).toEqual({ counted: true, replaced: "up" });
  const after = await reply(t);
  expect(after).toMatchObject({ up: 0, down: 1 });
  expect(after?.lastDownAt).toBeGreaterThanOrEqual(Date.parse("2026-12-17T15:00:00Z"));
  expect(await days(t)).toMatchObject([{ up: 0, down: 1 }]);
});

test("taking a reaction off removes the vote only if it was that one", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await register(t);
  // Reacted 👍, then 👎 (the latest counts), then took the 👍 off: still 👎.
  await vote(t, "u1", "up");
  await vote(t, "u1", "down");
  await unvote(t, "u1", "up");
  expect(await reply(t)).toMatchObject({ up: 0, down: 1 });

  await unvote(t, "u1", "down");
  expect(await reply(t)).toMatchObject({ up: 0, down: 0 });
  expect(await days(t)).toMatchObject([{ replies: 1, up: 0, down: 0 }]);
});

test("taking off a reaction the bot removed after a replacement keeps the new vote", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await register(t);
  await vote(t, "u1", "down");
  const { replaced } = await vote(t, "u1", "up");
  expect(replaced).toBe("down");
  // The bot took the 👎 off, and Discord tells it the 👎 came off.
  await unvote(t, "u1", replaced!);
  expect(await reply(t)).toMatchObject({ up: 1, down: 0 });
  expect(await t.run((ctx) => ctx.db.query("replyVotes").collect())).toMatchObject([{ userId: "u1", vote: "up" }]);
});

test("votes on messages that aren't rated replies don't count", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  expect(await vote(t, "u1", "up", "not-a-reply")).toEqual({ counted: false });
  expect(await t.run((ctx) => ctx.db.query("replyVotes").collect())).toEqual([]);
});

test("registering the same reply twice counts it once", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await register(t);
  await register(t);
  await t.mutation(internal.ratings.registerPosted, {
    messageId: "m2",
    guildId: "g1",
    channelId: "c1",
    feature: "scheduled summary",
  });
  expect(await days(t)).toHaveLength(2);
  expect((await days(t)).map((d) => d.replies)).toEqual([1, 1]);
});

test("only the bot can register replies and record votes", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await expect(
    t.mutation(api.ratings.register, {
      secret: "nope",
      messageId: "m1",
      guildId: "g1",
      channelId: "c1",
      feature: "summary",
    }),
  ).rejects.toThrow();
  await register(t);
  await expect(t.mutation(api.ratings.vote, { secret: "nope", messageId: "m1", userId: "u1", vote: "up" })).rejects.toThrow();
});

test("the staff Ratings page groups by feature and prompt, and lists not-useful replies", async () => {
  // A week ago, so the first reply lands in last week's column. convex-test's clock only goes forward, so
  // everything starts then.
  vi.setSystemTime(new Date("2026-12-09T15:00:00Z"));
  const t = newBackend();
  vi.stubEnv("OTTO_OWNER_DISCORD_ID", "owner");
  await addGuildWithAi(t);
  const owner = await signIn(t, { discordId: "owner" });
  await t.run((ctx) =>
    ctx.db.insert("staff", {
      userId: owner.userId,
      discordId: "owner",
      email: "owner@example.com",
      passwordSet: true,
      addedBy: "owner",
      addedAt: 0,
    }),
  );

  await register(t, "m0");
  await vote(t, "u1", "down", "m0");
  vi.setSystemTime(new Date("2026-12-17T15:00:00Z"));
  await register(t, "m1");
  await vote(t, "u1", "up", "m1");

  const result = await owner.as.query(api.staff.ratings, {});
  expect(result.groups).toEqual([
    expect.objectContaining({
      feature: "summary",
      prompt: PROMPT_VERSIONS.summary,
      month: { replies: 2, up: 1, down: 1 },
      week: { replies: 1, up: 1, down: 0 },
      lastWeek: { replies: 1, up: 0, down: 1 },
    }),
  ]);
  expect(result.notUseful).toEqual([
    expect.objectContaining({
      guildName: "Test Server",
      url: "https://discord.com/channels/g1/c1/m0",
      down: 1,
    }),
  ]);
});

test("people who aren't staff can't see ratings", async () => {
  const t = newBackend();
  const someone = await signIn(t, { discordId: "1000" });
  await expect(someone.as.query(api.staff.ratings, {})).rejects.toThrow(/staff/);
});

// ------------------------------------------------------------ trend

async function signInStaff(t: Backend) {
  vi.stubEnv("OTTO_OWNER_DISCORD_ID", "owner");
  const owner = await signIn(t, { discordId: "owner" });
  await t.run((ctx) =>
    ctx.db.insert("staff", {
      userId: owner.userId,
      discordId: "owner",
      email: "owner@example.com",
      passwordSet: true,
      addedBy: "owner",
      addedAt: 0,
    }),
  );
  return owner;
}

type DayRow = { day: string; feature: "summary" | "scheduled summary" | "ai answer"; prompt?: string; model?: string; up?: number; down?: number };

async function addDays(t: Backend, rows: DayRow[]) {
  await t.run(async (ctx) => {
    for (const row of rows) {
      await ctx.db.insert("ratingDaily", {
        day: row.day,
        feature: row.feature,
        prompt: row.prompt ?? "p1",
        model: row.model ?? "claude-sonnet-5-5",
        replies: 1,
        up: row.up ?? 0,
        down: row.down ?? 0,
      });
    }
  });
}

test("trend weeks start on Monday in Chicago and end with this week", () => {
  // Thursday.
  const weeks = trendWeeks(Date.parse("2026-12-17T15:00:00Z"), 12);
  expect(weeks).toHaveLength(12);
  expect(weeks[0]).toBe("2026-09-28");
  expect(weeks[11]).toBe("2026-12-14");
  // Monday 3am UTC is still Sunday evening in Chicago, so this week is the one before.
  expect(trendWeeks(Date.parse("2026-12-21T03:00:00Z"), 2)).toEqual(["2026-12-07", "2026-12-14"]);
  // And Monday morning in Chicago starts the new week.
  expect(trendWeeks(Date.parse("2026-12-21T15:00:00Z"), 1)).toEqual(["2026-12-21"]);
});

test("the ratings trend adds up each area's votes per week", async () => {
  const t = newBackend();
  const owner = await signInStaff(t);
  await addDays(t, [
    { day: "2026-12-15", feature: "summary", up: 3, down: 1 },
    { day: "2026-12-17", feature: "scheduled summary", up: 1 },
    // Sunday: still last week.
    { day: "2026-12-13", feature: "summary", down: 2 },
    { day: "2026-12-08", feature: "ai answer", up: 2, down: 2 },
    // Before the 12 weeks.
    { day: "2026-09-27", feature: "summary", up: 9 },
  ]);

  const trend = await owner.as.query(api.staff.ratingTrend, {});
  expect(trend.weeks).toHaveLength(12);
  expect(trend.areas.map((a) => a.key)).toEqual(["summaries", "ai answers"]);
  const [summaries, answers] = trend.areas;
  expect(summaries.label).toBe("Summaries");
  expect(summaries.weeks[11]).toEqual({ replies: 2, up: 4, down: 1 });
  expect(summaries.weeks[10]).toEqual({ replies: 1, up: 0, down: 2 });
  expect(summaries.weeks.slice(0, 10).every((w) => w.replies === 0)).toBe(true);
  expect(answers.weeks[10]).toEqual({ replies: 1, up: 2, down: 2 });
  expect(trend.changes).toEqual([]);
});

test("the ratings trend leaves out areas with nothing in range, and caps the weeks", async () => {
  const t = newBackend();
  const owner = await signInStaff(t);
  await addDays(t, [{ day: "2026-12-16", feature: "ai answer", up: 1 }]);
  const trend = await owner.as.query(api.staff.ratingTrend, { weeks: 100 });
  expect(trend.weeks).toHaveLength(26);
  expect(trend.areas.map((a) => a.key)).toEqual(["ai answers"]);
  expect((await owner.as.query(api.staff.ratingTrend, { weeks: 4 })).weeks).toEqual([
    "2026-11-23",
    "2026-11-30",
    "2026-12-07",
    "2026-12-14",
  ]);
});

test("the ratings trend marks new prompt versions and models, but not the one running when it starts", async () => {
  const t = newBackend();
  const owner = await signInStaff(t);
  await addDays(t, [
    { day: "2026-11-02", feature: "summary", prompt: "s1" },
    { day: "2026-11-20", feature: "summary", prompt: "s2" },
    // Same version for scheduled summaries: no second change.
    { day: "2026-11-21", feature: "scheduled summary", prompt: "s2" },
    { day: "2026-11-02", feature: "ai answer", prompt: "a1", model: "claude-sonnet-5-5" },
    { day: "2026-12-01", feature: "ai answer", prompt: "a2", model: "claude-opus-5-5" },
  ]);

  const trend = await owner.as.query(api.staff.ratingTrend, {});
  expect(trend.changes).toEqual([
    { area: "summaries", day: "2026-11-20", week: "2026-11-16", prompt: "s2", model: "claude-sonnet-5-5", kind: "prompt" },
    { area: "ai answers", day: "2026-12-01", week: "2026-11-30", prompt: "a2", model: "claude-opus-5-5", kind: "model" },
  ]);
});

test("people who aren't staff can't see the ratings trend", async () => {
  const t = newBackend();
  const someone = await signIn(t, { discordId: "1000" });
  await expect(someone.as.query(api.staff.ratingTrend, {})).rejects.toThrow(/staff/);
});

// ------------------------------------------------------------ AI answers

test("AI answers are rated under their own feature, with their own prompt version", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await register(t, "m1", "summary");
  await register(t, "m2", "ai answer");
  await vote(t, "u1", "up", "m2");
  expect(await reply(t, "m2")).toMatchObject({ feature: "ai answer", prompt: promptVersion(ANSWER_PROMPT), up: 1 });
  const rows = await days(t);
  expect(rows.map((r) => r.feature).sort()).toEqual(["ai answer", "summary"]);
});

test("an AI answer records the model and effort staff picked, as a new prompt version", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await register(t, "m1", "ai answer");
  await t.run((ctx) => ctx.db.insert("aiSettings", { aiAnswer: { model: "claude-sonnet-5-5", effort: "medium" } }));
  await register(t, "m2", "ai answer");
  const before = await reply(t, "m1");
  const after = await reply(t, "m2");
  expect(before).toMatchObject({ model: ANSWER_PROMPT.model, prompt: PROMPT_VERSIONS["ai answer"] });
  expect(after).toMatchObject({
    model: "claude-sonnet-5-5",
    prompt: promptVersion({ ...ANSWER_PROMPT, model: "claude-sonnet-5-5", effort: "medium" }),
  });
  expect(after!.prompt).not.toBe(before!.prompt);
});

test("an answer about a GIF is rated under the effort it used, apart from staff's pick", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await register(t, "m1", "ai answer");
  await t.mutation(api.ratings.register, { secret: SECRET, messageId: "m2", guildId: "g1", channelId: "c1", feature: "ai answer", buttons: true, effort: "medium" });
  expect(await reply(t, "m1")).toMatchObject({ effort: "low", prompt: PROMPT_VERSIONS["ai answer"] });
  expect(await reply(t, "m2")).toMatchObject({ effort: "medium", prompt: promptVersion({ ...ANSWER_PROMPT, effort: "medium" }) });
  expect((await days(t)).map((row) => row.effort).sort()).toEqual(["low", "medium"]);
});

// ------------------------------------------------------------ the per-server switch

test("rating reactions come with AI features, and a server can turn them off", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  expect(await t.query(api.guilds.getSettings, { guildId: "g1", bot: asAdmin })).toMatchObject({
    ratingReactions: true,
  });
  expect(await register(t, "m1")).toEqual({ rate: true });

  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, ratingReactions: false });
  expect(await t.query(api.guilds.getSettings, { guildId: "g1", bot: asAdmin })).toMatchObject({
    ratingReactions: false,
  });
  // Off: the bot adds no reactions and nothing is recorded.
  expect(await register(t, "m2", "ai answer")).toEqual({ rate: false });
  expect(
    await t.mutation(internal.ratings.registerPosted, {
      messageId: "m3",
      guildId: "g1",
      channelId: "c1",
      feature: "scheduled summary",
    }),
  ).toEqual({ rate: false });
  expect(await reply(t, "m2")).toBeNull();
  expect(await reply(t, "m3")).toBeNull();
  expect(await days(t)).toMatchObject([{ replies: 1 }]);

  // Back on: every reply is rated again.
  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, ratingReactions: true });
  expect(await register(t, "m4")).toEqual({ rate: true });
  expect(await reply(t, "m4")).not.toBeNull();
});

test("a server that never set the switch gets rating reactions", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  const guild = await t.run((ctx) => ctx.db.query("guilds").first());
  expect(guild?.ratingReactions).toBeUndefined();

  // The dashboard shows it on, the bot is told to react, and votes count.
  expect(await t.query(api.guilds.getSettings, { guildId: "g1", bot: asAdmin })).toMatchObject({
    ratingReactions: true,
  });
  expect(await register(t, "m1")).toEqual({ rate: true });
  expect(
    await t.mutation(internal.ratings.registerPosted, {
      messageId: "m2",
      guildId: "g1",
      channelId: "c1",
      feature: "scheduled summary",
    }),
  ).toEqual({ rate: true });
  expect(await vote(t, "u1", "up")).toEqual({ counted: true });

  // Saving "on" over the unset value is no change.
  expect(
    await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, ratingReactions: true }),
  ).toEqual({ changed: false });
});

test("with rating reactions off, votes on older replies stop counting", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await register(t, "m1");
  await vote(t, "u1", "up");
  await vote(t, "u2", "down");
  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, ratingReactions: false });

  // New votes, changed votes and removed votes all leave the counts alone.
  expect(await vote(t, "u3", "up")).toEqual({ counted: false });
  expect(await vote(t, "u2", "up")).toEqual({ counted: false });
  await unvote(t, "u1", "up");
  expect(await reply(t)).toMatchObject({ up: 1, down: 1 });
  expect(await days(t)).toMatchObject([{ up: 1, down: 1 }]);

  // Back on: they count again.
  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, ratingReactions: true });
  expect(await vote(t, "u3", "up")).toEqual({ counted: true });
  expect(await reply(t)).toMatchObject({ up: 2, down: 1 });
});

/**
 * Fake Discord for taking reactions off. Messages in `gone` answer 404 and
 * channels in `noAccess` answer 403. Returns every request, as "METHOD path".
 */
function fakeDiscord({ gone = [], noAccess = [] }: { gone?: string[]; noAccess?: string[] } = {}) {
  vi.stubEnv("DISCORD_BOT_TOKEN", "test-token");
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = url.replace("https://discord.com/api/v10", "");
      calls.push(`${init.method ?? "GET"} ${path}`);
      const match = /^\/channels\/([^/]+)\/messages\/([^/]+)\/reactions\/[^/]+\/@me$/.exec(path);
      if (!match || init.method !== "DELETE") return new Response("not faked", { status: 500 });
      if (noAccess.includes(match[1])) return new Response("Missing Access", { status: 403 });
      if (gone.includes(match[2])) return new Response("Unknown Message", { status: 404 });
      return new Response(null, { status: 204 });
    }),
  );
  return calls;
}

function registerIn(t: Backend, messageId: string, channelId: string) {
  return t.mutation(api.ratings.register, { secret: SECRET, messageId, guildId: "g1", channelId, feature: "summary" });
}

const ownReactions = (channelId: string, messageId: string) => [
  `DELETE /channels/${channelId}/messages/${messageId}/reactions/${reactionPath(RATING_EMOJI.up)}/@me`,
  `DELETE /channels/${channelId}/messages/${messageId}/reactions/${reactionPath(RATING_EMOJI.down)}/@me`,
];

test("turning rating reactions off takes Otto's own reactions off replies still open for voting", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await registerIn(t, "closed", "c1");
  vi.setSystemTime(Date.now() + (VOTER_DAYS + 1) * DAY);
  await registerIn(t, "m1", "c1");
  await registerIn(t, "deleted", "c1");
  await registerIn(t, "hidden", "c2");
  await vote(t, "u1", "up", "m1");
  // Another server's reply is left alone.
  await t.run((ctx) =>
    ctx.db.insert("ratedReplies", {
      messageId: "elsewhere",
      guildId: "g2",
      channelId: "c9",
      feature: "summary",
      prompt: PROMPT_VERSIONS.summary,
      model: SUMMARY_PROMPT.model,
      postedAt: Date.now(),
      up: 0,
      down: 0,
    }),
  );
  const calls = fakeDiscord({ gone: ["deleted"], noAccess: ["c2"] });

  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, ratingReactions: false });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  // Only Otto's own reactions (@me), only on open replies. A deleted message
  // or a channel Otto lost access to is skipped after the first try.
  expect(calls).toEqual([...ownReactions("c1", "m1"), ownReactions("c1", "deleted")[0], ownReactions("c2", "hidden")[0]]);
  // Counts and votes are untouched, and new votes don't count.
  expect(await reply(t, "m1")).toMatchObject({ up: 1, down: 0 });
  expect(await vote(t, "u2", "down", "m1")).toEqual({ counted: false });

  // Back on: old replies don't get reactions back. Only new ones are rated.
  calls.length = 0;
  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, ratingReactions: true });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(calls).toEqual([]);
  expect(await registerIn(t, "m2", "c1")).toEqual({ rate: true });
});

test("reactions come off in batches, and stop if the switch is turned back on", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  for (let i = 0; i < 30; i++) await registerIn(t, `m${i}`, "c1");
  const calls = fakeDiscord();

  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, ratingReactions: false });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(calls).toHaveLength(60);
  expect(new Set(calls).size).toBe(60);

  // Off, then back on before the job runs: nothing comes off.
  calls.length = 0;
  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, ratingReactions: true });
  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, ratingReactions: false });
  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, ratingReactions: true });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(calls).toEqual([]);
});

// ------------------------------------------------------------ buttons

function registerWithButtons(t: Backend, messageId = "m1") {
  return t.mutation(api.ratings.register, {
    secret: SECRET,
    messageId,
    guildId: "g1",
    channelId: "c1",
    feature: "ai answer",
    buttons: true,
  });
}

function press(t: Backend, userId: string, choice: "up" | "down", messageId = "m1") {
  return t.mutation(api.ratings.press, { secret: SECRET, messageId, userId, vote: choice });
}

function setVote(t: Backend, userId: string, choice: "up" | "down" | null, messageId = "m1") {
  return t.mutation(api.ratings.setVote, { secret: SECRET, messageId, userId, vote: choice });
}

test("pressing a button votes, and the reply and its day count it", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  expect(await t.query(api.ratings.buttonsOn, { secret: SECRET, guildId: "g1" })).toBe(true);
  await registerWithButtons(t);
  expect(await reply(t)).toMatchObject({ buttons: true, up: 0, down: 0 });

  expect(await press(t, "u1", "up")).toEqual({ status: "counted", vote: "up", previous: null, up: 1, down: 0 });
  expect(await press(t, "u2", "down")).toEqual({
    status: "counted",
    vote: "down",
    previous: null,
    up: 1,
    down: 1,
    // A Not-useful vote on an AI answer asks the bot for the text to keep (keptAnswers.test.ts).
    keep: true,
  });
  const after = await reply(t);
  expect(after).toMatchObject({ up: 1, down: 1 });
  expect(after?.lastDownAt).toBeDefined();
  expect(await days(t)).toMatchObject([{ feature: "ai answer", replies: 1, up: 1, down: 1 }]);
});

test("pressing the other button switches the vote", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await registerWithButtons(t);
  await press(t, "u1", "up");
  expect(await press(t, "u1", "down")).toEqual({
    status: "counted",
    vote: "down",
    previous: "up",
    up: 0,
    down: 1,
    keep: true,
  });
  expect(await t.run((ctx) => ctx.db.query("replyVotes").collect())).toMatchObject([{ userId: "u1", vote: "down" }]);
  expect(await days(t)).toMatchObject([{ up: 0, down: 1 }]);
});

test("pressing the same button again takes the vote back", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await registerWithButtons(t);
  await press(t, "u1", "up");
  await press(t, "u2", "up");
  expect(await press(t, "u1", "up")).toEqual({ status: "counted", vote: null, previous: "up", up: 1, down: 0 });
  expect(await t.run((ctx) => ctx.db.query("replyVotes").collect())).toMatchObject([{ userId: "u2" }]);
  expect(await days(t)).toMatchObject([{ replies: 1, up: 1, down: 0 }]);
});

test("Undo puts the vote back to what it was", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await registerWithButtons(t);
  // A first vote, undone: no vote.
  await press(t, "u1", "up");
  expect(await setVote(t, "u1", null)).toEqual({ status: "counted", vote: null, previous: "up", up: 0, down: 0 });
  // A switch, undone: the old vote again.
  await press(t, "u1", "up");
  await press(t, "u1", "down");
  expect(await setVote(t, "u1", "up")).toEqual({ status: "counted", vote: "up", previous: "down", up: 1, down: 0 });
  // A vote taken back, undone: it's back. Undoing twice changes nothing more.
  await press(t, "u1", "up");
  expect(await setVote(t, "u1", "up")).toMatchObject({ vote: "up", up: 1, down: 0 });
  expect(await setVote(t, "u1", "up")).toMatchObject({ vote: "up", previous: "up", up: 1, down: 0 });
  expect(await days(t)).toMatchObject([{ up: 1, down: 0 }]);
});

test("presses don't count on unrated, closed or switched-off replies", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  expect(await press(t, "u1", "up", "not-a-reply")).toEqual({ status: "unknown" });

  await registerWithButtons(t, "old");
  vi.setSystemTime(Date.now() + (VOTER_DAYS + 1) * DAY);
  await t.mutation(internal.ratings.clearOldVoters, {});
  expect(await press(t, "u1", "up", "old")).toEqual({ status: "closed" });

  await registerWithButtons(t, "m1");
  await press(t, "u1", "up");
  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, ratingReactions: false });
  expect(await t.query(api.ratings.buttonsOn, { secret: SECRET, guildId: "g1" })).toBe(false);
  expect(await press(t, "u2", "up")).toEqual({ status: "off" });
  expect(await setVote(t, "u1", null)).toEqual({ status: "off" });
  expect(await reply(t)).toMatchObject({ up: 1, down: 0 });
});

test("reactions on a reply with buttons aren't votes, and don't touch button votes", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await registerWithButtons(t);
  await press(t, "u1", "up");
  expect(await vote(t, "u2", "down")).toEqual({ counted: false });
  await unvote(t, "u1", "up");
  expect(await reply(t)).toMatchObject({ up: 1, down: 0 });
  expect(await t.run((ctx) => ctx.db.query("replyVotes").collect())).toMatchObject([{ userId: "u1", vote: "up" }]);
});

test("rating button ids, labels and rows", () => {
  expect(parseRatingButton(RATING_BUTTON.up)).toEqual({ kind: "vote", vote: "up" });
  expect(parseRatingButton(RATING_BUTTON.down)).toEqual({ kind: "vote", vote: "down" });
  expect(parseRatingButton(undoButtonId("123", "down"))).toEqual({ kind: "undo", messageId: "123", to: "down" });
  expect(parseRatingButton(undoButtonId("123", null))).toEqual({ kind: "undo", messageId: "123", to: null });
  expect(parseRatingButton("reminder:show:1")).toBeNull();
  expect(parseRatingButton("rating:undo:abc:up")).toBeNull();

  const labels = (row: ReturnType<typeof ratingButtonRow>) => row.components.map((b) => `${b.emoji.name} ${b.label}`);
  expect(labels(ratingButtonRow())).toEqual(["👍 Useful", "👎 Not useful"]);
  expect(labels(ratingButtonRow({ up: 3, down: 0 }))).toEqual(["👍 3", "👎 0"]);
  expect(ratingButtonRow().components.every((b) => b.style === 2)).toBe(true);

  const link = { type: 1, components: [{ type: 2, style: 5, label: "Go to the first message", url: "https://x" }] };
  expect(withRatingCounts([link, ratingButtonRow()], { up: 1, down: 2 })).toEqual([
    link,
    ratingButtonRow({ up: 1, down: 2 }),
  ]);
  expect(withRatingCounts([link], { up: 1, down: 2 })).toEqual([link]);
  expect(withoutRatingRow([link, ratingButtonRow()])).toEqual([link]);
  expect(withoutRatingRow([link])).toBeNull();

  expect(pressReply({ status: "counted", vote: "up", previous: null, up: 1, down: 0 })).toBe(
    "Thanks, that helps tune Otto.",
  );
  expect(pressReply({ status: "counted", vote: null, previous: "up", up: 0, down: 0 })).toBe("Took your vote back.");
  expect(pressReply({ status: "counted", vote: "down", previous: null, up: 0, down: 1, keep: true })).toContain(
    "The people who make Otto can read",
  );
  expect(pressReply({ status: "off" })).toBe("Rating is turned off in this server.");
  expect(pressReply({ status: "closed" })).toContain(`${VOTER_DAYS} days`);
});

/** Fake Discord for taking rating buttons off: each message has a link row and the rating row. */
function fakeDiscordMessages({ gone = [] }: { gone?: string[] } = {}) {
  vi.stubEnv("DISCORD_BOT_TOKEN", "test-token");
  const calls: string[] = [];
  const patched: Record<string, unknown> = {};
  const link = { type: 1, components: [{ type: 2, style: 5, label: "Go to the first message", url: "https://x" }] };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = url.replace("https://discord.com/api/v10", "");
      const method = init.method ?? "GET";
      calls.push(`${method} ${path}`);
      const match = /^\/channels\/[^/]+\/messages\/([^/]+)$/.exec(path);
      if (!match) return new Response("not faked", { status: 500 });
      if (gone.includes(match[1])) return new Response("Unknown Message", { status: 404 });
      if (method === "GET") return Response.json({ id: match[1], components: [link, ratingButtonRow({ up: 1, down: 0 })] });
      patched[match[1]] = JSON.parse(String(init.body));
      return Response.json({ id: match[1] });
    }),
  );
  return { calls, patched, link };
}

test("turning rating off takes the buttons off replies still open for voting, and keeps their other rows", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await registerWithButtons(t, "m1");
  await registerWithButtons(t, "deleted");
  const { calls, patched, link } = fakeDiscordMessages({ gone: ["deleted"] });

  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, ratingReactions: false });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  expect(calls).toEqual(["GET /channels/c1/messages/m1", "PATCH /channels/c1/messages/m1", "GET /channels/c1/messages/deleted"]);
  expect(patched).toEqual({ m1: { components: [link] } });
});

// ------------------------------------------------------------ prompt versions

test("a prompt's version is a short hash of everything that shapes the reply", () => {
  const version = promptVersion(SUMMARY_PROMPT);
  expect(version).toMatch(/^[0-9a-f]{8}$/);
  expect(promptVersion({ ...SUMMARY_PROMPT })).toBe(version);
  // Any change to what's sent makes a new version.
  for (const change of [
    { system: `${SUMMARY_PROMPT.system} ` },
    { user: SUMMARY_PROMPT.user.replace("<transcript>", "<messages>") },
    { effort: "medium" },
    { max_tokens: SUMMARY_PROMPT.max_tokens + 1 },
    { model: "claude-sonnet-5-5" },
  ]) {
    expect(promptVersion({ ...SUMMARY_PROMPT, ...change })).not.toBe(version);
  }
  const answer = promptVersion(ANSWER_PROMPT);
  expect(answer).not.toBe(version);
  const parts = [...ANSWER_PROMPT.user.parts];
  expect(promptVersion({ ...ANSWER_PROMPT, user: { ...ANSWER_PROMPT.user, parts: parts.reverse() } })).not.toBe(answer);
  expect(PROMPT_VERSIONS).toEqual({ summary: version, "scheduled summary": version, "ai answer": answer });
});

test("the version doesn't depend on the order settings are written in", () => {
  expect(canonicalJson({ b: 1, a: { d: [2, 1], c: "x" }, e: undefined })).toBe('{"a":{"c":"x","d":[2,1]},"b":1}');
  expect(promptVersion({ model: "m", max_tokens: 10 })).toBe(promptVersion({ max_tokens: 10, model: "m" }));
});

test("the user messages are built from the templates in the version", () => {
  expect(summaryMessage("[1] Ana: hi", { server: "Cafe", channel: "general" })).toBe(
    "Server: Cafe\nChannel: #general\n\n<transcript>\n[1] Ana: hi\n</transcript>",
  );
  const personality = { preset: "playful", darkHumor: false } as const;
  const base = { server: "Cafe", personality, channel: "general", asker: 'Bo "B"', question: "when?", recent: [], said: [], saidBefore: [], facts: [], setup: [] };
  expect(answerMessage(base)).toBe(
    "Server: Cafe\n\nChannel: #general\n\n<question from=\"Bo 'B'\">\nwhen?\n</question>",
  );
  expect(
    answerMessage({
      ...base,
      setup: ["/kudos", "/summarize"],
      facts: [
        { name: "Rules", reply: "Be kind." },
        { name: "Events", reply: "Fridays {name}" },
      ],
      recent: ["Ana: hi", "Bo: yo"],
      replyingTo: "Ana: party?",
    }),
  ).toBe(
    [
      "Server: Cafe",
      "Channel: #general",
      "<otto_setup>\n/kudos\n/summarize\n</otto_setup>",
      "<server_facts>\n## Rules\nBe kind.\n\n## Events\nFridays {name}\n</server_facts>",
      "<recent_messages>\nAna: hi\nBo: yo\n</recent_messages>",
      "<replying_to>\nAna: party?\n</replying_to>",
      "<question from=\"Bo 'B'\">\nwhen?\n</question>",
    ].join("\n\n"),
  );
  const image = { url: "https://media.discordapp.net/attachments/1/2/a.png", width: 10, height: 10 };
  const replyingTo = (total: number, shown: number) =>
    /<replying_to>\n(.*)\n/.exec(
      answerMessage({ ...base, replyingTo: "Ana:", replyingToImages: Array.from({ length: total }, () => image) }, Array(shown).fill("replyingTo")),
    )?.[1];
  expect(replyingTo(1, 1)).toBe("Ana: [1 image attached]");
  expect(replyingTo(1, 0)).toBe("Ana: [1 image attached, 1 couldn't be opened]");
  expect(replyingTo(3, 1)).toBe("Ana: [3 images attached, only the first 2 were opened, 1 couldn't be opened]");
});

test("each rating keeps the prompt version it was posted with", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await register(t, "m1");
  expect(await reply(t, "m1")).toMatchObject({ prompt: promptVersion(SUMMARY_PROMPT) });
  expect(await days(t)).toMatchObject([{ prompt: promptVersion(SUMMARY_PROMPT) }]);
});

test("relabeling moves old summary-1 ratings to the current version, and running it twice is safe", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  const model = SUMMARY_PROMPT.model;
  const old = { channelId: "c1", guildId: "g1", prompt: OLD_PROMPT, model, up: 1, down: 0 };
  await t.run(async (ctx) => {
    await ctx.db.insert("ratedReplies", { ...old, messageId: "o1", feature: "summary", postedAt: Date.now() - DAY });
    await ctx.db.insert("ratedReplies", { ...old, messageId: "o2", feature: "scheduled summary", postedAt: Date.now() });
    const day = { prompt: OLD_PROMPT, model, replies: 1, up: 1, down: 0 };
    await ctx.db.insert("ratingDaily", { ...day, day: "2026-12-16", feature: "summary" });
    await ctx.db.insert("ratingDaily", { ...day, day: "2026-12-17", feature: "scheduled summary" });
  });
  // A reply rated after the deploy, on the same day as an old one.
  await register(t, "new", "scheduled summary");

  expect(await t.mutation(internal.ratings.relabelOldPrompts, {})).toEqual({ replies: 2, days: 2, done: true });
  const version = PROMPT_VERSIONS.summary;
  expect(await reply(t, "o1")).toMatchObject({ prompt: version, up: 1 });
  expect(await reply(t, "o2")).toMatchObject({ prompt: version, up: 1 });
  const after = (await days(t))
    .map(({ day, feature, prompt, replies, up, down }) => ({ day, feature, prompt, replies, up, down }))
    .sort((a, b) => a.day.localeCompare(b.day));
  expect(after).toEqual([
    { day: "2026-12-16", feature: "summary", prompt: version, replies: 1, up: 1, down: 0 },
    // Added into the new version's row for that day.
    { day: "2026-12-17", feature: "scheduled summary", prompt: version, replies: 2, up: 1, down: 0 },
  ]);

  // A second run finds nothing left to change.
  expect(await t.mutation(internal.ratings.relabelOldPrompts, {})).toEqual({ replies: 0, days: 0, done: true });
  expect((await days(t)).map(({ replies, up }) => ({ replies, up }))).toEqual(
    after.map(({ replies, up }) => ({ replies, up })),
  );
});

test("relabeling works through many ratings in batches", async () => {
  const t = newBackend();
  await t.run(async (ctx) => {
    for (let i = 0; i < 205; i++) {
      await ctx.db.insert("ratedReplies", {
        messageId: `o${i}`,
        guildId: "g1",
        channelId: "c1",
        feature: "summary",
        prompt: OLD_PROMPT,
        model: SUMMARY_PROMPT.model,
        postedAt: Date.now(),
        up: 0,
        down: 0,
      });
    }
  });
  expect(await t.mutation(internal.ratings.relabelOldPrompts, {})).toMatchObject({ replies: 200, done: false });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const prompts = await t.run(async (ctx) => (await ctx.db.query("ratedReplies").collect()).map((r) => r.prompt));
  expect(new Set(prompts)).toEqual(new Set([PROMPT_VERSIONS.summary]));
});

// ------------------------------------------------------------ privacy

test("after VOTER_DAYS voters are forgotten and only the counts stay", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await register(t, "old");
  await vote(t, "u1", "up", "old");
  await vote(t, "u2", "down", "old");
  vi.setSystemTime(Date.now() + (VOTER_DAYS - 1) * DAY);
  await register(t, "new");
  await vote(t, "u1", "up", "new");

  vi.setSystemTime(Date.now() + 2 * DAY);
  await t.mutation(internal.ratings.clearOldVoters, {});

  const votes = await t.run((ctx) => ctx.db.query("replyVotes").collect());
  expect(votes).toMatchObject([{ messageId: "new", userId: "u1" }]);
  const old = await reply(t, "old");
  expect(old).toMatchObject({ up: 1, down: 1 });
  expect(old?.votersClearedAt).toBeDefined();
  const recent = await reply(t, "new");
  expect(recent).toMatchObject({ up: 1 });
  expect(recent?.votersClearedAt).toBeUndefined();

  // Too late to vote or take a vote back: the counts don't move.
  expect(await vote(t, "u3", "up", "old")).toEqual({ counted: false });
  await unvote(t, "u1", "up", "old");
  expect(await reply(t, "old")).toMatchObject({ up: 1, down: 1 });
  expect((await days(t)).find((d) => d.day === "2026-12-17")).toMatchObject({ replies: 1, up: 1, down: 1 });
});

/**
 * Delete the server's data and run the archive step it schedules. Scheduled
 * functions are run by hand: convex-test runs the 30-day purge right away,
 * since that delay is too long for a timer.
 */
async function deleteServerData(t: Backend) {
  await t.mutation(api.guildData.deleteData, { guildId: "g1", bot: asAdmin });
  const deletion = (await t.run((ctx) => ctx.db.query("guildDeletions").first()))!;
  await t.mutation(internal.guildData.moveHistory, {
    from: "g1",
    to: deletion.archiveKey,
    before: deletion.requestedAt + 1,
  });
  return deletion;
}

test("deleting a server's data takes its ratings, and they're erased with the rest", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await register(t, "m1");
  await vote(t, "u1", "up", "m1");

  const deletion = await deleteServerData(t);
  const archived = await reply(t, "m1");
  expect(archived?.guildId).toMatch(/^archived:g1:/);
  // The server's old replies take no more votes.
  expect(await vote(t, "u2", "up", "m1")).toEqual({ counted: false });

  await t.mutation(internal.guildData.purge, { deletionId: deletion._id });
  expect(await reply(t, "m1")).toBeNull();
  expect(await t.run((ctx) => ctx.db.query("replyVotes").collect())).toEqual([]);
  // The anonymous daily counts have no server on them, so they stay.
  expect(await days(t)).toMatchObject([{ replies: 1, up: 1 }]);
});

test("restoring a server's data brings its ratings back", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await register(t, "m1");
  await vote(t, "u1", "up", "m1");

  const deletion = await deleteServerData(t);
  await t.mutation(api.guildData.restoreData, { guildId: "g1", bot: asAdmin, deletionId: deletion._id });
  await t.mutation(internal.guildData.moveHistory, { from: deletion.archiveKey, to: "g1", before: Date.now() + 1000 });

  expect(await reply(t, "m1")).toMatchObject({ guildId: "g1", up: 1 });
  expect(await vote(t, "u1", "down", "m1")).toEqual({ counted: true, replaced: "up" });
});

test("reactions map to votes, and emoji to Discord's reaction paths", () => {
  expect(voteFor("👍")).toBe("up");
  expect(voteFor("👎")).toBe("down");
  expect(voteFor("🔖")).toBeNull();
  expect(reactionPath("👍")).toBe(encodeURIComponent("👍"));
  expect(reactionPath("<:otto_yes:123>")).toBe("otto_yes%3A123");
});
