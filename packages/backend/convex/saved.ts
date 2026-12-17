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
import { mutation, query, type MutationCtx } from "./_generated/server";
import { botMutation, fail, getDashboardDiscordId, getGuild } from "./lib/functions";
import { countUse } from "./lib/usage";
import { optionalEnv } from "./lib/env";
import { vSavedFile, vSavedMentions } from "./schema";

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
      files: args.files?.slice(0, LIST_MAX).map((file) => ({ ...file, name: file.name.slice(0, NAME_MAX) })),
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
    return {
      ...page,
      page: page.page.map((row) => {
        const guild = guilds.get(row.guildId);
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
          files: row.files ?? [],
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
