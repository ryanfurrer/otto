/**
 * Ask Otto from Discord: the bot starts a conversation in a thread as the
 * manager who asked, and looks the thread up (`forThread`) before it knows
 * whether whoever posted there may continue it.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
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
  ).rejects.toThrow(/permission/);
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
