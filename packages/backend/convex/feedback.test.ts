/**
 * Claude's write-ups of feedback: off until the server turns them on and staff
 * set a daily cap, never more than the cap, and the person's own words always
 * reach Linear. Dashboard feedback is product support: always written up, up
 * to a per-person daily limit. Filed issues get their area as a Linear label.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { ISSUE_SAFETY_CEILING, capWriteUps, commentBody, issueBody, issueTitle, kindLabels, searchWords, type FeedbackKind, type FeedbackWriteUp } from "./lib/feedbackIssue";
import { DASHBOARD_WRITE_UPS_PER_DAY } from "./lib/limits";
import { addGuildWithAi, newBackend, signIn } from "./test.setup";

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
  await addGuildWithAi(t);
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
  await addGuildWithAi(t);
  // P0, P3, P6 and P9 are bots.
  const f = await sendFeedback(t, { messageId: "m1", withQuote: true, context: 10, botEvery: 3 });
  expect(f.context!.map((m) => m.authorName)).toEqual(["P4", "P5", "P7", "P8"]);
});

test("write-ups are on by default, up to 25 a day", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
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
  await addGuildWithAi(t);
  await setCap(t, 0);
  const f = await sendFeedback(t);
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: f._id })).toBe(false);
  expect((await t.run((ctx) => ctx.db.get(f._id)))!.writeUpAt).toBeUndefined();
});

test("a server can turn write-ups off", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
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
  await addGuildWithAi(t);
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
  await addGuildWithAi(t);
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
  await addGuildWithAi(t);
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
  await addGuildWithAi(t);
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
  // On with AI features.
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
  await addGuildWithAi(t);
  await turnOn(t, 2);
  const ids: Id<"feedback">[] = [];
  for (let i = 0; i < 3; i++) ids.push((await sendFeedback(t))._id);

  expect(await t.mutation(internal.feedback.claimWriteUp, { id: ids[0] })).toBe(true);
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: ids[1] })).toBe(true);
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: ids[2] })).toBe(false);
  // A retry of one already counted doesn't count again...
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: ids[0] })).toBe(true);
  // ...and once its write-up is saved, it's never asked for again.
  await t.mutation(internal.feedback.saveWriteUp, { id: ids[0], writeUps: [writeUp] });
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: ids[0] })).toBe(false);
});

test("filing clears the text, the context and the write-up", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 1);
  const f = await sendFeedback(t, { messageId: "m1", withQuote: true, context: 2 });
  await t.mutation(internal.feedback.claimWriteUp, { id: f._id });
  await t.mutation(internal.feedback.saveWriteUp, { id: f._id, writeUps: [writeUp] });
  await t.mutation(internal.feedback.markSent, { id: f._id, linearUrl: "https://linear.app/x" });
  const after = (await t.run((ctx) => ctx.db.get(f._id)))!;
  expect(after).toMatchObject({ state: "sent", note: "" });
  expect(after.quote).toBeUndefined();
  expect(after.context).toBeUndefined();
  expect(after.writeUp).toBeUndefined();
  expect(after.writeUps).toBeUndefined();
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
  /** Open issues the title search finds. */
  openIssues?: { id: string; identifier: string; title: string; url: string; description: string | null }[];
  /** What Claude answers when asked if it matches one: an identifier, "none", or an error. */
  match?: string;
  /** Linear fails the search. */
  searchFails?: boolean;
  /** Linear refuses the comment. */
  commentFails?: boolean;
  /** The issues Claude writes up, instead of the one `writeUp`. */
  drafts?: Record<string, unknown>[];
  /** Linear fails creating the next issue after this many were made, for one filing (its two tries). */
  failCreateAfter?: number;
  /** Linear refuses to link the issues. */
  relationFails?: boolean;
};

/** Fake Claude and Linear: what Linear was asked to create, labels it made, and what Claude was asked. */
function fakeApis(claude: "ok" | "error", options: FakeOptions = {}) {
  const created: { title: string; description: string; labelIds?: string[] }[] = [];
  const madeLabels: { teamId: string; name: string }[] = [];
  const claudeRequests: { model: string; max_tokens: number; system: string; output_config: { effort: string } }[] = [];
  const matchRequests: { model: string; messages: { content: string }[] }[] = [];
  const searches: { filter: { project?: unknown; team?: unknown; state: unknown; or: { title: { containsIgnoreCase: string } }[] } }[] = [];
  const comments: { issueId: string; body: string }[] = [];
  const relations: { issueId: string; relatedIssueId: string; type: string }[] = [];
  let createFailures = 0;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const body = JSON.parse(String(init?.body ?? "{}"));
    const reply = (text: string) =>
      json({
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: body.model,
        content: [{ type: "text", text }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 300, output_tokens: 10 },
      });
    // The duplicate check's output has a `match`.
    if (url.includes("anthropic.com") && body.output_config?.format?.schema?.properties?.match) {
      matchRequests.push(body);
      if (options.match === "error") return json({ type: "error", error: { type: "api_error", message: "no" } }, 400);
      return reply(JSON.stringify({ match: options.match ?? "none" }));
    }
    if (url.includes("anthropic.com")) {
      claudeRequests.push(body);
      if (claude === "error") return json({ type: "error", error: { type: "invalid_request_error", message: "no" } }, 400);
      return json({
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: body.model,
        content: [
          {
            type: "text",
            text: JSON.stringify({
              // What the structured output has: a list of issues, each with a kind and covers.
              issues: options.drafts ?? [{ ...writeUp, area: options.area ?? writeUp.area, kind: "bug", covers: [] }],
            }),
          },
        ],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 100, cache_creation_input_tokens: 40 },
      });
    }
    if (body.query.includes("issues(")) {
      searches.push(body.variables);
      if (options.searchFails) return json({ errors: [{ message: "search is down" }] });
      return json({ data: { issues: { nodes: options.openIssues ?? [] } } });
    }
    if (body.query.includes("commentCreate")) {
      if (options.commentFails) return json({ errors: [{ message: "Entity not found: issue" }] });
      comments.push(body.variables.input);
      return json({ data: { commentCreate: { success: true } } });
    }
    if (body.query.includes("issueLabelCreate")) {
      madeLabels.push(body.variables.input);
      return json({ data: { issueLabelCreate: { success: true, issueLabel: { id: `label-${madeLabels.length}` } } } });
    }
    if (body.query.includes("labels")) return json({ data: { team: { labels: { nodes: options.labels ?? [] } } } });
    if (body.query.includes("issueRelationCreate")) {
      if (options.relationFails) return json({ errors: [{ message: "Relation not allowed" }] });
      relations.push(body.variables.input);
      return json({ data: { issueRelationCreate: { success: true } } });
    }
    const issue = body.variables.input;
    if (options.rejectLabel && issue.labelIds?.includes(options.rejectLabel)) {
      return json({ errors: [{ message: "Entity not found: label" }] });
    }
    if (options.failCreateAfter === created.length && createFailures < 2) {
      createFailures++; // Twice: the second is the try without the area label.
      return json({ errors: [{ message: "Linear is down" }] });
    }
    created.push(issue);
    const n = created.length;
    return json({
      data: { issueCreate: { success: true, issue: { id: `issue-new-${n}`, identifier: `FB-${100 + n}`, url: `https://linear.app/i/${n}` } } },
    });
  });
  return { created, madeLabels, claudeRequests, matchRequests, searches, comments, relations };
}

function linearEnv() {
  vi.stubEnv("LINEAR_API_KEY", "lin-test");
  vi.stubEnv("LINEAR_TEAM_ID", "team");
  vi.stubEnv("LINEAR_PROJECT_ID", "otto");
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
}

test("with the cap on, the filed issue has Claude's write-up", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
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
  await addGuildWithAi(t);
  await turnOn(t, 5);
  const f = await sendFeedback(t);
  linearEnv();
  const { created } = fakeApis("error");
  await t.action(internal.feedback.send, { id: f._id });
  expect(created).toHaveLength(1);
  expect(created[0].title).toBe("leaderboard broke");
  expect(created[0].description).not.toContain("What they sent");
});

// ------------------------------------------------------------ lists split into several issues

const TEAM_LABELS_BY_KIND = [
  { id: "bug-label", name: "Bug" },
  { id: "idea-label", name: "Idea" },
];
const LIST_NOTE = "1. weekly board is empty after reset\n2. board also shows old names\n3. add a dark mode";
const boardDraft = {
  ...writeUp,
  kind: "bug",
  covers: ["weekly board is empty after reset", "board also shows old names"],
};
const darkDraft = {
  title: "Add a dark mode",
  kind: "idea",
  summary: "They want a dark theme.",
  area: "Dashboard",
  details: [],
  questions: [],
  covers: ["add a dark mode"],
};

async function sendList(t: Backend, note = LIST_NOTE) {
  const id = await t.mutation(api.feedback.submitFromBot, {
    secret: SECRET,
    guildId: "g1",
    userId: "42",
    userName: "Ryan",
    kind: "bug",
    note,
  });
  return id;
}

test("a list with two related items and one other is filed as two issues", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 5);
  linearEnv();
  const apis = fakeApis("ok", { drafts: [boardDraft, darkDraft], labels: TEAM_LABELS_BY_KIND });
  const id = await sendList(t);
  await t.action(internal.feedback.send, { id });

  // One call to Claude, no duplicate search, two issues.
  expect(apis.claudeRequests).toHaveLength(1);
  expect(apis.searches).toHaveLength(0);
  expect(apis.matchRequests).toHaveLength(0);
  expect(apis.created.map((c) => c.title)).toEqual([writeUp.title, "Add a dark mode"]);
  // Each has the kind Claude gave it, and its own area label.
  expect(apis.created[0].labelIds?.[0]).toBe("bug-label");
  expect(apis.created[1].labelIds?.[0]).toBe("idea-label");

  // The first stands alone; the second says it's part of the same feedback and what it covers.
  expect(apis.created[0].description).toContain("Part 1 of 2 from one message.");
  expect(apis.created[0].description).not.toContain("Part of the same feedback as");
  expect(apis.created[0].description).toContain("> weekly board is empty after reset");
  expect(apis.created[0].description).toContain("> board also shows old names");
  expect(apis.created[1].description).toContain("Part 2 of 2 from one message. Part of the same feedback as FB-101.");
  expect(apis.created[1].description).toContain("> add a dark mode");
  expect(apis.created[1].description).toContain("**Idea**");
  // Their whole message is on both.
  for (const issue of apis.created) {
    expect(issue.description).toContain("**What they sent**");
    expect(issue.description).toContain("3. add a dark mode");
  }
  // And Linear links them.
  expect(apis.relations).toEqual([{ issueId: "issue-new-2", relatedIssueId: "issue-new-1", type: "related" }]);

  const after = (await t.run((ctx) => ctx.db.get(id)))!;
  expect(after).toMatchObject({
    state: "sent",
    note: "",
    linearUrl: "https://linear.app/i/1",
    linearUrls: ["https://linear.app/i/1", "https://linear.app/i/2"],
  });
  expect(after.writeUps).toBeUndefined();
  expect(after.filedIssues).toBeUndefined();
  expect(after.addedToExisting).toBeUndefined();
  expect(await t.query(api.feedback.filing, { secret: SECRET, id })).toEqual({ addedToExisting: false });
  // Still one write-up's spend.
  expect(await t.run((ctx) => ctx.db.query("aiCalls").collect())).toHaveLength(1);
});

test("a single-topic message is one issue, in the kind the person picked", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 5);
  linearEnv();
  // Claude says "idea" for the one issue; they picked bug, so it files as a bug.
  const apis = fakeApis("ok", { drafts: [{ ...writeUp, kind: "idea", covers: ["leaderboard broke"] }], labels: TEAM_LABELS_BY_KIND });
  const f = await sendFeedback(t);
  await t.action(internal.feedback.send, { id: f._id });
  expect(apis.created).toHaveLength(1);
  expect(apis.created[0].labelIds?.[0]).toBe("bug-label");
  expect(apis.created[0].description).not.toContain("from one message");
  expect(apis.created[0].description).not.toContain("this covers");
  expect(apis.relations).toHaveLength(0);
  const after = (await t.run((ctx) => ctx.db.get(f._id)))!;
  expect(after).toMatchObject({ state: "sent", linearUrl: "https://linear.app/i/1" });
  expect(after.linearUrls).toBeUndefined();
});

test("a single issue is still checked against open ones, a split list isn't", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 5);
  linearEnv();
  const single = fakeApis("ok", { openIssues: [sameIssue], match: "FB-7" });
  const f = await sendFeedback(t);
  await t.action(internal.feedback.send, { id: f._id });
  expect(single.comments).toHaveLength(1);
  expect(single.created).toHaveLength(0);
});

test("if Claude fails or finds nothing, a list is filed as one issue, as they wrote it", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 5);
  linearEnv();
  const failed = fakeApis("error");
  const first = await sendList(t);
  await t.action(internal.feedback.send, { id: first });
  expect(failed.created).toHaveLength(1);
  expect(failed.created[0].title).toBe("1. weekly board is empty after reset");
  expect(failed.created[0].description).toContain("3. add a dark mode");
  expect(failed.created[0].description).not.toContain("from one message");
  expect(failed.relations).toHaveLength(0);

  // Claude answers with no issues at all: same.
  const empty = fakeApis("ok", { drafts: [] });
  const second = await sendList(t);
  await t.action(internal.feedback.send, { id: second });
  expect(empty.created).toHaveLength(1);
  expect(empty.created[0].description).not.toContain("What they sent");
  expect((await t.run((ctx) => ctx.db.get(second)))!.state).toBe("sent");
});

test("with write-ups off, a list is one issue and Claude isn't asked", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await setSwitch(t, false);
  linearEnv();
  const apis = fakeApis("ok", { drafts: [boardDraft, darkDraft] });
  const id = await sendList(t);
  await t.action(internal.feedback.send, { id });
  expect(apis.claudeRequests).toHaveLength(0);
  expect(apis.created).toHaveLength(1);
});

/** `n` distinct drafts, each covering its own line. */
function distinctDrafts(n: number) {
  return Array.from({ length: n }, (_, i) => ({ ...darkDraft, title: `Item ${i + 1}`, covers: [`line ${i + 1}`] }));
}

test("a list of 8 distinct items is filed as 8 issues: the number comes from the content", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 5);
  linearEnv();
  const apis = fakeApis("ok", { drafts: distinctDrafts(8) });
  const id = await sendList(t);
  await t.action(internal.feedback.send, { id });
  expect(apis.created.map((c) => c.title)).toEqual(Array.from({ length: 8 }, (_, i) => `Item ${i + 1}`));
  expect(apis.created[7].description).toContain("Part 8 of 8 from one message.");
  expect(apis.created[7].description).not.toContain("folded in");
  expect(apis.relations).toHaveLength(7);
  expect((await t.run((ctx) => ctx.db.get(id)))!.linearUrls).toHaveLength(8);
});

test("many tiny related items come back combined in one issue, with all their lines", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 5);
  linearEnv();
  // Claude put five small tweaks to the board together, and the other two apart.
  const tweaks = { ...boardDraft, title: "Tidy up the leaderboard", covers: ["l1", "l2", "l3", "l4", "l5"] };
  const apis = fakeApis("ok", { drafts: [tweaks, { ...darkDraft, covers: ["l6"] }, { ...darkDraft, title: "Export to CSV", covers: ["l7"] }] });
  const id = await sendList(t, "1. l1\n2. l2\n3. l3\n4. l4\n5. l5\n6. l6\n7. l7");
  await t.action(internal.feedback.send, { id });
  expect(apis.created).toHaveLength(3);
  for (const line of ["l1", "l2", "l3", "l4", "l5"]) expect(apis.created[0].description).toContain(`> ${line}`);
  expect(apis.created[0].description).not.toContain("> l6");
});

test("Claude is told to size the list by content and combine small similar items, with no number", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 5);
  linearEnv();
  const apis = fakeApis("ok", { drafts: [boardDraft, darkDraft] });
  const id = await sendList(t);
  await t.action(internal.feedback.send, { id });
  const { system, max_tokens } = apis.claudeRequests[0];
  expect(system).toMatch(/similar/i);
  expect(system).not.toMatch(/at most/i);
  // Room for a full ceiling's worth of issues (about 450 tokens each).
  expect(max_tokens).toBeGreaterThanOrEqual(ISSUE_SAFETY_CEILING * 450);
});

test("past the safety ceiling, the rest is folded into the last issue", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 5);
  linearEnv();
  const apis = fakeApis("ok", { drafts: distinctDrafts(ISSUE_SAFETY_CEILING + 2) });
  const id = await sendList(t);
  await t.action(internal.feedback.send, { id });
  expect(apis.created).toHaveLength(ISSUE_SAFETY_CEILING);
  const last = apis.created[ISSUE_SAFETY_CEILING - 1].description;
  expect(last).toContain(`Item ${ISSUE_SAFETY_CEILING + 1}; Item ${ISSUE_SAFETY_CEILING + 2}`);
  expect(last).toContain("2 more items folded in");
  expect(last).toContain(`> line ${ISSUE_SAFETY_CEILING + 2}`);
  expect(last).toContain(`Part ${ISSUE_SAFETY_CEILING} of ${ISSUE_SAFETY_CEILING} from one message.`);
  expect(apis.relations).toHaveLength(ISSUE_SAFETY_CEILING - 1);
  expect((await t.run((ctx) => ctx.db.get(id)))!.linearUrls).toHaveLength(ISSUE_SAFETY_CEILING);
});

test("a retry partway through a long list makes only the missing issues", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 5);
  linearEnv();
  const apis = fakeApis("ok", { drafts: distinctDrafts(10), failCreateAfter: 7 });
  const id = await sendList(t);
  await t.action(internal.feedback.send, { id });
  expect(apis.created).toHaveLength(7);
  const waiting = (await t.run((ctx) => ctx.db.get(id)))!;
  expect(waiting.state).toBe("waiting");
  expect(waiting.filedIssues).toHaveLength(7);
  await t.action(internal.feedback.send, { id });
  expect(apis.claudeRequests).toHaveLength(1);
  expect(apis.created.map((c) => c.title)).toEqual(Array.from({ length: 10 }, (_, i) => `Item ${i + 1}`));
  expect(apis.relations).toHaveLength(9);
  const after = (await t.run((ctx) => ctx.db.get(id)))!;
  expect(after.state).toBe("sent");
  expect(after.linearUrls).toHaveLength(10);
  // One write-up's spend, recorded from what the answer used.
  expect(await t.run((ctx) => ctx.db.query("aiCalls").collect())).toHaveLength(1);
});

test("capWriteUps leaves a short list alone and folds a long one", () => {
  const w = (n: number): FeedbackWriteUp => ({ ...writeUp, title: `T${n}`, covers: [`c${n}`] });
  const three = [w(1), w(2), w(3)];
  expect(capWriteUps(three)).toBe(three);
  const capped = capWriteUps([w(1), w(2), w(3), w(4)], 2);
  expect(capped).toHaveLength(2);
  expect(capped[0]).toEqual(w(1));
  expect(capped[1].covers).toEqual(["c2", "c3", "c4"]);
  expect(capped[1].details.at(-1)).toBe("2 more items folded in: T3; T4");
  expect(capWriteUps([w(1), w(2), w(3)], 2)[1].details.at(-1)).toBe("1 more item folded in: T3");
});

test("a failure partway through is retried without making the first issues again", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 5);
  linearEnv();
  // Linear fails the second issue.
  const apis = fakeApis("ok", { drafts: [boardDraft, darkDraft], failCreateAfter: 1 });
  const id = await sendList(t);
  await t.action(internal.feedback.send, { id });
  expect(apis.created).toHaveLength(1);
  const waiting = (await t.run((ctx) => ctx.db.get(id)))!;
  expect(waiting.state).toBe("waiting");
  expect(waiting.error).toContain("Linear is down");
  expect(waiting.filedIssues).toEqual([{ id: "issue-new-1", identifier: "FB-101", url: "https://linear.app/i/1" }]);
  expect(waiting.note).toBe(LIST_NOTE);

  // The retry (the hourly sendWaiting) makes only the missing one, with no second write-up.
  await t.action(internal.feedback.send, { id });
  expect(apis.claudeRequests).toHaveLength(1);
  expect(apis.created.map((c) => c.title)).toEqual([writeUp.title, "Add a dark mode"]);
  expect(apis.created[1].description).toContain("Part of the same feedback as FB-101");
  expect(apis.relations).toHaveLength(1);
  const after = (await t.run((ctx) => ctx.db.get(id)))!;
  expect(after).toMatchObject({ state: "sent", note: "", linearUrls: ["https://linear.app/i/1", "https://linear.app/i/2"] });
  expect(after.filedIssues).toBeUndefined();
});

test("a link between the issues that Linear refuses doesn't stop the filing", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 5);
  linearEnv();
  const apis = fakeApis("ok", { drafts: [boardDraft, darkDraft], relationFails: true });
  const id = await sendList(t);
  await t.action(internal.feedback.send, { id });
  expect(apis.created).toHaveLength(2);
  expect((await t.run((ctx) => ctx.db.get(id)))!.state).toBe("sent");
});

test("filed feedback with several issues is pruned after 90 days like any other", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 5);
  linearEnv();
  fakeApis("ok", { drafts: [boardDraft, darkDraft] });
  const id = await sendList(t);
  await t.action(internal.feedback.send, { id });
  vi.advanceTimersByTime(91 * 24 * 60 * 60 * 1000);
  await t.mutation(internal.feedback.prune, {});
  expect(await t.run((ctx) => ctx.db.get(id))).toBeNull();
});

test("a part of a list names the lines it covers, only when it's one of several", () => {
  const f = { kind: "bug" as const, note: LIST_NOTE, userName: "Ryan", userId: "42", source: "discord" };
  const draft = { ...writeUp, covers: ["weekly board is empty after reset"] };
  const part = issueBody(f, "Test Server", draft, { index: 1, total: 3, earlier: ["FB-1"] });
  expect(part).toContain("Part 2 of 3 from one message. Part of the same feedback as FB-1.");
  expect(part).toContain("**The part of their message this covers**\n> weekly board is empty after reset");
  expect(part.indexOf("**The part of their message")).toBeLessThan(part.indexOf("**What they sent**"));
  const alone = issueBody(f, "Test Server", draft);
  expect(alone).not.toContain("this covers");
  expect(alone).not.toContain("from one message");
});

test("write-ups use Haiku at low effort until staff pick another", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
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
  await addGuildWithAi(t);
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
  await addGuildWithAi(t);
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
  await addGuildWithAi(t);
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
  await addGuildWithAi(t);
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
  await addGuildWithAi(t);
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

// ------------------------------------------------------------ duplicates

const sameIssue = {
  id: "issue-7",
  identifier: "FB-7",
  title: "Weekly leaderboard empty after reset",
  url: "https://linear.app/team/issue/FB-7",
  description: "The weekly board shows no one on Mondays.",
};
const otherIssue = {
  id: "issue-9",
  identifier: "FB-9",
  title: "Let members hide from the leaderboard",
  url: "https://linear.app/team/issue/FB-9",
  description: null,
};

test("search words come from the title, without common words", () => {
  expect(searchWords("Leaderboard shows no one after a reset")).toEqual(["leaderboard", "shows", "reset"]);
  expect(searchWords("It's not working, please fix it")).toEqual(["working"]);
  expect(searchWords("a b c")).toEqual([]);
});

test("the comment says it's another report, then keeps their words", () => {
  const f = { kind: "bug" as const, note: "leaderboard broke", userName: "Ryan", userId: "42", source: "discord" };
  const body = commentBody(f, "Test Server", writeUp);
  expect(body.startsWith("**Another report of this.**")).toBe(true);
  expect(body).toContain("leaderboard broke");
  expect(body).toContain("**What they sent**");
});

test("feedback that matches an open issue is added to it as a comment", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 5);
  linearEnv();
  const apis = fakeApis("ok", { openIssues: [otherIssue, sameIssue], match: "FB-7" });
  const f = await sendFeedback(t);
  await t.action(internal.feedback.send, { id: f._id });

  expect(apis.created).toHaveLength(0);
  expect(apis.comments).toHaveLength(1);
  expect(apis.comments[0].issueId).toBe("issue-7");
  expect(apis.comments[0].body).toContain("leaderboard broke");
  // Only open issues in Otto's project (not the whole team), by the write-up title's words.
  expect(apis.searches[0].filter).toMatchObject({
    project: { id: { eq: "otto" } },
    state: { type: { nin: ["completed", "canceled"] } },
  });
  expect(apis.searches[0].filter.team).toBeUndefined();
  expect(apis.searches[0].filter.or.map((w) => w.title.containsIgnoreCase)).toEqual(["leaderboard", "shows", "reset"]);
  // The issue with more of those words goes first.
  const asked = apis.matchRequests[0].messages[0].content;
  expect(asked.indexOf("FB-7")).toBeLessThan(asked.indexOf("FB-9"));
  expect(apis.matchRequests[0]).toMatchObject({ model: "claude-haiku-5-5", output_config: { effort: "low" } });
  expect(apis.matchRequests[0]).not.toHaveProperty("temperature");

  const after = (await t.run((ctx) => ctx.db.get(f._id)))!;
  expect(after).toMatchObject({ state: "sent", linearUrl: sameIssue.url, addedToExisting: true, note: "" });
  expect(after.duplicateOf).toBeUndefined();
  // Both calls count as the write-up's spend.
  const calls = await t.run((ctx) => ctx.db.query("aiCalls").collect());
  expect(calls.map((c) => c.feature)).toEqual(["feedbackWriteUp", "feedbackWriteUp"]);
});

test("the bot can tell it was added to an existing issue", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 5);
  linearEnv();
  fakeApis("ok", { openIssues: [sameIssue], match: "FB-7" });
  const id = await t.mutation(api.feedback.submitFromBot, {
    secret: SECRET,
    guildId: "g1",
    userId: "42",
    userName: "Ryan",
    kind: "bug",
    note: "leaderboard broke",
  });
  expect(await t.query(api.feedback.filing, { secret: SECRET, id })).toBeNull();
  await t.action(internal.feedback.send, { id });
  expect(await t.query(api.feedback.filing, { secret: SECRET, id })).toEqual({ addedToExisting: true });
  await expect(t.query(api.feedback.filing, { secret: "wrong", id })).rejects.toThrow();
});

test("without LINEAR_PROJECT_ID, there's no search and no check", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 5);
  linearEnv();
  vi.stubEnv("LINEAR_PROJECT_ID", "");
  const apis = fakeApis("ok", { openIssues: [sameIssue], match: "FB-7" });
  const f = await sendFeedback(t);
  await t.action(internal.feedback.send, { id: f._id });
  expect(apis.claudeRequests).toHaveLength(1);
  expect(apis.searches).toHaveLength(0);
  expect(apis.matchRequests).toHaveLength(0);
  expect(apis.comments).toHaveLength(0);
  expect(apis.created).toHaveLength(1);
});

test("the dashboard can tell its own feedback was added to an existing issue", async () => {
  const t = newBackend();
  linearEnv();
  fakeApis("ok", { openIssues: [sameIssue], match: "FB-7" });
  const { as } = await signIn(t);
  const id = await as.mutation(api.feedback.submitFromDashboard, { kind: "bug", note: "leaderboard broke" });
  expect(await as.query(api.feedback.filingFromDashboard, { id })).toBeNull();
  await t.action(internal.feedback.send, { id });
  expect(await as.query(api.feedback.filingFromDashboard, { id })).toEqual({ addedToExisting: true });
  // Not for someone else's feedback, or signed out.
  const { as: other } = await signIn(t, { discordId: "2000" });
  expect(await other.query(api.feedback.filingFromDashboard, { id })).toBeNull();
  expect(await t.query(api.feedback.filingFromDashboard, { id })).toBeNull();
});

test("the dashboard hears when it wasn't a match", async () => {
  const t = newBackend();
  linearEnv();
  fakeApis("ok", { openIssues: [otherIssue], match: "none" });
  const { as } = await signIn(t);
  const id = await as.mutation(api.feedback.submitFromDashboard, { kind: "idea", note: "dark mode" });
  await t.action(internal.feedback.send, { id });
  expect(await as.query(api.feedback.filingFromDashboard, { id })).toEqual({ addedToExisting: false });
});

test("when Claude finds no match, it's a new issue", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 5);
  linearEnv();
  const apis = fakeApis("ok", { openIssues: [otherIssue], match: "none" });
  const f = await sendFeedback(t);
  await t.action(internal.feedback.send, { id: f._id });
  expect(apis.matchRequests).toHaveLength(1);
  expect(apis.comments).toHaveLength(0);
  expect(apis.created).toHaveLength(1);
  const after = (await t.run((ctx) => ctx.db.get(f._id)))!;
  expect(after).toMatchObject({ state: "sent", linearUrl: "https://linear.app/i/1" });
  expect(after.addedToExisting).toBeUndefined();
  expect(await t.query(api.feedback.filing, { secret: SECRET, id: f._id })).toEqual({ addedToExisting: false });
});

test("with no open issues to compare, Claude isn't asked", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 5);
  linearEnv();
  const apis = fakeApis("ok");
  const f = await sendFeedback(t);
  await t.action(internal.feedback.send, { id: f._id });
  expect(apis.searches).toHaveLength(1);
  expect(apis.matchRequests).toHaveLength(0);
  expect(apis.created).toHaveLength(1);
});

test("with the server's switch off, there's no search and no check", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await setSwitch(t, false);
  linearEnv();
  const apis = fakeApis("ok", { openIssues: [sameIssue], match: "FB-7" });
  const f = await sendFeedback(t);
  await t.action(internal.feedback.send, { id: f._id });
  expect(apis.searches).toHaveLength(0);
  expect(apis.matchRequests).toHaveLength(0);
  expect(apis.created).toHaveLength(1);
});

test("over the daily cap, there's no search and no check", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 1);
  await t.mutation(internal.feedback.claimWriteUp, { id: (await sendFeedback(t, { userId: "7" }))._id });
  linearEnv();
  const apis = fakeApis("ok", { openIssues: [sameIssue], match: "FB-7" });
  const f = await sendFeedback(t);
  await t.action(internal.feedback.send, { id: f._id });
  expect(apis.searches).toHaveLength(0);
  expect(apis.matchRequests).toHaveLength(0);
  expect(apis.created).toHaveLength(1);
});

for (const [what, options] of [
  ["the check fails", { match: "error" }],
  ["the search fails", { searchFails: true }],
  ["the comment fails", { match: "FB-7", commentFails: true }],
] as const) {
  test(`if ${what}, it's filed as a new issue`, async () => {
    const t = newBackend();
    await addGuildWithAi(t);
    await turnOn(t, 5);
    linearEnv();
    const apis = fakeApis("ok", { openIssues: [sameIssue], ...options });
    const f = await sendFeedback(t);
    await t.action(internal.feedback.send, { id: f._id });
    expect(apis.comments).toHaveLength(0);
    expect(apis.created).toHaveLength(1);
    expect(apis.created[0].title).toBe(writeUp.title);
    const after = (await t.run((ctx) => ctx.db.get(f._id)))!;
    expect(after.state).toBe("sent");
    expect(after.addedToExisting).toBeUndefined();
  });
}

test("a retry uses the saved answer instead of asking again", async () => {
  const t = newBackend();
  await addGuildWithAi(t);
  await turnOn(t, 5);
  linearEnv();
  const f = await sendFeedback(t);
  await t.mutation(internal.feedback.claimWriteUp, { id: f._id });
  await t.mutation(internal.feedback.saveWriteUp, { id: f._id, writeUps: [writeUp] });
  await t.mutation(internal.feedback.saveMatch, {
    id: f._id,
    duplicateOf: { issueId: sameIssue.id, url: sameIssue.url },
  });
  const apis = fakeApis("ok", { openIssues: [otherIssue], match: "none" });
  await t.action(internal.feedback.send, { id: f._id });
  expect(apis.claudeRequests).toHaveLength(0);
  expect(apis.searches).toHaveLength(0);
  expect(apis.matchRequests).toHaveLength(0);
  expect(apis.comments.map((c) => c.issueId)).toEqual([sameIssue.id]);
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
  await addGuildWithAi(t);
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
