import { v } from "convex/values";
import { vDiscordProfile } from "@convex-dev/auth/methods/discord/server";
import { internalMutation, query } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";

const vDiscordMethod = v.object({
  name: v.literal("discord"),
  profile: vDiscordProfile,
});

/** Called by Convex Auth the first time a Discord account signs in. */
export const createDiscordUser = internalMutation({
  args: { method: vDiscordMethod },
  returns: v.id("users"),
  handler: async (ctx, { method: { profile } }) => {
    const existing = await ctx.db
      .query("users")
      .withIndex("by_discordId", (q) => q.eq("discordId", profile.id))
      .unique();
    if (existing) return existing._id;
    return await ctx.db.insert("users", {
      discordId: profile.id,
      username: profile.username,
      name: profile.name,
      avatarUrl: profile.avatarUrl,
    });
  },
});

/** Called on every sign-in: keep the name and avatar current. */
export const syncDiscordProfile = internalMutation({
  args: { method: vDiscordMethod, userId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, { method: { profile }, userId }) => {
    await ctx.db.patch(userId, {
      username: profile.username,
      name: profile.name,
      avatarUrl: profile.avatarUrl,
    });
    // Also keep the shared profile table current, for audit log names.
    const row = {
      userId: profile.id,
      username: profile.username,
      displayName: profile.name,
      avatarUrl: profile.avatarUrl,
      updatedAt: Date.now(),
    };
    const existing = await ctx.db
      .query("discordUsers")
      .withIndex("by_userId", (q) => q.eq("userId", profile.id))
      .unique();
    if (existing) await ctx.db.patch(existing._id, row);
    else await ctx.db.insert("discordUsers", row);
    return null;
  },
});

/** The signed-in dashboard user, or null. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const user = await ctx.db.get(userId);
    if (!user) return null;
    return {
      /** Otto's own id for them. The dashboard's analytics knows people by this alone. */
      id: user._id,
      discordId: user.discordId,
      username: user.username,
      name: user.name,
      avatarUrl: user.avatarUrl,
      /** The mode they last used. Null = never chosen. */
      mode: user.mode ?? null,
    };
  },
});
