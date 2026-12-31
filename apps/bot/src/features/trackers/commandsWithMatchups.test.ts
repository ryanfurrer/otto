import type { Client } from "discord.js";
import { beforeEach, expect, test, vi } from "vitest";
import type { SlashCommand } from "../../core/types";
import type { LiveGuild } from "./live";
import type { LiveMatchups } from "./matchups";

type Subscription = { deliver: (answer: unknown) => void; fail: (error: Error) => void };
const subscriptions: Record<string, Subscription> = {};
const query = vi.fn();
vi.mock("../../core/convex", () => ({
  api: {
    trackers: { liveForBot: "trackers" },
    matchups: { liveForBot: "matchups" },
    leaderboards: { userStats: "userStats" },
  },
  secret: () => "secret",
  convex: () => ({ query }),
  convexLive: () => ({
    onUpdate: (name: string, _args: unknown, deliver: Subscription["deliver"], fail: Subscription["fail"]) => {
      subscriptions[name] = { deliver, fail };
    },
  }),
}));
const reportError = vi.fn();
vi.mock("../../core/report", () => ({ reportError }));

const karma: LiveMatchups[number]["matchups"][number] = { key: "karma", name: "Karma", emojiDisplay: "⚖️" };
const guilds = [
  { guildId: "1", trackers: [{ key: "kudos", name: "Kudos", emojiDisplay: "🙌", kind: "reaction" }] },
] as unknown as LiveGuild[];

async function start() {
  const { leaderboardCommands } = await import("./leaderboards");
  const registered = vi.fn<(names: string[] | undefined) => void>();
  leaderboardCommands.start({} as Client<true>, (byGuild: Map<string, SlashCommand[]>) =>
    registered(byGuild.get("1")?.map((c) => c.data.name)),
  );
  return registered;
}

beforeEach(() => {
  vi.resetModules();
  reportError.mockClear();
});

test("matchups that arrive before the trackers wait, so they never register a server without its trackers", async () => {
  const registered = await start();
  subscriptions.matchups.deliver([{ guildId: "1", matchups: [karma] }]);
  expect(registered).not.toHaveBeenCalled();
  subscriptions.trackers.deliver(guilds);
  expect(registered).toHaveBeenLastCalledWith(["kudos", "karma"]);
});

test("trackers keep their commands when matchups fail to load", async () => {
  const registered = await start();
  subscriptions.matchups.fail(new Error("Matchups are broken"));
  subscriptions.trackers.deliver(guilds);
  expect(registered).toHaveBeenLastCalledWith(["kudos"]);
  expect(reportError).toHaveBeenCalledOnce();
});

test("a matchup whose command Discord wouldn't take is left out, and the rest register", async () => {
  const registered = await start();
  subscriptions.trackers.deliver(guilds);
  subscriptions.matchups.deliver([{ guildId: "1", matchups: [{ ...karma, key: "Not a command!" }, karma] }]);
  expect(registered).toHaveBeenLastCalledWith(["kudos", "karma"]);
  expect(reportError).toHaveBeenCalledOnce();
});

test("/stats still answers in a server with the most trackers and a matchup", async () => {
  const { trackerCommands } = await import("./commands");
  const counts = { day: 1, week: 1, month: 1, year: 1, all: 1 };
  const side = { key: "kudos", name: "Kudos", emojiDisplay: "🙌" };
  const even = { side: null, lead: 0 };
  query.mockResolvedValue({
    stats: Array.from({ length: 25 }, () => ({ tracker: side, counts })),
    matchups: [{ matchup: { ...karma, first: side, second: side }, leads: { day: even, week: even, month: even, year: even, all: even } }],
  });
  const reply = vi.fn();
  const user = { id: "1", displayName: "Sam", displayAvatarURL: () => "https://otto.test/sam.png" };
  await trackerCommands[0]!.execute({
    options: { getUser: () => null, getMember: () => null },
    user,
    member: user,
    guildId: "1",
    reply,
  } as unknown as Parameters<SlashCommand["execute"]>[0]);
  expect(reply.mock.calls[0]![0].embeds[0].data.fields).toHaveLength(25);
});
