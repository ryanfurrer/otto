import { ConvexClient, ConvexHttpClient } from "convex/browser";
import { ConvexError } from "convex/values";
import { PermissionFlagsBits, type GuildMember, type Interaction } from "discord.js";
import { trackCommand } from "./analytics";
import { env } from "./env";
import { UserError } from "./errors";
import { reportError } from "./report";

import { api } from "@repo/backend/convex/_generated/api";

export { api };

let client: ConvexHttpClient | undefined;
let live: ConvexClient | undefined;

/** The Convex client for one-off queries and mutations, created on first use. */
export function convex() {
  return (client ??= new ConvexHttpClient(env.convexUrl));
}

/** A websocket Convex client, for subscribing to queries that should update live. */
export function convexLive() {
  return (live ??= new ConvexClient(env.convexUrl));
}

export const secret = () => env.botSecret;

/**
 * Count one use for the staff Usage page, like "command:/remind set". Only the
 * count is kept. Fire and forget: a failure never gets in the way. Commands
 * also go to PostHog as `command_used` when bot analytics is on.
 */
export function recordUse(feature: string) {
  trackCommand(feature);
  convex()
    .mutation(api.staff.recordUse, { secret: env.botSecret, feature })
    .catch((error) => console.warn(`Recording use of ${feature} failed`, error));
}

/** The `bot` auth block manager* functions expect, for whoever ran a command. */
export function botAuth(interaction: Interaction<"cached">) {
  return memberAuth(interaction.member);
}

export function memberAuth(member: GuildMember) {
  return {
    secret: env.botSecret,
    userId: member.id,
    isAdmin: isAdmin(member),
    roleIds: member.roles.cache.filter((r) => r.id !== member.guild.id).map((r) => r.id),
  };
}

/** Owner, Administrator or Manage Server. */
export function isAdmin(member: GuildMember) {
  return (
    member.guild.ownerId === member.id ||
    member.permissions.has(PermissionFlagsBits.ManageGuild)
  );
}

/**
 * A friendly message from an error, for replying to the user. An error that isn't meant for
 * them is reported, with `context` saying what failed (see reportError).
 */
export function errorMessage(error: unknown, context = "Something went wrong for a user"): string {
  if (error instanceof UserError) return error.message;
  if (error instanceof ConvexError) {
    const data = error.data as { message?: string } | string;
    if (typeof data === "string") return data;
    if (data?.message) return data.message;
  }
  reportError(context, error);
  return "Something went wrong. Try again.";
}
