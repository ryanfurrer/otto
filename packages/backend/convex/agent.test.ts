/**
 * Ask Otto's live alert drafts and the server's default live alert channel.
 * Claude and Discord are stubbed: `agentStep` returns a canned step, and
 * `fetchGuildResources` returns a small server.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { internal } from "./_generated/api";
import type { AgentContext, AgentStep } from "./lib/agent";
import type { GuildResources } from "./lib/discord";
import { addGuild, newBackend } from "./test.setup";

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
