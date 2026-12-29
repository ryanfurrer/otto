/**
 * The staff Issues page: Linear's issues mapped into a short-lived copy,
 * refreshed at most once a minute, and new issues filed with the kind as a
 * label, a priority, and a line in the staff audit log. Linear is faked.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { kindLabels, toCachedIssue, type LinearIssueNode } from "./lib/linear";
import { newBackend, signIn } from "./test.setup";

beforeEach(() => {
  vi.stubEnv("OTTO_OWNER_DISCORD_ID", "owner");
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse("2026-12-17T18:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Backend = ReturnType<typeof newBackend>;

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

function linearEnv() {
  vi.stubEnv("LINEAR_API_KEY", "lin-test");
  vi.stubEnv("LINEAR_TEAM_ID", "team");
}

function node(n: number, fields: Partial<LinearIssueNode> = {}): LinearIssueNode {
  return {
    id: `issue-${n}`,
    identifier: `FB-${n}`,
    title: `Issue ${n}`,
    url: `https://linear.app/otto/issue/FB-${n}`,
    priority: 2,
    priorityLabel: "High",
    updatedAt: `2026-12-${String(10 + n).padStart(2, "0")}T12:00:00.000Z`,
    completedAt: null,
    state: { name: "Todo", type: "unstarted", color: "#e2e2e2" },
    labels: { nodes: [{ name: "Bug", color: "#eb5757" }] },
    ...fields,
  };
}

type Call = { query: string; variables: Record<string, any>; authorization: string | null };

/** Fake Linear: issues in pages, the team's labels, and issueCreate. Records every call. */
function fakeLinear(options: { pages?: LinearIssueNode[][]; labels?: { id: string; name: string }[]; fail?: string } = {}) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const body = JSON.parse(String(init?.body ?? "{}"));
    const authorization = new Headers(init?.headers).get("Authorization");
    calls.push({ query: body.query, variables: body.variables, authorization });
    if (options.fail) return json({ errors: [{ message: options.fail }] }, 400);
    if (body.query.includes("issueCreate")) {
      const input = body.variables.input;
      return json({
        data: {
          issueCreate: {
            success: true,
            issue: node(99, {
              title: input.title,
              priority: input.priority,
              priorityLabel: "Urgent",
              updatedAt: new Date().toISOString(),
              state: { name: "Backlog", type: "backlog", color: "#bec2c8" },
              labels: { nodes: [] },
            }),
          },
        },
      });
    }
    if (body.query.includes("labels(first: 250)")) {
      return json({ data: { team: { labels: { nodes: options.labels ?? [] } } } });
    }
    const pages = options.pages ?? [[]];
    const index = body.variables.after ? Number(body.variables.after.replace("cursor-", "")) : 0;
    const hasNextPage = index + 1 < pages.length;
    return json({
      data: {
        issues: {
          nodes: pages[index],
          pageInfo: { hasNextPage, endCursor: hasNextPage ? `cursor-${index + 1}` : null },
        },
      },
    });
  });
  return calls;
}

test("Linear's issues map to what the page shows", () => {
  const issue = toCachedIssue(
    node(1, {
      completedAt: "2026-12-16T09:30:00.000Z",
      state: { name: "Done", type: "completed", color: "#5e6ad2" },
      labels: { nodes: [{ name: "Bug", color: "#eb5757" }, { name: "Dashboard", color: "#000" }] },
    }),
  );
  expect(issue).toEqual({
    issueId: "issue-1",
    identifier: "FB-1",
    title: "Issue 1",
    url: "https://linear.app/otto/issue/FB-1",
    stateName: "Done",
    stateType: "completed",
    stateColor: "#5e6ad2",
    priority: 2,
    priorityLabel: "High",
    labels: [
      { name: "Bug", color: "#eb5757" },
      { name: "Dashboard", color: "#000" },
    ],
    updatedAt: Date.parse("2026-12-11T12:00:00.000Z"),
    completedAt: Date.parse("2026-12-16T09:30:00.000Z"),
  });

  // Missing or odd fields fall back instead of failing the refresh.
  const odd = toCachedIssue(node(2, { state: null, labels: null, priority: 7, priorityLabel: "" }));
  expect(odd).toMatchObject({ stateName: "Unknown", stateType: "backlog", priority: 0, priorityLabel: "No priority", labels: [] });
  expect(odd).not.toHaveProperty("completedAt");
});

test("kinds map to the team's labels, like feedback's", () => {
  const labels = [
    { id: "l-bug", name: "Bug" },
    { id: "l-feature", name: "Feature" },
    { id: "l-improvement", name: "Improvement" },
    { id: "l-feedback", name: "Feedback" },
    { id: "l-test", name: "Test" },
  ];
  expect(kindLabels(labels, "bug")).toEqual(["l-bug"]);
  expect(kindLabels(labels, "idea")).toEqual(["l-feature"]);
  expect(kindLabels(labels, "improvement")).toEqual(["l-improvement"]);
  expect(kindLabels(labels, "other")).toEqual(["l-feedback"]);
  // No such label in the team: none.
  expect(kindLabels([], "improvement")).toEqual([]);
  vi.stubEnv("LINEAR_EXTRA_LABEL", "test");
  expect(kindLabels(labels, "bug")).toEqual(["l-bug", "l-test"]);
});

test("opening the page fetches every page of issues for the team, at most once a minute", async () => {
  const t = newBackend();
  const owner = await signInOwner(t);
  linearEnv();
  const calls = fakeLinear({ pages: [[node(1), node(2)], [node(3)]] });

  expect(await owner.as.action(api.issues.refresh, {})).toEqual({ refreshed: true });
  expect(calls).toHaveLength(2);
  expect(calls[0].authorization).toBe("lin-test");
  expect(calls[0].variables.filter.team).toEqual({ id: { eq: "team" } });
  // Open ones, and those done in the last 14 days.
  expect(calls[0].variables.filter.or[1].completedAt.gt).toBe("2026-12-03T18:00:00.000Z");
  expect(calls[1].variables.after).toBe("cursor-1");

  const listed = await owner.as.query(api.issues.list, {});
  expect(listed.configured).toBe(true);
  expect(listed.error).toBeNull();
  expect(listed.refreshedAt).toBeGreaterThanOrEqual(Date.parse("2026-12-17T18:00:00Z"));
  // Most recently updated first.
  expect(listed.issues.map((i) => i.identifier)).toEqual(["FB-3", "FB-2", "FB-1"]);

  // Within the minute: no call.
  vi.advanceTimersByTime(30_000);
  expect(await owner.as.action(api.issues.refresh, {})).toEqual({ refreshed: false });
  expect(calls).toHaveLength(2);

  // After it, the copy is replaced: FB-1 and FB-2 are gone from Linear's answer.
  vi.advanceTimersByTime(31_000);
  const later = fakeLinear({ pages: [[node(3), node(4)]] });
  expect(await owner.as.action(api.issues.refresh, {})).toEqual({ refreshed: true });
  expect(later).toHaveLength(1);
  expect((await owner.as.query(api.issues.list, {})).issues.map((i) => i.identifier)).toEqual(["FB-4", "FB-3"]);
});

test("a failed refresh keeps the last issues and says why", async () => {
  const t = newBackend();
  const owner = await signInOwner(t);
  linearEnv();
  fakeLinear({ pages: [[node(1)]] });
  await owner.as.action(api.issues.refresh, {});

  vi.advanceTimersByTime(61_000);
  fakeLinear({ fail: "Authentication required" });
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await owner.as.action(api.issues.refresh, {})).toEqual({ refreshed: false });
  const listed = await owner.as.query(api.issues.list, {});
  expect(listed.error).toContain("Authentication required");
  expect(listed.error).not.toContain("lin-test");
  expect(listed.issues).toHaveLength(1);
});

test("without Linear set up, nothing calls it and the page says so", async () => {
  const t = newBackend();
  const owner = await signInOwner(t);
  const calls = fakeLinear();
  expect(await owner.as.action(api.issues.refresh, {})).toEqual({ refreshed: false });
  const listed = await owner.as.query(api.issues.list, {});
  expect(listed).toMatchObject({ configured: false, issues: [] });
  await expect(
    owner.as.action(api.issues.create, { title: "Hi", description: "", kind: "idea", priority: 0 }),
  ).rejects.toThrow(/isn't set up/);
  expect(calls).toHaveLength(0);
});

test("a new issue gets its kind's label, priority and a footer, and lands in the audit log and list", async () => {
  const t = newBackend();
  const owner = await signInOwner(t);
  linearEnv();
  vi.stubEnv("LINEAR_PROJECT_ID", "project");
  const calls = fakeLinear({
    labels: [
      { id: "l-improvement", name: "Improvement" },
      { id: "l-feedback", name: "Feedback" },
    ],
  });

  const created = await owner.as.action(api.issues.create, {
    title: "  Sort  the leaderboard by streak ",
    description: "**Why:** people asked.",
    kind: "improvement",
    priority: 1,
  });
  expect(created).toEqual({
    identifier: "FB-99",
    title: "Sort the leaderboard by streak",
    url: "https://linear.app/otto/issue/FB-99",
  });

  const input = calls.find((c) => c.query.includes("issueCreate"))!.variables.input;
  expect(input).toEqual({
    teamId: "team",
    projectId: "project",
    title: "Sort the leaderboard by streak",
    description: "**Why:** people asked.\n\n_Filed by User owner from Otto's staff area._",
    priority: 1,
    labelIds: ["l-improvement"],
  });

  const audit = await t.run((ctx) => ctx.db.query("staffAudit").collect());
  expect(audit).toMatchObject([
    { actorId: "owner", action: "linear.create", details: "FB-99: Sort the leaderboard by streak" },
  ]);
  const listed = await owner.as.query(api.issues.list, {});
  expect(listed.issues).toMatchObject([{ identifier: "FB-99", stateType: "backlog", priority: 1 }]);

  // "Other" gets the Feedback label, like member feedback filed as Other.
  await owner.as.action(api.issues.create, { title: "Misc", description: "", kind: "other", priority: 0 });
  const other = calls.filter((c) => c.query.includes("issueCreate"))[1].variables.input;
  expect(other.labelIds).toEqual(["l-feedback"]);
  expect(other.description).toBe("_Filed by User owner from Otto's staff area._");
});

test("editors and up can file issues, viewers can only see them", async () => {
  const t = newBackend();
  const owner = await signInOwner(t);
  const editor = await signIn(t, { discordId: "staff-1" });
  const viewer = await signIn(t, { discordId: "staff-2" });
  await t.run(async (ctx) => {
    // No role reads as Editor.
    await ctx.db.insert("staff", {
      userId: editor.userId,
      discordId: "staff-1",
      email: "staff@example.com",
      passwordSet: true,
      addedBy: "owner",
      addedAt: 0,
    });
    await ctx.db.insert("staff", {
      userId: viewer.userId,
      discordId: "staff-2",
      email: "viewer@example.com",
      passwordSet: true,
      addedBy: "owner",
      addedAt: 0,
      role: "viewer",
    });
  });
  linearEnv();
  const calls = fakeLinear();

  expect((await owner.as.query(api.issues.list, {})).canFile).toBe(true);
  expect((await editor.as.query(api.issues.list, {})).canFile).toBe(true);
  expect((await viewer.as.query(api.issues.list, {})).canFile).toBe(false);
  await editor.as.action(api.issues.create, { title: "From staff", description: "", kind: "bug", priority: 0 });
  await expect(
    viewer.as.action(api.issues.create, { title: "From a viewer", description: "", kind: "bug", priority: 0 }),
  ).rejects.toThrow(/Viewers can't file issues/);
  expect(calls.filter((c) => c.query.includes("issueCreate"))).toHaveLength(1);
});

test("new issues need a title and a real priority, and only staff can file or see them", async () => {
  const t = newBackend();
  const owner = await signInOwner(t);
  linearEnv();
  const calls = fakeLinear();
  await expect(
    owner.as.action(api.issues.create, { title: "   ", description: "", kind: "bug", priority: 0 }),
  ).rejects.toThrow(/title/);
  await expect(
    owner.as.action(api.issues.create, { title: "x".repeat(201), description: "", kind: "bug", priority: 0 }),
  ).rejects.toThrow(/200 characters or fewer/);
  await expect(
    owner.as.action(api.issues.create, { title: "Ok", description: "", kind: "bug", priority: 5 }),
  ).rejects.toThrow(/priority/);

  const stranger = await signIn(t, { discordId: "42" });
  await expect(
    stranger.as.action(api.issues.create, { title: "Ok", description: "", kind: "bug", priority: 0 }),
  ).rejects.toThrow(/Otto staff/);
  await expect(stranger.as.action(api.issues.refresh, {})).rejects.toThrow(/Otto staff/);
  await expect(stranger.as.query(api.issues.list, {})).rejects.toThrow(/Otto staff/);
  expect(calls).toHaveLength(0);
});
