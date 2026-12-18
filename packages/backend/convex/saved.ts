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
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { discordRequest } from "./lib/discord";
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
  RETRY_FAILED_AFTER_MS,
  trimEmbeds,
  type SavedEmbed,
  type SavedMedia,
} from "./lib/media";
import { countUse } from "./lib/usage";
import { optionalEnv } from "./lib/env";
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
    await ctx.db.insert("savedMessages", {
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
    });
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

/** The signed-in member's saved messages, newest first, optionally from one server. */
export const list = query({
  args: { guildId: v.optional(v.string()), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { guildId, paginationOpts }) => {
    const discordId = await getDashboardDiscordId(ctx);
    if (!discordId) fail("UNAUTHENTICATED", "Sign in first.");
    const page = await (guildId
      ? ctx.db
          .query("savedMessages")
          .withIndex("by_user_guild", (q) => q.eq("userId", discordId).eq("guildId", guildId))
      : ctx.db.query("savedMessages").withIndex("by_user", (q) => q.eq("userId", discordId))
    )
      .order("desc")
      .paginate(paginationOpts);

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
 * A link to show. `failed` says Discord last wouldn't refresh it, so once it
 * expires the dashboard shows the file's name instead of waiting for it.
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

/** The Discord file links on these saved messages (the signed-in member's own), with what's cached for each. */
export const mediaToRefresh = internalQuery({
  args: { ids: v.array(v.id("savedMessages")) },
  handler: async (ctx, { ids }) => {
    const discordId = await getDashboardDiscordId(ctx);
    if (!discordId) fail("UNAUTHENTICATED", "Sign in first.");
    const rows = (await Promise.all(ids.map((id) => ctx.db.get(id)))).filter(
      (row): row is Doc<"savedMessages"> => row !== null && row.userId === discordId,
    );
    const links = await cachedLinks(ctx, rows);
    const byKey = new Map<string, { url: string; expiresAt: number; failedAt?: number }>();
    for (const url of rows.flatMap(refreshableUrls)) {
      const key = mediaKey(url);
      const best = bestLink(url, links);
      const known = byKey.get(key);
      if (!known || best.expiresAt! > known.expiresAt) {
        byKey.set(key, { url: best.url, expiresAt: best.expiresAt!, failedAt: links.get(key)?.failedAt });
      }
    }
    return [...byKey.values()];
  },
});

/** Keep the fresh links Discord gave, and note the ones it wouldn't refresh. */
export const storeMediaLinks = internalMutation({
  args: {
    refreshed: v.array(v.object({ url: v.string(), expiresAt: v.number() })),
    failed: v.array(v.object({ url: v.string(), expiresAt: v.number() })),
  },
  handler: async (ctx, { refreshed, failed }) => {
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
        await ctx.db.patch(row._id, { url: link.url, expiresAt: link.expiresAt, failedAt: undefined });
      }
    }
    for (const link of failed) {
      const key = mediaKey(link.url);
      const row = await find(key);
      if (row) await ctx.db.patch(row._id, { failedAt: now });
      else await ctx.db.insert("mediaLinks", { key, url: link.url, expiresAt: link.expiresAt, failedAt: now });
    }
  },
});

type RefreshResponse = { refreshed_urls?: { original: string; refreshed: string }[] };

/**
 * Fresh links for the Discord files on these saved messages, for the ones
 * that expire within an hour. The dashboard calls it when it shows them.
 * Links Discord wouldn't refresh aren't asked about again for six hours.
 */
export const refreshMedia = action({
  args: { ids: v.array(v.id("savedMessages")) },
  handler: async (ctx, { ids }): Promise<{ refreshed: number }> => {
    if (ids.length > REFRESH_IDS_MAX) fail("TOO_MANY", `At most ${REFRESH_IDS_MAX} at a time.`);
    const links = await ctx.runQuery(internal.saved.mediaToRefresh, { ids });
    const now = Date.now();
    const stale = links.filter(
      (link) =>
        needsRefresh(link.url, now, link.expiresAt) &&
        (link.failedAt === undefined || now - link.failedAt > RETRY_FAILED_AFTER_MS),
    );
    if (stale.length === 0) return { refreshed: 0 };

    const refreshed: { url: string; expiresAt: number }[] = [];
    const failed: { url: string; expiresAt: number }[] = [];
    for (const batch of chunks(stale, REFRESH_BATCH)) {
      try {
        const response = await discordRequest<RefreshResponse>("/attachments/refresh-urls", {
          method: "POST",
          body: { attachment_urls: batch.map((link) => refreshableForm(link.url)) },
        });
        const fresh = new Map(
          (response.refreshed_urls ?? []).map((entry) => [mediaKey(entry.original), entry.refreshed]),
        );
        for (const link of batch) {
          const url = fresh.get(mediaKey(link.url));
          const expiresAt = url ? mediaExpiry(url) : undefined;
          if (url && expiresAt !== undefined && expiresAt > link.expiresAt) refreshed.push({ url, expiresAt });
          else failed.push({ url: link.url, expiresAt: link.expiresAt });
        }
      } catch (error) {
        console.error("Couldn't refresh saved media links", error);
        failed.push(...batch.map(({ url, expiresAt }) => ({ url, expiresAt })));
      }
    }
    await ctx.runMutation(internal.saved.storeMediaLinks, { refreshed, failed });
    return { refreshed: refreshed.length };
  },
});
