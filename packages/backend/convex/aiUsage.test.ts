/**
 * What Otto spends on Claude: each call's cost, monthly totals in Chicago
 * months, one DM to the owner at 70% of the budget, and the model and effort
 * staff pick for feedback write-ups and AI answers.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { costOf, spendMonth } from "./lib/aiCost";
import { addGuild, newBackend, signIn } from "./test.setup";

const SECRET = "test-bot-secret";
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-10T18:00:00Z"));
  vi.stubEnv("BOT_SECRET", SECRET);
  vi.stubEnv("DISCORD_BOT_TOKEN", "test-token");
  vi.stubEnv("OTTO_OWNER_DISCORD_ID", "owner");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Backend = ReturnType<typeof newBackend>;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

/** Fake Discord and Claude. Returns the DMs Otto sent and what Claude was asked. */
function fakeApis() {
  const dms: { recipient: string; content: string }[] = [];
  const claudeRequests: { model: string; output_config: { effort: string } }[] = [];
  let recipient = "";
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const body = init.body ? JSON.parse(String(init.body)) : {};
    if (url.includes("anthropic.com")) {
      claudeRequests.push(body);
      return json({
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: body.model,
        content: [{ type: "text", text: JSON.stringify({ chatting: false, heat: "calm", lines: [], take: "none", votes: [], tally: [], reply: "Ask a moderator about roles." }) }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 2000, output_tokens: 100 },
      });
    }
    const path = url.replace("https://discord.com/api/v10", "");
    if (path === "/users/@me/channels") {
      recipient = body.recipient_id;
      return json({ id: "dm-channel" });
    }
    if (path === "/channels/dm-channel/messages") {
      dms.push({ recipient, content: body.content });
      return json({ id: `m${dms.length}` });
    }
    return new Response("not faked", { status: 500 });
  });
  return { dms, claudeRequests };
}

/** One Opus call costing $0.50 (25,000 output tokens at $20 a million). */
async function spendHalfADollar(t: Backend) {
  await t.mutation(internal.aiUsage.record, {
    feature: "aiAnswer",
    model: "claude-opus-5-5",
    guildId: "g1",
    inputTokens: 0,
    outputTokens: 25_000,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

async function signInOwner(t: Backend) {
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

test("prices per million tokens, with cache reads at 10% and writes at 125% of input", () => {
  const million = { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 };
  expect(costOf("claude-opus-5-5", million)).toBeCloseTo(4);
  expect(costOf("claude-sonnet-5-5", million)).toBeCloseTo(2);
  expect(costOf("claude-haiku-5-5", million)).toBeCloseTo(0.1);
  const out = { input: 0, output: 1_000_000, cacheRead: 0, cacheWrite: 0 };
  expect(costOf("claude-opus-5-5", out)).toBeCloseTo(20);
  expect(costOf("claude-sonnet-5-5", out)).toBeCloseTo(10);
  expect(costOf("claude-haiku-5-5", out)).toBeCloseTo(0.5);
  expect(costOf("claude-sonnet-5-5", { input: 0, output: 0, cacheRead: 1_000_000, cacheWrite: 0 })).toBeCloseTo(0.2);
  expect(costOf("claude-sonnet-5-5", { input: 0, output: 0, cacheRead: 0, cacheWrite: 1_000_000 })).toBeCloseTo(2.5);
});

test("months are calendar months in Chicago", () => {
  // 03:00 UTC on December 1 is still November 30 in Chicago.
  expect(spendMonth(Date.parse("2026-12-01T03:00:00Z"))).toBe("2026-11");
  expect(spendMonth(Date.parse("2026-12-01T07:00:00Z"))).toBe("2026-12");
  expect(spendMonth(Date.parse("2027-01-01T05:30:00Z"))).toBe("2026-12");
});

test("calls add up per month, feature and model", async () => {
  const t = newBackend();
  fakeApis();
  await spendHalfADollar(t);
  await spendHalfADollar(t);
  const rows = await t.run((ctx) => ctx.db.query("aiSpendMonthly").collect());
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ month: "2026-12", feature: "aiAnswer", model: "claude-opus-5-5", calls: 2, outputTokens: 50_000 });
  expect(rows[0].cost).toBeCloseTo(1);
  expect(await t.run((ctx) => ctx.db.query("aiCalls").collect())).toHaveLength(2);
});

test("the owner gets one DM the first time a month passes 70% of the budget", async () => {
  const t = newBackend();
  const { dms } = fakeApis();
  await t.run((ctx) => ctx.db.insert("aiSettings", { monthlyBudget: 1 }));

  await spendHalfADollar(t); // 50%
  expect(dms).toHaveLength(0);
  await spendHalfADollar(t); // 100%
  expect(dms).toHaveLength(1);
  expect(dms[0].recipient).toBe("owner");
  expect(dms[0].content).toContain("$1.00 on AI this month, 100% of the $1.00 monthly budget");
  await spendHalfADollar(t); // Still this month: no second DM.
  expect(dms).toHaveLength(1);

  // A new month in Chicago starts over.
  vi.setSystemTime(new Date("2027-01-01T07:00:00Z"));
  await spendHalfADollar(t);
  expect(dms).toHaveLength(1);
  await spendHalfADollar(t);
  expect(dms).toHaveLength(2);
});

test("no budget, no alert", async () => {
  const t = newBackend();
  const { dms } = fakeApis();
  for (let i = 0; i < 4; i++) await spendHalfADollar(t);
  expect(dms).toHaveLength(0);
});

test("staff pick models and the budget; a new budget can alert again", async () => {
  const t = newBackend();
  const { dms } = fakeApis();
  const owner = await signInOwner(t);

  const before = await owner.as.query(api.staff.aiSettingsView, {});
  expect(before.features).toEqual([
    expect.objectContaining({ feature: "feedbackWriteUp", model: "claude-haiku-5-5", effort: "low" }),
    expect.objectContaining({ feature: "aiAnswer", model: "claude-haiku-5-5", effort: "low" }),
  ]);
  expect(before.monthlyBudget).toBeNull();

  await owner.as.mutation(api.staff.setAiChoice, { feature: "aiAnswer", model: "claude-sonnet-5-5", effort: "medium" });
  await owner.as.mutation(api.staff.setAiBudget, { monthlyBudget: 1 });
  await expect(owner.as.mutation(api.staff.setAiBudget, { monthlyBudget: 0 })).rejects.toThrow(/above \$0/);
  await expect(owner.as.mutation(api.staff.setAiBudget, { monthlyBudget: -5 })).rejects.toThrow(/above \$0/);

  await spendHalfADollar(t);
  await spendHalfADollar(t);
  expect(dms).toHaveLength(1);

  // Raising the budget lets it alert at 70% of the new one.
  await owner.as.mutation(api.staff.setAiBudget, { monthlyBudget: 2 });
  await spendHalfADollar(t); // $1.50 of $2: 75%.
  expect(dms).toHaveLength(2);

  const after = await owner.as.query(api.staff.aiSettingsView, {});
  expect(after.features[1]).toMatchObject({ model: "claude-sonnet-5-5", effort: "medium" });
  expect(after.monthlyBudget).toBe(2);
  expect(after.spent).toBeCloseTo(1.5);

  // Empty clears it.
  await owner.as.mutation(api.staff.setAiBudget, { monthlyBudget: null });
  expect((await owner.as.query(api.staff.aiSettingsView, {})).monthlyBudget).toBeNull();

  const spend = await owner.as.query(api.staff.aiSpend, {});
  expect(spend).toMatchObject({ month: "2026-12", budget: null, lastMonthTotal: 0 });
  expect(spend.total).toBeCloseTo(1.5);
  expect(spend.rows).toEqual([expect.objectContaining({ label: "AI answers", model: "claude-opus-5-5", calls: 3 })]);

  const log = await t.run((ctx) => ctx.db.query("staffAudit").collect());
  expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(["ai.model", "ai.budget"]));
});

test("people who aren't staff can't change AI models or the budget", async () => {
  const t = newBackend();
  const someone = await signIn(t, { discordId: "1000" });
  await expect(
    someone.as.mutation(api.staff.setAiChoice, { feature: "aiAnswer", model: "claude-opus-5-5", effort: "high" }),
  ).rejects.toThrow(/staff/);
  await expect(someone.as.mutation(api.staff.setAiBudget, { monthlyBudget: 10 })).rejects.toThrow(/staff/);
  await expect(someone.as.query(api.staff.aiSpend, {})).rejects.toThrow(/staff/);
});

test("only the owner can change AI models or the budget; other staff can see them", async () => {
  const t = newBackend();
  const owner = await signInOwner(t);
  const staffer = await signIn(t, { discordId: "2000" });
  await t.run((ctx) =>
    ctx.db.insert("staff", {
      userId: staffer.userId,
      discordId: "2000",
      email: "staffer@example.com",
      passwordSet: true,
      addedBy: "owner",
      addedAt: 0,
    }),
  );

  const seen = await staffer.as.query(api.staff.aiSettingsView, {});
  expect(seen.canEdit).toBe(false);
  expect(seen.features[1]).toMatchObject({ feature: "aiAnswer", model: "claude-haiku-5-5", effort: "low" });
  expect((await owner.as.query(api.staff.aiSettingsView, {})).canEdit).toBe(true);

  await expect(
    staffer.as.mutation(api.staff.setAiChoice, { feature: "aiAnswer", model: "claude-opus-5-5", effort: "high" }),
  ).rejects.toThrow(/Only Otto's owner/);
  await expect(staffer.as.mutation(api.staff.setAiBudget, { monthlyBudget: 10 })).rejects.toThrow(/Only Otto's owner/);

  const after = await staffer.as.query(api.staff.aiSettingsView, {});
  expect(after.features[1]).toMatchObject({ model: "claude-haiku-5-5", effort: "low" });
  expect(after.monthlyBudget).toBeNull();
  expect(await t.run((ctx) => ctx.db.query("staffAudit").collect())).toEqual([]);
});

test("staff see whether AI is set up on this bot", async () => {
  const t = newBackend();
  const owner = await signInOwner(t);
  expect((await owner.as.query(api.staff.aiSettingsView, {})).available).toBe(false);
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
  expect((await owner.as.query(api.staff.aiSettingsView, {})).available).toBe(true);
});

test("AI answers use the model staff picked, and their usage is recorded", async () => {
  const t = newBackend();
  await addGuild(t);
  await t.run(async (ctx) => {
    const guild = await ctx.db.query("guilds").first();
    await ctx.db.patch(guild!._id, { aiAnswers: true });
  });
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
  const { claudeRequests } = fakeApis();
  const ask = (userId: string) =>
    t.action(api.replies.answer, {
      secret: SECRET,
      guildId: "g1",
      channelName: "general",
      userId,
      askerName: "Sam",
      question: "how do I get the artist role?",
      recent: [],
    });

  expect(await ask("u1")).toEqual({ kind: "ai", text: "Ask a moderator about roles.", effort: "low" });
  expect(claudeRequests[0]).toMatchObject({ model: "claude-haiku-5-5", output_config: { effort: "low" } });

  await t.run((ctx) => ctx.db.insert("aiSettings", { aiAnswer: { model: "claude-opus-5-5", effort: "high" } }));
  await ask("u2");
  expect(claudeRequests[1]).toMatchObject({ model: "claude-opus-5-5", output_config: { effort: "high" } });

  const calls = await t.run((ctx) => ctx.db.query("aiCalls").collect());
  expect(calls.map((c) => [c.feature, c.model, c.guildId])).toEqual([
    ["aiAnswer", "claude-haiku-5-5", "g1"],
    ["aiAnswer", "claude-opus-5-5", "g1"],
  ]);
  // Opus: 2,000 in at $4 and 100 out at $20 a million.
  expect(calls[1].cost).toBeCloseTo((2000 * 4 + 100 * 20) / 1_000_000, 12);
});
