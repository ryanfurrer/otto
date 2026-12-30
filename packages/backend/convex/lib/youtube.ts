/**
 * YouTube helpers: the Data API (channel and video lookups), the public
 * uploads feed, and WebSub (push) subscriptions. Action-only (they call fetch).
 *
 * YouTube has no "went live" webhook. WebSub tells us when a channel publishes
 * or edits a video (live streams included), and the uploads feed is checked
 * every few minutes as a backup. When the feed fails, the Data API lists the
 * uploads instead. All of these only give video ids, so the Data API (1 quota
 * unit per 50 videos) says which of them are live.
 */
import { optionalEnv, requireEnv } from "./env";

const DATA_API = "https://www.googleapis.com/youtube/v3";
const HUB = "https://pubsubhubbub.appspot.com/subscribe";
export const WEBSUB_PATH = "/youtube/websub";
/** Ask for 10 days. The hub may grant less; we store what it grants. */
const LEASE_SECONDS = 10 * 24 * 60 * 60;

export function youtubeConfigured() {
  return Boolean(optionalEnv("YOUTUBE_API_KEY") && optionalEnv("YOUTUBE_WEBSUB_SECRET"));
}

// ------------------------------------------------------------ parsing

export type YouTubeChannelRef =
  | { kind: "id"; value: string }
  | { kind: "handle"; value: string }
  | { kind: "username"; value: string }
  | { kind: "custom" };

const CHANNEL_ID = /^UC[\w-]{22}$/;
const HANDLE = /^[\w.-]{3,30}$/;

/** Whether some text is meant as a YouTube channel rather than a Twitch one. */
export function looksLikeYouTube(input: string) {
  const text = input.trim();
  return /(^|\/\/|\.)(youtube\.com|youtu\.be)\b/i.test(text) || text.startsWith("@") || CHANNEL_ID.test(text);
}

/**
 * "https://www.youtube.com/@Name", "youtube.com/channel/UC…", "@Name" or "UC…".
 * Legacy /c/ URLs can't be looked up through the API, so they come back as "custom".
 */
export function parseYouTubeChannel(input: string): YouTubeChannelRef | null {
  const text = input.trim();
  const url = /^(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\/([^?#\s]+)/i.exec(text);
  if (url) {
    const [first, second] = url[1].split("/");
    if (first.startsWith("@")) {
      const handle = decodeURIComponent(first.slice(1));
      return HANDLE.test(handle) ? { kind: "handle", value: handle } : null;
    }
    if (first === "channel" && second && CHANNEL_ID.test(second)) return { kind: "id", value: second };
    if (first === "user" && second && /^\w+$/.test(second)) return { kind: "username", value: second };
    if (first === "c") return { kind: "custom" };
    return null;
  }
  if (CHANNEL_ID.test(text)) return { kind: "id", value: text };
  if (text.startsWith("@") && HANDLE.test(text.slice(1))) return { kind: "handle", value: text.slice(1) };
  return null;
}

/** The handle (lowercase, no @) when there is one, else the channel id. */
export function youtubeLogin(channelId: string, customUrl: string | undefined) {
  const handle = customUrl?.startsWith("@") ? customUrl.slice(1).toLowerCase() : undefined;
  return handle && HANDLE.test(handle) ? handle : channelId;
}

export function youtubeChannelUrl(login: string) {
  return CHANNEL_ID.test(login)
    ? `https://www.youtube.com/channel/${login}`
    : `https://www.youtube.com/@${login}`;
}

export function youtubeVideoUrl(videoId: string) {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

// ------------------------------------------------------------ Data API

type Thumbnails = Partial<Record<"default" | "medium" | "high" | "standard" | "maxres", { url: string }>>;

class DataApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function dataApi<T>(path: string, params: Record<string, string>): Promise<T> {
  const query = new URLSearchParams({ ...params, key: requireEnv("YOUTUBE_API_KEY") });
  const response = await fetch(`${DATA_API}/${path}?${query}`);
  const text = await response.text();
  if (!response.ok) {
    // Never echo the URL: it carries the API key.
    let reason = text.slice(0, 300);
    try {
      reason = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? reason;
    } catch {}
    throw new DataApiError(response.status, `YouTube ${path} failed: ${response.status} ${reason}`);
  }
  return JSON.parse(text) as T;
}

export type YouTubeChannel = { id: string; title: string; login: string; avatarUrl?: string };

export async function getChannel(ref: Exclude<YouTubeChannelRef, { kind: "custom" }>): Promise<YouTubeChannel | null> {
  const filter: Record<string, string> =
    ref.kind === "id" ? { id: ref.value } : ref.kind === "handle" ? { forHandle: ref.value } : { forUsername: ref.value };
  const data = await dataApi<{
    items?: { id: string; snippet: { title: string; customUrl?: string; thumbnails?: Thumbnails } }[];
  }>("channels", { part: "snippet", ...filter });
  const item = data.items?.[0];
  if (!item) return null;
  const thumbs = item.snippet.thumbnails;
  return {
    id: item.id,
    title: item.snippet.title,
    login: youtubeLogin(item.id, item.snippet.customUrl),
    avatarUrl: (thumbs?.high ?? thumbs?.medium ?? thumbs?.default)?.url,
  };
}

export type YouTubeVideo = {
  id: string;
  snippet: {
    channelId: string;
    title: string;
    channelTitle: string;
    /** "live", "upcoming" or "none" (ended streams read as "none"). */
    liveBroadcastContent: string;
    thumbnails?: Thumbnails;
  };
  liveStreamingDetails?: {
    actualStartTime?: string;
    actualEndTime?: string;
    scheduledStartTime?: string;
  };
};

/** Look up to 50 videos per request (1 quota unit each). Missing ids are private or deleted. */
export async function getVideos(ids: string[]): Promise<YouTubeVideo[]> {
  const videos: YouTubeVideo[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const data = await dataApi<{ items?: YouTubeVideo[] }>("videos", {
      part: "snippet,liveStreamingDetails",
      id: ids.slice(i, i + 50).join(","),
      maxResults: "50",
    });
    videos.push(...(data.items ?? []));
  }
  return videos;
}

/**
 * The channel's latest 50 uploads, streams included, newest first (1 quota unit).
 * YouTube names a channel's uploads playlist after its id, with UU in place of UC.
 */
export async function getUploadIds(channelId: string): Promise<string[]> {
  try {
    const data = await dataApi<{ items?: { contentDetails: { videoId: string } }[] }>("playlistItems", {
      part: "contentDetails",
      playlistId: channelId.replace(/^UC/, "UU"),
      maxResults: "50",
    });
    return (data.items ?? []).map((item) => item.contentDetails.videoId);
  } catch (error) {
    if (error instanceof DataApiError && error.status === 404) return []; // Nothing uploaded, or the channel is gone.
    throw error;
  }
}

export function videoThumbnail(video: YouTubeVideo) {
  const t = video.snippet.thumbnails;
  return (t?.maxres ?? t?.standard ?? t?.high ?? t?.medium ?? t?.default)?.url;
}

// ------------------------------------------------------------ feeds

type FeedEntry = { videoId: string; channelId: string; published?: number };

/** Entries in an Atom feed (the uploads feed or a WebSub notification). Deleted entries are skipped. */
export function parseFeedEntries(xml: string): FeedEntry[] {
  const entries: FeedEntry[] = [];
  for (const match of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const body = match[1];
    const videoId = /<yt:videoId>([\w-]+)<\/yt:videoId>/.exec(body)?.[1];
    const channelId = /<yt:channelId>([\w-]+)<\/yt:channelId>/.exec(body)?.[1];
    const published = /<published>([^<]+)<\/published>/.exec(body)?.[1];
    if (videoId && channelId) {
      entries.push({ videoId, channelId, published: published ? Date.parse(published) : undefined });
    }
  }
  return entries;
}

/**
 * The channel's latest 15 uploads, streams included. Free: no API key or quota.
 * YouTube also answers 404 for channels that exist when the feed is failing, so a 404 is an error too.
 */
export async function feedEntries(channelId: string): Promise<FeedEntry[]> {
  const response = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`);
  if (!response.ok) throw new Error(`YouTube feed for ${channelId} failed: ${response.status}`);
  return parseFeedEntries(await response.text());
}

// ------------------------------------------------------------ WebSub

export function websubTopic(channelId: string) {
  return `https://www.youtube.com/xml/feeds/videos.xml?channel_id=${channelId}`;
}

/** The channel id in a topic URL we subscribed to, or null for anything else. */
export function channelFromTopic(topic: string) {
  const match = /^https:\/\/www\.youtube\.com\/xml\/feeds\/videos\.xml\?channel_id=(UC[\w-]{22})$/.exec(topic);
  return match?.[1] ?? null;
}

/** Ask the hub to (un)subscribe. It confirms later with a GET to our callback. */
export async function websubRequest(channelId: string, mode: "subscribe" | "unsubscribe") {
  const body = new URLSearchParams({
    "hub.callback": `${requireEnv("CONVEX_SITE_URL")}${WEBSUB_PATH}`,
    "hub.topic": websubTopic(channelId),
    "hub.mode": mode,
    "hub.verify": "async",
    "hub.secret": requireEnv("YOUTUBE_WEBSUB_SECRET"),
    "hub.lease_seconds": String(LEASE_SECONDS),
  });
  const response = await fetch(HUB, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok) {
    throw new Error(`WebSub ${mode} for ${channelId} failed: ${response.status} ${(await response.text()).slice(0, 300)}`);
  }
}

/** Check X-Hub-Signature ("sha1=<hex>", or a sha256 variant) against the raw body. */
export async function verifyWebSubSignature(body: ArrayBuffer, header: string | null) {
  const [method, signature] = (header ?? "").split("=");
  const hash = method === "sha1" ? "SHA-1" : method === "sha256" ? "SHA-256" : null;
  if (!hash || !signature) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(requireEnv("YOUTUBE_WEBSUB_SECRET")),
    { name: "HMAC", hash },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, body);
  const expected = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}
