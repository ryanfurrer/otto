/**
 * Function builders that bake in who may call what.
 *
 * - bot*:     called by the bot process. Requires the shared BOT_SECRET.
 * - manager*: guild configuration. Callable from BOTH the bot (slash commands,
 *             passing `bot: { secret, userId, isAdmin, roleIds }`) and the
 *             dashboard (a signed-in Discord user). Either way the handler gets
 *             `ctx.guild` and `ctx.actor`, so every config operation is written
 *             once and works from both places.
 *
 * Bot managers are: the server owner, anyone with Administrator or Manage
 * Server, and anyone holding one of the guild's `managerRoleIds`.
 */
import {
  customAction,
  customMutation,
  customQuery,
} from "convex-helpers/server/customFunctions";
import { ConvexError, v, type Infer } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query, type QueryCtx } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { requireEnv } from "./env";
import { action } from "./reportError";

/** How long a dashboard permission check stays valid. */
export const PERMISSION_TTL_MS = 12 * 60 * 60 * 1000;

export const vBotAuth = v.object({
  secret: v.string(),
  /** The Discord user who ran the command. */
  userId: v.string(),
  /** Owner, Administrator or Manage Server, as computed by the bot. */
  isAdmin: v.boolean(),
  roleIds: v.array(v.string()),
});
export type BotAuth = Infer<typeof vBotAuth>;

export type Actor = {
  discordId: string;
  source: "discord" | "dashboard";
  isAdmin: boolean;
  canManage: boolean;
};

export function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

export function assertBotSecret(secret: string) {
  // Length check first keeps the comparison constant-time-ish for equal lengths.
  const expected = requireEnv("BOT_SECRET");
  let diff = secret.length ^ expected.length;
  for (let i = 0; i < Math.min(secret.length, expected.length); i++) {
    diff |= secret.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  if (diff !== 0) fail("UNAUTHORIZED", "Invalid bot secret.");
}

export async function getGuild(ctx: QueryCtx, guildId: string) {
  return await ctx.db
    .query("guilds")
    .withIndex("by_guildId", (q) => q.eq("guildId", guildId))
    .unique();
}

export async function requireGuild(ctx: QueryCtx, guildId: string) {
  const guild = await getGuild(ctx, guildId);
  if (!guild) fail("NOT_FOUND", "Otto isn't set up in this server.");
  return guild;
}

/** The signed-in dashboard user's Discord id, or null. */
export async function getDashboardDiscordId(ctx: QueryCtx) {
  const userId = await getAuthUserId(ctx);
  if (userId === null) return null;
  const user = await ctx.db.get(userId);
  return user?.discordId ?? null;
}

/**
 * Who is calling, and may they manage `guild`? Returns null for an anonymous
 * caller. Throws PERMISSION_STALE when a dashboard user's cached check has
 * expired: the dashboard answers that by calling `access.refreshGuild`.
 */
export async function resolveActor(
  ctx: QueryCtx,
  guild: Doc<"guilds">,
  bot: BotAuth | undefined,
): Promise<Actor | null> {
  if (bot) {
    assertBotSecret(bot.secret);
    return {
      discordId: bot.userId,
      source: "discord",
      isAdmin: bot.isAdmin,
      canManage:
        bot.isAdmin ||
        bot.roleIds.some((r) => guild.managerRoleIds.includes(r)),
    };
  }
  const discordId = await getDashboardDiscordId(ctx);
  if (discordId === null) return null;
  const cached = await ctx.db
    .query("permissionCache")
    .withIndex("by_guild_user", (q) =>
      q.eq("guildId", guild.guildId).eq("discordId", discordId),
    )
    .unique();
  if (!cached || Date.now() - cached.checkedAt > PERMISSION_TTL_MS) {
    fail("PERMISSION_STALE", "Your access needs a fresh check. Reload the page and try again.");
  }
  return {
    discordId,
    source: "dashboard",
    isAdmin: cached.isAdmin,
    canManage: cached.canManage,
  };
}

async function requireManager(
  ctx: QueryCtx,
  guildId: string,
  bot: BotAuth | undefined,
) {
  const guild = await requireGuild(ctx, guildId);
  const actor = await resolveActor(ctx, guild, bot);
  if (!actor) fail("UNAUTHENTICATED", "Sign in first.");
  if (!actor.canManage) {
    fail("FORBIDDEN", "Only this server's bot managers can do this.");
  }
  return { guild, actor };
}

// ------------------------------------------------------------------ bot

const botArgs = {
  args: { secret: v.string() },
  input: async (_ctx: unknown, { secret }: { secret: string }) => {
    assertBotSecret(secret);
    return { ctx: {}, args: {} };
  },
};

export const botQuery = customQuery(query, botArgs);
export const botMutation = customMutation(mutation, botArgs);
export const botAction = customAction(action, botArgs);

// -------------------------------------------------------------- manager

const managerArgs = {
  guildId: v.string(),
  bot: v.optional(vBotAuth),
};

export const managerQuery = customQuery(query, {
  args: managerArgs,
  input: async (ctx, { guildId, bot }) => {
    const { guild, actor } = await requireManager(ctx, guildId, bot);
    return { ctx: { guild, actor }, args: { guildId } };
  },
});

export const managerMutation = customMutation(mutation, {
  args: managerArgs,
  input: async (ctx, { guildId, bot }) => {
    const { guild, actor } = await requireManager(ctx, guildId, bot);
    return { ctx: { guild, actor }, args: { guildId } };
  },
});

export const managerAction = customAction(action, {
  args: managerArgs,
  input: async (ctx, { guildId, bot }) => {
    const actor: Actor = await ctx.runQuery(internal.access.managerActor, {
      guildId,
      bot,
    });
    return { ctx: { actor }, args: { guildId } };
  },
});

export { requireManager };
