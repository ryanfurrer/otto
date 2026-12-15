/**
 * Minimal Discord REST client for Convex actions, authenticated as the bot.
 * Only usable from actions (it calls fetch).
 */
import { requireEnv } from "./env";

const API = "https://discord.com/api/v10";
const CDN = "https://cdn.discordapp.com";

export class DiscordApiError extends Error {
  constructor(
    public status: number,
    public body: string,
    path: string,
  ) {
    super(`Discord API ${status} on ${path}: ${body.slice(0, 300)}`);
  }
}

export async function discordRequest<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${API}${path}`, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bot ${requireEnv("DISCORD_BOT_TOKEN")}`,
        ...(init.body !== undefined
          ? { "Content-Type": "application/json" }
          : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    if (response.status === 429 && attempt < 3) {
      const data = (await response.json().catch(() => ({}))) as {
        retry_after?: number;
      };
      await new Promise((r) =>
        setTimeout(r, Math.ceil((data.retry_after ?? 1) * 1000)),
      );
      continue;
    }
    if (!response.ok) {
      throw new DiscordApiError(
        response.status,
        await response.text(),
        path,
      );
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }
}

const ADMINISTRATOR = 1n << 3n;
const MANAGE_GUILD = 1n << 5n;

type ApiRole = { id: string; name: string; color: number; position: number; permissions: string; managed: boolean };
export type ApiGuild = { id: string; name: string; icon: string | null; owner_id: string; roles: ApiRole[] };
type ApiMember = { roles: string[] };

export type MemberAccess = {
  isMember: boolean;
  /** Owner, Administrator, or Manage Server. */
  isAdmin: boolean;
  roleIds: string[];
};

/** Work out a user's standing in a guild from Discord itself. */
export async function fetchMemberAccess(
  guildId: string,
  userId: string,
): Promise<MemberAccess> {
  const guild = await discordRequest<ApiGuild>(`/guilds/${guildId}`);
  return await memberAccessIn(guild, userId);
}

/** Like fetchMemberAccess, for when the guild is already fetched (one request instead of two). */
export async function memberAccessIn(guild: ApiGuild, userId: string): Promise<MemberAccess> {
  let member: ApiMember;
  try {
    member = await discordRequest<ApiMember>(`/guilds/${guild.id}/members/${userId}`);
  } catch (error) {
    if (error instanceof DiscordApiError && error.status === 404) {
      return { isMember: false, isAdmin: false, roleIds: [] };
    }
    throw error;
  }
  if (guild.owner_id === userId) {
    return { isMember: true, isAdmin: true, roleIds: member.roles };
  }
  const held = new Set([guild.id, ...member.roles]); // guild id = @everyone
  let permissions = 0n;
  for (const role of guild.roles) {
    if (held.has(role.id)) permissions |= BigInt(role.permissions);
  }
  return {
    isMember: true,
    isAdmin:
      (permissions & ADMINISTRATOR) !== 0n ||
      (permissions & MANAGE_GUILD) !== 0n,
    roleIds: member.roles,
  };
}

export type GuildResources = {
  channels: { id: string; name: string; type: number; parentId: string | null; position: number }[];
  roles: { id: string; name: string; color: number; position: number; managed: boolean }[];
  emojis: { id: string; name: string; animated: boolean; imageUrl: string; display: string }[];
};

/** Channels, roles and custom emoji for the dashboard pickers. */
export async function fetchGuildResources(
  guildId: string,
): Promise<GuildResources> {
  const [guild, channels, emojis] = await Promise.all([
    discordRequest<ApiGuild>(`/guilds/${guildId}`),
    discordRequest<
      { id: string; name: string; type: number; parent_id: string | null; position: number }[]
    >(`/guilds/${guildId}/channels`),
    discordRequest<{ id: string; name: string; animated?: boolean }[]>(
      `/guilds/${guildId}/emojis`,
    ),
  ]);
  return {
    // 0 = text, 5 = announcement
    channels: channels
      .filter((c) => c.type === 0 || c.type === 5)
      .map((c) => ({
        id: c.id,
        name: c.name,
        type: c.type,
        parentId: c.parent_id,
        position: c.position,
      }))
      .sort((a, b) => a.position - b.position),
    roles: guild.roles
      .map((r) => ({
        id: r.id,
        name: r.name,
        color: r.color,
        position: r.position,
        managed: r.managed,
      }))
      .sort((a, b) => b.position - a.position),
    emojis: emojis.map((e) => ({
      id: e.id,
      name: e.name,
      animated: e.animated ?? false,
      imageUrl: customEmojiUrl(e.id, e.animated ?? false),
      display: `<${e.animated ? "a" : ""}:${e.name}:${e.id}>`,
    })),
  };
}

export function guildIconUrl(guildId: string, icon: string | null | undefined) {
  if (!icon) return undefined;
  return `${CDN}/icons/${guildId}/${icon}.${icon.startsWith("a_") ? "gif" : "png"}`;
}

export function customEmojiUrl(id: string, animated: boolean) {
  return `${CDN}/emojis/${id}.${animated ? "gif" : "png"}`;
}

export type DiscordMessage = {
  content?: string;
  embeds?: unknown[];
  allowed_mentions?: { parse?: string[]; roles?: string[]; users?: string[] };
};

export async function postMessage(channelId: string, message: DiscordMessage) {
  return await discordRequest<{ id: string }>(
    `/channels/${channelId}/messages`,
    { method: "POST", body: message },
  );
}
