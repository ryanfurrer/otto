/**
 * Ratings on Otto's AI replies: one vote per person per reply (their latest),
 * counts on the reply and per day, and the staff Ratings page.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { PROMPT_VERSIONS, voteFor, reactionPath } from "./lib/ratings";
import { addGuild, newBackend, signIn } from "./test.setup";

const SECRET = "test-bot-secret";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-17T15:00:00Z"));
  vi.stubEnv("BOT_SECRET", SECRET);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

type Backend = ReturnType<typeof newBackend>;

function register(t: Backend, messageId = "m1") {
  return t.mutation(api.ratings.register, {
    secret: SECRET,
    messageId,
    guildId: "g1",
    channelId: "c1",
    feature: "summary",
  });
}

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
  await register(t);
  expect(await vote(t, "u1", "up")).toEqual({ counted: true });
  await vote(t, "u2", "up");
  await vote(t, "u3", "down");

  expect(await reply(t)).toMatchObject({ up: 2, down: 1, prompt: PROMPT_VERSIONS.summary });
  expect(await days(t)).toMatchObject([{ day: "2026-12-17", feature: "summary", replies: 1, up: 2, down: 1 }]);
});

test("each person has one vote: their latest", async () => {
  const t = newBackend();
  await register(t);
  await vote(t, "u1", "up");
  await vote(t, "u1", "up");
  expect(await reply(t)).toMatchObject({ up: 1, down: 0 });

  await vote(t, "u1", "down");
  const after = await reply(t);
  expect(after).toMatchObject({ up: 0, down: 1 });
  expect(after?.lastDownAt).toBeGreaterThanOrEqual(Date.parse("2026-12-17T15:00:00Z"));
  expect(await days(t)).toMatchObject([{ up: 0, down: 1 }]);
});

test("taking a reaction off removes the vote only if it was that one", async () => {
  const t = newBackend();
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

test("votes on messages that aren't rated replies don't count", async () => {
  const t = newBackend();
  expect(await vote(t, "u1", "up", "not-a-reply")).toEqual({ counted: false });
  expect(await t.run((ctx) => ctx.db.query("replyVotes").collect())).toEqual([]);
});

test("registering the same reply twice counts it once", async () => {
  const t = newBackend();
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
  await addGuild(t);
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

test("reactions map to votes, and emoji to Discord's reaction paths", () => {
  expect(voteFor("👍")).toBe("up");
  expect(voteFor("👎")).toBe("down");
  expect(voteFor("🔖")).toBeNull();
  expect(reactionPath("👍")).toBe(encodeURIComponent("👍"));
  expect(reactionPath("<:otto_yes:123>")).toBe("otto_yes%3A123");
});
