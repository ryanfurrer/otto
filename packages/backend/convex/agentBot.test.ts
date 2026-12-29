/**
 * Ask Otto from Discord: the bot starts a conversation in a thread as the
 * manager who asked, and looks the thread up (`forThread`) before it knows
 * whether whoever posted there may continue it.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { addGuild, newBackend } from "./test.setup";

const SECRET = "test-bot-secret";
beforeEach(() => {
  vi.stubEnv("BOT_SECRET", SECRET);
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  // Starting schedules Otto's turn; fake timers keep it (and its Claude call) from running.
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const manager = (userId = "42") => ({ secret: SECRET, userId, isAdmin: true, roleIds: [] });
const member = (userId = "77") => ({ secret: SECRET, userId, isAdmin: false, roleIds: [] });

test("a manager starts a conversation in a thread, and the bot finds it by thread", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const id = await t.mutation(api.agent.start, {
    guildId,
    bot: manager(),
    text: "set up a tracker for 🔥 reactions",
    threadId: "thread-1",
  });

  expect(await t.query(api.agent.forThread, { secret: SECRET, guildId, threadId: "thread-1" })).toEqual({
    _id: id,
    userId: "42",
    status: "thinking",
  });
  const c = await t.query(api.agent.byThread, { guildId, bot: manager(), threadId: "thread-1" });
  expect(c).toMatchObject({ _id: id, source: "discord", threadId: "thread-1" });
});

test("forThread needs the bot secret", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await expect(t.query(api.agent.forThread, { secret: "wrong", guildId, threadId: "thread-1" })).rejects.toThrow(
    /Invalid bot secret/,
  );
});

test("forThread finds nothing for other threads or another server's thread", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await addGuild(t, "g2");
  await t.mutation(api.agent.start, { guildId, bot: manager(), text: "a live alert", threadId: "thread-1" });

  expect(await t.query(api.agent.forThread, { secret: SECRET, guildId, threadId: "thread-2" })).toBeNull();
  expect(await t.query(api.agent.forThread, { secret: SECRET, guildId: "g2", threadId: "thread-1" })).toBeNull();
});

test("forThread shows when the conversation is over", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const conversationId = await t.mutation(api.agent.start, {
    guildId,
    bot: manager(),
    text: "a daily summary",
    threadId: "thread-1",
  });
  await t.mutation(api.agent.close, { guildId, bot: manager(), conversationId });
  expect(await t.query(api.agent.forThread, { secret: SECRET, guildId, threadId: "thread-1" })).toMatchObject({
    status: "closed",
  });
});

test("only managers can start one from Discord", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await expect(
    t.mutation(api.agent.start, { guildId, bot: member(), text: "a tracker", threadId: "thread-1" }),
  ).rejects.toThrow(/bot managers can do this/);
  // A manager role from the server's settings counts.
  await t.mutation(api.agent.start, {
    guildId,
    bot: { ...member(), roleIds: ["role-managers"] },
    text: "a tracker",
    threadId: "thread-1",
  });
});

test("only the starter can answer or close it, even another manager", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const conversationId = await t.mutation(api.agent.start, {
    guildId,
    bot: manager("42"),
    text: "a tracker",
    threadId: "thread-1",
  });
  await t.run((ctx) => ctx.db.patch(conversationId, { status: "asking" }));
  await expect(
    t.mutation(api.agent.reply, { guildId, bot: manager("99"), conversationId, text: "everyone" }),
  ).rejects.toThrow(/Only the person who started/);
  await expect(t.mutation(api.agent.close, { guildId, bot: manager("99"), conversationId })).rejects.toThrow(
    /Only the person who started/,
  );
  await t.mutation(api.agent.reply, { guildId, bot: manager("42"), conversationId, text: "everyone" });
});

// ------------------------------------------------------------ picking up after a bot restart

/** Otto's turn finishing, as the step action records it. */
const ottoAnswers = (t: ReturnType<typeof newBackend>, conversationId: Id<"agentConversations">) =>
  t.mutation(internal.agent.record, { conversationId, status: "asking", text: "Which channel?", asked: true });

const versionOf = async (t: ReturnType<typeof newBackend>, conversationId: Id<"agentConversations">) =>
  (await t.run((ctx) => ctx.db.get(conversationId)))!;

test("a Discord conversation waits for Otto's reply to be posted; a dashboard one doesn't", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const discord = await t.mutation(api.agent.start, { guildId, bot: manager(), text: "a tracker", threadId: "thread-1" });
  const dashboard = await t.mutation(api.agent.start, { guildId, bot: manager(), text: "a tracker" });

  expect((await versionOf(t, discord)).waitingSince).toBe(Date.now());
  expect((await versionOf(t, dashboard)).waitingSince).toBeUndefined();
});

test("the bot takes Otto's reply once, and only after Otto has answered", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const conversationId = await t.mutation(api.agent.start, {
    guildId,
    bot: manager(),
    text: "a tracker",
    threadId: "thread-1",
  });
  const claim = (updatedAt: number) =>
    t.mutation(api.agent.claimReply, { secret: SECRET, guildId, conversationId, updatedAt });

  // Still thinking: nothing to post yet.
  expect(await claim((await versionOf(t, conversationId)).updatedAt)).toBe(false);

  vi.setSystemTime(Date.now() + 5000);
  await ottoAnswers(t, conversationId);
  const answered = await versionOf(t, conversationId);
  expect(answered.waitingSince).toBeDefined();

  // An older version of the conversation can't be posted.
  expect(await claim(answered.updatedAt - 1)).toBe(false);
  expect(await claim(answered.updatedAt)).toBe(true);
  // A crash loop or a second watcher gets false: it's already posted.
  expect(await claim(answered.updatedAt)).toBe(false);
  expect((await versionOf(t, conversationId)).waitingSince).toBeUndefined();

  // Their next message waits again.
  vi.setSystemTime(Date.now() + 5000);
  await t.mutation(api.agent.reply, { guildId, bot: manager(), conversationId, text: "#general" });
  expect((await versionOf(t, conversationId)).waitingSince).toBe(Date.now());
});

test("a failed turn is posted too, once", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const conversationId = await t.mutation(api.agent.start, { guildId, bot: manager(), text: "a tracker", threadId: "t" });
  await t.mutation(internal.agent.record, { conversationId, status: "failed", error: "Something went wrong." });
  const { updatedAt } = await versionOf(t, conversationId);
  expect(await t.mutation(api.agent.claimReply, { secret: SECRET, guildId, conversationId, updatedAt })).toBe(true);
  expect(await t.mutation(api.agent.claimReply, { secret: SECRET, guildId, conversationId, updatedAt })).toBe(false);
});

test("closing or saving stops the wait", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  const closed = await t.mutation(api.agent.start, { guildId, bot: manager(), text: "a tracker", threadId: "t1" });
  const saved = await t.mutation(api.agent.start, { guildId, bot: manager(), text: "a summary", threadId: "t2" });
  await t.mutation(api.agent.close, { guildId, bot: manager(), conversationId: closed });
  await t.mutation(api.agent.markSaved, { guildId, bot: manager(), conversationId: saved });

  for (const id of [closed, saved]) {
    const { updatedAt, waitingSince } = await versionOf(t, id);
    expect(waitingSince).toBeUndefined();
    expect(
      await t.mutation(api.agent.claimReply, { secret: SECRET, guildId, conversationId: id, updatedAt }),
    ).toBe(false);
  }
  expect(await t.query(api.agent.waitingThreads, { secret: SECRET })).toEqual([]);
});

test("on startup the bot finds threads from the last half hour still waiting, newest first", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  // Too long ago: the person has moved on.
  await t.mutation(api.agent.start, { guildId, bot: manager(), text: "a tracker", threadId: "old" });
  vi.setSystemTime(Date.now() + 31 * 60 * 1000);
  const thinking = await t.mutation(api.agent.start, { guildId, bot: manager(), text: "a tracker", threadId: "t1" });
  vi.setSystemTime(Date.now() + 1000);
  const answered = await t.mutation(api.agent.start, { guildId, bot: manager(), text: "a summary", threadId: "t2" });
  await ottoAnswers(t, answered);
  const posted = await t.mutation(api.agent.start, { guildId, bot: manager(), text: "an alert", threadId: "t3" });
  await ottoAnswers(t, posted);
  await t.mutation(api.agent.claimReply, {
    secret: SECRET,
    guildId,
    conversationId: posted,
    updatedAt: (await versionOf(t, posted)).updatedAt,
  });
  await t.mutation(api.agent.start, { guildId, bot: manager(), text: "a tracker" }); // the dashboard

  expect(await t.query(api.agent.waitingThreads, { secret: SECRET })).toEqual([
    { _id: answered, guildId, threadId: "t2", userId: "42" },
    { _id: thinking, guildId, threadId: "t1", userId: "42" },
  ]);
  await expect(t.query(api.agent.waitingThreads, { secret: "wrong" })).rejects.toThrow(/Invalid bot secret/);
});

// ------------------------------------------------------------ others posting in the thread

test("Otto tells each other person once per thread", async () => {
  const t = newBackend();
  const guildId = await addGuild(t);
  await t.mutation(api.agent.start, { guildId, bot: manager("42"), text: "a tracker", threadId: "t1" });
  await t.mutation(api.agent.start, { guildId, bot: manager("42"), text: "a summary", threadId: "t2" });
  const tell = (userId: string, threadId = "t1") =>
    t.mutation(api.agent.tellOnce, { secret: SECRET, guildId, threadId, userId });

  expect(await tell("77")).toBe(true);
  expect(await tell("77")).toBe(false);
  expect(await tell("88")).toBe(true);
  // Another thread is a fresh start.
  expect(await tell("77", "t2")).toBe(true);
  // Never the starter, another server's thread, or a thread with no conversation.
  expect(await tell("42")).toBe(false);
  expect(await tell("99", "nope")).toBe(false);
  await addGuild(t, "g2");
  expect(await t.mutation(api.agent.tellOnce, { secret: SECRET, guildId: "g2", threadId: "t1", userId: "99" })).toBe(
    false,
  );
  await expect(
    t.mutation(api.agent.tellOnce, { secret: "wrong", guildId, threadId: "t1", userId: "99" }),
  ).rejects.toThrow(/Invalid bot secret/);
});
