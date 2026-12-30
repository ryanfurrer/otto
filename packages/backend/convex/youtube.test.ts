/**
 * YouTube live alerts when the public uploads feed fails: the Data API fills
 * in, within a limit, and nobody is alerted twice or about old streams.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { internal } from "./_generated/api";
import { addGuild, newBackend } from "./test.setup";

type Backend = ReturnType<typeof newBackend>;

const NOW = Date.parse("2026-12-30T12:00:00Z");
const channel = (n: number) => `UC${String(n).padStart(22, "0")}`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** Stands in for YouTube and Discord. Channels in `feeds` and `uploads` answer with videos or an error status. */
function stubNetwork(options: {
  feeds?: Record<string, string[] | number>;
  uploads?: Record<string, string[] | number>;
  live?: Record<string, { channelId: string; startedAt: number }>;
}) {
  const lookedUp: string[] = [];
  const alerts: string[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname === "/feeds/videos.xml") {
      const id = url.searchParams.get("channel_id")!;
      const feed = options.feeds?.[id] ?? 503;
      if (typeof feed === "number") return new Response("", { status: feed });
      return new Response(
        feed
          .map((v) => `<entry><yt:videoId>${v}</yt:videoId><yt:channelId>${id}</yt:channelId></entry>`)
          .join(""),
      );
    }
    if (url.pathname.endsWith("/playlistItems")) {
      const id = url.searchParams.get("playlistId")!.replace(/^UU/, "UC");
      lookedUp.push(id);
      const uploads = options.uploads?.[id] ?? [];
      if (typeof uploads === "number") return json({ error: { message: "no" } }, uploads);
      return json({ items: uploads.map((videoId) => ({ contentDetails: { videoId } })) });
    }
    if (url.pathname.endsWith("/videos")) {
      const ids = url.searchParams.get("id")!.split(",");
      return json({
        items: ids.flatMap((id) => {
          const video = options.live?.[id];
          if (!video) return [];
          return {
            id,
            snippet: { channelId: video.channelId, title: id, channelTitle: "", liveBroadcastContent: "live" },
            liveStreamingDetails: { actualStartTime: new Date(video.startedAt).toISOString() },
          };
        }),
      });
    }
    if (url.hostname === "discord.com") {
      alerts.push(String(init?.body));
      return json({ id: "1" });
    }
    if (url.hostname === "pubsubhubbub.appspot.com") return new Response("", { status: 202 });
    throw new Error(`Unexpected request to ${url.hostname}${url.pathname}`);
  });
  return { lookedUp, alerts };
}

async function follow(t: Backend, channelId: string) {
  return await t.run(async (ctx) => {
    const sourceId = await ctx.db.insert("streamSources", {
      platform: "youtube",
      externalId: channelId,
      login: channelId,
      displayName: channelId,
      isLive: false,
      eventSubIds: [],
    });
    await ctx.db.insert("streamSubscriptions", {
      guildId: "g1",
      sourceId,
      channelId: "222222222222222222",
      pingRoleIds: [],
      addedBy: "42",
      createdAt: NOW,
    });
    return sourceId;
  });
}

const poll = (t: Backend) => t.action(internal.youtube.pollFeeds, {});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  vi.stubEnv("YOUTUBE_API_KEY", "key");
  vi.stubEnv("YOUTUBE_WEBSUB_SECRET", "secret");
  vi.stubEnv("DISCORD_BOT_TOKEN", "token");
  vi.stubEnv("CONVEX_SITE_URL", "https://example.test");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test.each([503, 404])("a stream is announced once when the feed answers %i", async (status) => {
  const t = newBackend();
  await addGuild(t);
  await follow(t, channel(1));
  const { alerts } = stubNetwork({
    feeds: { [channel(1)]: status },
    uploads: { [channel(1)]: ["stream1"] },
    live: { stream1: { channelId: channel(1), startedAt: NOW - 60_000 } },
  });
  await poll(t);
  await poll(t);
  expect(alerts).toHaveLength(1);
  expect(alerts[0]).toContain("stream1");
});

test("a working feed never uses the Data API's upload list", async () => {
  const t = newBackend();
  await addGuild(t);
  await follow(t, channel(1));
  const { alerts, lookedUp } = stubNetwork({
    feeds: { [channel(1)]: ["stream1"] },
    live: { stream1: { channelId: channel(1), startedAt: NOW } },
  });
  await poll(t);
  expect(alerts).toHaveLength(1);
  expect(lookedUp).toEqual([]);
});

test("a channel that fails both ways is reported and doesn't stop the others", async () => {
  const t = newBackend();
  await addGuild(t);
  await follow(t, channel(1));
  await follow(t, channel(2));
  const { alerts } = stubNetwork({
    uploads: { [channel(1)]: 500, [channel(2)]: ["stream2"] },
    live: { stream2: { channelId: channel(2), startedAt: NOW } },
  });
  await poll(t);
  expect(alerts).toHaveLength(1);
  expect(alerts[0]).toContain("stream2");
  expect(console.error).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(vi.mocked(console.error).mock.calls[0])).toContain(channel(1));
});

test("lookups stay within the limit, and every channel gets a turn", async () => {
  const t = newBackend();
  await addGuild(t);
  const channels = Array.from({ length: 45 }, (_, i) => channel(i));
  for (const id of channels) await follow(t, id);
  const { lookedUp } = stubNetwork({});
  for (let run = 1; run <= 3; run++) {
    await poll(t);
    expect(lookedUp).toHaveLength(run * 20);
    vi.setSystemTime(NOW + run * 5 * 60_000);
  }
  expect(new Set(lookedUp)).toEqual(new Set(channels));
});

test("following a channel mid-stream while the feed is down doesn't announce that stream", async () => {
  const t = newBackend();
  await addGuild(t);
  const sourceId = await follow(t, channel(1));
  const { alerts } = stubNetwork({
    uploads: { [channel(1)]: ["stream1"] },
    live: { stream1: { channelId: channel(1), startedAt: NOW - 60_000 } },
  });
  await t.action(internal.youtube.setUpSource, { sourceId, channelId: channel(1) });
  await poll(t);
  expect(alerts).toEqual([]);
  expect((await t.run((ctx) => ctx.db.get(sourceId)))?.isLive).toBe(true);
});
