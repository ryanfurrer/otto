/**
 * The notification center: what the dashboard's bell, popover and list page
 * read and change. Notifications are written by `raiseNotice`
 * (lib/noticeCenter.ts); the kinds and their words are in lib/notifications.ts.
 *
 * Cost: the bell reads one small `notificationCounts` row, so it only re-runs
 * when that number changes. The popover's list only runs while it's open.
 */
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { fail, getDashboardDiscordId } from "./lib/functions";
import { pruneNotices } from "./lib/noticeCenter";
import { NOTICE_KIND_NAMES, NOTICE_KINDS, NOTICE_MAX_PER_PERSON } from "./lib/notifications";
import { vNoticeKind } from "./schema";

/** How many the bell's popover shows. */
const POPOVER_ROWS = 6;
/** The most a person's list page loads at once. */
const MAX_PAGE = 50;

async function me(ctx: QueryCtx) {
  return await getDashboardDiscordId(ctx);
}

async function requireMe(ctx: QueryCtx) {
  const userId = await me(ctx);
  if (userId === null) fail("UNAUTHENTICATED", "Sign in first.");
  return userId;
}

/** A row with the server it's about, for the bell and the list. */
async function present(ctx: QueryCtx, rows: Doc<"notifications">[]) {
  const guilds = new Map<string, Doc<"guilds"> | null>();
  for (const row of rows) {
    if (guilds.has(row.guildId)) continue;
    guilds.set(
      row.guildId,
      await ctx.db
        .query("guilds")
        .withIndex("by_guildId", (q) => q.eq("guildId", row.guildId))
        .unique(),
    );
  }
  return rows.map((row) => {
    const guild = guilds.get(row.guildId);
    return {
      _id: row._id,
      kind: row.kind,
      guildId: row.guildId,
      guildName: guild?.name ?? "A server",
      guildIconUrl: guild?.iconUrl ?? null,
      title: row.title,
      body: row.body ?? null,
      href: row.href,
      count: row.count,
      firstAt: row.firstAt,
      lastAt: row.lastAt,
      read: row.readAt !== undefined,
      fixed: row.fixedAt !== undefined,
    };
  });
}

/** How many are unread, for the bell. One document. */
export const unreadCount = query({
  args: {},
  handler: async (ctx) => {
    const userId = await me(ctx);
    if (userId === null) return 0;
    const row = await ctx.db
      .query("notificationCounts")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    return row?.unread ?? 0;
  },
});

/** The newest few, for the popover. Only subscribed to while it's open. */
export const recent = query({
  args: {},
  handler: async (ctx) => {
    const userId = await me(ctx);
    if (userId === null) return [];
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_user_last", (q) => q.eq("userId", userId))
      .order("desc")
      .take(POPOVER_ROWS);
    return await present(ctx, rows);
  },
});

/** Everything, newest first, a page at a time. `unreadOnly` narrows it to what's unread. */
export const list = query({
  args: { unreadOnly: v.optional(v.boolean()), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { unreadOnly, paginationOpts }) => {
    const userId = await me(ctx);
    const empty = { page: [], isDone: true, continueCursor: "" };
    if (userId === null) return empty;
    const opts = { ...paginationOpts, numItems: Math.min(paginationOpts.numItems, MAX_PAGE) };
    const result = unreadOnly
      ? await ctx.db
          .query("notifications")
          .withIndex("by_user_read", (q) => q.eq("userId", userId).eq("readAt", undefined))
          .order("desc")
          .paginate(opts)
      : await ctx.db
          .query("notifications")
          .withIndex("by_user_last", (q) => q.eq("userId", userId))
          .order("desc")
          .paginate(opts);
    return { ...result, page: await present(ctx, result.page) };
  },
});

async function setCounts(ctx: MutationCtx, userId: string, unreadChange: number) {
  const row = await ctx.db
    .query("notificationCounts")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  if (row) await ctx.db.patch(row._id, { unread: Math.max(0, row.unread + unreadChange) });
}

async function mine(ctx: MutationCtx, id: Doc<"notifications">["_id"]) {
  const userId = await requireMe(ctx);
  const row = await ctx.db.get(id);
  // Someone else's row looks the same as one that's gone.
  if (!row || row.userId !== userId) fail("NOT_FOUND", "That notification is gone.");
  return row;
}

export const markRead = mutation({
  args: { id: v.id("notifications") },
  handler: async (ctx, { id }) => {
    const row = await mine(ctx, id);
    if (row.readAt !== undefined) return;
    await ctx.db.patch(id, { readAt: Date.now() });
    await setCounts(ctx, row.userId, -1);
  },
});

export const markUnread = mutation({
  args: { id: v.id("notifications") },
  handler: async (ctx, { id }) => {
    const row = await mine(ctx, id);
    if (row.readAt === undefined) return;
    await ctx.db.patch(id, { readAt: undefined });
    await setCounts(ctx, row.userId, 1);
  },
});

export const markAllRead = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireMe(ctx);
    // Nobody keeps more than the cap, so one pass covers every unread one.
    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_user_read", (q) => q.eq("userId", userId).eq("readAt", undefined))
      .take(NOTICE_MAX_PER_PERSON + 1);
    const now = Date.now();
    for (const row of unread) await ctx.db.patch(row._id, { readAt: now });
    const counts = await ctx.db
      .query("notificationCounts")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (counts && counts.unread !== 0) await ctx.db.patch(counts._id, { unread: 0 });
  },
});

// ------------------------------------------------------------ DM settings

/**
 * Which kinds of notification Otto also DMs, for the settings card. A kind is
 * off until someone turns it on, unless it's a one-time, useful notice
 * (`dmDefault`), which is on until they turn it off. `audience` is who the kind
 * is for, so the card can show the managers' ones only to managers.
 * `dmsClosed` is whether a DM to them failed lately (Discord says their DMs
 * are closed to Otto), so the card can say so.
 */
export const preferences = query({
  args: {},
  handler: async (ctx) => {
    const userId = await me(ctx);
    if (userId === null) return null;
    const prefs = await ctx.db
      .query("notificationPrefs")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    const closed = await ctx.db
      .query("closedDms")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    return {
      dmsClosed: closed !== null && closed.until > Date.now(),
      kinds: NOTICE_KIND_NAMES.filter((kind) => NOTICE_KINDS[kind].dm).map((kind) => ({
        kind,
        label: NOTICE_KINDS[kind].label,
        frequency: NOTICE_KINDS[kind].frequency,
        audience: NOTICE_KINDS[kind].audience,
        dm: prefs?.dm.find((p) => p.kind === kind)?.on ?? NOTICE_KINDS[kind].dmDefault,
      })),
    };
  },
});

export const setDm = mutation({
  args: { kind: vNoticeKind, on: v.boolean() },
  handler: async (ctx, { kind, on }) => {
    const userId = await requireMe(ctx);
    if (!NOTICE_KINDS[kind].dm) fail("INVALID", "That one doesn't come by DM.");
    const prefs = await ctx.db
      .query("notificationPrefs")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    const dm = [...(prefs?.dm ?? []).filter((p) => p.kind !== kind), { kind, on }];
    if (prefs) await ctx.db.patch(prefs._id, { dm });
    else await ctx.db.insert("notificationPrefs", { userId, dm });
  },
});

// ------------------------------------------------------------ retention

/** Delete notifications 30 days after they last came up, 500 at a time. Runs daily. */
export const prune = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (await pruneNotices(ctx)) await ctx.scheduler.runAfter(0, internal.notifications.prune, {});
  },
});
