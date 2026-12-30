/**
 * The saved board: messages someone saved by reacting 🔖, the first personal
 * reaction action. It's the same emoji for everyone, servers can turn it off
 * (`personalActions` in server settings), and Otto adds no reaction of its own:
 * the member's 🔖 and the board are the confirmation.
 *
 * Saves are kept by Discord id, so someone who has never signed in still has
 * them waiting. Otto tells them once a day to sign in to see them.
 */
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { action, reportError } from "./lib/reportError";
import { DiscordApiError, discordRequest } from "./lib/discord";
import { botMutation, fail, getDashboardDiscordId, getGuild } from "./lib/functions";
import {
  chunks,
  embedMediaUrls,
  isRefreshable,
  mediaExpiry,
  mediaKey,
  needsRefresh,
  REFRESH_BATCH,
  refreshableForm,
  RETRY_REFUSED_AFTER_MS,
  RETRY_TEMPORARY_AFTER_MS,
  trimEmbeds,
  type SavedEmbed,
  type SavedMedia,
} from "./lib/media";
import { raiseUserNotices, resolveUserNotices } from "./lib/noticeCenter";
import { DAY_MS, NOTICE_USER_BATCH, NOTICE_USER_MAX } from "./lib/notifications";
import { countUse } from "./lib/usage";
import { optionalEnv } from "./lib/env";
import { PURGE_AFTER_LEAVING_DAYS } from "./guildData";
import { vSavedEmbed, vSavedFile, vSavedMentions } from "./schema";

/** The emoji that saves a message. */
export const SAVE_EMOJI = "🔖";
/** Most saved messages one person can keep. */
export const SAVED_MAX = 1000;
/** Longest text kept from one message. */
const CONTENT_MAX = 4000;
/** Most file names, and most names of each kind of mention, kept from one message. */
const LIST_MAX = 50;
/** Longest file, user, channel or role name kept. */
const NAME_MAX = 100;
const NUDGE_EVERY_MS = 24 * 60 * 60 * 1000;
/** Longest file link kept. */
const URL_MAX = 2000;
/** Most saved messages one refreshMedia call looks at (a page of the board is 20). */
const REFRESH_IDS_MAX = 50;

/** Longest search the board sends. */
const SEARCH_MAX = 200;
/** Saves `fillSearchText` updates per mutation. */
const FILL_BATCH = 200;

type SearchableFields = Pick<
  Doc<"savedMessages">,
  "content" | "authorName" | "channelName" | "files" | "mentions" | "embeds"
>;

/**
 * What the board's search looks in for one save: its text, embed text,
 * mention and file names, who wrote it, and the server and channel it's from.
 * The server's name is kept up to date: `fillGuildSearchText` rewrites it
 * when a server is renamed.
 */
export function savedSearchText(row: SearchableFields, guildName: string | undefined) {
  const mentions = row.mentions ? [...row.mentions.users, ...row.mentions.channels, ...row.mentions.roles] : [];
  const parts = [
    row.content,
    ...mentions.map((m) => m.name),
    ...(row.files ?? []).map((file) => file.name),
    ...(row.embeds ?? []).flatMap((embed) => [embed.title, embed.description, embed.authorName]),
    row.authorName,
    guildName,
    row.channelName,
  ];
  return parts.filter((part): part is string => !!part && part.trim() !== "").join("\n");
}

/** Keep the per-person count in step with inserts and deletes. */
async function adjustCount(ctx: MutationCtx, userId: string, delta: number) {
  const row = await ctx.db
    .query("savedCounts")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  const count = Math.max(0, (row?.count ?? 0) + delta);
  if (row) await ctx.db.patch(row._id, { count });
  else await ctx.db.insert("savedCounts", { userId, count });
}

/** At most LIST_MAX names, each at most NAME_MAX long. */
function trimNames<T extends { name: string }>(list: T[]): T[] {
  return list.slice(0, LIST_MAX).map((item) => ({ ...item, name: item.name.slice(0, NAME_MAX) }));
}

export const saveFromBot = botMutation({
  args: {
    guildId: v.string(),
    channelId: v.string(),
    channelName: v.optional(v.string()),
    messageId: v.string(),
    /** Who reacted 🔖. */
    userId: v.string(),
    author: v.object({ id: v.string(), name: v.string(), avatarUrl: v.optional(v.string()) }),
    content: v.string(),
    attachments: v.number(),
    files: v.optional(v.array(vSavedFile)),
    mentions: v.optional(vSavedMentions),
    embeds: v.optional(v.array(vSavedEmbed)),
    postedAt: v.number(),
  },
  handler: async (ctx, args): Promise<{ status: "saved" | "already" | "off" | "full" }> => {
    const guild = await getGuild(ctx, args.guildId);
    if (!guild?.active || guild.personalActions === false) return { status: "off" };

    const existing = await ctx.db
      .query("savedMessages")
      .withIndex("by_user_message", (q) => q.eq("userId", args.userId).eq("messageId", args.messageId))
      .unique();
    if (existing) return { status: "already" };
    const counted = await ctx.db
      .query("savedCounts")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .unique();
    if ((counted?.count ?? 0) >= SAVED_MAX) return { status: "full" };

    await countUse(ctx, "save");
    const row = {
      userId: args.userId,
      guildId: args.guildId,
      channelId: args.channelId,
      channelName: args.channelName,
      messageId: args.messageId,
      authorId: args.author.id,
      authorName: args.author.name,
      authorAvatarUrl: args.author.avatarUrl,
      content: args.content.slice(0, CONTENT_MAX),
      attachments: args.attachments,
      files: args.files?.slice(0, LIST_MAX).map((file) => ({
        ...file,
        name: file.name.slice(0, NAME_MAX),
        url: file.url && file.url.length <= URL_MAX ? file.url : undefined,
      })),
      embeds: args.embeds && trimEmbeds(args.embeds),
      mentions: args.mentions && {
        users: trimNames(args.mentions.users),
        channels: trimNames(args.mentions.channels),
        roles: trimNames(args.mentions.roles),
      },
      postedAt: args.postedAt,
      savedAt: Date.now(),
    };
    await ctx.db.insert("savedMessages", { ...row, searchText: savedSearchText(row, guild.name) });
    await adjustCount(ctx, args.userId, 1);

    // Never signed in: tell them where their saves are, at most once a day.
    const user = await ctx.db
      .query("users")
      .withIndex("by_discordId", (q) => q.eq("discordId", args.userId))
      .unique();
    if (!user) {
      const nudge = await ctx.db
        .query("nudges")
        .withIndex("by_user_kind", (q) => q.eq("userId", args.userId).eq("kind", "saved-sign-in"))
        .unique();
      if (!nudge || Date.now() - nudge.at > NUDGE_EVERY_MS) {
        if (nudge) await ctx.db.patch(nudge._id, { at: Date.now() });
        else await ctx.db.insert("nudges", { userId: args.userId, kind: "saved-sign-in", at: Date.now() });
        const site = (optionalEnv("SITE_URL") ?? "http://localhost:3000").replace(/\/$/, "");
        const link = `[sign in to Otto's dashboard](<${site}/me/saved>)`;
        await ctx.scheduler.runAfter(0, internal.notify.tell, {
          userId: args.userId,
          channelId: args.channelId,
          content: `${SAVE_EMOJI} Saved! To see the messages you save, ${link} with Discord. They'll be waiting for you.`,
          inChannel: `${SAVE_EMOJI} I saved that for you. To see your saved messages, ${link} with Discord.`,
        });
      }
    }
    return { status: "saved" };
  },
});

/** Taking 🔖 off a message un-saves it. */
export const unsaveFromBot = botMutation({
  args: { userId: v.string(), messageId: v.string() },
  handler: async (ctx, { userId, messageId }) => {
    const row = await ctx.db
      .query("savedMessages")
      .withIndex("by_user_message", (q) => q.eq("userId", userId).eq("messageId", messageId))
      .unique();
    if (!row) return;
    await ctx.db.delete(row._id);
    await adjustCount(ctx, userId, -1);
  },
});

/**
 * The signed-in member's saved messages, optionally from one server. Newest
 * first, or with `search`, the ones whose text, author, server or channel
 * match it, best match first.
 */
export const list = query({
  args: {
    guildId: v.optional(v.string()),
    search: v.optional(v.string()),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { guildId, search, paginationOpts }) => {
    const discordId = await getDashboardDiscordId(ctx);
    if (!discordId) fail("UNAUTHENTICATED", "Sign in first.");
    const terms = (search ?? "").trim().replace(/\s+/g, " ").slice(0, SEARCH_MAX);
    const page = await (terms
      ? ctx.db.query("savedMessages").withSearchIndex("search", (q) => {
          const mine = q.search("searchText", terms).eq("userId", discordId);
          return guildId ? mine.eq("guildId", guildId) : mine;
        })
      : guildId
        ? ctx.db
            .query("savedMessages")
            .withIndex("by_user_guild", (q) => q.eq("userId", discordId).eq("guildId", guildId))
            .order("desc")
        : ctx.db.query("savedMessages").withIndex("by_user", (q) => q.eq("userId", discordId)).order("desc")
    ).paginate(paginationOpts);

    const guildIds = [...new Set(page.page.map((row) => row.guildId))];
    const guilds = new Map(
      (await Promise.all(guildIds.map((id) => getGuild(ctx, id))))
        .filter((g) => g !== null)
        .map((g) => [g!.guildId, g!]),
    );
    const links = await cachedLinks(ctx, page.page);
    return {
      ...page,
      page: page.page.map((row) => {
        const guild = guilds.get(row.guildId);
        const media = showMedia(row, links);
        return {
          _id: row._id,
          guildId: row.guildId,
          guildName: guild?.name ?? "A server Otto left",
          guildIconUrl: guild?.iconUrl,
          channelId: row.channelId,
          channelName: row.channelName,
          messageId: row.messageId,
          url: `https://discord.com/channels/${row.guildId}/${row.channelId}/${row.messageId}`,
          authorName: row.authorName,
          authorAvatarUrl: row.authorAvatarUrl,
          content: row.content,
          attachments: row.attachments,
          files: media.files,
          embeds: media.embeds,
          /**
           * When its first Discord file link expires, if it has any. The
           * dashboard calls refreshMedia when that's soon.
           */
          mediaExpiresAt: media.expiresAt,
          mentions: row.mentions ?? { users: [], channels: [], roles: [] },
          postedAt: row.postedAt,
          savedAt: row.savedAt,
        };
      }),
    };
  },
});

export const remove = mutation({
  args: { id: v.id("savedMessages") },
  handler: async (ctx, { id }) => {
    const discordId = await getDashboardDiscordId(ctx);
    if (!discordId) fail("UNAUTHENTICATED", "Sign in first.");
    const row = await ctx.db.get(id);
    if (!row || row.userId !== discordId) return;
    await ctx.db.delete(id);
    await adjustCount(ctx, discordId, -1);
  },
});

/**
 * Fill in `searchText` on every save, so search finds them. Saves before
 * 2026-12-17 don't have it. It uses servers' current names and skips rows
 * that are already right, so it's safe to run again. Runs in batches and
 * schedules itself until it's done.
 *
 * Run once after the prod deploy: `npx convex run --prod saved:fillSearchText`
 */
export const fillSearchText = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { cursor }): Promise<{ updated: number; done: boolean }> => {
    const page = await ctx.db.query("savedMessages").paginate({ cursor: cursor ?? null, numItems: FILL_BATCH });
    const names = new Map<string, string | undefined>();
    let updated = 0;
    for (const row of page.page) {
      if (!names.has(row.guildId)) names.set(row.guildId, (await getGuild(ctx, row.guildId))?.name);
      const searchText = savedSearchText(row, names.get(row.guildId));
      if (row.searchText === searchText) continue;
      await ctx.db.patch(row._id, { searchText });
      updated++;
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.saved.fillSearchText, { cursor: page.continueCursor });
    }
    return { updated, done: page.isDone };
  },
});

/**
 * A server was renamed: rewrite `searchText` on its saves, so search finds
 * them by the new name. `guilds.syncFromBot` schedules it when the bot sees a
 * new name (on GuildUpdate, or at startup for renames while it was offline).
 * Pages through the server's saves in batches and schedules itself until it's
 * done. It reads the name when it runs, so a second rename mid-way just
 * carries on with the newest name.
 */
export const fillGuildSearchText = internalMutation({
  args: { guildId: v.string(), cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { guildId, cursor }): Promise<{ updated: number; done: boolean }> => {
    const guildName = (await getGuild(ctx, guildId))?.name;
    const page = await ctx.db
      .query("savedMessages")
      .withIndex("by_guild_user", (q) => q.eq("guildId", guildId))
      .paginate({ cursor: cursor ?? null, numItems: FILL_BATCH });
    let updated = 0;
    for (const row of page.page) {
      const searchText = savedSearchText(row, guildName);
      if (row.searchText === searchText) continue;
      await ctx.db.patch(row._id, { searchText });
      updated++;
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.saved.fillGuildSearchText, { guildId, cursor: page.continueCursor });
    }
    return { updated, done: page.isDone };
  },
});

// ------------------------------------------------------------ Otto left a server

/** One notice per person per leave, so Otto leaving again later is a new one. */
const leftKey = (leftAt: number) => `savedMessagesLeft:${leftAt}`;

/** The words' data for a server's leave: its name, and when its data will be erased. */
function leftData(guild: Doc<"guilds">, leftAt: number) {
  return { server: guild.name, eraseAt: leftAt + PURGE_AFTER_LEAVING_DAYS * DAY_MS };
}

/**
 * Otto left a server: tell everyone who saved a message from it. They keep the
 * saves, but the server's data goes after 30 days (`guildData.purgeLeft`), and
 * with it the server's name and picture on the board. `guilds.markLeft`
 * schedules it a few minutes after the leave.
 *
 * Walks the server's savers through `by_guild_user`, one read per person
 * rather than one per saved message, `NOTICE_USER_BATCH` a run, and schedules
 * itself for the rest, up to `NOTICE_USER_MAX` people. Does nothing if Otto is
 * back or left again since (`leftAt` no longer matches). Safe to run twice:
 * someone with the notice already is skipped.
 */
export const notifyServerLeft = internalMutation({
  args: { guildId: v.string(), leftAt: v.number(), after: v.optional(v.string()), told: v.optional(v.number()) },
  handler: async (ctx, { guildId, leftAt, after, told }) => {
    const guild = await getGuild(ctx, guildId);
    if (!guild || guild.active || guild.leftAt !== leftAt) return;
    const userIds: string[] = [];
    let last = after;
    while (userIds.length < NOTICE_USER_BATCH) {
      const row = await ctx.db
        .query("savedMessages")
        .withIndex("by_guild_user", (q) => (last === undefined ? q.eq("guildId", guildId) : q.eq("guildId", guildId).gt("userId", last)))
        .first();
      if (!row) break;
      userIds.push(row.userId);
      last = row.userId;
    }
    await raiseUserNotices(ctx, { guildId, kind: "savedMessagesLeft", key: leftKey(leftAt), data: leftData(guild, leftAt), userIds });
    const total = (told ?? 0) + userIds.length;
    if (userIds.length === NOTICE_USER_BATCH && total < NOTICE_USER_MAX) {
      await ctx.scheduler.runAfter(0, internal.saved.notifyServerLeft, { guildId, leftAt, after: last, told: total });
    }
  },
});

/**
 * Otto is back in a server it left: the notices about the leave say so (Fixed,
 * "Otto is back") instead of telling people their saves are about to lose the
 * server. `guilds.upsertGuild` schedules it with the `leftAt` it just cleared.
 */
export const resolveServerLeft = internalMutation({
  args: { guildId: v.string(), leftAt: v.number(), cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { guildId, leftAt, cursor }) => {
    const guild = await getGuild(ctx, guildId);
    // Left again since: that's a new leave with its own notice.
    if (!guild?.active) return;
    const next = await resolveUserNotices(ctx, {
      guildId,
      kind: "savedMessagesLeft",
      key: leftKey(leftAt),
      data: leftData(guild, leftAt),
      cursor: cursor ?? null,
    });
    if (next !== null) await ctx.scheduler.runAfter(0, internal.saved.resolveServerLeft, { guildId, leftAt, cursor: next });
  },
});

// ------------------------------------------------------------ fresh links
//
// Discord's file links expire about a day after Discord hands them out. The
// board keeps the link it was given, and `mediaLinks` keeps the freshest link
// for each file. `list` shows whichever expires later, with when that is, and
// stays a plain query. When the dashboard sees a link that expires within an
// hour, it calls `refreshMedia` with those messages' ids. That asks Discord
// for fresh links, 50 at a time, and stores them, which updates `list`. So a
// file costs at most about one Discord call a day, and only when someone looks.

/**
 * A link to show. `failed` says refreshing it last failed, so once it expires
 * the dashboard shows the file's name, with "Try again", instead of waiting.
 */
type Link = { url: string; expiresAt?: number; failed?: true };

/** Every Discord file link on a saved message. */
function refreshableUrls(row: Doc<"savedMessages">) {
  const urls = [
    ...(row.files ?? []).flatMap((file) => (file.url ? [file.url] : [])),
    ...(row.embeds ?? []).flatMap(embedMediaUrls),
  ];
  return urls.filter(isRefreshable);
}

/** The cached fresh links for every Discord file on these messages, by `mediaKey`. */
async function cachedLinks(ctx: QueryCtx, rows: Doc<"savedMessages">[]) {
  const keys = [...new Set(rows.flatMap(refreshableUrls).map(mediaKey))];
  const found = await Promise.all(
    keys.map((key) =>
      ctx.db
        .query("mediaLinks")
        .withIndex("by_key", (q) => q.eq("key", key))
        .unique(),
    ),
  );
  return new Map(found.flatMap((row) => (row ? [[row.key, row] as const] : [])));
}

type CachedLinks = Awaited<ReturnType<typeof cachedLinks>>;

/** The link to show for a file: the saved one, or the cached one if that lasts longer. */
function bestLink(url: string, links: CachedLinks): Link {
  if (!isRefreshable(url)) return { url };
  const saved = { url, expiresAt: mediaExpiry(url)! };
  const cached = links.get(mediaKey(url));
  const best = cached && cached.expiresAt > saved.expiresAt ? { url: cached.url, expiresAt: cached.expiresAt } : saved;
  return cached?.failedAt !== undefined ? { ...best, failed: true } : best;
}

/** A saved message's files and embeds, with the freshest links we have. */
function showMedia(row: Doc<"savedMessages">, links: CachedLinks) {
  const expiries: number[] = [];
  const fresh = (url: string) => {
    const link = bestLink(url, links);
    if (link.expiresAt !== undefined) expiries.push(link.expiresAt);
    return link;
  };
  const freshMedia = (m: SavedMedia | undefined) => m && { ...m, ...fresh(m.url) };

  const files = (row.files ?? []).map((file) => (file.url ? { ...file, ...fresh(file.url) } : file));
  const embeds = (row.embeds ?? []).map((embed: SavedEmbed) => ({
    ...embed,
    image: freshMedia(embed.image),
    thumbnail: freshMedia(embed.thumbnail),
    video: freshMedia(embed.video),
  }));
  return { files, embeds, expiresAt: expiries.length > 0 ? Math.min(...expiries) : undefined };
}

/**
 * The `mediaLinks` row that isn't a file: when Discord's last 429 on the
 * refresh endpoint ends. It can't clash with a file's key, which is a path.
 */
const RATE_LIMIT_KEY = "rate-limit:attachments/refresh-urls";

/** A Discord file link to refresh, with when it expires and when Otto may next ask about it. */
type ToRefresh = { url: string; expiresAt: number; retryAt?: number };

/** When Otto may ask about a cached link again. Rows from before `retryAt` only have `failedAt`. */
function retryAtOf(row: Doc<"mediaLinks"> | undefined) {
  if (!row || row.failedAt === undefined) return undefined;
  return row.retryAt ?? row.failedAt + RETRY_REFUSED_AFTER_MS;
}

/**
 * The Discord file links on these saved messages (the signed-in member's
 * own), with what's cached for each, and when Discord's last 429 ends.
 */
export const mediaToRefresh = internalQuery({
  args: { ids: v.array(v.id("savedMessages")) },
  handler: async (ctx, { ids }): Promise<{ links: ToRefresh[]; rateLimitedUntil?: number }> => {
    const discordId = await getDashboardDiscordId(ctx);
    if (!discordId) fail("UNAUTHENTICATED", "Sign in first.");
    const rows = (await Promise.all(ids.map((id) => ctx.db.get(id)))).filter(
      (row): row is Doc<"savedMessages"> => row !== null && row.userId === discordId,
    );
    const links = await cachedLinks(ctx, rows);
    const byKey = new Map<string, ToRefresh>();
    for (const url of rows.flatMap(refreshableUrls)) {
      const key = mediaKey(url);
      const best = bestLink(url, links);
      const known = byKey.get(key);
      if (!known || best.expiresAt! > known.expiresAt) {
        byKey.set(key, { url: best.url, expiresAt: best.expiresAt!, retryAt: retryAtOf(links.get(key)) });
      }
    }
    const limit = await ctx.db
      .query("mediaLinks")
      .withIndex("by_key", (q) => q.eq("key", RATE_LIMIT_KEY))
      .unique();
    return { links: [...byKey.values()], rateLimitedUntil: limit?.retryAt };
  },
});

/**
 * Keep the fresh links Discord gave, note the ones that failed with when to
 * ask again, and keep when Discord's 429 ends.
 */
export const storeMediaLinks = internalMutation({
  args: {
    refreshed: v.array(v.object({ url: v.string(), expiresAt: v.number() })),
    failed: v.array(v.object({ url: v.string(), expiresAt: v.number(), retryAt: v.number() })),
    rateLimitedUntil: v.optional(v.number()),
  },
  handler: async (ctx, { refreshed, failed, rateLimitedUntil }) => {
    const now = Date.now();
    const find = (key: string) =>
      ctx.db
        .query("mediaLinks")
        .withIndex("by_key", (q) => q.eq("key", key))
        .unique();
    for (const link of refreshed) {
      const key = mediaKey(link.url);
      const row = await find(key);
      if (!row) await ctx.db.insert("mediaLinks", { key, url: link.url, expiresAt: link.expiresAt });
      else if (link.expiresAt >= row.expiresAt) {
        await ctx.db.patch(row._id, {
          url: link.url,
          expiresAt: link.expiresAt,
          failedAt: undefined,
          retryAt: undefined,
        });
      }
    }
    for (const link of failed) {
      const key = mediaKey(link.url);
      const row = await find(key);
      if (row) await ctx.db.patch(row._id, { failedAt: now, retryAt: link.retryAt });
      else {
        await ctx.db.insert("mediaLinks", {
          key,
          url: link.url,
          expiresAt: link.expiresAt,
          failedAt: now,
          retryAt: link.retryAt,
        });
      }
    }
    if (rateLimitedUntil !== undefined) {
      const row = await find(RATE_LIMIT_KEY);
      const fields = { url: "", expiresAt: rateLimitedUntil, retryAt: rateLimitedUntil };
      if (!row) await ctx.db.insert("mediaLinks", { key: RATE_LIMIT_KEY, ...fields });
      else if (rateLimitedUntil > (row.retryAt ?? 0)) await ctx.db.patch(row._id, fields);
    }
  },
});

type RefreshResponse = { refreshed_urls?: { original: string; refreshed: string }[] };

/** Discord's `retry_after` on a 429, in ms. A second if it doesn't say. */
function retryAfterMs(body: string) {
  try {
    const seconds = (JSON.parse(body) as { retry_after?: unknown }).retry_after;
    if (typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds * 1000);
  } catch {
    // Not JSON.
  }
  return 1000;
}

/**
 * When to ask again after a refresh call failed. A 4xx means Discord answered
 * and refused, so wait an hour. A 429, a 5xx or a network error should pass,
 * so the next look tries again after about a minute (a 429 waits at least
 * Discord's `retry_after`, and holds every other refresh until then too).
 */
function failureWait(error: unknown, now: number): { retryAt: number; rateLimitedUntil?: number } {
  if (error instanceof DiscordApiError) {
    if (error.status === 429) {
      const until = now + retryAfterMs(error.body);
      return { retryAt: Math.max(until, now + RETRY_TEMPORARY_AFTER_MS), rateLimitedUntil: until };
    }
    if (error.status >= 400 && error.status < 500) return { retryAt: now + RETRY_REFUSED_AFTER_MS };
  }
  return { retryAt: now + RETRY_TEMPORARY_AFTER_MS };
}

/**
 * Fresh links for the Discord files on these saved messages, for the ones
 * that expire within an hour. The dashboard calls it when it shows them.
 *
 * A link Discord refused (deleted, say) isn't asked about again for an hour,
 * and one that failed for a reason that should pass (network, 5xx, 429) for
 * about a minute. `retry` lists links whose wait to skip: the board's "Try
 * again". Those still go 50 to a call, and still wait out a 429.
 */
export const refreshMedia = action({
  args: { ids: v.array(v.id("savedMessages")), retry: v.optional(v.array(v.string())) },
  handler: async (
    ctx,
    { ids, retry = [] },
  ): Promise<{ refreshed: number; failed: number; rateLimitedUntil?: number }> => {
    if (ids.length > REFRESH_IDS_MAX) fail("TOO_MANY", `At most ${REFRESH_IDS_MAX} at a time.`);
    if (retry.length > REFRESH_BATCH) fail("TOO_MANY", `At most ${REFRESH_BATCH} at a time.`);
    const { links, rateLimitedUntil } = await ctx.runQuery(internal.saved.mediaToRefresh, { ids });
    const now = Date.now();
    const skipWait = new Set(retry.map(mediaKey));
    const stale = links.filter(
      (link) =>
        needsRefresh(link.url, now, link.expiresAt) &&
        (link.retryAt === undefined || link.retryAt <= now || skipWait.has(mediaKey(link.url))),
    );
    if (stale.length === 0) return { refreshed: 0, failed: 0 };

    const refreshed: { url: string; expiresAt: number }[] = [];
    const failed: { url: string; expiresAt: number; retryAt: number }[] = [];
    // Discord said to slow down: don't ask until it's over, and the board shows names meanwhile.
    let limitedUntil = rateLimitedUntil !== undefined && rateLimitedUntil > now ? rateLimitedUntil : undefined;
    let newLimit: number | undefined;
    for (const batch of chunks(stale, REFRESH_BATCH)) {
      if (limitedUntil !== undefined) {
        const retryAt = Math.max(limitedUntil, now + RETRY_TEMPORARY_AFTER_MS);
        failed.push(...batch.map(({ url, expiresAt }) => ({ url, expiresAt, retryAt })));
        continue;
      }
      try {
        const response = await discordRequest<RefreshResponse>("/attachments/refresh-urls", {
          method: "POST",
          body: { attachment_urls: batch.map((link) => refreshableForm(link.url)) },
          // Don't hold the board waiting out a 429: note it, and try on a later look.
          rateLimitRetries: 0,
        });
        const fresh = new Map(
          (response.refreshed_urls ?? []).map((entry) => [mediaKey(entry.original), entry.refreshed]),
        );
        for (const link of batch) {
          const url = fresh.get(mediaKey(link.url));
          const expiresAt = url ? mediaExpiry(url) : undefined;
          if (url && expiresAt !== undefined && expiresAt > link.expiresAt) refreshed.push({ url, expiresAt });
          else failed.push({ url: link.url, expiresAt: link.expiresAt, retryAt: now + RETRY_REFUSED_AFTER_MS });
        }
      } catch (error) {
        await reportError("Couldn't refresh saved media links", error);
        const wait = failureWait(error, now);
        failed.push(...batch.map(({ url, expiresAt }) => ({ url, expiresAt, retryAt: wait.retryAt })));
        if (wait.rateLimitedUntil !== undefined) limitedUntil = newLimit = wait.rateLimitedUntil;
      }
    }
    await ctx.runMutation(internal.saved.storeMediaLinks, { refreshed, failed, rateLimitedUntil: newLimit });
    return { refreshed: refreshed.length, failed: failed.length, rateLimitedUntil: limitedUntil };
  },
});

/** Fresh links are cleared this long after they expire. */
const MEDIA_LINKS_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const PRUNE_BATCH = 1000;

/**
 * Clear cached links that expired more than a week ago (crons.ts, daily).
 * Nobody has looked at those files in that time, and a later look just asks
 * Discord again. Removing a save doesn't remove its links, so this keeps
 * `mediaLinks` from growing.
 */
export const pruneMediaLinks = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db
      .query("mediaLinks")
      .withIndex("by_expires", (q) => q.lt("expiresAt", Date.now() - MEDIA_LINKS_KEEP_MS))
      .take(PRUNE_BATCH);
    for (const row of old) await ctx.db.delete(row._id);
    // More than one batch: carry on in a fresh transaction.
    if (old.length === PRUNE_BATCH) await ctx.scheduler.runAfter(0, internal.saved.pruneMediaLinks, {});
  },
});
