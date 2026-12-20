/**
 * The notification center's writes. Everything that tells managers something
 * goes through `raiseNotice`; the rest keep what it wrote in step.
 *
 * - One `noticeState` row per server and problem remembers when Otto last
 *   told people, so a problem that keeps coming up is one row and one alert,
 *   not one per failure. It alerts again after a day (and counts up), or at
 *   once if it was fixed and came back.
 * - An alert writes one `notifications` row for each manager who uses the
 *   dashboard (at most NOTICE_MAX_RECIPIENTS), keeps their `notificationCounts`
 *   row in step, and schedules the server's notices channel post and the DMs
 *   people asked for. Nothing here makes a Discord call itself; notices.ts does.
 * - A kind's `severity` (lib/notifications.ts) decides how long a problem
 *   stays. A "high" one that's still outstanding is never pruned, and a manager
 *   who comes back after a long time is shown it (`catchUpNotices`).
 * - Costs one indexed read when the problem was already told.
 */
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { getGuild } from "./functions";
import {
  buildNotice,
  buildResolved,
  NOTICE_CHANNEL_POSTS_PER_HOUR,
  NOTICE_DM_GAP_MS,
  NOTICE_KINDS,
  NOTICE_MANAGER_FRESH_MS,
  NOTICE_MAX_PER_PERSON,
  NOTICE_MAX_RECIPIENTS,
  NOTICE_REPEAT_MS,
  NOTICE_RETENTION_MS,
  NOTICE_USER_DM_SPACING_MS,
  noticeHref,
  type LimitSubject,
  type NoticeData,
  type NoticeKind,
} from "./notifications";

const HOUR_MS = 60 * 60 * 1000;

/** Keep a person's counts in step with their rows. */
async function adjustCounts(ctx: MutationCtx, userId: string, change: { unread?: number; total?: number }) {
  const row = await ctx.db
    .query("notificationCounts")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  const unread = Math.max(0, (row?.unread ?? 0) + (change.unread ?? 0));
  const total = Math.max(0, (row?.total ?? 0) + (change.total ?? 0));
  if (row) {
    if (row.unread !== unread || row.total !== total) await ctx.db.patch(row._id, { unread, total });
  } else {
    await ctx.db.insert("notificationCounts", { userId, unread, total });
  }
  return { unread, total };
}

/**
 * The server's managers who use the dashboard and were confirmed as managers
 * recently. People Discord no longer lists as managers drop out when their
 * check is next refreshed (`forgetUserNotices`), and DMs check again first.
 */
export async function managersOf(ctx: Pick<MutationCtx, "db">, guildId: string, now = Date.now()) {
  const rows = await ctx.db
    .query("permissionCache")
    .withIndex("by_guild_manage", (q) => q.eq("guildId", guildId).eq("canManage", true))
    .take(NOTICE_MAX_RECIPIENTS * 2);
  return rows
    .filter((r) => now - r.checkedAt <= NOTICE_MANAGER_FRESH_MS)
    .slice(0, NOTICE_MAX_RECIPIENTS)
    .map((r) => r.discordId);
}

async function stateFor(ctx: Pick<MutationCtx, "db">, guildId: string, key: string) {
  return await ctx.db
    .query("noticeState")
    .withIndex("by_guild_key", (q) => q.eq("guildId", guildId).eq("key", key))
    .unique();
}

/** Add a row for someone, dropping their oldest when they're past the cap. */
async function addRow(ctx: MutationCtx, row: Omit<Doc<"notifications">, "_id" | "_creationTime">) {
  await ctx.db.insert("notifications", row);
  const { total } = await adjustCounts(ctx, row.userId, { unread: 1, total: 1 });
  if (total <= NOTICE_MAX_PER_PERSON) return;
  // The oldest goes, but an outstanding high-severity problem is the last thing to be dropped.
  const oldestFew = await ctx.db
    .query("notifications")
    .withIndex("by_user_last", (q) => q.eq("userId", row.userId))
    .order("asc")
    .take(20);
  const oldest = oldestFew.find((r) => !r.holds) ?? oldestFew[0];
  if (!oldest) return;
  await ctx.db.delete(oldest._id);
  await adjustCounts(ctx, row.userId, { unread: oldest.readAt === undefined ? -1 : 0, total: -1 });
}

/**
 * Whether to DM this person this kind now, and if so, note that we are (so the
 * next one within NOTICE_DM_GAP_MS waits; it still has the bell). They want it
 * when they chose it on the settings card, or never chose and the kind's
 * `dmDefault` is on. The first DM of someone who never opened the settings
 * card makes their prefs row, to keep the gap.
 */
async function claimDm(ctx: MutationCtx, userId: string, kind: NoticeKind, now: number) {
  const def = NOTICE_KINDS[kind];
  if (!def.dm) return false;
  const prefs = await ctx.db
    .query("notificationPrefs")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  const chosen = prefs?.dm.find((p) => p.kind === kind);
  if (!(chosen?.on ?? def.dmDefault)) return false;
  if (prefs?.lastDmAt !== undefined && now - prefs.lastDmAt < NOTICE_DM_GAP_MS) return false;
  if (prefs) await ctx.db.patch(prefs._id, { lastDmAt: now });
  else await ctx.db.insert("notificationPrefs", { userId, dm: [], lastDmAt: now });
  return true;
}

/**
 * Something came up for these people in particular (everyone who saved a
 * message from a server Otto left), not for a server's managers. Writes each
 * one a row the same way `raiseNotice` does, and a DM when they want one (see
 * `claimDm`), spaced out so a big batch doesn't burst Discord's rate limit.
 *
 * Idempotent per person and `key`: someone who already has the row is skipped,
 * so running a batch twice, or hearing about the same event twice, tells them
 * once. Use a key with the event in it ("savedMessagesLeft:<leftAt>") so the
 * next time it happens is a new row. The server isn't checked (it's usually
 * one Otto just left). Returns how many were told.
 */
export async function raiseUserNotices<K extends NoticeKind>(
  ctx: MutationCtx,
  args: { guildId: string; kind: K; data: NoticeData[K]; key: string; userIds: string[] },
): Promise<number> {
  const now = Date.now();
  const text = buildNotice(args.kind, args.data);
  const href = noticeHref(args.guildId, text);
  let told = 0;
  for (const userId of args.userIds) {
    const existing = await ctx.db
      .query("notifications")
      .withIndex("by_user_key", (q) => q.eq("userId", userId).eq("guildId", args.guildId).eq("key", args.key))
      .unique();
    if (existing) continue;
    await addRow(ctx, {
      userId,
      kind: args.kind,
      guildId: args.guildId,
      key: args.key,
      title: text.title,
      body: text.body,
      href,
      count: 1,
      firstAt: now,
      lastAt: now,
    });
    told++;
    if (!(await claimDm(ctx, userId, args.kind, now))) continue;
    await ctx.scheduler.runAfter((told - 1) * NOTICE_USER_DM_SPACING_MS, internal.notices.dmMember, {
      userId,
      guildId: args.guildId,
      title: text.title,
      body: text.body,
      href,
    });
  }
  return told;
}

/**
 * The event went away for these people (Otto is back): the rows of
 * `raiseUserNotices` get the kind's "resolved" words and a Fixed badge, and
 * are marked read so they drop out of the count. A batch at a time: returns
 * the cursor to carry on from, or null when done. A person who deleted theirs,
 * or who never had one, is untouched.
 */
export async function resolveUserNotices<K extends NoticeKind>(
  ctx: MutationCtx,
  args: { guildId: string; kind: K; data: NoticeData[K]; key: string; cursor: string | null; batch?: number },
): Promise<string | null> {
  const now = Date.now();
  const resolved = buildResolved(args.kind, args.data);
  const page = await ctx.db
    .query("notifications")
    .withIndex("by_guild_key", (q) => q.eq("guildId", args.guildId).eq("key", args.key))
    .paginate({ cursor: args.cursor, numItems: args.batch ?? 100 });
  for (const row of page.page) {
    if (row.fixedAt !== undefined) continue;
    await ctx.db.patch(row._id, {
      fixedAt: now,
      lastAt: now,
      holds: undefined,
      readAt: row.readAt ?? now,
      ...(resolved ? { title: resolved.title, body: resolved.body, href: noticeHref(args.guildId, resolved) } : {}),
    });
    if (row.readAt === undefined) await adjustCounts(ctx, row.userId, { unread: -1 });
  }
  return page.isDone ? null : page.continueCursor;
}

/**
 * Something came up. Returns whether it alerted: false when the same problem
 * was told within the last day (and hasn't been fixed or changed since).
 *
 * `signature` says what the notice is about, so a different one alerts again
 * (a new missing permission) while the same one doesn't.
 */
export async function raiseNotice<K extends NoticeKind>(
  ctx: MutationCtx,
  args: { guildId: string; kind: K; data: NoticeData[K]; key: string; signature?: string },
): Promise<boolean> {
  const guild = await getGuild(ctx, args.guildId);
  if (!guild?.active) return false;
  const now = Date.now();
  const state = await stateFor(ctx, args.guildId, args.key);
  const changed = !!state && args.signature !== undefined && state.signature !== args.signature;
  if (state && state.fixedAt === undefined && !changed && now - state.alertedAt < NOTICE_REPEAT_MS) return false;

  const text = buildNotice(args.kind, args.data);
  const href = noticeHref(args.guildId, text);
  const count = (state?.count ?? 0) + 1;
  const holds = NOTICE_KINDS[args.kind].severity === "high" ? true : undefined;

  // The server's notices channel: one short message, and no more than a few an hour whatever comes up.
  let postedAt = state?.channelPostedAt;
  if (guild.noticesChannelId && NOTICE_KINDS[args.kind].channel) {
    const recent = await ctx.db
      .query("noticeState")
      .withIndex("by_guild_posted", (q) =>
        q.eq("guildId", args.guildId).gte("channelPostedAt", now - HOUR_MS),
      )
      .take(NOTICE_CHANNEL_POSTS_PER_HOUR);
    if (recent.length < NOTICE_CHANNEL_POSTS_PER_HOUR) {
      postedAt = now;
      await ctx.scheduler.runAfter(0, internal.notices.postToChannel, {
        guildId: args.guildId,
        channelId: guild.noticesChannelId,
        content: text.discord ?? (text.body ? `${text.title}. ${text.body}` : text.title),
        updatePermissions: text.updatePermissions === true,
      });
    }
  }

  if (state) {
    await ctx.db.patch(state._id, {
      count,
      alertedAt: now,
      signature: args.signature,
      fixedAt: undefined,
      channelPostedAt: postedAt,
      holds,
      title: text.title,
      body: text.body,
      href,
    });
  } else {
    await ctx.db.insert("noticeState", {
      guildId: args.guildId,
      key: args.key,
      kind: args.kind,
      signature: args.signature,
      count,
      firstAt: now,
      alertedAt: now,
      channelPostedAt: postedAt,
      holds,
      title: text.title,
      body: text.body,
      href,
    });
  }

  for (const userId of await managersOf(ctx, args.guildId, now)) {
    const existing = await ctx.db
      .query("notifications")
      .withIndex("by_user_key", (q) => q.eq("userId", userId).eq("guildId", args.guildId).eq("key", args.key))
      .unique();
    const fields = { title: text.title, body: text.body, href, count, lastAt: now, fixedAt: undefined, holds };
    if (existing) {
      await ctx.db.patch(existing._id, { ...fields, readAt: undefined });
      if (existing.readAt !== undefined) await adjustCounts(ctx, userId, { unread: 1 });
    } else {
      await addRow(ctx, {
        userId,
        kind: args.kind,
        guildId: args.guildId,
        key: args.key,
        firstAt: now,
        ...fields,
      });
    }

    // A DM only to people who want this kind, and never twice inside an hour.
    if (!(await claimDm(ctx, userId, args.kind, now))) continue;
    await ctx.scheduler.runAfter(0, internal.notices.dmManager, {
      userId,
      guildId: args.guildId,
      title: text.title,
      body: text.body,
      href,
    });
  }
  return true;
}

/**
 * A limit was used up. Call it right after the use that reached it (not when
 * a use is refused: a refusal throws, which would undo the notice), with how
 * many are now used. Once a server is at its limit nothing more is written
 * here, however often people try, and it alerts again at most daily.
 */
export async function noteLimitReached(ctx: MutationCtx, guildId: string, subject: LimitSubject, max: number, used: number) {
  if (max <= 0 || used < max) return;
  await raiseNotice(ctx, { guildId, kind: "limitReached", key: `limit:${subject}`, data: { subject, max } });
}

/**
 * The problem went away (a post worked again, the permissions came back). Its
 * rows stay in the list with a Fixed badge and are marked read, so they drop
 * out of the count. If it comes back, it alerts at once.
 */
export async function resolveNotice(ctx: MutationCtx, guildId: string, key: string) {
  const state = await stateFor(ctx, guildId, key);
  if (!state || state.fixedAt !== undefined) return;
  const now = Date.now();
  // Its rows and this one are kept the usual 30 days from now, no longer held for being outstanding.
  await ctx.db.patch(state._id, { fixedAt: now, alertedAt: now, holds: undefined });
  const rows = await ctx.db
    .query("notifications")
    .withIndex("by_guild_key", (q) => q.eq("guildId", guildId).eq("key", key))
    .take(NOTICE_MAX_RECIPIENTS * 2);
  for (const row of rows) {
    if (row.fixedAt !== undefined) continue;
    await ctx.db.patch(row._id, { fixedAt: now, lastAt: now, holds: undefined, readAt: row.readAt ?? now });
    if (row.readAt === undefined) await adjustCounts(ctx, row.userId, { unread: -1 });
  }
}

/** Change the words on a problem that's already been told, without alerting again (Otto learned more about it). */
export async function updateNotice<K extends NoticeKind>(
  ctx: MutationCtx,
  args: { guildId: string; kind: K; data: NoticeData[K]; key: string },
) {
  const state = await stateFor(ctx, args.guildId, args.key);
  if (!state || state.fixedAt !== undefined) return;
  const text = buildNotice(args.kind, args.data);
  if (state.title !== text.title || state.body !== text.body) {
    await ctx.db.patch(state._id, { title: text.title, body: text.body });
  }
  const rows = await ctx.db
    .query("notifications")
    .withIndex("by_guild_key", (q) => q.eq("guildId", args.guildId).eq("key", args.key))
    .take(NOTICE_MAX_RECIPIENTS * 2);
  for (const row of rows) {
    if (row.title !== text.title || row.body !== text.body) {
      await ctx.db.patch(row._id, { title: text.title, body: text.body });
    }
  }
}

/**
 * A manager is back after a long time (or is new): put the server's
 * outstanding high-severity problems in their bell, unread, without alerting
 * anyone else or sending a DM. Problems that came up while they were away
 * missed them, because only recent managers are told as things happen.
 */
export async function catchUpNotices(ctx: MutationCtx, userId: string, guildId: string) {
  const states = await ctx.db
    .query("noticeState")
    .withIndex("by_guild_key", (q) => q.eq("guildId", guildId))
    .take(100);
  for (const state of states) {
    if (!state.holds || state.fixedAt !== undefined || state.title === undefined || state.href === undefined) continue;
    const existing = await ctx.db
      .query("notifications")
      .withIndex("by_user_key", (q) => q.eq("userId", userId).eq("guildId", guildId).eq("key", state.key))
      .unique();
    if (existing) continue;
    await addRow(ctx, {
      userId,
      kind: state.kind,
      guildId,
      key: state.key,
      title: state.title,
      body: state.body,
      href: state.href,
      count: state.count,
      firstAt: state.firstAt,
      lastAt: state.alertedAt,
      holds: true,
    });
  }
}

/** Someone is no longer a manager of a server: take its manager notifications out of their bell. */
export async function forgetUserNotices(ctx: MutationCtx, userId: string, guildId: string) {
  const rows = await ctx.db
    .query("notifications")
    .withIndex("by_user_last", (q) => q.eq("userId", userId))
    .take(NOTICE_MAX_PER_PERSON + 1);
  let unread = 0;
  let removed = 0;
  for (const row of rows) {
    // Only what they were told as a manager: a member's own notice (saved messages) stays.
    if (row.guildId !== guildId || NOTICE_KINDS[row.kind].audience !== "managers") continue;
    await ctx.db.delete(row._id);
    removed++;
    if (row.readAt === undefined) unread++;
  }
  if (removed > 0) await adjustCounts(ctx, userId, { unread: -unread, total: -removed });
}

/**
 * Delete notifications and notices nobody needs any more: 30 days after they
 * last came up or were fixed, but never an outstanding high-severity problem.
 * Returns whether there may be more.
 */
export async function pruneNotices(ctx: MutationCtx, batch = 500) {
  const cutoff = Date.now() - NOTICE_RETENTION_MS;
  const old = await ctx.db
    .query("notifications")
    .withIndex("by_holds_last", (q) => q.eq("holds", undefined).lt("lastAt", cutoff))
    .take(batch);
  const perUser = new Map<string, { unread: number; total: number }>();
  for (const row of old) {
    await ctx.db.delete(row._id);
    const sums = perUser.get(row.userId) ?? { unread: 0, total: 0 };
    sums.total++;
    if (row.readAt === undefined) sums.unread++;
    perUser.set(row.userId, sums);
  }
  for (const [userId, sums] of perUser) {
    await adjustCounts(ctx, userId, { unread: -sums.unread, total: -sums.total });
  }
  const states = await ctx.db
    .query("noticeState")
    .withIndex("by_holds_alerted", (q) => q.eq("holds", undefined).lt("alertedAt", cutoff))
    .take(batch);
  for (const state of states) await ctx.db.delete(state._id);
  return old.length >= batch || states.length >= batch;
}

/**
 * A server's notices go with it (the data erase): its problems and every
 * manager's notifications about it, with their bell counts kept in step.
 * Returns whether a batch filled, so the caller runs again.
 */
export async function eraseGuildNotices(ctx: MutationCtx, guildId: string, batch = 100) {
  const states = await ctx.db
    .query("noticeState")
    .withIndex("by_guild_key", (q) => q.eq("guildId", guildId))
    .take(batch);
  for (const state of states) await ctx.db.delete(state._id);
  const rows = await ctx.db
    .query("notifications")
    .withIndex("by_guild_key", (q) => q.eq("guildId", guildId))
    .take(batch);
  const perUser = new Map<string, { unread: number; total: number }>();
  for (const row of rows) {
    await ctx.db.delete(row._id);
    const sums = perUser.get(row.userId) ?? { unread: 0, total: 0 };
    sums.total++;
    if (row.readAt === undefined) sums.unread++;
    perUser.set(row.userId, sums);
  }
  for (const [userId, sums] of perUser) {
    await adjustCounts(ctx, userId, { unread: -sums.unread, total: -sums.total });
  }
  return states.length >= batch || rows.length >= batch;
}
