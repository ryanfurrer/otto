/**
 * Ask Otto: picking up the latest conversation on the dashboard, the server's
 * daily limit as the page shows it ("2 of 20 today"), and live alert drafts with
 * the server's default live alert channel. Claude and Discord are stubbed:
 * `agentStep` returns a canned step, and `fetchGuildResources` returns a small server.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { AgentContext, AgentStep } from "./lib/agent";
import type { GuildResources } from "./lib/discord";
import { addGuild, newBackend, signIn } from "./test.setup";

const mocks = vi.hoisted(() => ({ agentStep: vi.fn(), fetchGuildResources: vi.fn() }));
vi.mock("./lib/agent", async (original) => ({
  ...(await original<typeof import("./lib/agent")>()),
  agentStep: mocks.agentStep,
}));
vi.mock("./lib/discord", async (original) => ({
  ...(await original<typeof import("./lib/discord")>()),
  fetchGuildResources: mocks.fetchGuildResources,
}));

type Backend = ReturnType<typeof newBackend>;

const HOUR = 60 * 60 * 1000;

const LIVE = "111111111111111111";
const GENERAL = "222222222222222222";
const LOCKED = "333333333333333333";
const GONE = "444444444444444444";

const channel = (id: string, name: string, postable = true) => ({
  id,
  name,
  type: 0,
  parentId: null,
  position: 0,
  postable,
});

const resources: GuildResources = {
  channels: [channel(LIVE, "live"), channel(GENERAL, "general"), channel(LOCKED, "locked", false)],
  allChannels: [],
  roles: [],
  emojis: [],
} as unknown as GuildResources;

/** Claude's answer: a live alert draft posting in `channel` ("" for none). */
const alertStep = (channel: string): AgentStep => ({
  action: "draft",
  message: "Here's the live alert.",
  choices: [],
  tracker: null,
  alert: { url: "https://twitch.tv/someone", channel, ping_roles: [] },
  summary: null,
});

beforeEach(() => {
  mocks.fetchGuildResources.mockResolvedValue(resources);
});
afterEach(() => {
  vi.clearAllMocks();
});

/** A server with `liveAlertChannelId` as its default, and a conversation waiting on Otto. */
async function setUp(liveAlertChannelId?: string) {
  const t = newBackend();
  await addGuild(t);
  const conversationId = await t.run(async (ctx) => {
    const guild = (await ctx.db
      .query("guilds")
      .withIndex("by_guildId", (q) => q.eq("guildId", "g1"))
      .unique())!;
    await ctx.db.patch(guild._id, { liveAlertChannelId });
    return await ctx.db.insert("agentConversations", {
      guildId: "g1",
      userId: "42",
      source: "dashboard",
      status: "thinking",
      messages: [{ role: "user", text: "Alert us when someone goes live on Twitch" }],
      questions: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  });
  return { t, conversationId };
}

async function runStep(t: Backend, conversationId: Awaited<ReturnType<typeof setUp>>["conversationId"]) {
  await t.action(internal.agent.step, { conversationId });
  return (await t.run((ctx) => ctx.db.get(conversationId)))!;
}

const contexts = () => mocks.agentStep.mock.calls.map(([context]) => context as AgentContext);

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

describe("the daily limit on the dashboard", () => {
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
});

describe("live alert drafts and the default channel", () => {
  test("a live alert draft with no channel posts in the server's default", async () => {
    const { t, conversationId } = await setUp(LIVE);
    mocks.agentStep.mockResolvedValue(alertStep(""));

    const c = await runStep(t, conversationId);
    expect(c.status).toBe("draft");
    expect(c.draft).toEqual({ kind: "alert", url: "https://twitch.tv/someone", channelId: LIVE, pingRoleIds: [] });
    // Otto is told about the default, so it doesn't ask where alerts post.
    expect(contexts()[0]!.liveAlertChannel).toBe("live");
  });

  test("a channel the person names wins over the default", async () => {
    const { t, conversationId } = await setUp(LIVE);
    mocks.agentStep.mockResolvedValue(alertStep("general"));

    const c = await runStep(t, conversationId);
    expect(c.draft).toMatchObject({ kind: "alert", channelId: GENERAL });
  });

  test("with no default, a draft with no channel asks for one", async () => {
    const { t, conversationId } = await setUp();
    mocks.agentStep.mockResolvedValue(alertStep(""));

    const c = await runStep(t, conversationId);
    expect(c.status).toBe("asking");
    expect(c.draft).toBeUndefined();
    expect(c.messages.at(-1)).toEqual({ role: "otto", text: "Pick a channel to post in." });
    expect(contexts()[0]!.liveAlertChannel).toBeUndefined();
    // The retry tells Otto what was missing.
    expect(contexts()[1]!.correction).toBe("Pick a channel to post in.");
  });

  test("a deleted default counts as no default", async () => {
    const { t, conversationId } = await setUp(GONE);
    mocks.agentStep.mockResolvedValue(alertStep(""));

    const c = await runStep(t, conversationId);
    expect(c.status).toBe("asking");
    expect(c.draft).toBeUndefined();
    expect(contexts()[0]!.liveAlertChannel).toBeUndefined();
  });

  test("a default Otto can't post in counts as no default", async () => {
    const { t, conversationId } = await setUp(LOCKED);
    mocks.agentStep.mockResolvedValue(alertStep(""));

    const c = await runStep(t, conversationId);
    expect(c.status).toBe("asking");
    expect(c.draft).toBeUndefined();
    expect(contexts()[0]!.liveAlertChannel).toBeUndefined();
  });
});
