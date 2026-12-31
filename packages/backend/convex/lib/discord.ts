/**
 * Minimal Discord REST client for Convex actions, authenticated as the bot.
 * Only usable from actions (it calls fetch).
 */
import { requireEnv } from "./env";

const API = "https://discord.com/api/v10";
export const CDN = "https://cdn.discordapp.com";

export class DiscordApiError extends Error {
  constructor(
    public status: number,
    public body: string,
    path: string,
  ) {
    super(`Discord API ${status} on ${path}: ${body.slice(0, 300)}`);
  }

  /** Discord's JSON error code, like 50013 (Missing Permissions), when the body has one. */
  get code(): number | undefined {
    try {
      const parsed = JSON.parse(this.body) as { code?: unknown };
      return typeof parsed.code === "number" ? parsed.code : undefined;
    } catch {
      return undefined;
    }
  }
}

/** Otto can't see or post there, or their DMs are closed: something the server fixes, not a bug. */
export function isAccessError(error: unknown) {
  return error instanceof DiscordApiError && (error.status === 403 || error.status === 404);
}

export async function discordRequest<T>(
  path: string,
  init: {
    method?: string;
    body?: unknown;
    /** How many times to wait out a 429 and try again before throwing it. */
    rateLimitRetries?: number;
  } = {},
): Promise<T> {
  const retries = init.rateLimitRetries ?? 3;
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
    if (response.status === 429 && attempt < retries) {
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

const VIEW_CHANNEL = 1n << 10n;
const READ_MESSAGE_HISTORY = 1n << 16n;

type ApiOverwrite = { id: string; type: number; allow: string; deny: string };
export type ApiChannel = {
  id: string;
  name: string;
  type: number;
  parent_id: string | null;
  position: number;
  permission_overwrites?: ApiOverwrite[];
};

/** Thread channel types: announcement thread, public thread, private thread. */
const THREAD_TYPES = [10, 11, 12];
const PRIVATE_THREAD = 12;

/**
 * Whether everyone in the server can see a channel: @everyone's server
 * permissions plus the channel's @everyone overwrite. A thread follows its
 * parent channel, and private threads never count as visible to everyone.
 */
export async function everyoneCanView(guildId: string, channelId: string): Promise<boolean> {
  let channel = await discordRequest<ApiChannel & { guild_id?: string }>(`/channels/${channelId}`);
  if (channel.guild_id !== guildId) return false;
  if (THREAD_TYPES.includes(channel.type)) {
    if (channel.type === PRIVATE_THREAD || !channel.parent_id) return false;
    channel = await discordRequest<ApiChannel & { guild_id?: string }>(`/channels/${channel.parent_id}`);
  }
  return openToEveryone(guildId, await discordRequest<ApiRole[]>(`/guilds/${guildId}/roles`), channel);
}

function openToEveryone(guildId: string, roles: ApiRole[], channel: Pick<ApiChannel, "permission_overwrites">) {
  let perms = BigInt(roles.find((r) => r.id === guildId)?.permissions ?? "0");
  if ((perms & ADMINISTRATOR) !== 0n) return true;
  const everyone = (channel.permission_overwrites ?? []).find((o) => o.id === guildId);
  if (everyone) perms = (perms & ~BigInt(everyone.deny)) | BigInt(everyone.allow);
  return (perms & VIEW_CHANNEL) !== 0n;
}

/** A user's avatar, or Discord's default one. */
export function userAvatarUrl(user: { id: string; avatar?: string | null }) {
  if (user.avatar) return `${CDN}/avatars/${user.id}/${user.avatar}.png?size=64`;
  return `${CDN}/embed/avatars/${Number((BigInt(user.id) >> 22n) % 6n)}.png`;
}

/** Channel types: text, voice, category, announcement, stage, forum, media. */
export const CHANNEL = { text: 0, voice: 2, category: 4, announcement: 5, stage: 13, forum: 15, media: 16 } as const;
/** Channels whose own messages can be read (voice and stage have a text chat). */
export const MESSAGE_CHANNEL_TYPES: number[] = [CHANNEL.text, CHANNEL.announcement, CHANNEL.voice, CHANNEL.stage];
/** Channels that hold threads (forum and media posts are threads). */
export const THREAD_PARENT_TYPES: number[] = [CHANNEL.text, CHANNEL.announcement, CHANNEL.forum, CHANNEL.media];

/** Otto's own user id, which is the first part of its token. */
function botUserId() {
  return atob(requireEnv("DISCORD_BOT_TOKEN").split(".")[0]);
}

const SEND_MESSAGES = 1n << 11n;
const EMBED_LINKS = 1n << 14n;

/**
 * Otto's own permissions in each channel, following Discord's order: roles,
 * then @everyone, role and member overwrites on the channel. Administrator
 * means everything.
 */
export async function botPermissions(guild: ApiGuild) {
  const botId = botUserId();
  const member = await discordRequest<ApiMember>(`/guilds/${guild.id}/members/${botId}`);
  const held = new Set([guild.id, ...member.roles]);
  let base = 0n;
  for (const role of guild.roles) if (held.has(role.id)) base |= BigInt(role.permissions);

  return (channel: Pick<ApiChannel, "permission_overwrites">) => {
    if ((base & ADMINISTRATOR) !== 0n) return ALL_PERMISSIONS;
    const overwrites = channel.permission_overwrites ?? [];
    let perms = base;
    const everyone = overwrites.find((o) => o.id === guild.id);
    if (everyone) perms = (perms & ~BigInt(everyone.deny)) | BigInt(everyone.allow);
    let allow = 0n;
    let deny = 0n;
    for (const o of overwrites) {
      if (o.type === 0 && o.id !== guild.id && member.roles.includes(o.id)) {
        allow |= BigInt(o.allow);
        deny |= BigInt(o.deny);
      }
    }
    perms = (perms & ~deny) | allow;
    const own = overwrites.find((o) => o.type === 1 && o.id === botId);
    if (own) perms = (perms & ~BigInt(own.deny)) | BigInt(own.allow);
    return perms;
  };
}

const ALL_PERMISSIONS = (1n << 64n) - 1n;

/** Whether Otto can read each channel's messages (View Channel and Read Message History). */
export async function botReadAccess(guild: ApiGuild) {
  const permissionsIn = await botPermissions(guild);
  const needed = VIEW_CHANNEL | READ_MESSAGE_HISTORY;
  return (channel: ApiChannel) => (permissionsIn(channel) & needed) === needed;
}

/**
 * Otto's permissions in one channel of a server. A thread follows its parent
 * channel. Null when the channel is gone or in another server.
 */
export async function botPermissionsInChannel(guildId: string, channelId: string): Promise<bigint | null> {
  let channel = await discordRequest<ApiChannel & { guild_id?: string }>(`/channels/${channelId}`);
  if (channel.guild_id !== guildId) return null;
  if (THREAD_TYPES.includes(channel.type) && channel.parent_id) {
    channel = await discordRequest<ApiChannel & { guild_id?: string }>(`/channels/${channel.parent_id}`);
  }
  const guild = await discordRequest<ApiGuild>(`/guilds/${guildId}`);
  return (await botPermissions(guild))(channel);
}

/** Whether Otto has all of `needed` in each channel (see botPermissions). */
async function botChannelAccess(guild: ApiGuild) {
  const permissionsIn = await botPermissions(guild);
  return (channel: ApiChannel, needed: bigint) => (permissionsIn(channel) & needed) === needed;
}

export type GuildResources = {
  /**
   * Text and announcement channels, for picking where Otto posts. `postable`
   * says whether Otto has View Channel, Send Messages and Embed Links there.
   */
  channels: {
    id: string;
    name: string;
    type: number;
    parentId: string | null;
    position: number;
    postable: boolean;
  }[];
  /** Every channel and category, for channel filters, with whether Otto can read it and everyone can see it. */
  allChannels: {
    id: string;
    name: string;
    type: number;
    parentId: string | null;
    position: number;
    readable: boolean;
    everyoneCanView: boolean;
  }[];
  roles: { id: string; name: string; color: number; position: number; managed: boolean }[];
  emojis: { id: string; name: string; animated: boolean; imageUrl: string; display: string }[];
};

/** Channels, roles and custom emoji for the dashboard pickers. */
export async function fetchGuildResources(
  guildId: string,
): Promise<GuildResources> {
  const [guild, channels, emojis] = await Promise.all([
    discordRequest<ApiGuild>(`/guilds/${guildId}`),
    discordRequest<ApiChannel[]>(`/guilds/${guildId}/channels`),
    discordRequest<{ id: string; name: string; animated?: boolean }[]>(
      `/guilds/${guildId}/emojis`,
    ),
  ]);
  const access = await botChannelAccess(guild);
  const canRead = (c: ApiChannel) => access(c, VIEW_CHANNEL | READ_MESSAGE_HISTORY);
  const listed: number[] = [CHANNEL.category, ...MESSAGE_CHANNEL_TYPES, CHANNEL.forum, CHANNEL.media];
  return {
    allChannels: channels
      .filter((c) => listed.includes(c.type))
      .map((c) => ({
        id: c.id,
        name: c.name,
        type: c.type,
        parentId: c.parent_id,
        position: c.position,
        readable: c.type === CHANNEL.category || canRead(c),
        everyoneCanView: openToEveryone(guildId, guild.roles, c),
      })),
    // 0 = text, 5 = announcement
    channels: channels
      .filter((c) => c.type === 0 || c.type === 5)
      .map((c) => ({
        id: c.id,
        name: c.name,
        type: c.type,
        parentId: c.parent_id,
        position: c.position,
        postable: access(c, VIEW_CHANNEL | SEND_MESSAGES | EMBED_LINKS),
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
  components?: unknown[];
  allowed_mentions?: { parse?: string[]; roles?: string[]; users?: string[] };
};

export async function postMessage(channelId: string, message: DiscordMessage) {
  return await discordRequest<{ id: string }>(
    `/channels/${channelId}/messages`,
    { method: "POST", body: message },
  );
}
