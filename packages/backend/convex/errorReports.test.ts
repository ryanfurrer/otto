/**
 * Error reports: private data never leaves, failures nobody is waiting on are
 * still reported, and nothing is sent for expected errors or without a token.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { internal } from "./_generated/api";
import { cleanExceptionProperties, redact, repeatGuard } from "./lib/errorReport";
import { reportError } from "./lib/reportError";
import { newBackend } from "./test.setup";

type Report = {
  token: string;
  event: string;
  properties: {
    app: string;
    context: string;
    $exception_list: { type: string; value: string; stacktrace?: { frames: { filename: string }[] } }[];
    $exception_fingerprint: string;
  };
};

function catchReports(respond: () => Response = () => new Response("{}")) {
  const reports: Report[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.startsWith("https://us.i.posthog.com/")) throw new Error("Unexpected request");
    reports.push(JSON.parse(String(init?.body)) as Report);
    return respond();
  });
  return reports;
}

beforeEach(() => {
  vi.stubEnv("POSTHOG_PROJECT_TOKEN", "phc_test");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("redact", () => {
  test.each([
    ["Discord ids", "Discord API 500 on /channels/123456789012345678/messages", "123456789012345678"],
    ["emails", "No account for maya.r+otto@example.co.uk", "maya"],
    ["quoted text", 'Unexpected token h, "hello from "Maya"" is not valid JSON', "Maya"],
    ["quoted text with an apostrophe", "Bad name 'Maya's server' given", "Maya"],
    ["a quote cut short", 'Bad value "Maya said', "Maya"],
    ["data", 'Failed: {"content":"see you at 5","author":{"username":"maya"}}', "see you"],
    ["data cut short", "Failed: {content: see you at 5", "see you"],
    ["link paths and queries", "Fetching https://example.com/maya/secret?code=abc failed", "maya"],
    ["API keys", "Key sk-ant-api03-AbCdEfGh1234567890 refused", "AbCdEfGh"],
    ["Convex ids", "No document js70mhmtyc62pvgj6jhc8h9y9x8m4xtp", "js70mhmtyc62"],
  ])("removes %s", (_what, text, secret) => {
    expect(redact(text)).not.toContain(secret);
  });

  test("keeps what's needed to find the bug", () => {
    expect(redact("Cannot read properties of undefined (reading 'name')")).toBe(
      "Cannot read properties of undefined (reading 'name')",
    );
    expect(redact("Discord API 503 on /gateway")).toBe("Discord API 503 on /gateway");
    expect(redact("[CONVEX M(reminders:create)] [Request ID: 9af3b1c2d4e5f601] Server Error")).toBe(
      "[CONVEX M(reminders:create)] [Request ID: 9af3b1c2d4e5f601] Server Error",
    );
  });
});

describe("cleanExceptionProperties", () => {
  const clean = (value: string, filename = "/app/src/index.ts") =>
    cleanExceptionProperties(
      { context: "Reminder failed", $exception_list: [{ type: "Error", value, stacktrace: { type: "raw", frames: [{ filename, vars: { name: "Maya" }, context_line: "Maya" }] } }] },
      "bot",
    );

  test("the same failure is one issue, whatever its numbers and request id", () => {
    const one = clean("[Request ID: 9af3b1c2d4e5f601] took 12 tries");
    const two = clean("[Request ID: 0011223344556677] took 7 tries");
    expect(one.$exception_fingerprint).toBe(two.$exception_fingerprint);
    expect(one.$exception_fingerprint).not.toBe(clean("Something else").$exception_fingerprint);
  });

  test("page addresses, variables and source lines in stack frames are dropped", () => {
    const page = JSON.stringify(clean("x", "https://otto.example/g/123456789012345678/trackers/kudos"));
    expect(page).not.toMatch(/123456789012345678|kudos|Maya/);
    expect(JSON.stringify(clean("x", "https://otto.example/_next/static/chunks/a.js?v=1"))).toContain(
      '"/_next/static/chunks/a.js"',
    );
  });
});

test("a repeated failure is sent once a minute", () => {
  let now = 0;
  const allow = repeatGuard(() => now);
  expect([allow("a"), allow("a"), allow("b")]).toEqual([true, false, true]);
  now = 60_000;
  expect(allow("a")).toBe(true);
});

describe("reportError", () => {
  test("sends the context and code location, and keeps details to the log", async () => {
    const reports = catchReports();
    await reportError("Reminder failed to post", new TypeError("x is not a function"), { userId: "maya-42" });
    expect(reports).toHaveLength(1);
    const [{ token, event, properties }] = reports;
    expect({ token, event, app: properties.app }).toEqual({ token: "phc_test", event: "$exception", app: "backend" });
    expect(properties.$exception_list[0]).toMatchObject({
      type: "TypeError",
      value: "Reminder failed to post: x is not a function",
    });
    expect(properties.$exception_list[0].stacktrace?.frames.map((f) => f.filename).join()).toContain("errorReports.test.ts");
    expect(JSON.stringify(reports)).not.toContain("maya-42");
    expect(console.error).toHaveBeenCalledWith("Reminder failed to post", { userId: "maya-42" }, expect.any(TypeError));
  });

  test("sends nothing without a token", async () => {
    vi.stubEnv("POSTHOG_PROJECT_TOKEN", "");
    const reports = catchReports();
    await reportError("Reminder failed to post", new Error("x"));
    expect(reports).toEqual([]);
  });

  test("a failing PostHog never breaks the caller", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("offline");
    });
    await expect(reportError("Reminder failed to post", new Error("x"))).resolves.toBeUndefined();
  });
});

describe("failures nobody is waiting on", () => {
  test("an action that throws is reported under its name, and still fails", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "key");
    vi.stubEnv("YOUTUBE_WEBSUB_SECRET", "secret");
    const reports = catchReports();
    await expect(newBackend().action(internal.youtube.check, { videoIds: ["v1"] })).rejects.toThrow();
    expect(reports.map((r) => r.properties.context)).toEqual(["youtube:check"]);
  });

  test("a cron's mutation that throws is reported under its name, and still fails", async () => {
    const reports = catchReports();
    const t = newBackend();
    await expect(t.action(internal.errorReports.runMutation, { name: "trackers:purge" })).rejects.toThrow();
    expect(reports.map((r) => r.properties.context)).toEqual(["trackers:purge"]);
  });

  test("a cron's mutation that works is run and not reported", async () => {
    const reports = catchReports();
    const t = newBackend();
    await t.action(internal.errorReports.runMutation, { name: "notify:pruneClosedDms" });
    expect(reports).toEqual([]);
  });

  test("scheduled mutations that failed in the last hour are reported once each", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-30T12:00:00Z") });
    const reports = catchReports();
    const t = newBackend();
    const failing = await t.run(async (ctx) => {
      await ctx.scheduler.runAfter(0, internal.notify.pruneClosedDms, {});
      return [
        await ctx.scheduler.runAfter(0, internal.trackers.purge, {} as never),
        await ctx.scheduler.runAfter(0, internal.trackers.purge, {} as never),
      ];
    });
    vi.runAllTimers();
    await t.finishInProgressScheduledFunctions();
    // Convex keeps the error's text on a failed job. convex-test marks it failed without the text.
    const error = 'Uncaught TypeError: Bad name "Maya"\n    at handler (../convex/trackers.ts:10:5)';
    await t.run(async (ctx) => {
      for (const id of failing) await ctx.db.patch(id as never, { state: { kind: "failed", error } } as never);
    });

    vi.setSystemTime(Date.parse("2026-12-30T12:30:00Z"));
    await t.action(internal.errorReports.reportFailedJobs, {});
    expect(reports.map((r) => r.properties.context)).toEqual(["trackers:purge"]);
    expect(reports[0].properties.$exception_list[0]).toMatchObject({
      type: "TypeError",
      value: "trackers:purge: Bad name [text]",
      stacktrace: { frames: [{ filename: "../convex/trackers.ts" }] },
    });

    vi.setSystemTime(Date.parse("2026-12-30T13:30:00Z"));
    await t.action(internal.errorReports.reportFailedJobs, {});
    expect(reports).toHaveLength(1);
  });
});

test("every action uses the builders that report errors", () => {
  const sources = import.meta.glob("./**/*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
  const allowed = ["./lib/reportError.ts", "./errorReports.ts"];
  const raw = Object.entries(sources).filter(
    ([path, source]) =>
      !allowed.includes(path) &&
      !path.includes("_generated") &&
      !path.endsWith(".test.ts") &&
      [...source.matchAll(/import \{([^}]*)\} from "[./]+_generated\/server"/g)].some(([, names]) =>
        /\b(action|internalAction|httpAction)\b/.test(names),
      ),
  );
  expect(raw.map(([path]) => path)).toEqual([]);
});
