/**
 * Twitch Helix + EventSub helpers. Action-only (they call fetch).
 */
import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import { optionalEnv, requireEnv } from "./env";

const HELIX = "https://api.twitch.tv/helix";

export function twitchConfigured() {
  return Boolean(
    optionalEnv("TWITCH_CLIENT_ID") &&
      optionalEnv("TWITCH_CLIENT_SECRET") &&
      optionalEnv("TWITCH_EVENTSUB_SECRET"),
  );
}

/** "https://www.twitch.tv/Some_Name", "twitch.tv/some_name" or "some_name" -> "some_name". */
export function parseTwitchLogin(input: string): string | null {
  let text = input.trim();
  const url = /^(?:https?:\/\/)?(?:www\.|m\.)?twitch\.tv\/([^/?#\s]+)/i.exec(text);
  if (url) text = url[1];
  text = text.replace(/^@/, "");
  return /^[a-zA-Z0-9_]{3,25}$/.test(text) ? text.toLowerCase() : null;
}

async function fetchAppToken() {
  const params = new URLSearchParams({
    client_id: requireEnv("TWITCH_CLIENT_ID"),
    client_secret: requireEnv("TWITCH_CLIENT_SECRET"),
    grant_type: "client_credentials",
  });
  const response = await fetch(`https://id.twitch.tv/oauth2/token?${params}`, {
    method: "POST",
  });
  if (!response.ok) {
    throw new Error(`Twitch token request failed: ${response.status} ${await response.text()}`);
  }
  const data = (await response.json()) as { access_token: string; expires_in: number };
  return { accessToken: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
}

async function appToken(ctx: ActionCtx, forceRefresh = false) {
  if (!forceRefresh) {
    const cached = await ctx.runQuery(internal.streams.cachedTwitchToken, {});
    if (cached && cached.expiresAt - Date.now() > 5 * 60 * 1000) return cached.accessToken;
  }
  const fresh = await fetchAppToken();
  await ctx.runMutation(internal.streams.storeTwitchToken, fresh);
  return fresh.accessToken;
}

export async function helix<T>(
  ctx: ActionCtx,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<{ status: number; data: T }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await appToken(ctx, attempt > 0);
    const response = await fetch(`${HELIX}${path}`, {
      method: init.method ?? "GET",
      headers: {
        "Client-Id": requireEnv("TWITCH_CLIENT_ID"),
        Authorization: `Bearer ${token}`,
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    if (response.status === 401 && attempt === 0) continue;
    const text = await response.text();
    const data = (text ? JSON.parse(text) : undefined) as T;
    if (!response.ok && response.status !== 409) {
      throw new Error(`Twitch ${init.method ?? "GET"} ${path} failed: ${response.status} ${text}`);
    }
    return { status: response.status, data };
  }
  throw new Error("Twitch authentication failed.");
}

export type TwitchUser = {
  id: string;
  login: string;
  display_name: string;
  profile_image_url: string;
};

export async function getUserByLogin(ctx: ActionCtx, login: string) {
  const { data } = await helix<{ data: TwitchUser[] }>(
    ctx,
    `/users?login=${encodeURIComponent(login)}`,
  );
  return data.data[0] ?? null;
}

export type TwitchStream = {
  id: string;
  user_id: string;
  user_login: string;
  user_name: string;
  game_name: string;
  title: string;
  viewer_count: number;
  started_at: string;
  thumbnail_url: string;
};

export async function getStream(ctx: ActionCtx, userId: string) {
  const { data } = await helix<{ data: TwitchStream[] }>(
    ctx,
    `/streams?user_id=${encodeURIComponent(userId)}`,
  );
  return data.data[0] ?? null;
}

export const EVENTSUB_PATH = "/twitch/eventsub";
export const EVENT_TYPES = ["stream.online", "stream.offline"] as const;

type EventSubSubscription = {
  id: string;
  status: string;
  type: string;
  condition: { broadcaster_user_id?: string };
  transport: { callback?: string };
};

export function eventSubCallback() {
  return `${requireEnv("CONVEX_SITE_URL")}${EVENTSUB_PATH}`;
}

/** Create (or find existing) online/offline subscriptions. Returns their ids. */
export async function subscribeToBroadcaster(ctx: ActionCtx, broadcasterId: string) {
  const ids: string[] = [];
  for (const type of EVENT_TYPES) {
    const { status, data } = await helix<{ data: EventSubSubscription[] }>(
      ctx,
      "/eventsub/subscriptions",
      {
        method: "POST",
        body: {
          type,
          version: "1",
          condition: { broadcaster_user_id: broadcasterId },
          transport: {
            method: "webhook",
            callback: eventSubCallback(),
            secret: requireEnv("TWITCH_EVENTSUB_SECRET"),
          },
        },
      },
    );
    if (status === 409) {
      // Already subscribed: find it.
      const existing = (await listSubscriptions(ctx, broadcasterId)).find(
        (s) => s.type === type,
      );
      if (existing) ids.push(existing.id);
    } else if (data.data[0]) {
      ids.push(data.data[0].id);
    }
  }
  return ids;
}

export async function listSubscriptions(ctx: ActionCtx, broadcasterId?: string) {
  const all: EventSubSubscription[] = [];
  let cursor: string | undefined;
  do {
    const params = new URLSearchParams();
    if (broadcasterId) params.set("user_id", broadcasterId);
    if (cursor) params.set("after", cursor);
    const { data } = await helix<{
      data: EventSubSubscription[];
      pagination?: { cursor?: string };
    }>(ctx, `/eventsub/subscriptions?${params}`);
    all.push(...data.data);
    cursor = data.pagination?.cursor;
  } while (cursor);
  return all.filter((s) => s.transport.callback === eventSubCallback());
}

export async function deleteSubscription(ctx: ActionCtx, id: string) {
  await helix(ctx, `/eventsub/subscriptions?id=${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

/** Verify an EventSub webhook's HMAC signature. */
export async function verifyEventSubSignature(request: {
  messageId: string;
  timestamp: string;
  body: string;
  signature: string;
}) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(requireEnv("TWITCH_EVENTSUB_SECRET")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(request.messageId + request.timestamp + request.body),
  );
  const expected =
    "sha256=" +
    [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (expected.length !== request.signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ request.signature.charCodeAt(i);
  }
  return diff === 0;
}
