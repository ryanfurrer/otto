/**
 * Images and embeds on saved messages: Discord's file links expire, so the
 * board refreshes them through Discord when someone looks, in batches, and
 * caches the fresh ones. Embeds are kept, trimmed.
 */
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import {
  EMBEDS_MAX,
  isRefreshable,
  mediaExpiry,
  mediaKey,
  needsRefresh,
  refreshableForm,
  REFRESH_WITHIN_MS,
  trimEmbeds,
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
 * unless it's in `deleted`. Returns each call's links.
 */
function fakeRefresh({ deleted = [] as string[], fail = false } = {}) {
  const calls: string[][] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      if (url !== "https://discord.com/api/v10/attachments/refresh-urls" || init.method !== "POST") {
        return new Response("not faked", { status: 500 });
      }
      if (fail) return new Response("oops", { status: 500 });
      const { attachment_urls } = JSON.parse(String(init.body)) as { attachment_urls: string[] };
      calls.push(attachment_urls);
      const refreshed_urls = attachment_urls
        .filter((original) => !deleted.some((name) => original.includes(name)))
        .map((original) => ({
          original,
          refreshed: cdn(new URL(original).pathname.split("/").pop()!, Date.now() + 24 * HOUR),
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

    expect(await as.action(api.saved.refreshMedia, { ids: [before._id] })).toEqual({ refreshed: 1 });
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
    expect(await as.action(api.saved.refreshMedia, { ids: [item._id] })).toEqual({ refreshed: 0 });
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
    expect(await as.action(api.saved.refreshMedia, { ids: [item._id] })).toEqual({ refreshed: 0 });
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

    expect(await as.action(api.saved.refreshMedia, { ids })).toEqual({ refreshed: 70 });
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

  test("a link Discord won't refresh waits six hours before it's asked about again", async () => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    await save(t, { attachments: 1, files: [{ name: "gone.png", kind: "image", url: cdn("gone.png", NOW - HOUR) }] });
    const calls = fakeRefresh({ deleted: ["gone.png"] });
    const [item] = await listFor(as);

    expect(await as.action(api.saved.refreshMedia, { ids: [item._id] })).toEqual({ refreshed: 0 });
    await as.action(api.saved.refreshMedia, { ids: [item._id] });
    expect(calls).toHaveLength(1);
    // The board shows its name instead of waiting for it.
    expect((await listFor(as))[0].files[0].failed).toBe(true);

    vi.setSystemTime(NOW + 7 * HOUR);
    await as.action(api.saved.refreshMedia, { ids: [item._id] });
    expect(calls).toHaveLength(2);
  });

  test("a Discord error doesn't fail the page, and waits before trying again", async () => {
    const t = newBackend();
    await addGuild(t);
    const { as } = await signIn(t, { discordId: "1000" });
    await save(t, { attachments: 1, files: [{ name: "cat.png", kind: "image", url: cdn("cat.png", NOW - HOUR) }] });
    fakeRefresh({ fail: true });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const [item] = await listFor(as);
    expect(await as.action(api.saved.refreshMedia, { ids: [item._id] })).toEqual({ refreshed: 0 });
    const calls = fakeRefresh();
    await as.action(api.saved.refreshMedia, { ids: [item._id] });
    expect(calls).toHaveLength(0);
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

  test("only refreshes your own saves", async () => {
    const t = newBackend();
    await addGuild(t);
    await save(t, { attachments: 1, files: [{ name: "cat.png", kind: "image", url: cdn("cat.png", NOW - HOUR) }] });
    const owner = await signIn(t, { discordId: "1000" });
    const [item] = await listFor(owner.as);
    const other = await signIn(t, { discordId: "4000" });
    const calls = fakeRefresh();

    expect(await other.as.action(api.saved.refreshMedia, { ids: [item._id] })).toEqual({ refreshed: 0 });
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
    expect(await as.action(api.saved.refreshMedia, { ids: [item._id] })).toEqual({ refreshed: 0 });
    expect(calls).toHaveLength(0);
  });
});
