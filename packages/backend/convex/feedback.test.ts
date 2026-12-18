/**
 * Claude's write-ups of feedback: off until the server turns them on and staff
 * set a daily cap, never more than the cap, and the person's own words always
 * reach Linear. Dashboard feedback is product support: always written up, up
 * to a per-person daily limit. Filed issues get their area as a Linear label.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { issueBody, issueTitle, kindLabels, type FeedbackKind, type FeedbackWriteUp } from "./lib/feedbackIssue";
import { DASHBOARD_WRITE_UPS_PER_DAY } from "./lib/limits";
import { addGuild, newBackend, signIn } from "./test.setup";

const SECRET = "test-bot-secret";
beforeEach(() => {
  vi.stubEnv("BOT_SECRET", SECRET);
  // Submitting schedules a send; fake timers keep it from racing the one each test runs.
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Backend = ReturnType<typeof newBackend>;

const quote = { authorName: "Sam", content: "the board is empty again", url: "https://discord.com/channels/g1/c1/m1" };

async function sendFeedback(
  t: Backend,
  fields: {
    messageId?: string;
    withQuote?: boolean;
    context?: number;
    botEvery?: number;
    userId?: string;
    kind?: FeedbackKind;
  } = {},
) {
  await t.mutation(api.feedback.submitFromBot, {
    secret: SECRET,
    guildId: "g1",
    userId: fields.userId ?? "42",
    userName: "Ryan",
    kind: fields.kind ?? "bug",
    note: "leaderboard broke",
    messageId: fields.messageId,
    quote: fields.withQuote ? quote : undefined,
    context: fields.context
      ? Array.from({ length: fields.context }, (_, i) => ({
          authorName: `P${i}`,
          content: `msg ${i} ${"x".repeat(500)}`,
          bot: fields.botEvery ? i % fields.botEvery === 0 : undefined,
        }))
      : undefined,
  });
  const rows = await t.run((ctx) => ctx.db.query("feedback").order("desc").take(1));
  return rows[0];
}

async function setCap(t: Backend, value: number) {
  await t.run((ctx) =>
    ctx.db.insert("limitOverrides", { key: "feedbackAiPerDay", value, updatedBy: "staff", updatedAt: 0 }),
  );
}

/** The server's Feedback write-ups switch. */
async function setSwitch(t: Backend, on: boolean, guildId = "g1") {
  await t.run(async (ctx) => {
    const guild = await ctx.db
      .query("guilds")
      .withIndex("by_guildId", (q) => q.eq("guildId", guildId))
      .unique();
    await ctx.db.patch(guild!._id, { feedbackWriteUps: on });
  });
}

/** Write-ups on: the server's switch and staff's daily cap. */
async function turnOn(t: Backend, cap: number) {
  await setSwitch(t, true);
  await setCap(t, cap);
}

const writeUp: FeedbackWriteUp = {
  title: "Leaderboard shows no one after a reset",
  summary: "The weekly board went empty after Monday's reset.",
  area: "Trackers and leaderboards",
  details: ["It happened on Monday", "Expected last week's points to stay on the all-time board"],
  questions: ["Which tracker?"],
};

test("context is kept only with a quoted message, capped", async () => {
  const t = newBackend();
  await addGuild(t);
  const plain = await sendFeedback(t, { context: 3 });
  expect(plain.context).toBeUndefined();

  const quoted = await sendFeedback(t, { messageId: "m1", withQuote: true, context: 12 });
  expect(quoted.context).toHaveLength(4);
  expect(quoted.context![0].authorName).toBe("P8"); // The latest 4, oldest first.
  expect(quoted.context![0].content).toHaveLength(400);
  expect(quoted.context![0]).not.toHaveProperty("bot");
});

test("context leaves out messages by bots", async () => {
  const t = newBackend();
  await addGuild(t);
  // P0, P3, P6 and P9 are bots.
  const f = await sendFeedback(t, { messageId: "m1", withQuote: true, context: 10, botEvery: 3 });
  expect(f.context!.map((m) => m.authorName)).toEqual(["P4", "P5", "P7", "P8"]);
});

test("write-ups are on by default, up to 25 a day", async () => {
  const t = newBackend();
  await addGuild(t);
  // No switch saved and no staff override.
  // Different people, since each person can send only 5 a day.
  for (let i = 0; i < 25; i++) {
    const f = await sendFeedback(t, { userId: `u${i}` });
    expect(await t.mutation(internal.feedback.claimWriteUp, { id: f._id })).toBe(true);
  }
  const over = await sendFeedback(t, { userId: "u25" });
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: over._id })).toBe(false);
});

test("staff can turn write-ups off with a cap of 0", async () => {
  const t = newBackend();
  await addGuild(t);
  await setCap(t, 0);
  const f = await sendFeedback(t);
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: f._id })).toBe(false);
  expect((await t.run((ctx) => ctx.db.get(f._id)))!.writeUpAt).toBeUndefined();
});

test("a server can turn write-ups off", async () => {
  const t = newBackend();
  await addGuild(t);
  await setSwitch(t, false);
  const f = await sendFeedback(t);
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: f._id })).toBe(false);
  await setSwitch(t, true);
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: f._id })).toBe(true);
  // Turned off again before it's written: no write-up.
  await setSwitch(t, false);
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: f._id })).toBe(false);
});

/** Feedback from the dashboard's Send feedback item, with no server unless `guildId`. */
async function dashboardFeedback(t: Backend, fields: { userId?: string; guildId?: string } = {}) {
  return await t.run((ctx) =>
    ctx.db.insert("feedback", {
      userId: fields.userId ?? "42",
      userName: "Ryan",
      guildId: fields.guildId,
      source: "dashboard",
      kind: "idea",
      note: "dark mode",
      state: "waiting",
      createdAt: Date.now(),
    }),
  );
}

test("dashboard feedback gets a write-up with no server switch and the cap at 0", async () => {
  const t = newBackend();
  await addGuild(t);
  const { as } = await signIn(t);
  await as.mutation(api.feedback.submitFromDashboard, { kind: "idea", note: "dark mode" });
  const f = (await t.run((ctx) => ctx.db.query("feedback").first()))!;
  expect(f.guildId).toBeUndefined();
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: f._id })).toBe(true);

  // From a server's pages too, with that server's switch off: it's product support.
  const fromServerPage = await dashboardFeedback(t, { guildId: "g1" });
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: fromServerPage })).toBe(true);
});

test("dashboard write-ups don't use up the servers' daily cap", async () => {
  const t = newBackend();
  await addGuild(t);
  await turnOn(t, 1);
  for (let i = 0; i < 3; i++) {
    expect(await t.mutation(internal.feedback.claimWriteUp, { id: await dashboardFeedback(t) })).toBe(true);
  }
  const fromServer = await sendFeedback(t);
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: fromServer._id })).toBe(true);
  // The server cap of 1 is now used, but dashboard feedback still gets one.
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: (await sendFeedback(t))._id })).toBe(false);
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: await dashboardFeedback(t) })).toBe(true);
});

test(`dashboard write-ups stop at ${DASHBOARD_WRITE_UPS_PER_DAY} a day per person`, async () => {
  const t = newBackend();
  for (let i = 0; i < DASHBOARD_WRITE_UPS_PER_DAY; i++) {
    expect(await t.mutation(internal.feedback.claimWriteUp, { id: await dashboardFeedback(t) })).toBe(true);
  }
  const over = await dashboardFeedback(t);
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: over })).toBe(false);
  expect((await t.run((ctx) => ctx.db.get(over)))!.writeUpAt).toBeUndefined();
  // Someone else still gets theirs.
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: await dashboardFeedback(t, { userId: "43" }) })).toBe(
    true,
  );
  // And a day later, so do they.
  vi.advanceTimersByTime(24 * 60 * 60 * 1000 + 1);
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: await dashboardFeedback(t) })).toBe(true);
});

test("over the limit, dashboard feedback is still filed, just without a write-up", async () => {
  const t = newBackend();
  for (let i = 0; i < DASHBOARD_WRITE_UPS_PER_DAY; i++) {
    await t.mutation(internal.feedback.claimWriteUp, { id: await dashboardFeedback(t) });
  }
  const over = await dashboardFeedback(t);
  linearEnv();
  const { created, claudeRequests } = fakeApis("ok");
  await t.action(internal.feedback.send, { id: over });
  expect(claudeRequests).toHaveLength(0);
  expect(created).toHaveLength(1);
  expect(created[0].title).toBe("dark mode");
  expect((await t.run((ctx) => ctx.db.get(over)))!.state).toBe("sent");
});

test("a dashboard write-up is recorded in AI usage, not against a server", async () => {
  const t = newBackend();
  await addGuild(t);
  linearEnv();
  const id = await dashboardFeedback(t, { guildId: "g1" });
  const { created } = fakeApis("ok");
  await t.action(internal.feedback.send, { id });
  expect(created[0].title).toBe(writeUp.title);
  const calls = await t.run((ctx) => ctx.db.query("aiCalls").collect());
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ feature: "feedbackWriteUp", model: "claude-haiku-5-5" });
  expect(calls[0].guildId).toBeUndefined();
  const monthly = await t.run((ctx) => ctx.db.query("aiSpendMonthly").collect());
  expect(monthly.reduce((sum, m) => sum + m.cost, 0)).toBeCloseTo(calls[0].cost, 12);
});

test("the server switch shows in settings, saves and is audited", async () => {
  const t = newBackend();
  await addGuild(t);
  const { as, discordId } = await signIn(t);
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
  // On by default.
  expect((await as.query(api.guilds.getSettings, { guildId: "g1" })).feedbackWriteUps).toBe(true);
  await as.mutation(api.guilds.updateSettings, { guildId: "g1", feedbackWriteUps: false });
  expect((await as.query(api.guilds.getSettings, { guildId: "g1" })).feedbackWriteUps).toBe(false);
  await as.mutation(api.guilds.updateSettings, { guildId: "g1", feedbackWriteUps: true });
  expect((await as.query(api.guilds.getSettings, { guildId: "g1" })).feedbackWriteUps).toBe(true);
  const log = await t.run((ctx) => ctx.db.query("auditLog").collect());
  expect(log.some((l) => l.details?.includes("feedback write-ups → off"))).toBe(true);
  expect(log.some((l) => l.details?.includes("feedback write-ups → on"))).toBe(true);
});

test("no more write-ups than the cap in a day", async () => {
  const t = newBackend();
  await addGuild(t);
  await turnOn(t, 2);
  const ids: Id<"feedback">[] = [];
  for (let i = 0; i < 3; i++) ids.push((await sendFeedback(t))._id);

  expect(await t.mutation(internal.feedback.claimWriteUp, { id: ids[0] })).toBe(true);
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: ids[1] })).toBe(true);
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: ids[2] })).toBe(false);
  // A retry of one already counted doesn't count again...
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: ids[0] })).toBe(true);
  // ...and once its write-up is saved, it's never asked for again.
  await t.mutation(internal.feedback.saveWriteUp, { id: ids[0], writeUp });
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: ids[0] })).toBe(false);
});

test("filing clears the text, the context and the write-up", async () => {
  const t = newBackend();
  await addGuild(t);
  await turnOn(t, 1);
  const f = await sendFeedback(t, { messageId: "m1", withQuote: true, context: 2 });
  await t.mutation(internal.feedback.claimWriteUp, { id: f._id });
  await t.mutation(internal.feedback.saveWriteUp, { id: f._id, writeUp });
  await t.mutation(internal.feedback.markSent, { id: f._id, linearUrl: "https://linear.app/x" });
  const after = (await t.run((ctx) => ctx.db.get(f._id)))!;
  expect(after).toMatchObject({ state: "sent", note: "" });
  expect(after.quote).toBeUndefined();
  expect(after.context).toBeUndefined();
  expect(after.writeUp).toBeUndefined();
  expect(after.writeUpAt).toBeTypeOf("number"); // Still counts toward today's cap.
});

test("the issue keeps their own words under Claude's write-up", () => {
  const f = { kind: "bug" as const, note: "leaderboard broke", quote, userName: "Ryan", userId: "42", source: "discord" };
  const body = issueBody(f, "Test Server", writeUp);
  expect(body).toContain("The weekly board went empty");
  expect(body).toContain("**Area:** Trackers and leaderboards");
  expect(body).toContain("- Which tracker?");
  const theirs = body.indexOf("**What they sent**");
  expect(theirs).toBeGreaterThan(body.indexOf("**Details**"));
  expect(body.indexOf("leaderboard broke")).toBeGreaterThan(theirs);
  expect(body).toContain("> the board is empty again");
  expect(issueTitle(f, writeUp)).toBe(writeUp.title);

  // Without a write-up it's the plain issue, as before.
  const plain = issueBody(f, "Test Server");
  expect(plain).not.toContain("What they sent");
  expect(issueTitle(f)).toBe("leaderboard broke");
});

type FakeOptions = {
  /** The team's labels in Linear. */
  labels?: { id: string; name: string }[];
  /** Linear refuses an issue with this label id (a label that was deleted). */
  rejectLabel?: string;
  /** The area Claude picks. */
  area?: string;
};

/** Fake Claude and Linear: what Linear was asked to create, labels it made, and what Claude was asked. */
function fakeApis(claude: "ok" | "error", options: FakeOptions = {}) {
  const created: { title: string; description: string; labelIds?: string[] }[] = [];
  const madeLabels: { teamId: string; name: string }[] = [];
  const claudeRequests: { model: string; output_config: { effort: string } }[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (url.includes("anthropic.com")) {
      claudeRequests.push(body);
      if (claude === "error") return json({ type: "error", error: { type: "invalid_request_error", message: "no" } }, 400);
      return json({
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: body.model,
        content: [{ type: "text", text: JSON.stringify({ ...writeUp, area: options.area ?? writeUp.area }) }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 100, cache_creation_input_tokens: 40 },
      });
    }
    if (body.query.includes("issueLabelCreate")) {
      madeLabels.push(body.variables.input);
      return json({ data: { issueLabelCreate: { success: true, issueLabel: { id: `label-${madeLabels.length}` } } } });
    }
    if (body.query.includes("labels")) return json({ data: { team: { labels: { nodes: options.labels ?? [] } } } });
    const issue = body.variables.input;
    if (options.rejectLabel && issue.labelIds?.includes(options.rejectLabel)) {
      return json({ errors: [{ message: "Entity not found: label" }] });
    }
    created.push(issue);
    return json({ data: { issueCreate: { success: true, issue: { url: "https://linear.app/i/1" } } } });
  });
  return { created, madeLabels, claudeRequests };
}

function linearEnv() {
  vi.stubEnv("LINEAR_API_KEY", "lin-test");
  vi.stubEnv("LINEAR_TEAM_ID", "team");
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
}

test("with the cap on, the filed issue has Claude's write-up", async () => {
  const t = newBackend();
  await addGuild(t);
  await turnOn(t, 5);
  const f = await sendFeedback(t);
  linearEnv();
  const { created } = fakeApis("ok");
  await t.action(internal.feedback.send, { id: f._id });
  expect(created).toHaveLength(1);
  expect(created[0].title).toBe(writeUp.title);
  expect(created[0].description).toContain("**What they sent**");
  expect((await t.run((ctx) => ctx.db.get(f._id)))!.state).toBe("sent");
});

test("if Claude fails, it's filed anyway, as they wrote it", async () => {
  const t = newBackend();
  await addGuild(t);
  await turnOn(t, 5);
  const f = await sendFeedback(t);
  linearEnv();
  const { created } = fakeApis("error");
  await t.action(internal.feedback.send, { id: f._id });
  expect(created).toHaveLength(1);
  expect(created[0].title).toBe("leaderboard broke");
  expect(created[0].description).not.toContain("What they sent");
});

test("write-ups use Haiku at low effort until staff pick another", async () => {
  const t = newBackend();
  await addGuild(t);
  await turnOn(t, 5);
  linearEnv();
  const first = await sendFeedback(t);
  const apis = fakeApis("ok");
  await t.action(internal.feedback.send, { id: first._id });
  expect(apis.claudeRequests[0]).toMatchObject({ model: "claude-haiku-5-5", output_config: { effort: "low" } });

  await t.run((ctx) =>
    ctx.db.insert("aiSettings", { feedbackWriteUp: { model: "claude-sonnet-5-5", effort: "medium" } }),
  );
  const second = await sendFeedback(t);
  await t.action(internal.feedback.send, { id: second._id });
  expect(apis.claudeRequests[1]).toMatchObject({ model: "claude-sonnet-5-5", output_config: { effort: "medium" } });
  // Never the settings the rules forbid.
  for (const request of apis.claudeRequests) {
    expect(request).not.toHaveProperty("temperature");
    expect(request).not.toHaveProperty("thinking");
  }
});

test("a write-up's tokens and cost are recorded", async () => {
  const t = newBackend();
  await addGuild(t);
  await turnOn(t, 5);
  linearEnv();
  const f = await sendFeedback(t);
  fakeApis("ok");
  await t.action(internal.feedback.send, { id: f._id });
  const calls = await t.run((ctx) => ctx.db.query("aiCalls").collect());
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({
    feature: "feedbackWriteUp",
    model: "claude-haiku-5-5",
    guildId: "g1",
    inputTokens: 1000,
    outputTokens: 200,
    cacheReadTokens: 100,
    cacheWriteTokens: 40,
  });
  // Haiku: $0.10 in, $0.50 out per million; cache reads 10% and writes 125% of input.
  expect(calls[0].cost).toBeCloseTo((1000 * 0.1 + 200 * 0.5 + 100 * 0.01 + 40 * 0.125) / 1_000_000, 12);
});

test("the area becomes a Linear label, made once and then cached", async () => {
  const t = newBackend();
  await addGuild(t);
  await turnOn(t, 5);
  linearEnv();
  const apis = fakeApis("ok", { labels: [{ id: "bug-label", name: "Bug" }] });

  const first = await sendFeedback(t);
  await t.action(internal.feedback.send, { id: first._id });
  expect(apis.madeLabels).toEqual([{ teamId: "team", name: "Trackers and leaderboards" }]);
  expect(apis.created[0].labelIds).toEqual(["bug-label", "label-1"]);

  const second = await sendFeedback(t);
  await t.action(internal.feedback.send, { id: second._id });
  expect(apis.madeLabels).toHaveLength(1);
  expect(apis.created[1].labelIds).toEqual(["bug-label", "label-1"]);
  const cached = await t.run((ctx) => ctx.db.query("linearLabels").collect());
  expect(cached).toMatchObject([{ teamId: "team", name: "trackers and leaderboards", labelId: "label-1" }]);
});

test("an area label the team already has is used, not made again", async () => {
  const t = newBackend();
  await addGuild(t);
  await turnOn(t, 5);
  linearEnv();
  const apis = fakeApis("ok", { labels: [{ id: "area-label", name: "trackers and Leaderboards" }] });
  const f = await sendFeedback(t);
  await t.action(internal.feedback.send, { id: f._id });
  expect(apis.madeLabels).toHaveLength(0);
  expect(apis.created[0].labelIds).toEqual(["area-label"]);
});

test("Other gets the team's Other label, like any area", async () => {
  const t = newBackend();
  await addGuild(t);
  await turnOn(t, 5);
  linearEnv();
  // The FB team's "Other" label.
  const other = "ed72a8ff-2b44-448f-914c-4c2196f090a6";
  const apis = fakeApis("ok", { area: "Other", labels: [{ id: other, name: "Other" }] });
  const f = await sendFeedback(t);
  await t.action(internal.feedback.send, { id: f._id });
  expect(apis.madeLabels).toHaveLength(0);
  expect(apis.created[0].labelIds).toEqual([other]);
  const cached = await t.run((ctx) => ctx.db.query("linearLabels").collect());
  expect(cached).toMatchObject([{ teamId: "team", name: "other", labelId: other }]);
});

test("a cached area label Linear no longer has is dropped, and the issue still goes in", async () => {
  const t = newBackend();
  await addGuild(t);
  await turnOn(t, 5);
  linearEnv();
  await t.run((ctx) =>
    ctx.db.insert("linearLabels", { teamId: "team", name: "trackers and leaderboards", labelId: "gone" }),
  );
  const apis = fakeApis("ok", { rejectLabel: "gone" });
  const f = await sendFeedback(t);
  await t.action(internal.feedback.send, { id: f._id });
  expect(apis.created).toHaveLength(1);
  expect(apis.created[0].labelIds).toBeUndefined();
  expect(await t.run((ctx) => ctx.db.query("linearLabels").collect())).toHaveLength(0);
  expect((await t.run((ctx) => ctx.db.get(f._id)))!.state).toBe("sent");
});

// ------------------------------------------------------------ Improvements (FB-90)

const TEAM_LABELS = [
  { id: "feature-label", name: "Feature" },
  { id: "improvement-label", name: "Improvement" },
  { id: "bug-label", name: "Bug" },
  { id: "feedback-label", name: "Feedback" },
  { id: "test-label", name: "Test" },
];

test("each kind maps to its own team label, plus the extra label", () => {
  expect(kindLabels(TEAM_LABELS, "idea")).toEqual(["feature-label"]);
  expect(kindLabels(TEAM_LABELS, "improvement")).toEqual(["improvement-label"]);
  expect(kindLabels(TEAM_LABELS, "bug")).toEqual(["bug-label"]);
  expect(kindLabels(TEAM_LABELS, "other")).toEqual(["feedback-label"]);
  expect(kindLabels(TEAM_LABELS, "improvement", "test")).toEqual(["improvement-label", "test-label"]);
  // A team that calls it "Enhancement" still gets it; one with neither gets no kind label.
  expect(kindLabels([{ id: "e", name: "Enhancement" }], "improvement")).toEqual(["e"]);
  expect(kindLabels([{ id: "f", name: "Feature" }], "improvement")).toEqual([]);
});

test("an improvement from Discord is filed with the Improvement label", async () => {
  const t = newBackend();
  await addGuild(t);
  const f = await sendFeedback(t, { kind: "improvement" });
  expect(f.kind).toBe("improvement");
  linearEnv();
  const apis = fakeApis("ok", { labels: TEAM_LABELS });
  await t.action(internal.feedback.send, { id: f._id });
  expect(apis.created[0].labelIds?.[0]).toBe("improvement-label");
  expect(apis.created[0].description).toContain("**Improvement** from Ryan");
});

test("the dashboard takes improvements too", async () => {
  const t = newBackend();
  const { as } = await signIn(t);
  await as.mutation(api.feedback.submitFromDashboard, { kind: "improvement", note: "faster leaderboards" });
  const rows = await t.run((ctx) => ctx.db.query("feedback").collect());
  expect(rows).toMatchObject([{ kind: "improvement", source: "dashboard", note: "faster leaderboards" }]);
});
