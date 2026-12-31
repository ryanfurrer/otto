/**
 * Leaderboard reads. Readable by the bot, and on the web by whoever the
 * server's leaderboard visibility allows: anyone, signed-in members, or bot
 * managers. Membership comes from the same Discord checks the dashboard caches.
 */
import { v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  assertBotSecret,
  fail,
  getDashboardDiscordId,
  getGuild,
  PERMISSION_TTL_MS,
} from "./lib/functions";
import { leaderboardVisibility } from "./lib/visibility";
import { boardEmojiTotals, topRows, type BoardTable } from "./lib/boards";
import { topReactorsCatchingUp } from "./lib/topReactors";
import { topPlayers, topSounds } from "./lib/soundBoards";
import {
  PERIODS,
  bucketForDate,
  bucketLabel,
  localDate,
  parseDate,
  vPeriod,
  type Period,
} from "./lib/periods";
import {
  leadOf,
  matchupStandings,
  shownMatchups,
  type MatchupSide,
  type withTrackers,
} from "./lib/matchups";
import { noneIfBroken } from "./lib/noneIfBroken";
import { keepsBoardTotals, OTHER_SOUNDS, trackerEmojis, trackerKind } from "./trackers";

/**
 * What the signed-in web viewer knows about their place in a server, from the
 * cached Discord check. `null` means unknown or out of date: ask
 * `access.refreshGuild` to check again.
 */
async function viewerStanding(ctx: QueryCtx, guildId: string) {
  const discordId = await getDashboardDiscordId(ctx);
  if (!discordId) return { discordId: null, standing: null };
  const row = await ctx.db
    .query("permissionCache")
    .withIndex("by_guild_user", (q) => q.eq("guildId", guildId).eq("discordId", discordId))
    .unique();
  const fresh = row && Date.now() - row.checkedAt <= PERMISSION_TTL_MS;
  // Older rows don't record membership, but managers are always members.
  const isMember = fresh ? (row.isMember ?? (row.canManage ? true : undefined)) : undefined;
  return {
    discordId,
    standing: isMember === undefined ? null : { isMember, canManage: row!.canManage },
  };
}

type Access = "ok" | "signin" | "check" | "denied";

/** Whether the web viewer may see this server's leaderboards (and the rest of its Server Hub). */
export async function viewerAccess(ctx: QueryCtx, guild: Doc<"guilds">) {
  const visibility = leaderboardVisibility(guild);
  const viewer = await viewerStanding(ctx, guild.guildId);
  let access: Access = "ok";
  if (visibility !== "public") {
    if (!viewer.discordId) access = "signin";
    else if (!viewer.standing) access = "check";
    else if (visibility === "members") access = viewer.standing.isMember ? "ok" : "denied";
    else access = viewer.standing.canManage ? "ok" : "denied";
  }
  return { visibility, viewer, access };
}

async function requireViewer(
  ctx: QueryCtx,
  guildId: string,
  botSecret: string | undefined,
) {
  const guild = await getGuild(ctx, guildId);
  if (!guild) fail("NOT_FOUND", "Server not found.");
  if (botSecret !== undefined) {
    assertBotSecret(botSecret);
    return guild;
  }
  const { access, visibility } = await viewerAccess(ctx, guild);
  if (access === "signin") fail("UNAUTHENTICATED", "Sign in to see this leaderboard.");
  if (access === "check") fail("PERMISSION_STALE", "Your access needs a fresh check. Reload the page and try again.");
  if (access === "denied") {
    fail(
      "FORBIDDEN",
      visibility === "members" ? "Only members of this server can see its leaderboard." : "This leaderboard is private.",
    );
  }
  return guild;
}

async function findTracker(
  ctx: QueryCtx,
  guildId: string,
  tracker: string,
) {
  const byKey = await ctx.db
    .query("trackers")
    .withIndex("by_guild_key", (q) => q.eq("guildId", guildId).eq("key", tracker))
    .unique();
  if (byKey) return byKey;
  const id = ctx.db.normalizeId("trackers", tracker);
  const byId = id ? await ctx.db.get(id) : null;
  if (byId && byId.guildId === guildId) return byId;
  return null;
}

function resolveBucket(guild: Doc<"guilds">, period: Period, date: string | undefined) {
  const day = date ? parseDate(date) : localDate(Date.now(), guild.timezone);
  if (!day) fail("INVALID", "Dates look like 2026, 2026-12 or 2026-12-14.");
  return bucketForDate(period, day, guild.weekStart);
}

async function profilesFor(ctx: QueryCtx, userIds: string[]) {
  const rows = await Promise.all(
    userIds.map((userId) =>
      ctx.db
        .query("discordUsers")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .unique(),
    ),
  );
  return new Map(rows.filter((r) => r !== null).map((r) => [r!.userId, r!]));
}

/**
 * A tracker as leaderboards show it. These reads can be public, so no roles,
 * channels or announcement settings.
 */
function boardTracker(t: Doc<"trackers">) {
  return {
    key: t.key,
    name: t.name,
    description: t.description,
    kind: trackerKind(t),
    emojiDisplay: t.emojiDisplay,
    emojiImageUrl: t.emojiImageUrl,
    /** Every emoji a reaction tracker counts, first one first. Just the shown one for phrases. */
    emojis: trackerEmojis(t),
    /** Reaction trackers: there's also a "Top reactors" view, ranking who reacts the most. */
    showTopReactors: trackerKind(t) === "reaction" && t.showTopReactors === true,
    /** Soundboard trackers: there's also a "Top sounds" view, ranking the sounds played the most. */
    showTopSounds: trackerKind(t) === "soundboard",
  };
}

type FullMatchup = NonNullable<Awaited<ReturnType<typeof withTrackers>>>;

const boardSide = ({ key, name, emojiDisplay, emojiImageUrl }: Doc<"trackers">) => ({
  key,
  name,
  emojiDisplay,
  emojiImageUrl,
});

/** A matchup as leaderboards show it, safe for public boards like `boardTracker`. */
export function boardMatchup({ matchup, first, second }: FullMatchup) {
  return {
    key: matchup.key,
    name: matchup.name,
    description: matchup.description,
    emojiDisplay: matchup.emojiDisplay,
    emojiImageUrl: matchup.emojiImageUrl,
    secondWeight: matchup.secondWeight,
    first: boardSide(first),
    second: boardSide(second),
  };
}

const matchupTrackers = ({ matchup }: FullMatchup) => ({
  first: matchup.firstTrackerId,
  second: matchup.secondTrackerId,
  secondWeight: matchup.secondWeight,
});

/** Adds everyone's name and avatar to a matchup's board. */
export async function withProfiles(ctx: QueryCtx, board: Awaited<ReturnType<typeof matchupStandings>>) {
  const listed = [...board.first.entries, ...board.second.entries];
  const profiles = await profilesFor(ctx, listed.map((e) => e.userId));
  const named = (side: MatchupSide) => ({
    ...board[side],
    entries: board[side].entries.map((entry) => {
      const profile = profiles.get(entry.userId);
      return {
        ...entry,
        displayName: profile?.displayName ?? "Unknown user",
        username: profile?.username,
        avatarUrl: profile?.avatarUrl,
      };
    }),
  });
  return { first: named("first"), second: named("second"), even: board.even };
}

/**
 * Who got the most (`top`), who reacted the most (`reactors`, reaction trackers
 * with it on), or which sounds were played the most (`sounds`, soundboard trackers).
 */
const vView = v.union(v.literal("top"), v.literal("reactors"), v.literal("sounds"));

/** The top `limit` members of one board, with shared ranks for ties. Hidden people are left out. */
async function rankedEntries(
  ctx: QueryCtx,
  trackerId: Id<"trackers">,
  period: Period,
  bucket: string,
  limit: number,
  table: BoardTable = "trackerTotals",
) {
  const rows = await topRows(ctx, trackerId, period, bucket, limit, table);
  const profiles = await profilesFor(ctx, rows.map((r) => r.userId));

  let rank = 0;
  let previous: number | null = null;
  return rows.map((row, index) => {
    if (row.count !== previous) rank = index + 1;
    previous = row.count;
    const profile = profiles.get(row.userId);
    return {
      rank,
      userId: row.userId,
      count: row.count,
      displayName: profile?.displayName ?? "Unknown user",
      username: profile?.username,
      avatarUrl: profile?.avatarUrl,
      /** Reaction trackers: uses of each emoji (can add up to more than `count`). Missing until filled in. */
      emojis: row.emojis,
      /** Soundboard trackers: plays of each sound, by id. Named by `namedSounds`. */
      sounds: row.sounds,
    };
  });
}

/** Most sounds shown under each person. Sounds from other servers come after, as one "Sounds from other servers". */
export const SOUNDS_SHOWN = 5;

export type SoundCount = { id: string; name: string; emoji?: string; count: number };

/**
 * Names for a server's sounds: the ones Otto has heard played there, and the
 * tracker's own chosen sounds for any it hasn't. One indexed read per board.
 */
async function soundNames(ctx: QueryCtx, tracker: Doc<"trackers">) {
  const heard = await ctx.db
    .query("soundboardSounds")
    .withIndex("by_guild_sound", (q) => q.eq("guildId", tracker.guildId))
    .collect();
  const names = new Map<string, { name: string; emoji?: string }>();
  for (const s of tracker.sounds ?? []) names.set(s.id, { name: s.name, emoji: s.emoji });
  for (const s of heard) names.set(s.soundId, { name: s.name, emoji: s.emoji });
  return names;
}

/**
 * Someone's sounds, most played first, then "Sounds from other servers" for ones from other
 * servers (and any Otto can't name). At most SOUNDS_SHOWN named ones.
 */
export function namedSounds(
  counts: { id: string; count: number }[] | undefined,
  names: Map<string, { name: string; emoji?: string }>,
): SoundCount[] {
  let other = 0;
  const named: SoundCount[] = [];
  for (const { id, count } of counts ?? []) {
    const known = id === OTHER_SOUNDS ? undefined : names.get(id);
    if (known) named.push({ id, name: known.name, ...(known.emoji ? { emoji: known.emoji } : {}), count });
    else other += count;
  }
  named.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const shown = named.slice(0, SOUNDS_SHOWN);
  return other > 0 ? [...shown, { id: OTHER_SOUNDS, name: "Sounds from other servers", count: other }] : shown;
}

/**
 * The sounds played the most on one board, with shared ranks for ties and the
 * people who played each one the most. Sounds Otto can't name (other servers')
 * are one "Sounds from other servers" row.
 */
async function soundRanking(
  ctx: QueryCtx,
  tracker: Doc<"trackers">,
  period: Period,
  bucket: string,
  limit: number,
) {
  const rows = await topSounds(ctx, tracker._id, period, bucket, limit);
  const names = await soundNames(ctx, tracker);
  const players = await Promise.all(rows.map((r) => topPlayers(ctx, tracker._id, period, bucket, r.soundId)));
  const profiles = await profilesFor(ctx, players.flat().map((p) => p.userId));

  let rank = 0;
  let previous: number | null = null;
  return rows.map((row, index) => {
    if (row.count !== previous) rank = index + 1;
    previous = row.count;
    const known = row.soundId === OTHER_SOUNDS ? undefined : names.get(row.soundId);
    return {
      rank,
      id: row.soundId,
      name: row.soundId === OTHER_SOUNDS ? "Sounds from other servers" : (known?.name ?? "Unknown sound"),
      emoji: known?.emoji,
      count: row.count,
      /** Who played it the most, most first. */
      players: players[index].map((p) => {
        const profile = profiles.get(p.userId);
        return {
          userId: p.userId,
          displayName: profile?.displayName ?? "Unknown user",
          avatarUrl: profile?.avatarUrl,
          count: p.count,
        };
      }),
    };
  });
}

/**
 * What a shared leaderboard link shows in Discord, iMessage and so on. Needs
 * no sign-in, so only Public boards include names and counts; members-only
 * boards give just the server's name, and managers-only boards nothing at all.
 * Null if Otto doesn't know the server.
 */
export const preview = query({
  args: {
    guildId: v.string(),
    /** Tracker or matchup key from the link; defaults to the first tracker that's on. */
    tracker: v.optional(v.string()),
    period: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const guild = await getGuild(ctx, args.guildId);
    if (!guild) return null;
    const visibility = leaderboardVisibility(guild);
    if (visibility === "managers") return { visibility } as const;
    if (visibility === "members") {
      return { visibility, name: guild.name, iconUrl: guild.iconUrl } as const;
    }

    const trackers = (
      await ctx.db
        .query("trackers")
        .withIndex("by_guild", (q) => q.eq("guildId", args.guildId))
        .collect()
    ).filter((t) => t.enabled);
    const base = { visibility, name: guild.name, iconUrl: guild.iconUrl } as const;
    const period: Period = PERIODS.includes(args.period as Period) ? (args.period as Period) : "all";
    const bucket = bucketForDate(period, localDate(Date.now(), guild.timezone), guild.weekStart);

    const matchup = args.tracker
      ? (await noneIfBroken("matchups", () => shownMatchups(ctx, args.guildId))).find(
          (m) => m.matchup.key === args.tracker,
        )
      : undefined;
    if (matchup) {
      const { first, second, ...shown } = boardMatchup(matchup);
      const standings = await withProfiles(
        ctx,
        await matchupStandings(ctx, matchupTrackers(matchup), period, bucket, 1),
      );
      const previewSide = (tracker: typeof first, side: typeof standings.first) => {
        const leader = side.entries[0];
        return {
          name: tracker.name,
          emojiDisplay: tracker.emojiDisplay,
          emojiImageUrl: tracker.emojiImageUrl,
          total: side.total,
          leader: leader && { displayName: leader.displayName, avatarUrl: leader.avatarUrl, lead: leader.lead },
        };
      };
      return {
        ...base,
        board: {
          tracker: {
            key: shown.key,
            name: shown.name,
            emojiDisplay: shown.emojiDisplay,
            emojiImageUrl: shown.emojiImageUrl,
          },
          period,
          label: bucketLabel(period, bucket),
          entries: [],
          sides: [previewSide(first, standings.first), previewSide(second, standings.second)],
        },
      };
    }

    const tracker = trackers.find((t) => t.key === args.tracker) ?? trackers[0];
    if (!tracker) return { ...base, board: null };
    const entries = await rankedEntries(ctx, tracker._id, period, bucket, 3);
    return {
      ...base,
      board: {
        tracker: {
          key: tracker.key,
          name: tracker.name,
          emojiDisplay: tracker.emojiDisplay,
          emojiImageUrl: tracker.emojiImageUrl,
        },
        period,
        label: bucketLabel(period, bucket),
        entries: entries.map((e) => ({
          rank: e.rank,
          count: e.count,
          displayName: e.displayName,
          avatarUrl: e.avatarUrl,
        })),
        /** A matchup's two sides. Null for a tracker. */
        sides: null,
      },
    };
  },
});

/**
 * The server's leaderboard page: its name and trackers if the viewer may see
 * them, otherwise why not. Null if Otto doesn't know the server.
 *
 * - `signin`: members only, and nobody is signed in.
 * - `check`: signed in, but membership needs a fresh Discord check (`access.refreshGuild`).
 * - `denied`: not a member (members only), or not a manager (managers only).
 */
export const leaderboardGuild = query({
  args: { guildId: v.string() },
  handler: async (ctx, { guildId }) => {
    const guild = await getGuild(ctx, guildId);
    if (!guild) return null;
    const { access, visibility, viewer } = await viewerAccess(ctx, guild);
    if (access !== "ok") {
      // Members-only boards can say whose they are; private ones don't.
      const named = visibility === "members";
      return {
        access,
        visibility,
        name: named ? guild.name : undefined,
        iconUrl: named ? guild.iconUrl : undefined,
      } as const;
    }
    const trackers = await ctx.db
      .query("trackers")
      .withIndex("by_guild", (q) => q.eq("guildId", guildId))
      .collect();
    return {
      access: "ok",
      visibility,
      guildId,
      name: guild.name,
      iconUrl: guild.iconUrl,
      timezone: guild.timezone,
      weekStart: guild.weekStart,
      trackers: trackers.filter((t) => t.enabled).map(boardTracker),
      matchups: await noneIfBroken("matchups", async () => (await shownMatchups(ctx, guildId)).map(boardMatchup)),
      /** Whether the viewer can open this server's dashboard, from their last check. */
      canManage: viewer.standing?.canManage ?? false,
      /** The signed-in viewer, for "Your stats". `isMember` null = not checked yet. */
      viewer: viewer.discordId
        ? { discordId: viewer.discordId, isMember: viewer.standing?.isMember ?? null }
        : null,
    } as const;
  },
});

export const get = query({
  args: {
    guildId: v.string(),
    /** Tracker key (e.g. "kudos") or id. */
    tracker: v.string(),
    period: vPeriod,
    /** Any date inside the wanted period: "2025", "2025-11" or "2025-11-03". Defaults to today. */
    date: v.optional(v.string()),
    limit: v.optional(v.number()),
    /** Default: top. "reactors" falls back to top when the tracker doesn't show top reactors. */
    view: v.optional(vView),
    botSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const guild = await requireViewer(ctx, args.guildId, args.botSecret);
    const tracker = await findTracker(ctx, args.guildId, args.tracker);
    if (!tracker) fail("NOT_FOUND", `No tracker called "${args.tracker}".`);
    const bucket = resolveBucket(guild, args.period, args.date);
    const limit = Math.min(Math.max(args.limit ?? 10, 1), 100);
    // An old link or command can ask for "reactors" after it's turned off: show the usual board instead.
    const shown = boardTracker(tracker);
    const view =
      args.view === "reactors" && shown.showTopReactors
        ? "reactors"
        : args.view === "sounds" && shown.showTopSounds
          ? "sounds"
          : "top";

    // "Top sounds" ranks sounds, not people, so it has its own list and no entries.
    const ranked =
      view === "sounds"
        ? ([] as Awaited<ReturnType<typeof rankedEntries>>)
        : await rankedEntries(
            ctx,
            tracker._id,
            args.period,
            bucket,
            limit,
            view === "reactors" ? "trackerReactorTotals" : "trackerTotals",
          );
    // Soundboard boards name each person's sounds; other kinds have no `sounds`.
    const names = trackerKind(tracker) === "soundboard" ? await soundNames(ctx, tracker) : null;
    const entries = ranked.map(({ sounds, ...entry }) =>
      names ? { ...entry, sounds: namedSounds(sounds, names) } : entry,
    );
    // The board's emoji totals (who got them), whichever side is ranked. One
    // read: they're kept as things are counted. Single-emoji trackers keep
    // none; their one emoji's total is the board's.
    const emojiTotals = keepsBoardTotals(tracker)
      ? await boardEmojiTotals(ctx, tracker._id, args.period, bucket)
      : null;

    return {
      tracker: boardTracker(tracker),
      view,
      /** "Top reactors" is still counting reactions from before it was turned on, so it may be low. */
      catchingUp: view === "reactors" && topReactorsCatchingUp(tracker),
      period: args.period,
      bucket,
      label: bucketLabel(args.period, bucket),
      leaderboardVisibility: leaderboardVisibility(guild),
      entries,
      /** Multi-emoji reaction and emoji use trackers: each emoji's uses across everyone on this board. Null until complete. */
      emojiTotals,
      /** The "Top sounds" view: the sounds played the most, each with who played it. Null in other views. */
      sounds: view === "sounds" ? await soundRanking(ctx, tracker, args.period, bucket, limit) : null,
    };
  },
});

/** A matchup's board: each side's total, and who's on it, biggest lead first. */
export const matchup = query({
  args: {
    guildId: v.string(),
    matchup: v.string(),
    period: vPeriod,
    /** Any date inside the wanted period, like `get`. Defaults to today. */
    date: v.optional(v.string()),
    /** How many people to list on each side. */
    limit: v.optional(v.number()),
    botSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const guild = await requireViewer(ctx, args.guildId, args.botSecret);
    const found = (await shownMatchups(ctx, args.guildId)).find((m) => m.matchup.key === args.matchup);
    if (!found) fail("NOT_FOUND", `No matchup called "${args.matchup}".`);
    const bucket = resolveBucket(guild, args.period, args.date);
    const limit = Math.min(Math.max(args.limit ?? 10, 1), 100);
    const board = await matchupStandings(ctx, matchupTrackers(found), args.period, bucket, limit);
    return {
      matchup: boardMatchup(found),
      period: args.period,
      bucket,
      label: bucketLabel(args.period, bucket),
      leaderboardVisibility: leaderboardVisibility(guild),
      ...(await withProfiles(ctx, board)),
    };
  },
});

/** One member's counts for every tracker in every current period, and where they land in each matchup. */
export const userStats = query({
  args: {
    guildId: v.string(),
    userId: v.string(),
    botSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const guild = await requireViewer(ctx, args.guildId, args.botSecret);
    const trackers = (
      await ctx.db
        .query("trackers")
        .withIndex("by_guild", (q) => q.eq("guildId", args.guildId))
        .collect()
    ).filter((t) => t.enabled);
    const today = localDate(Date.now(), guild.timezone);

    const countsOf = async (trackerId: Id<"trackers">) => {
      const counts = {} as Record<Period, number>;
      for (const period of PERIODS) {
        const bucket = bucketForDate(period, today, guild.weekStart);
        const row = await ctx.db
          .query("trackerTotals")
          .withIndex("by_board_user", (q) =>
            q.eq("trackerId", trackerId).eq("period", period).eq("bucket", bucket).eq("userId", args.userId),
          )
          .unique();
        counts[period] = row?.count ?? 0;
      }
      return counts;
    };
    const stats = await Promise.all(
      trackers.map(async (tracker) => ({ tracker: boardTracker(tracker), counts: await countsOf(tracker._id) })),
    );
    const countsByKey = new Map(stats.map((s) => [s.tracker.key, s.counts]));
    const matchups = await noneIfBroken("matchups", async () =>
      (await shownMatchups(ctx, args.guildId)).map((m) => {
        const first = countsByKey.get(m.first.key)!;
        const second = countsByKey.get(m.second.key)!;
        const leads = {} as Record<Period, ReturnType<typeof leadOf>>;
        for (const period of PERIODS) leads[period] = leadOf(first[period], second[period], m.matchup.secondWeight);
        return { matchup: boardMatchup(m), leads };
      }),
    );
    const profile = (await profilesFor(ctx, [args.userId])).get(args.userId);
    return {
      userId: args.userId,
      displayName: profile?.displayName,
      avatarUrl: profile?.avatarUrl,
      stats,
      matchups,
    };
  },
});
