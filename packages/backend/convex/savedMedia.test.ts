/**
 * Images and embeds on saved messages: Discord's file links expire, so the
 * board refreshes them through Discord when someone looks, in batches, and
 * caches the fresh ones. A link Discord refused waits an hour, a failure that
 * should pass waits about a minute, and "Try again" skips the wait. Embeds are
 * kept, trimmed.
 */
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import {
  EMBEDS_MAX,
  isRefreshable,
  mediaExpiry,
  mediaKey,
  needsRefresh,
  refreshableForm,
  REFRESH_WITHIN_MS,
  trimEmbeds,
  youtubePlayer,
  youtubeThumbnail,
} from "./lib/media";
import { addGuild, newBackend, signIn } from "./test.setup";

const SECRET = "test-bot-secret";
const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 17, 12);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv("BOT_SECRET", SECRET);
  vi.stubEnv("DISCORD_BOT_TOKEN", "MTIz.fake.token");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** A signed Discord file link that expires at `expiresAt` (ms). */
function cdn(name: string, expiresAt: number, host = "cdn.discordapp.com") {
  const ex = Math.floor(expiresAt / 1000).toString(16);
  return `https://${host}/attachments/111/222/${name}?ex=${ex}&is=6760c3a1&hm=abc123&`;
}

/** Whether the board was told refreshing a file's link failed. Files saved without a link don't have the flag. */
function failedFlag(file: object) {
  return (file as { failed?: true }).failed;
}

type Backend = ReturnType<typeof newBackend>;
type SaveArgs = Partial<FunctionArgs<typeof api.saved.saveFromBot>>;

function save(t: Backend, extra: SaveArgs = {}) {
  return t.mutation(api.saved.saveFromBot, {
    secret: SECRET,
    guildId: "g1",
    channelId: "c1",
    messageId: "m1",
    userId: "1000",
    author: { id: "2000", name: "Sam" },
    content: "look",
    attachments: 0,
    postedAt: 0,
    ...extra,
  });
}

async function listFor(as: Awaited<ReturnType<typeof signIn>>["as"]) {
  return (await as.query(api.saved.list, { paginationOpts: { numItems: 20, cursor: null } })).page;
}

/**
 * Fake Discord's refresh endpoint: every link comes back good for another day,
 * unless it's in `deleted` (left out) or `unchanged` (the same link back).
 * `status` answers with that error instead (a 429 says `retryAfter` seconds),
 * and `network` throws like fetch does offline. Returns each call's links.
 */
type FakeAnswer = {
  deleted?: string[];
  unchanged?: string[];
  fail?: boolean;
  status?: number;
  retryAfter?: number;
  network?: boolean;
};

function fakeRefresh({
  deleted = [],
  unchanged = [],
  fail = false,
  status = fail ? 500 : 200,
  retryAfter = 1.5,
  network = false,
}: FakeAnswer = {}) {
  const calls: string[][] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      if (url !== "https://discord.com/api/v10/attachments/refresh-urls" || init.method !== "POST") {
        return new Response("not faked", { status: 500 });
      }
      const { attachment_urls } = JSON.parse(String(init.body)) as { attachment_urls: string[] };
      calls.push(attachment_urls);
      if (network) throw new TypeError("fetch failed");
      if (status === 429) {
        return new Response(JSON.stringify({ message: "You are being rate limited.", retry_after: retryAfter, global: false }), {
          status: 429,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (status !== 200) return new Response("oops", { status });
      const named = (original: string, names: string[]) => names.some((name) => original.includes(name));
      const refreshed_urls = attachment_urls
        .filter((original) => !named(original, deleted))
        .map((original) => ({
          original,
          refreshed: named(original, unchanged)
            ? original
            : cdn(new URL(original).pathname.split("/").pop()!, Date.now() + 24 * HOUR),
        }));
      return new Response(JSON.stringify({ refreshed_urls }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
  return calls;
}

// --------------------------------------------------------------- the links

describe("Discord file links", () => {
  test("reads the expiry from the ex param", () => {
    expect(mediaExpiry(cdn("cat.png", NOW + 5 * HOUR))).toBe(NOW + 5 * HOUR);
    expect(mediaExpiry("https://cdn.discordapp.com/attachments/1/2/cat.png?ex=6761f2a1&is=1&hm=2")).toBe(
      0x6761f2a1 * 1000,
    );
    expect(mediaExpiry("https://cdn.discordapp.com/attachments/1/2/cat.png")).toBeUndefined();
    expect(mediaExpiry("https://cdn.discordapp.com/attachments/1/2/cat.png?ex=nothex")).toBeUndefined();
    expect(mediaExpiry("not a url")).toBeUndefined();
  });

  test("only signed Discord attachment links can be refreshed", () => {
    expect(isRefreshable(cdn("cat.png", NOW))).toBe(true);
    expect(isRefreshable(cdn("cat.png", NOW, "media.discordapp.net"))).toBe(true);
    expect(isRefreshable("https://i.imgur.com/cat.png")).toBe(false);
    expect(isRefreshable("https://cdn.discordapp.com/attachments/1/2/cat.png")).toBe(false);
    expect(isRefreshable("https://cdn.discordapp.com/avatars/1/abc.png?ex=6761f2a1")).toBe(false);
  });

  test("needs a refresh when it expires within an hour", () => {
    expect(needsRefresh(cdn("a.png", NOW - HOUR), NOW)).toBe(true);
    expect(needsRefresh(cdn("a.png", NOW + REFRESH_WITHIN_MS - 60_000), NOW)).toBe(true);
    expect(needsRefresh(cdn("a.png", NOW + 2 * HOUR), NOW)).toBe(false);
    expect(needsRefresh("https://i.imgur.com/cat.png", NOW)).toBe(false);
  });

  test("the media proxy and the CDN are the same file", () => {
    const proxied = `${cdn("cat.png", NOW, "media.discordapp.net")}width=400&height=300`;
    expect(mediaKey(proxied)).toBe(mediaKey(cdn("cat.png", NOW + HOUR)));
    const form = new URL(refreshableForm(proxied));
    expect(form.hostname).toBe("cdn.discordapp.com");
    expect([...form.searchParams.keys()]).toEqual(["ex", "is", "hm"]);
  });
});

// --------------------------------------------------------------- refreshing

describe("refreshMedia", () => {
  test("refreshes links about to expire and the board shows the fresh ones", async () => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    const old = cdn("cat.png", NOW + 10 * 60 * 1000);
    await save(t, { attachments: 1, files: [{ name: "cat.png", kind: "image", url: old, width: 400, height: 300 }] });
    const calls = fakeRefresh();

    const [before] = await listFor(as);
    expect(before.files[0]).toMatchObject({ url: old, expiresAt: NOW + 10 * 60 * 1000, width: 400 });
    expect(before.mediaExpiresAt).toBe(NOW + 10 * 60 * 1000);

    expect(await as.action(api.saved.refreshMedia, { ids: [before._id] })).toMatchObject({ refreshed: 1 });
    expect(calls).toHaveLength(1);

    const [after] = await listFor(as);
    expect(after.files[0].url).toBe(cdn("cat.png", NOW + 24 * HOUR));
    expect(after.mediaExpiresAt).toBe(NOW + 24 * HOUR);
  });

  test("a cached fresh link doesn't call Discord again", async () => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    await save(t, { attachments: 1, files: [{ name: "cat.png", kind: "image", url: cdn("cat.png", NOW - HOUR) }] });
    const calls = fakeRefresh();
    const [item] = await listFor(as);

    await as.action(api.saved.refreshMedia, { ids: [item._id] });
    expect(await as.action(api.saved.refreshMedia, { ids: [item._id] })).toMatchObject({ refreshed: 0 });
    expect(calls).toHaveLength(1);

    // A day later it's stale again, and gets one more call.
    vi.setSystemTime(NOW + 24 * HOUR - 30 * 60 * 1000);
    await as.action(api.saved.refreshMedia, { ids: [item._id] });
    expect(calls).toHaveLength(2);
  });

  test("links that still have a while left aren't refreshed", async () => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    await save(t, { attachments: 1, files: [{ name: "cat.png", kind: "image", url: cdn("cat.png", NOW + 20 * HOUR) }] });
    const calls = fakeRefresh();
    const [item] = await listFor(as);
    expect(await as.action(api.saved.refreshMedia, { ids: [item._id] })).toMatchObject({ refreshed: 0 });
    expect(calls).toHaveLength(0);
  });

  test("asks Discord 50 links at a time", async () => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    // Three messages with 30, 30 and 10 stale files: 70 links, so two calls.
    for (const [i, count] of [30, 30, 10].entries()) {
      await save(t, {
        messageId: `m${i}`,
        attachments: count,
        files: Array.from({ length: count }, (_, j) => ({
          name: `f${i}-${j}.png`,
          kind: "image" as const,
          url: cdn(`f${i}-${j}.png`, NOW - HOUR),
        })),
      });
    }
    const calls = fakeRefresh();
    const ids = (await listFor(as)).map((item) => item._id);

    expect(await as.action(api.saved.refreshMedia, { ids })).toMatchObject({ refreshed: 70 });
    expect(calls.map((c) => c.length)).toEqual([50, 20]);
  });

  test("the same file on two saves is asked about once", async () => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    const url = cdn("cat.png", NOW - HOUR);
    await save(t, { messageId: "m1", attachments: 1, files: [{ name: "cat.png", kind: "image", url }] });
    await save(t, {
      messageId: "m2",
      embeds: [{ type: "image", url, thumbnail: { url: url.replace("cdn.discordapp.com", "media.discordapp.net") } }],
    });
    const calls = fakeRefresh();
    const ids = (await listFor(as)).map((item) => item._id);
    await as.action(api.saved.refreshMedia, { ids });
    expect(calls).toEqual([[refreshableForm(url)]]);

    // Both saves show the fresh link.
    for (const item of await listFor(as)) {
      const shown = item.files[0]?.url ?? item.embeds[0].thumbnail?.url;
      expect(shown).toBe(cdn("cat.png", NOW + 24 * HOUR));
    }
  });

  test("a link Discord refused waits an hour, and the board shows its name", async () => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    await save(t, { attachments: 1, files: [{ name: "gone.png", kind: "image", url: cdn("gone.png", NOW - HOUR) }] });
    const calls = fakeRefresh({ deleted: ["gone.png"] });
    const [item] = await listFor(as);

    expect(await as.action(api.saved.refreshMedia, { ids: [item._id] })).toMatchObject({ refreshed: 0, failed: 1 });
    expect(failedFlag((await listFor(as))[0].files[0])).toBe(true);

    vi.setSystemTime(NOW + 59 * 60 * 1000);
    await as.action(api.saved.refreshMedia, { ids: [item._id] });
    expect(calls).toHaveLength(1);

    vi.setSystemTime(NOW + HOUR + 1000);
    await as.action(api.saved.refreshMedia, { ids: [item._id] });
    expect(calls).toHaveLength(2);
  });

  test.each([
    ["the same link comes back", { unchanged: ["cat.png"] }],
    ["Discord answers 404", { status: 404 }],
    ["Discord answers 400", { status: 400 }],
  ])("waits an hour when %s", async (_, answer) => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    await save(t, { attachments: 1, files: [{ name: "cat.png", kind: "image", url: cdn("cat.png", NOW - HOUR) }] });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const calls = fakeRefresh(answer);
    const [item] = await listFor(as);

    await as.action(api.saved.refreshMedia, { ids: [item._id] });
    vi.setSystemTime(NOW + 30 * 60 * 1000);
    await as.action(api.saved.refreshMedia, { ids: [item._id] });
    expect(calls).toHaveLength(1);
    expect(failedFlag((await listFor(as))[0].files[0])).toBe(true);
  });

  test.each([
    ["Discord answers 500", { status: 500 }],
    ["Discord answers 503", { status: 503 }],
    ["the network fails", { network: true }],
  ])("tries again after a minute when %s", async (_, answer) => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    await save(t, { attachments: 1, files: [{ name: "cat.png", kind: "image", url: cdn("cat.png", NOW - HOUR) }] });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = fakeRefresh(answer);
    const [item] = await listFor(as);

    // It doesn't fail the page, and the board shows the name meanwhile.
    expect(await as.action(api.saved.refreshMedia, { ids: [item._id] })).toMatchObject({ refreshed: 0, failed: 1 });
    expect(failing).toHaveLength(1);
    expect(failedFlag((await listFor(as))[0].files[0])).toBe(true);

    const calls = fakeRefresh();
    await as.action(api.saved.refreshMedia, { ids: [item._id] });
    expect(calls).toHaveLength(0);

    vi.setSystemTime(NOW + 61 * 1000);
    expect(await as.action(api.saved.refreshMedia, { ids: [item._id] })).toMatchObject({ refreshed: 1 });
    expect(calls).toHaveLength(1);
    expect(failedFlag((await listFor(as))[0].files[0])).toBeUndefined();
  });

  test("a 429 waits at least Discord's retry_after, for every link", async () => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    const a = cdn("a.png", NOW - HOUR);
    await save(t, { messageId: "m1", attachments: 1, files: [{ name: "a.png", kind: "image", url: a }] });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const limited = fakeRefresh({ status: 429, retryAfter: 150 });
    const [first] = await listFor(as);

    // No waiting it out inside the call: one request, then it's noted.
    expect(await as.action(api.saved.refreshMedia, { ids: [first._id] })).toMatchObject({
      refreshed: 0,
      failed: 1,
      rateLimitedUntil: NOW + 150_000,
    });
    expect(limited).toHaveLength(1);

    // 90 seconds on is past the usual minute but inside retry_after, and a file that never failed waits too.
    const b = cdn("b.png", NOW - HOUR);
    await save(t, { messageId: "m2", attachments: 1, files: [{ name: "b.png", kind: "image", url: b }] });
    const ids = (await listFor(as)).map((item) => item._id);
    const calls = fakeRefresh();
    vi.setSystemTime(NOW + 90 * 1000);
    expect(await as.action(api.saved.refreshMedia, { ids })).toMatchObject({ refreshed: 0, failed: 1 });
    expect(calls).toHaveLength(0);
    expect((await listFor(as)).every((item) => failedFlag(item.files[0]))).toBe(true);

    vi.setSystemTime(NOW + 151 * 1000);
    expect(await as.action(api.saved.refreshMedia, { ids })).toMatchObject({ refreshed: 2 });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual(expect.arrayContaining([refreshableForm(a), refreshableForm(b)]));
  });

  test("a short retry_after still waits a minute", async () => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    await save(t, { attachments: 1, files: [{ name: "a.png", kind: "image", url: cdn("a.png", NOW - HOUR) }] });
    vi.spyOn(console, "error").mockImplementation(() => {});
    fakeRefresh({ status: 429, retryAfter: 2 });
    const [item] = await listFor(as);
    await as.action(api.saved.refreshMedia, { ids: [item._id] });

    const calls = fakeRefresh();
    vi.setSystemTime(NOW + 30 * 1000);
    await as.action(api.saved.refreshMedia, { ids: [item._id] });
    expect(calls).toHaveLength(0);
    vi.setSystemTime(NOW + 61 * 1000);
    await as.action(api.saved.refreshMedia, { ids: [item._id] });
    expect(calls).toHaveLength(1);
  });

  test("external links aren't sent to Discord", async () => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    await save(t, {
      embeds: [{ type: "image", url: "https://i.imgur.com/cat.png", thumbnail: { url: "https://i.imgur.com/cat.png" } }],
    });
    const calls = fakeRefresh();
    const [item] = await listFor(as);
    expect(item.mediaExpiresAt).toBeUndefined();
    expect(item.embeds[0].thumbnail).toEqual({ url: "https://i.imgur.com/cat.png" });
    await as.action(api.saved.refreshMedia, { ids: [item._id] });
    expect(calls).toHaveLength(0);
  });

  test("Try again skips the wait for that file only", async () => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    const gone = cdn("gone.png", NOW - HOUR);
    const other = cdn("other.png", NOW - HOUR);
    await save(t, {
      attachments: 2,
      files: [
        { name: "gone.png", kind: "image", url: gone },
        { name: "other.png", kind: "image", url: other },
      ],
    });
    fakeRefresh({ deleted: ["gone.png", "other.png"] });
    const [item] = await listFor(as);
    await as.action(api.saved.refreshMedia, { ids: [item._id] });

    // Discord has the file again: Try again on it asks right away, without the hour's wait.
    const calls = fakeRefresh();
    await as.action(api.saved.refreshMedia, { ids: [item._id] });
    expect(calls).toHaveLength(0);
    expect(await as.action(api.saved.refreshMedia, { ids: [item._id], retry: [gone] })).toMatchObject({ refreshed: 1 });
    expect(calls).toEqual([[refreshableForm(gone)]]);

    const [after] = await listFor(as);
    expect(after.files[0].url).toBe(cdn("gone.png", NOW + 24 * HOUR));
    expect(failedFlag(after.files[0])).toBeUndefined();
    expect(failedFlag(after.files[1])).toBe(true);
  });

  test("Try again still waits out a 429", async () => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    const url = cdn("a.png", NOW - HOUR);
    await save(t, { attachments: 1, files: [{ name: "a.png", kind: "image", url }] });
    vi.spyOn(console, "error").mockImplementation(() => {});
    fakeRefresh({ status: 429, retryAfter: 120 });
    const [item] = await listFor(as);
    await as.action(api.saved.refreshMedia, { ids: [item._id] });

    const calls = fakeRefresh();
    expect(await as.action(api.saved.refreshMedia, { ids: [item._id], retry: [url] })).toMatchObject({
      refreshed: 0,
      rateLimitedUntil: NOW + 120_000,
    });
    expect(calls).toHaveLength(0);

    vi.setSystemTime(NOW + 121 * 1000);
    expect(await as.action(api.saved.refreshMedia, { ids: [item._id], retry: [url] })).toMatchObject({ refreshed: 1 });
  });

  test("Try again still goes at most 50 links to a call", async () => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    const urls = Array.from({ length: 60 }, (_, j) => cdn(`f${j}.png`, NOW - HOUR));
    await save(t, {
      attachments: 60,
      files: urls.map((url, j) => ({ name: `f${j}.png`, kind: "image" as const, url })),
    });
    fakeRefresh({ deleted: [".png"] });
    const [item] = await listFor(as);
    await as.action(api.saved.refreshMedia, { ids: [item._id] });

    const calls = fakeRefresh();
    await expect(as.action(api.saved.refreshMedia, { ids: [item._id], retry: urls })).rejects.toThrow(/At most 50/);
    expect(await as.action(api.saved.refreshMedia, { ids: [item._id], retry: urls.slice(0, 50) })).toMatchObject({
      refreshed: 50,
    });
    expect(calls.map((c) => c.length)).toEqual([50]);
  });

  test("Try again can't refresh someone else's saves", async () => {
    const t = newBackend();
    await addGuild(t);
    const url = cdn("cat.png", NOW - HOUR);
    await save(t, { attachments: 1, files: [{ name: "cat.png", kind: "image", url }] });
    const owner = await signIn(t, { discordId: "1000" });
    const [item] = await listFor(owner.as);
    const other = await signIn(t, { discordId: "4000" });
    const calls = fakeRefresh();
    expect(await other.as.action(api.saved.refreshMedia, { ids: [item._id], retry: [url] })).toMatchObject({
      refreshed: 0,
    });
    expect(calls).toHaveLength(0);
  });

  test("only refreshes your own saves", async () => {
    const t = newBackend();
    await addGuild(t);
    await save(t, { attachments: 1, files: [{ name: "cat.png", kind: "image", url: cdn("cat.png", NOW - HOUR) }] });
    const owner = await signIn(t, { discordId: "1000" });
    const [item] = await listFor(owner.as);
    const other = await signIn(t, { discordId: "4000" });
    const calls = fakeRefresh();

    expect(await other.as.action(api.saved.refreshMedia, { ids: [item._id] })).toMatchObject({ refreshed: 0 });
    expect(calls).toHaveLength(0);
    await expect(t.action(api.saved.refreshMedia, { ids: [item._id] })).rejects.toThrow();
  });
});

// ------------------------------------------------------------------ embeds

describe("embeds", () => {
  test("keeps a trimmed copy of each embed", () => {
    const [embed] = trimEmbeds([
      {
        type: "article",
        url: "https://example.com/post",
        title: "  A post  ",
        description: "x".repeat(5000),
        color: 0x5865f2,
        author: { name: "Writer" },
        provider: { name: "Example" },
        thumbnail: { url: "https://example.com/t.png", width: 80, height: 80 },
        footer: { text: "Footer" },
        // Not kept.
        fields: [{ name: "a", value: "b" }],
      } as never,
    ]);
    expect(embed).toEqual({
      type: "article",
      url: "https://example.com/post",
      title: "A post",
      description: `${"x".repeat(999)}…`,
      color: 0x5865f2,
      authorName: "Writer",
      providerName: "Example",
      thumbnail: { url: "https://example.com/t.png", width: 80, height: 80 },
      footerText: "Footer",
    });
  });

  test("keeps at most five, drops empty ones and links that aren't http", () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ title: `Embed ${i}` }));
    expect(trimEmbeds(many)).toHaveLength(EMBEDS_MAX);
    expect(trimEmbeds([{ type: "rich", color: 1 }, { title: "Kept" }])).toEqual([{ title: "Kept" }]);
    expect(trimEmbeds([{ title: "T", url: "javascript:alert(1)", image: { url: "data:image/png;base64,AA" } }])).toEqual([
      { title: "T" },
    ]);
  });

  test("keeps Discord's proxy for images from other sites", () => {
    const imgur = "https://i.imgur.com/cat.png";
    const proxy = "https://images-ext-1.discordapp.net/external/abc123/https/i.imgur.com/cat.png";
    const own = cdn("cat.png", NOW + HOUR);
    const [embed] = trimEmbeds([
      {
        type: "image",
        url: imgur,
        thumbnail: { url: imgur, proxy_url: proxy, width: 640, height: 480 },
        image: { url: own, proxy_url: cdn("cat.png", NOW + HOUR, "media.discordapp.net") },
        video: { url: "https://example.com/clip.mp4", proxy_url: "https://evil.example/external/clip.mp4" },
      },
    ]);
    expect(embed.thumbnail).toEqual({ url: imgur, proxyUrl: proxy, width: 640, height: 480 });
    // Discord's own files are shown from their own (refreshed) link.
    expect(embed.image).toEqual({ url: own });
    // Only Discord's proxy counts.
    expect(embed.video).toEqual({ url: "https://example.com/clip.mp4" });
    // Our own shape passes through again unchanged.
    expect(trimEmbeds([embed])).toEqual([embed]);
  });

  test("lists the proxy link alongside the original", async () => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    const proxy = "https://media.discordapp.net/external/abc123/https/i.imgur.com/cat.png";
    await save(t, {
      embeds: [{ type: "image", url: "https://i.imgur.com/cat.png", thumbnail: { url: "https://i.imgur.com/cat.png", proxyUrl: proxy } }],
    });
    const [item] = await listFor(as);
    expect(item.embeds[0].thumbnail).toEqual({ url: "https://i.imgur.com/cat.png", proxyUrl: proxy });
    expect(item.mediaExpiresAt).toBeUndefined();
  });

  test("saves embeds with the message and lists them", async () => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    const video = cdn("clip.mp4", NOW + 20 * HOUR);
    await save(t, {
      content: "",
      embeds: [
        { type: "link", url: "https://example.com", title: "Example", description: "A site" },
        { type: "video", url: video, video: { url: video, width: 1280, height: 720 } },
        ...Array.from({ length: 6 }, (_, i) => ({ title: `Extra ${i}` })),
      ],
    });
    const [item] = await listFor(as);
    expect(item.embeds).toHaveLength(EMBEDS_MAX);
    expect(item.embeds[0]).toMatchObject({ type: "link", title: "Example", description: "A site" });
    expect(item.embeds[1].video).toEqual({ url: video, width: 1280, height: 720, expiresAt: NOW + 20 * HOUR });
    expect(item.mediaExpiresAt).toBe(NOW + 20 * HOUR);
  });

  test("older saves without embeds or links still list", async () => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    await save(t, { attachments: 1, files: [{ name: "cat.png", kind: "image" }] });
    const calls = fakeRefresh();
    const [item] = await listFor(as);
    expect(item.embeds).toEqual([]);
    expect(item.files).toEqual([{ name: "cat.png", kind: "image" }]);
    expect(item.mediaExpiresAt).toBeUndefined();
    expect(await as.action(api.saved.refreshMedia, { ids: [item._id] })).toMatchObject({ refreshed: 0 });
    expect(calls).toHaveLength(0);
  });
});

// ----------------------------------------------------------------- YouTube

describe("YouTube", () => {
  const ID = "dQw4w9WgXcQ";
  const player = `https://www.youtube-nocookie.com/embed/${ID}`;

  test("plays YouTube links in the privacy-enhanced player", () => {
    for (const url of [
      `https://www.youtube.com/watch?v=${ID}`,
      `https://m.youtube.com/watch?v=${ID}&feature=share`,
      `https://youtu.be/${ID}`,
      `https://www.youtube.com/shorts/${ID}`,
      `https://www.youtube.com/live/${ID}`,
    ]) {
      expect(youtubePlayer({ url }), url).toBe(player);
    }
    // Discord's YouTube embeds carry the player link as their video.
    expect(youtubePlayer({ url: "https://example.com", video: { url: `https://www.youtube.com/embed/${ID}` } })).toBe(player);
  });

  test("keeps the start time", () => {
    expect(youtubePlayer({ url: `https://youtu.be/${ID}?t=90` })).toBe(`${player}?start=90`);
    expect(youtubePlayer({ url: `https://www.youtube.com/watch?v=${ID}&t=42s` })).toBe(`${player}?start=42`);
    expect(youtubePlayer({ url: `https://www.youtube.com/watch?v=${ID}&t=1m2s` })).toBe(player);
  });

  test("starts at once when it's clicked to play, keeping the start time", () => {
    expect(youtubePlayer({ url: `https://youtu.be/${ID}` }, { autoplay: true })).toBe(`${player}?autoplay=1`);
    expect(youtubePlayer({ url: `https://youtu.be/${ID}?t=90` }, { autoplay: true })).toBe(
      `${player}?start=90&autoplay=1`
    );
  });

  test("shows Discord's copy of the thumbnail, never YouTube's", () => {
    const fromYouTube = `https://i.ytimg.com/vi/${ID}/hqdefault.jpg`;
    const proxied = `https://images-ext-1.discordapp.net/external/abc/https/i.ytimg.com/vi/${ID}/hqdefault.jpg`;
    const [saved] = trimEmbeds([
      {
        type: "video",
        url: `https://www.youtube.com/watch?v=${ID}`,
        thumbnail: { url: fromYouTube, proxy_url: proxied, width: 480, height: 360 },
      },
    ]);
    expect(youtubeThumbnail(saved)).toEqual({ url: fromYouTube, proxyUrl: proxied, width: 480, height: 360 });
    // Without Discord's copy, the board shows no picture rather than load YouTube's.
    expect(youtubeThumbnail({ thumbnail: { url: fromYouTube } })).toBeNull();
    expect(youtubeThumbnail({})).toBeNull();
  });

  test("anything else isn't a YouTube video", () => {
    for (const url of [
      "https://www.youtube.com/@channel",
      "https://www.youtube.com/watch?v=short",
      `https://notyoutube.com/watch?v=${ID}`,
      `https://www.youtube.com.evil.example/watch?v=${ID}`,
      `javascript:alert(1)//youtu.be/${ID}`,
      `https://www.youtube.com/watch?v=${ID.slice(0, 10)}"`,
    ]) {
      expect(youtubePlayer({ url }), url).toBeNull();
    }
    expect(youtubePlayer({})).toBeNull();
  });
});

// ----------------------------------------------------------------- cleanup

describe("pruneMediaLinks", () => {
  const DAY = 24 * HOUR;

  test("clears links that expired more than a week ago", async () => {
    const t = newBackend();
    await t.run(async (ctx) => {
      for (const [name, expiresAt] of [
        ["old.png", NOW - 8 * DAY],
        ["week.png", NOW - 6 * DAY],
        ["fresh.png", NOW + DAY],
      ] as const) {
        const url = cdn(name, expiresAt);
        await ctx.db.insert("mediaLinks", { key: mediaKey(url), url, expiresAt });
      }
    });
    await t.mutation(internal.saved.pruneMediaLinks, {});
    const left = await t.run((ctx) => ctx.db.query("mediaLinks").collect());
    expect(left.map((row) => row.url.match(/\/(\w+\.png)/)![1]).sort()).toEqual(["fresh.png", "week.png"]);
  });

  test("carries on past one batch", async () => {
    const t = newBackend();
    await t.run(async (ctx) => {
      for (let i = 0; i < 1005; i++) {
        const url = cdn(`f${i}.png`, NOW - 30 * DAY);
        await ctx.db.insert("mediaLinks", { key: mediaKey(url), url, expiresAt: NOW - 30 * DAY });
      }
    });
    await t.mutation(internal.saved.pruneMediaLinks, {});
    expect(await t.run((ctx) => ctx.db.query("mediaLinks").collect())).toHaveLength(5);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run((ctx) => ctx.db.query("mediaLinks").collect())).toHaveLength(0);
  });
});
