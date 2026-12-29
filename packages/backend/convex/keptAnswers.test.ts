/**
 * Not-useful AI answers kept for review: only a Not-useful vote on an AI
 * answer, only with the server's rating switch on, names and mentions taken
 * out, deleted when reviewed, after KEPT_DAYS, and with the server's data; the
 * staff queue and version table; filing a prompt fix; the weekly review; and the one-time heads-up to managers.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { ANSWER_MAX, KEPT_DAYS, MIN_VERSION_VOTES, QUESTION_MAX, scrubText } from "./lib/keptAnswers";
import { NOTICE_KINDS } from "./lib/notifications";
import { addGuild, newBackend, signIn } from "./test.setup";

const SECRET = "test-bot-secret";
const DAY = 24 * 60 * 60 * 1000;
const START = new Date("2026-12-18T15:00:00Z");
const asAdmin = { secret: SECRET, userId: "42", isAdmin: true, roleIds: [] as string[] };

type Backend = ReturnType<typeof newBackend>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  vi.stubEnv("BOT_SECRET", SECRET);
  vi.stubEnv("OTTO_OWNER_DISCORD_ID", "owner");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function registerReply(t: Backend, messageId = "m1", feature: "ai answer" | "summary" = "ai answer", guildId = "g1") {
  return t.mutation(api.ratings.register, {
    secret: SECRET,
    messageId,
    guildId,
    channelId: "c1",
    feature,
    buttons: true,
  });
}

const press = (t: Backend, userId: string, vote: "up" | "down", messageId = "m1") =>
  t.mutation(api.ratings.press, { secret: SECRET, messageId, userId, vote });

const keep = (
  t: Backend,
  fields: Partial<{ messageId: string; question: string; answer: string; names: string[] }> = {},
) =>
  t.mutation(api.keptAnswers.keep, {
    secret: SECRET,
    messageId: "m1",
    question: "<@999> how do I set up a tracker?",
    answer: "Open Trackers on the dashboard and pick New tracker.",
    names: [],
    ...fields,
  });

const kept = (t: Backend) => t.run((ctx) => ctx.db.query("keptAnswers").collect());

/** An AI answer that someone marked Not useful, and the text kept for it. */
async function keptAnswer(t: Backend, messageId = "m1", guildId = "g1") {
  await registerReply(t, messageId, "ai answer", guildId);
  await press(t, "u1", "down", messageId);
  await keep(t, { messageId });
}

// ------------------------------------------------------------ removing names

test("names and mentions come out of the text", () => {
  expect(scrubText("<@999> hey <@!123> and <@&456>, ask @everyone", [], 500)).toBe("hey [someone] and [someone], ask [someone]");
  expect(scrubText("<@999><@!998>  where is <#555>?", [], 500)).toBe("where is #channel?");
  // Display names, usernames and nicknames, in any case, with or without an @, but not inside other words.
  expect(scrubText("I'm Mira Vale (mira_v). Ask @MIRA or miravale", ["Mira Vale", "mira_v", "mira", "miravale"], 500)).toBe(
    "I'm [someone] ([someone]). Ask [someone] or [someone]",
  );
  expect(scrubText("Miranda and amirat are not Mira", ["Mira"], 500)).toBe("Miranda and amirat are not [someone]");
  // Odd characters in a name are matched as written, and a one-letter name is left alone.
  expect(scrubText("hi a.b+c (x) and a", ["a.b+c", "(x)", "a"], 500)).toBe("hi [someone] [someone] and a");
});

test("text is cut to its cap", () => {
  const cut = scrubText("word ".repeat(400), [], QUESTION_MAX);
  expect([...cut].length).toBeLessThanOrEqual(QUESTION_MAX);
  expect(cut.endsWith("…")).toBe(true);
  expect(scrubText("short", [], QUESTION_MAX)).toBe("short");
});

// ------------------------------------------------------------ what is kept

test("a Not-useful vote on an AI answer keeps the question and answer, with the names taken out", async () => {
  const t = newBackend();
  await addGuild(t);
  await registerReply(t);

  // A thumbs up asks for nothing.
  expect(await press(t, "u0", "up")).not.toHaveProperty("keep");
  // The first Not useful asks the bot for the text.
  expect(await press(t, "u1", "down")).toMatchObject({ status: "counted", vote: "down", keep: true });

  const result = await keep(t, {
    question: "<@999> hi, it's Mira Vale: how do I set up a tracker? cc <@123>",
    answer: "Hi Mira, open Trackers in <#555> and pick New tracker.",
    names: ["Mira Vale", "Mira"],
  });
  expect(result).toEqual({ kept: true });
  const [row] = await kept(t);
  expect(row).toMatchObject({
    guildId: "g1",
    messageId: "m1",
    question: "hi, it's [someone]: how do I set up a tracker? cc [someone]",
    answer: "Hi [someone], open Trackers in #channel and pick New tracker.",
    model: expect.any(String),
    prompt: expect.any(String),
  });
  // The fake clock moves a millisecond or so as the test goes.
  expect(Math.abs(row.keptAt - START.getTime())).toBeLessThan(1000);
  // Only what's needed to review it: no asker, no channel messages, no replied-to message.
  expect(Object.keys(row).sort()).toEqual(
    ["_creationTime", "_id", "answer", "effort", "guildId", "keptAt", "messageId", "model", "prompt", "question"].sort(),
  );

  // Later Not-useful votes don't ask again, and a second send keeps nothing more.
  expect(await press(t, "u2", "down")).not.toHaveProperty("keep");
  expect(await keep(t)).toEqual({ kept: false });
  expect(await kept(t)).toHaveLength(1);
});

test("the lengths are capped", async () => {
  const t = newBackend();
  await addGuild(t);
  await registerReply(t);
  await press(t, "u1", "down");
  await keep(t, { question: "q ".repeat(1000), answer: "a ".repeat(3000) });
  const [row] = await kept(t);
  expect([...row.question].length).toBeLessThanOrEqual(QUESTION_MAX);
  expect([...row.answer].length).toBeLessThanOrEqual(ANSWER_MAX);
});

test("a question Otto can't read any more is kept as an empty one", async () => {
  const t = newBackend();
  await addGuild(t);
  await registerReply(t);
  await press(t, "u1", "down");
  expect(await keep(t, { question: "" })).toEqual({ kept: true });
  expect((await kept(t))[0]).toMatchObject({ question: "", answer: expect.stringContaining("Trackers") });
});

test("only Not-useful votes keep anything", async () => {
  const t = newBackend();
  await addGuild(t);
  await registerReply(t);
  await press(t, "u1", "up");
  // The bot only asks after a Not useful, but if it asked anyway nothing is kept.
  expect(await keep(t)).toEqual({ kept: false });
  expect(await kept(t)).toEqual([]);
});

test("only AI answers are kept, not summaries", async () => {
  const t = newBackend();
  await addGuild(t);
  await registerReply(t, "m1", "summary");
  expect(await press(t, "u1", "down")).not.toHaveProperty("keep");
  expect(await keep(t)).toEqual({ kept: false });
  await t.mutation(internal.ratings.registerPosted, {
    messageId: "m2",
    guildId: "g1",
    channelId: "c1",
    feature: "scheduled summary",
    buttons: true,
  });
  await press(t, "u1", "down", "m2");
  expect(await keep(t, { messageId: "m2" })).toEqual({ kept: false });
  expect(await keep(t, { messageId: "not-a-reply" })).toEqual({ kept: false });
  expect(await kept(t)).toEqual([]);
});

test("nothing is kept when the server's rating switch is off", async () => {
  const t = newBackend();
  await addGuild(t);
  await registerReply(t);
  expect(await press(t, "u1", "down")).toMatchObject({ keep: true });
  // The switch went off before the bot sent the text: the vote landed with it on, but the keeping is checked now.
  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, ratingReactions: false });
  expect(await keep(t)).toEqual({ kept: false });
  // And with it off, votes don't count at all, so nothing asks for text.
  expect(await press(t, "u2", "down")).toEqual({ status: "off" });
  expect(await kept(t)).toEqual([]);

  // Turned back on, the next Not useful is kept.
  await t.mutation(api.guilds.updateSettings, { guildId: "g1", bot: asAdmin, ratingReactions: true });
  expect(await press(t, "u3", "down")).toMatchObject({ keep: true });
  expect(await keep(t)).toEqual({ kept: true });
});

test("taking the last Not-useful vote back deletes what was kept", async () => {
  const t = newBackend();
  await addGuild(t);
  await registerReply(t);
  await press(t, "u1", "down");
  await press(t, "u2", "down");
  await keep(t);
  // One of two takes theirs back: still not useful to someone.
  await press(t, "u1", "down");
  expect(await kept(t)).toHaveLength(1);
  // The other switches to useful: nobody says it missed.
  await press(t, "u2", "up");
  expect(await kept(t)).toEqual([]);
  expect(await keep(t)).toEqual({ kept: false });
});

test("the bot's secret is needed", async () => {
  const t = newBackend();
  await expect(
    t.mutation(api.keptAnswers.keep, { secret: "nope", messageId: "m1", question: "", answer: "a", names: [] }),
  ).rejects.toThrow();
});

// ------------------------------------------------------------ how long it's kept

test("kept answers are deleted KEPT_DAYS after they were kept", async () => {
  const t = newBackend();
  await addGuild(t);
  await keptAnswer(t, "old");
  vi.setSystemTime(START.getTime() + 20 * DAY);
  await keptAnswer(t, "newer");

  vi.setSystemTime(START.getTime() + (KEPT_DAYS - 1) * DAY);
  await t.mutation(internal.keptAnswers.prune, {});
  expect(await kept(t)).toHaveLength(2);

  vi.setSystemTime(START.getTime() + (KEPT_DAYS + 1) * DAY);
  await t.mutation(internal.keptAnswers.prune, {});
  expect((await kept(t)).map((row) => row.messageId)).toEqual(["newer"]);
  // The rating itself stays: only the text goes.
  expect(await t.run((ctx) => ctx.db.query("ratedReplies").collect())).toHaveLength(2);
  // How it ended is counted, with no text or server on it.
  const [day] = await t.run((ctx) => ctx.db.query("keptAnswerOutcomes").collect());
  expect(day).toMatchObject({ expired: 1, fixPrompt: 0, savedReply: 0, ignore: 0 });
  expect(Object.keys(day).sort()).toEqual(["_creationTime", "_id", "day", "expired", "fixPrompt", "ignore", "savedReply"]);
});

// ------------------------------------------------------------ staff

async function addStaff(t: Backend, discordId: string, role: "viewer" | "editor") {
  const person = await signIn(t, { discordId });
  await t.run((ctx) =>
    ctx.db.insert("staff", {
      userId: person.userId,
      discordId,
      email: `${discordId}@example.com`,
      passwordSet: true,
      role,
      addedBy: "owner",
      addedAt: 0,
    }),
  );
  return person;
}

test("staff see the queue with the question, answer and version", async () => {
  const t = newBackend();
  await addGuild(t);
  await keptAnswer(t, "m1");
  vi.setSystemTime(START.getTime() + DAY);
  await keptAnswer(t, "m2");
  const viewer = await addStaff(t, "3000", "viewer");

  const queue = await viewer.as.query(api.staff.notUsefulQueue, {});
  expect(queue.keptDays).toBe(KEPT_DAYS);
  expect(queue.more).toBe(false);
  // Closest to being deleted first.
  expect(queue.items.map((item) => item.question)).toEqual([
    "how do I set up a tracker?",
    "how do I set up a tracker?",
  ]);
  expect(queue.items[0]).toMatchObject({
    guildName: "Test Server",
    answer: "Open Trackers on the dashboard and pick New tracker.",
    url: "https://discord.com/channels/g1/c1/m1",
    prompt: expect.any(String),
    model: expect.any(String),
  });
  expect(Math.abs(queue.items[0].deleteAt - (START.getTime() + KEPT_DAYS * DAY))).toBeLessThan(1000);
  expect(queue.items[1].deleteAt).toBeGreaterThan(queue.items[0].deleteAt);
});

test("only staff can see or review the queue and the versions", async () => {
  const t = newBackend();
  await addGuild(t);
  await keptAnswer(t);
  const [row] = await kept(t);
  const member = await signIn(t, { discordId: "5000" });

  await expect(member.as.query(api.staff.notUsefulQueue, {})).rejects.toThrow(/Otto staff/);
  await expect(member.as.query(api.staff.answerVersions, {})).rejects.toThrow(/Otto staff/);
  await expect(member.as.mutation(api.staff.reviewKept, { ids: [row._id], outcome: "ignore" })).rejects.toThrow(/Otto staff/);
  await expect(t.query(api.staff.notUsefulQueue, {})).rejects.toThrow();
  await expect(t.mutation(api.staff.reviewKept, { ids: [row._id], outcome: "ignore" })).rejects.toThrow();

  // Viewers read it, but changing it takes an editor.
  const viewer = await addStaff(t, "3000", "viewer");
  await viewer.as.query(api.staff.notUsefulQueue, {});
  await viewer.as.query(api.staff.answerVersions, {});
  await expect(viewer.as.mutation(api.staff.reviewKept, { ids: [row._id], outcome: "ignore" })).rejects.toThrow(/Viewers can't change/);
  expect(await kept(t)).toHaveLength(1);
});

test("reviewing deletes the text right away and counts how it ended", async () => {
  const t = newBackend();
  await addGuild(t);
  for (const id of ["a", "b", "c", "d"]) await keptAnswer(t, id);
  const editor = await addStaff(t, "4000", "editor");
  const [a, b, c] = (await kept(t)).map((row) => row._id);

  await editor.as.mutation(api.staff.reviewKept, { ids: [a], outcome: "savedReply" });
  // Two people reviewing at once: only what's still there counts.
  await editor.as.mutation(api.staff.reviewKept, { ids: [b], outcome: "ignore" });
  expect(await editor.as.mutation(api.staff.reviewKept, { ids: [b, c], outcome: "ignore" })).toEqual({ reviewed: 1 });

  expect((await kept(t)).map((row) => row.messageId)).toEqual(["d"]);
  const queue = await editor.as.query(api.staff.notUsefulQueue, {});
  expect(queue.items).toHaveLength(1);
  expect(queue.outcomes).toEqual({ fixPrompt: 0, savedReply: 1, ignore: 2, expired: 0 });
  // The staff log says what was decided, never the text.
  const log = await t.run((ctx) => ctx.db.query("staffAudit").collect());
  expect(log.map((entry) => `${entry.action}:${entry.details}`)).toEqual([
    "answer.review:savedReply",
    "answer.review:ignore",
    "answer.review:ignore",
  ]);
});

// ------------------------------------------------------------ filing a prompt fix

/** Fakes Claude, Linear and Discord. Returns what was sent to each. */
function fakeServices(options: { themes?: object[]; claudeFails?: boolean; linearFails?: boolean } = {}) {
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
  vi.stubEnv("LINEAR_API_KEY", "lin-test");
  vi.stubEnv("LINEAR_TEAM_ID", "team");
  vi.stubEnv("DISCORD_BOT_TOKEN", "discord-test");
  vi.stubEnv("SITE_URL", "https://otto.test");
  const sent = { claude: [] as any[], issues: [] as any[], dms: [] as string[] };
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (url.includes("anthropic.com")) {
      sent.claude.push(body);
      if (options.claudeFails) return json({ type: "error", error: { type: "invalid_request_error", message: "no" } }, 400);
      return json({
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: body.model,
        content: [{ type: "text", text: JSON.stringify({ themes: options.themes ?? [] }) }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 300, output_tokens: 10 },
      });
    }
    if (url.includes("linear.app")) {
      if (!body.query.includes("issueCreate")) return json({ data: { team: { labels: { nodes: [] } } } });
      if (options.linearFails) return json({ errors: [{ message: "down" }] }, 400);
      sent.issues.push(body.variables.input);
      const issue = {
        id: "issue-1",
        identifier: "FB-1",
        title: body.variables.input.title,
        url: "https://linear.app/otto/issue/FB-1",
        priority: 0,
        priorityLabel: "No priority",
        updatedAt: START.toISOString(),
        completedAt: null,
        state: { name: "Todo", type: "unstarted", color: "#e2e2e2" },
        labels: { nodes: [] },
      };
      return json({ data: { issueCreate: { success: true, issue } } });
    }
    if (url.endsWith("/users/@me/channels")) return json({ id: "dm-1" });
    if (url.includes("/channels/dm-1/messages")) {
      sent.dms.push(body.content);
      return json({ id: "sent-1" });
    }
    throw new Error(`Unexpected request to ${url}`);
  });
  return sent;
}

const promptFix = { title: "Say when Otto isn't sure", description: "It guesses.", kind: "improvement" as const, priority: 0 };

test("filing a prompt fix closes its answers, and sends Linear only what was written", async () => {
  const sent = fakeServices();
  const t = newBackend();
  await addGuild(t);
  for (const id of ["a", "b", "c"]) await keptAnswer(t, id);
  const editor = await addStaff(t, "4000", "editor");
  const [a, b] = (await kept(t)).map((row) => row._id);

  await editor.as.action(api.issues.create, { ...promptFix, closes: [a, b] });
  expect(sent.issues).toHaveLength(1);
  expect(JSON.stringify(sent.issues)).not.toContain("tracker");
  expect((await kept(t)).map((row) => row.messageId)).toEqual(["c"]);
  expect((await editor.as.query(api.staff.notUsefulQueue, {})).outcomes.fixPrompt).toBe(2);

  // Someone else had the same ones open: no second issue.
  await expect(editor.as.action(api.issues.create, { ...promptFix, closes: [a, b] })).rejects.toThrow(/aren't waiting/);
  expect(sent.issues).toHaveLength(1);
});

test("the answers stay when a prompt fix isn't filed", async () => {
  fakeServices({ linearFails: true });
  vi.spyOn(console, "error").mockImplementation(() => {});
  const t = newBackend();
  await addGuild(t);
  await keptAnswer(t);
  const [row] = await kept(t);
  const editor = await addStaff(t, "4000", "editor");
  const viewer = await addStaff(t, "3000", "viewer");

  await expect(editor.as.action(api.issues.create, { ...promptFix, closes: [row._id] })).rejects.toThrow(/Linear said no/);
  await expect(viewer.as.action(api.issues.create, { ...promptFix, closes: [row._id] })).rejects.toThrow(/Viewers can't file/);
  expect(await kept(t)).toHaveLength(1);
});

// ------------------------------------------------------------ the weekly review

const theme = (title: string, answers: number[]) => ({ title, problem: "It guesses.", fix: "Say so.", answers });
const themes = (t: Backend) => t.run((ctx) => ctx.db.query("answerThemes").collect());

test("the weekly review groups answers into themes and tells the owner", async () => {
  // Claude also reuses an answer, makes up a number and makes a theme of one.
  const sent = fakeServices({ themes: [theme("Guesses", [1, 2, 99]), theme("Too long", [2, 3]), theme("Both", [3, 4])] });
  const t = newBackend();
  await addGuild(t);
  for (const id of ["a", "b", "c", "d", "e"]) await keptAnswer(t, id);
  const viewer = await addStaff(t, "3000", "viewer");

  await t.action(internal.keptAnswers.weeklyReview, {});
  const queue = await viewer.as.query(api.staff.notUsefulQueue, {});
  const messageOf = (item: { url: string | null }) => item.url!.split("/").pop();
  expect(queue.themes.map((found) => [found.title, found.items.map(messageOf)])).toEqual([
    ["Guesses", ["a", "b"]],
    ["Both", ["c", "d"]],
  ]);
  expect(queue.items.map(messageOf)).toEqual(["e"]);
  expect(sent.dms).toHaveLength(1);
  expect(sent.dms[0]).toContain("5 AI answers marked Not useful are waiting");
  expect(sent.dms[0]).toContain("2 problems");
  expect(sent.dms[0]).toContain("https://otto.test/staff/ratings");
  // The DM has no member text, and the cost is recorded.
  expect(sent.dms[0]).not.toContain("tracker");
  expect((await t.run((ctx) => ctx.db.query("aiCalls").collect())).map((call) => call.feature)).toEqual(["answerReview"]);

  // The next review starts over.
  fakeServices({ themes: [theme("New", [4, 5])] });
  await t.action(internal.keptAnswers.weeklyReview, {});
  const next = await viewer.as.query(api.staff.notUsefulQueue, {});
  expect(next.themes.map((found) => found.title)).toEqual(["New"]);
  expect(next.items.map(messageOf)).toEqual(["a", "b", "c"]);
});

test("nothing waiting: no DM and no Claude call. One waiting: a DM, but no Claude call", async () => {
  const sent = fakeServices();
  const t = newBackend();
  await addGuild(t);
  await t.action(internal.keptAnswers.weeklyReview, {});
  expect(sent).toMatchObject({ claude: [], dms: [] });

  await keptAnswer(t);
  await t.action(internal.keptAnswers.weeklyReview, {});
  expect(sent.claude).toEqual([]);
  expect(sent.dms).toEqual([expect.stringContaining("1 AI answer marked Not useful is waiting")]);
});

test("if Claude fails, last week's themes stay and the owner still hears", async () => {
  fakeServices({ themes: [theme("Guesses", [1, 2])] });
  const t = newBackend();
  await addGuild(t);
  for (const id of ["a", "b"]) await keptAnswer(t, id);
  await t.action(internal.keptAnswers.weeklyReview, {});

  const sent = fakeServices({ claudeFails: true });
  vi.spyOn(console, "error").mockImplementation(() => {});
  await t.action(internal.keptAnswers.weeklyReview, {});
  expect((await themes(t)).map((found) => found.title)).toEqual(["Guesses"]);
  expect(sent.dms).toHaveLength(1);
});

test("a theme is deleted with its answers, however they go", async () => {
  const ways: Record<string, (t: Backend) => Promise<unknown>> = {
    "vote taken back": (t) => press(t, "u1", "down", "a"),
    expired: (t) => {
      vi.setSystemTime(START.getTime() + (KEPT_DAYS + 1) * DAY);
      return t.mutation(internal.keptAnswers.prune, {});
    },
    "server data deleted": async (t) => {
      vi.setSystemTime(START.getTime() + DAY);
      await t.mutation(api.guildData.deleteData, { guildId: "g1", bot: asAdmin });
      await t.finishAllScheduledFunctions(vi.runAllTimers);
    },
  };
  for (const [way, remove] of Object.entries(ways)) {
    vi.setSystemTime(START);
    fakeServices({ themes: [theme("Guesses", [1, 2])] });
    const t = newBackend();
    await addGuild(t);
    for (const id of ["a", "b"]) await keptAnswer(t, id);
    await t.action(internal.keptAnswers.weeklyReview, {});
    expect(await themes(t), way).toHaveLength(1);
    await remove(t);
    expect(await themes(t), way).toEqual([]);
    expect((await kept(t)).every((row) => row.themeId === undefined), way).toBe(true);
  }
});

test("a version needs enough votes before it gets a rate", async () => {
  const t = newBackend();
  await addGuild(t);
  const viewer = await addStaff(t, "3000", "viewer");
  const day = "2026-12-18";
  await t.run(async (ctx) => {
    await ctx.db.insert("ratingDaily", { day, feature: "ai answer", prompt: "aaaa", model: "m-1", effort: "low", replies: 40, up: 25, down: 5 });
    await ctx.db.insert("ratingDaily", { day: "2026-12-10", feature: "ai answer", prompt: "aaaa", model: "m-1", effort: "low", replies: 3, up: 1, down: 0 });
    await ctx.db.insert("ratingDaily", { day, feature: "ai answer", prompt: "bbbb", model: "m-1", replies: 12, up: 8, down: 2 });
    // Summaries and old days aren't AI answers in this window.
    await ctx.db.insert("ratingDaily", { day, feature: "summary", prompt: "cccc", model: "m-1", replies: 99, up: 90, down: 9 });
    await ctx.db.insert("ratingDaily", { day: "2026-06-01", feature: "ai answer", prompt: "dddd", model: "m-1", replies: 99, up: 90, down: 9 });
  });

  const { versions, minVotes } = await viewer.as.query(api.staff.answerVersions, {});
  expect(minVotes).toBe(MIN_VERSION_VOTES);
  // The newest first.
  expect(versions.map((v) => v.prompt)).toEqual(["bbbb", "aaaa"]);
  expect(versions[1]).toMatchObject({ model: "m-1", effort: "low", up: 26, down: 5, replies: 43, enough: true, firstDay: "2026-12-10", lastDay: day });
  // 10 votes: too few to say anything yet.
  expect(versions[0]).toMatchObject({ prompt: "bbbb", effort: null, up: 8, down: 2, enough: false });

  // Exactly the minimum is enough.
  await t.run((ctx) => ctx.db.insert("ratingDaily", { day, feature: "ai answer", prompt: "eeee", model: "m-2", replies: 30, up: 20, down: 10 }));
  const again = await viewer.as.query(api.staff.answerVersions, {});
  expect(again.versions.find((v) => v.prompt === "eeee")?.enough).toBe(true);
});

test("new replies record the effort they were written with", async () => {
  const t = newBackend();
  await addGuild(t);
  await registerReply(t);
  await registerReply(t, "m2", "summary");
  const replies = await t.run((ctx) => ctx.db.query("ratedReplies").collect());
  expect(replies.every((reply) => typeof reply.effort === "string")).toBe(true);
  const dailyRows = await t.run((ctx) => ctx.db.query("ratingDaily").collect());
  expect(dailyRows).toHaveLength(2);
  expect(dailyRows.every((row) => typeof row.effort === "string")).toBe(true);
});

// ------------------------------------------------------------ a server's data

test("deleting a server's data deletes what was kept for it, not another server's", async () => {
  const t = newBackend();
  await addGuild(t, "g1");
  await addGuild(t, "g2");
  await keptAnswer(t, "m1", "g1");
  await keptAnswer(t, "m2", "g2");
  expect(await kept(t)).toHaveLength(2);

  vi.setSystemTime(START.getTime() + DAY);
  await t.mutation(api.guildData.deleteData, { guildId: "g1", bot: asAdmin });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect((await kept(t)).map((row) => row.guildId)).toEqual(["g2"]);
});

// ------------------------------------------------------------ the heads-up

async function manager(t: Backend, guildId: string, discordId: string) {
  await t.run((ctx) =>
    ctx.db.insert("permissionCache", {
      guildId,
      discordId,
      isMember: true,
      canManage: true,
      isAdmin: true,
      checkedAt: Date.now(),
    }),
  );
}

const bell = (t: Backend, userId: string) =>
  t.run((ctx) =>
    ctx.db
      .query("notifications")
      .withIndex("by_user_last", (q) => q.eq("userId", userId))
      .collect(),
  );

test("managers of servers that use AI answers with rating on are told once, in the bell only", async () => {
  const t = newBackend();
  for (const id of ["on", "off", "noai", "left"]) await addGuild(t, id);
  await t.run(async (ctx) => {
    const guilds = await ctx.db.query("guilds").collect();
    for (const guild of guilds) {
      if (guild.guildId === "on") await ctx.db.patch(guild._id, { aiAnswers: true });
      if (guild.guildId === "off") await ctx.db.patch(guild._id, { aiAnswers: true, ratingReactions: false });
      if (guild.guildId === "left") await ctx.db.patch(guild._id, { aiAnswers: true, active: false });
    }
  });
  for (const id of ["on", "off", "noai", "left"]) await manager(t, id, `mgr-${id}`);

  expect(await t.mutation(internal.keptAnswers.announce, {})).toEqual({ told: 1, done: true });
  const [row] = await bell(t, "mgr-on");
  expect(row).toMatchObject({ kind: "notUsefulKept", guildId: "on", title: expect.stringContaining("Not useful"), href: "/g/on/settings#rating-buttons" });
  expect(row.body).toContain(`${KEPT_DAYS} days`);
  expect(row.body).toContain("Rating buttons");
  for (const id of ["off", "noai", "left"]) expect(await bell(t, `mgr-${id}`)).toEqual([]);

  // Bell only: no DM, no post in a notices channel.
  expect(NOTICE_KINDS.notUsefulKept).toMatchObject({ dm: false, dmDefault: false, channel: false, severity: "normal" });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  // Running it again, even a week later, tells nobody twice.
  vi.setSystemTime(START.getTime() + 7 * DAY);
  expect(await t.mutation(internal.keptAnswers.announce, {})).toEqual({ told: 0, done: true });
  expect(await bell(t, "mgr-on")).toHaveLength(1);
});

test("the heads-up walks every server in pages", async () => {
  const t = newBackend();
  for (let i = 0; i < 45; i++) await addGuild(t, `g${i}`);
  await t.run(async (ctx) => {
    for (const guild of await ctx.db.query("guilds").collect()) await ctx.db.patch(guild._id, { aiAnswers: true });
  });
  for (let i = 0; i < 45; i++) await manager(t, `g${i}`, `mgr${i}`);
  await t.mutation(internal.keptAnswers.announce, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const rows = await t.run((ctx) => ctx.db.query("notifications").collect());
  expect(rows).toHaveLength(45);
});
