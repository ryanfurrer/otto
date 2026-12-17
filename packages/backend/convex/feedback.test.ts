/**
 * Claude's write-ups of feedback: off until staff set a daily cap, never more
 * than the cap, and the person's own words always reach Linear.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { issueBody, issueTitle, type FeedbackWriteUp } from "./lib/feedbackIssue";
import { addGuild, newBackend } from "./test.setup";

const SECRET = "test-bot-secret";
beforeEach(() => vi.stubEnv("BOT_SECRET", SECRET));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Backend = ReturnType<typeof newBackend>;

const quote = { authorName: "Sam", content: "the board is empty again", url: "https://discord.com/channels/g1/c1/m1" };

async function sendFeedback(t: Backend, fields: { messageId?: string; withQuote?: boolean; context?: number } = {}) {
  await t.mutation(api.feedback.submitFromBot, {
    secret: SECRET,
    guildId: "g1",
    userId: "42",
    userName: "Ryan",
    kind: "bug",
    note: "leaderboard broke",
    messageId: fields.messageId,
    quote: fields.withQuote ? quote : undefined,
    context: fields.context
      ? Array.from({ length: fields.context }, (_, i) => ({ authorName: `P${i}`, content: `msg ${i} ${"x".repeat(500)}` }))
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
  expect(quoted.context).toHaveLength(8);
  expect(quoted.context![0].authorName).toBe("P4"); // The latest 8, oldest first.
  expect(quoted.context![0].content).toHaveLength(400);
});

test("write-ups are off until staff set a daily cap", async () => {
  const t = newBackend();
  await addGuild(t);
  const f = await sendFeedback(t);
  expect(await t.mutation(internal.feedback.claimWriteUp, { id: f._id })).toBe(false);
  expect((await t.run((ctx) => ctx.db.get(f._id)))!.writeUpAt).toBeUndefined();
});

test("no more write-ups than the cap in a day", async () => {
  const t = newBackend();
  await addGuild(t);
  await setCap(t, 2);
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
  await setCap(t, 1);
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

/** Fake Claude and Linear: returns what Linear was asked to create. */
function fakeApis(claude: "ok" | "error") {
  const created: { title: string; description: string }[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (url.includes("anthropic.com")) {
      if (claude === "error") return json({ type: "error", error: { type: "invalid_request_error", message: "no" } }, 400);
      return json({
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: "claude-haiku-5-5",
        content: [{ type: "text", text: JSON.stringify(writeUp) }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 10 },
      });
    }
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (body.query.includes("labels")) return json({ data: { team: { labels: { nodes: [] } } } });
    created.push(body.variables.input);
    return json({ data: { issueCreate: { success: true, issue: { url: "https://linear.app/i/1" } } } });
  });
  return created;
}

function linearEnv() {
  vi.stubEnv("LINEAR_API_KEY", "lin-test");
  vi.stubEnv("LINEAR_TEAM_ID", "team");
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
}

test("with the cap on, the filed issue has Claude's write-up", async () => {
  const t = newBackend();
  await addGuild(t);
  await setCap(t, 5);
  const f = await sendFeedback(t);
  linearEnv();
  const created = fakeApis("ok");
  await t.action(internal.feedback.send, { id: f._id });
  expect(created).toHaveLength(1);
  expect(created[0].title).toBe(writeUp.title);
  expect(created[0].description).toContain("**What they sent**");
  expect((await t.run((ctx) => ctx.db.get(f._id)))!.state).toBe("sent");
});

test("if Claude fails, it's filed anyway, as they wrote it", async () => {
  const t = newBackend();
  await addGuild(t);
  await setCap(t, 5);
  const f = await sendFeedback(t);
  linearEnv();
  const created = fakeApis("error");
  await t.action(internal.feedback.send, { id: f._id });
  expect(created).toHaveLength(1);
  expect(created[0].title).toBe("leaderboard broke");
  expect(created[0].description).not.toContain("What they sent");
});
