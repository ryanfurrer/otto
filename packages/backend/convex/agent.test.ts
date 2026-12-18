/**
 * Ask Otto on the dashboard: picking up the latest conversation, and the
 * server's daily limit as the page shows it ("2 of 20 today").
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { addGuild, newBackend, signIn } from "./test.setup";

const HOUR = 60 * 60 * 1000;

beforeEach(() => {
  // Fake timers keep Otto's turn (a scheduled Claude call) from running.
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-10T18:00:00Z"));
  vi.stubEnv("OTTO_OWNER_DISCORD_ID", "owner");
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

type Backend = ReturnType<typeof newBackend>;

async function manager(t: Backend, discordId = "1000") {
  const signedIn = await signIn(t, { discordId });
  await t.run((ctx) =>
    ctx.db.insert("permissionCache", {
      guildId: "g1",
      discordId,
      isMember: true,
      canManage: true,
      isAdmin: false,
      checkedAt: Date.now(),
    }),
  );
  return signedIn.as;
}

async function setLimit(t: Backend, value: number) {
  await t.run((ctx) =>
    ctx.db.insert("limitOverrides", {
      key: "agentConversationsPerDay",
      guildId: "g1",
      value,
      updatedBy: "staff",
      updatedAt: Date.now(),
    }),
  );
}

/** A conversation someone else started `ago` ms back. */
async function startedAgo(t: Backend, ago: number) {
  const at = Date.now() - ago;
  await t.run((ctx) =>
    ctx.db.insert("agentConversations", {
      guildId: "g1",
      userId: "2000",
      source: "dashboard",
      status: "closed",
      messages: [{ role: "user", text: "a tracker" }],
      questions: 0,
      createdAt: at,
      updatedAt: at,
    }),
  );
}

test("current counts the server's conversations in the last 24 hours", async () => {
  const t = newBackend();
  await addGuild(t);
  const as = await manager(t);
  await setLimit(t, 5);
  await startedAgo(t, 25 * HOUR); // Too old to count.
  await startedAgo(t, 3 * HOUR);

  const before = await as.query(api.agent.current, { guildId: "g1" });
  expect(before).toMatchObject({ conversation: null, perDay: 5, usedToday: 1, nextAt: null, available: true });

  const id = await as.mutation(api.agent.start, { guildId: "g1", text: "count gg in #general" });
  const after = await as.query(api.agent.current, { guildId: "g1" });
  expect(after.usedToday).toBe(2);
  expect(after.conversation?._id).toBe(id);
  expect(after.conversation?.status).toBe("thinking");

  // Closing it ends the conversation, but it still counts for the day.
  await as.mutation(api.agent.close, { guildId: "g1", conversationId: id });
  const closed = await as.query(api.agent.current, { guildId: "g1" });
  expect(closed.conversation).toBeNull();
  expect(closed.usedToday).toBe(2);
});

test("at the limit, the dashboard gets when the next one can start, in words", async () => {
  const t = newBackend();
  await addGuild(t);
  const as = await manager(t);
  await setLimit(t, 2);
  await startedAgo(t, 4 * HOUR);
  await startedAgo(t, 1 * HOUR);

  const data = await as.query(api.agent.current, { guildId: "g1" });
  expect(data.usedToday).toBe(2);
  expect(data.nextAt).toBe(Date.now() + 20 * HOUR);

  await expect(as.mutation(api.agent.start, { guildId: "g1", text: "a tracker" })).rejects.toThrow(
    "The next one can start in about 20 hours.",
  );
});

test("Otto's owner has no limit", async () => {
  const t = newBackend();
  await addGuild(t);
  const as = await manager(t, "owner");
  await setLimit(t, 1);
  await startedAgo(t, HOUR);

  const data = await as.query(api.agent.current, { guildId: "g1" });
  expect(data.perDay).toBeNull();
  expect(data.nextAt).toBeNull();
  await as.mutation(api.agent.start, { guildId: "g1", text: "a tracker" });
});

test("without a Claude key, Ask Otto says it isn't set up", async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  const t = newBackend();
  await addGuild(t);
  const as = await manager(t);

  expect((await as.query(api.agent.current, { guildId: "g1" })).available).toBe(false);
  await expect(as.mutation(api.agent.start, { guildId: "g1", text: "a tracker" })).rejects.toThrow(
    "Ask Otto isn't set up on this bot.",
  );
});
