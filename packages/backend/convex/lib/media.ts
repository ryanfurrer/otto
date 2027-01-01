/**
 * Images, videos and embeds on saved messages.
 *
 * Discord's links to uploaded files are signed and expire about a day after
 * Discord hands them out (the `ex` query param, hex unix seconds). Discord
 * swaps an old link for a fresh one through `POST /attachments/refresh-urls`,
 * so the saved board keeps the link it was given and asks for a fresh one when
 * someone looks at it and it's close to expiring. Other links (an image on
 * imgur, a YouTube video) don't expire and are shown as they are.
 *
 * No Convex imports here, so the dashboard and the bot can use it too.
 */

/** Ask for a fresh link when the one we have expires within this long. */
export const REFRESH_WITHIN_MS = 60 * 60 * 1000;
/** Most links Discord refreshes in one call. */
export const REFRESH_BATCH = 50;
/**
 * After Discord answered but wouldn't refresh a link (the file was deleted,
 * say), wait this long before asking again. The board shows the file's name
 * meanwhile, with a button to try again sooner.
 */
export const RETRY_REFUSED_AFTER_MS = 60 * 60 * 1000;
/**
 * After a failure that should pass (a network error, Discord's 5xx, a 429),
 * wait this long before asking again, so the next look tries again. A 429
 * waits at least as long as Discord's `retry_after`.
 */
export const RETRY_TEMPORARY_AFTER_MS = 60 * 1000;

/** Most embeds kept from one message. */
export const EMBEDS_MAX = 5;
const TITLE_MAX = 256;
const DESCRIPTION_MAX = 1000;
const NAME_MAX = 100;
const FOOTER_MAX = 200;
const URL_MAX = 2000;
const TYPE_MAX = 20;

const ATTACHMENT_HOSTS = ["cdn.discordapp.com", "media.discordapp.net"];
const ATTACHMENT_PATH = /^\/(ephemeral-)?attachments\//;

function parse(url: string) {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** When a Discord file link expires (ms), from its `ex` param. Undefined for links that don't. */
export function mediaExpiry(url: string): number | undefined {
  const ex = parse(url)?.searchParams.get("ex");
  if (!ex || !/^[0-9a-f]{1,12}$/i.test(ex)) return undefined;
  return parseInt(ex, 16) * 1000;
}

/** A signed link to a file uploaded to Discord, which Discord can refresh. */
export function isRefreshable(url: string) {
  const parsed = parse(url);
  return (
    parsed !== null &&
    ATTACHMENT_HOSTS.includes(parsed.hostname) &&
    ATTACHMENT_PATH.test(parsed.pathname) &&
    mediaExpiry(url) !== undefined
  );
}

/**
 * What identifies a file however Discord links to it: the CDN path, without
 * the signature. `media.discordapp.net` and `cdn.discordapp.com` serve the
 * same file at the same path.
 */
export function mediaKey(url: string) {
  const parsed = parse(url);
  return parsed ? `cdn.discordapp.com${parsed.pathname}` : url;
}

/**
 * The link to send Discord's refresh endpoint: always the CDN host, keeping
 * the signature (`ex`, `is`, `hm`) and dropping media-proxy sizing params.
 */
export function refreshableForm(url: string) {
  const parsed = parse(url);
  if (!parsed) return url;
  const out = new URL(`https://cdn.discordapp.com${parsed.pathname}`);
  for (const name of ["ex", "is", "hm"]) {
    const value = parsed.searchParams.get(name);
    if (value !== null) out.searchParams.set(name, value);
  }
  return out.toString();
}

/** Whether a link needs refreshing now: it's Discord's, and it's expired or about to. */
export function needsRefresh(url: string, now: number, expiresAt = mediaExpiry(url)) {
  return isRefreshable(url) && expiresAt !== undefined && expiresAt - now < REFRESH_WITHIN_MS;
}

/** Split a list into chunks of at most `size`. */
export function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// ------------------------------------------------------------------ embeds

/**
 * An image or video on an embed. `proxyUrl` is Discord's copy of an image
 * from another site, which the board shows instead, so that site doesn't see
 * who's looking and can't block it.
 */
export type SavedMedia = { url: string; proxyUrl?: string; width?: number; height?: number };

/** What the saved board keeps of an embed. */
export type SavedEmbed = {
  type?: string;
  url?: string;
  title?: string;
  description?: string;
  color?: number;
  authorName?: string;
  providerName?: string;
  image?: SavedMedia;
  thumbnail?: SavedMedia;
  video?: SavedMedia;
  footerText?: string;
};

/** An embed as Discord's API (and discord.js's `embed.data`) has it. Only the parts we keep. */
export type ApiEmbed = {
  type?: string;
  url?: string;
  title?: string;
  description?: string;
  color?: number;
  author?: { name?: string };
  provider?: { name?: string };
  image?: ApiMedia;
  thumbnail?: ApiMedia;
  video?: ApiMedia;
  footer?: { text?: string };
};

type ApiMedia = { url?: string; proxy_url?: string; width?: number; height?: number; content_type?: string };

function cut(text: string | undefined, max: number) {
  if (!text) return undefined;
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  return trimmed.length > max ? `${trimmed.slice(0, max - 1).trimEnd()}…` : trimmed;
}

function link(url: string | undefined) {
  return url && url.length <= URL_MAX && /^https?:\/\//.test(url) ? url : undefined;
}

function size(n: number | undefined) {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
}

/** Discord's image proxy: `images-ext-1.discordapp.net/external/...` and `media.discordapp.net/external/...`. */
const PROXY_HOST = /^(images-ext-\d+|media)\.discordapp\.net$/;

/**
 * Discord's proxied copy of an image from another site, if it's one. Its own
 * files are left out: their links are the file itself, and they expire.
 */
export function externalProxy(url: string, proxyUrl: string | undefined) {
  const parsed = proxyUrl && link(proxyUrl) ? parse(proxyUrl) : null;
  if (!parsed || parsed.protocol !== "https:" || isRefreshable(url)) return undefined;
  return PROXY_HOST.test(parsed.hostname) && parsed.pathname.startsWith("/external/") ? proxyUrl : undefined;
}

function media(m: (ApiMedia & { proxyUrl?: string }) | undefined): SavedMedia | undefined {
  const url = link(m?.url);
  if (!url) return undefined;
  return dropEmpty({
    url,
    proxyUrl: externalProxy(url, m?.proxyUrl ?? m?.proxy_url),
    width: size(m?.width),
    height: size(m?.height),
  });
}

function dropEmpty<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

/** One embed, trimmed to what the board shows. Null when nothing's left to show. */
function trimEmbed(embed: ApiEmbed | SavedEmbed): SavedEmbed | null {
  const api = embed as ApiEmbed & SavedEmbed;
  const saved = dropEmpty<SavedEmbed>({
    type: cut(api.type, TYPE_MAX),
    url: link(api.url),
    title: cut(api.title, TITLE_MAX),
    description: cut(api.description, DESCRIPTION_MAX),
    color: typeof api.color === "number" && api.color >= 0 && api.color <= 0xffffff ? api.color : undefined,
    authorName: cut(api.authorName ?? api.author?.name, NAME_MAX),
    providerName: cut(api.providerName ?? api.provider?.name, NAME_MAX),
    image: media(api.image),
    thumbnail: media(api.thumbnail),
    video: media(api.video),
    footerText: cut(api.footerText ?? api.footer?.text, FOOTER_MAX),
  });
  const { type: _type, color: _color, ...shown } = saved;
  return Object.keys(shown).length > 0 ? saved : null;
}

/**
 * A message's embeds, trimmed so a saved message stays small: at most
 * EMBEDS_MAX, text cut short, links that aren't http(s) dropped, and embeds
 * with nothing to show left out. Takes Discord's shape or our own.
 */
export function trimEmbeds(embeds: (ApiEmbed | SavedEmbed)[] | undefined): SavedEmbed[] {
  return (embeds ?? [])
    .map(trimEmbed)
    .filter((e): e is SavedEmbed => e !== null)
    .slice(0, EMBEDS_MAX);
}

/** Every image and video link on an embed. */
export function embedMediaUrls(embed: SavedEmbed) {
  return [embed.image?.url, embed.thumbnail?.url, embed.video?.url].filter((u): u is string => !!u);
}

// ----------------------------------------------------------------- YouTube

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"];

/** The video id and start time in a YouTube link: watch, youtu.be, shorts, live or embed. */
function youtubeVideo(url: string | undefined): { id: string; start?: number } | null {
  const parsed = url ? parse(url) : null;
  if (!parsed || !/^https?:$/.test(parsed.protocol)) return null;
  const path = parsed.pathname.split("/").filter(Boolean);
  let id: string | null | undefined;
  if (parsed.hostname === "youtu.be") id = path[0];
  else if (YOUTUBE_HOSTS.includes(parsed.hostname)) {
    if (path[0] === "watch") id = parsed.searchParams.get("v");
    else if (["shorts", "live", "embed", "v"].includes(path[0] ?? "")) id = path[1];
  }
  if (!id || !YOUTUBE_ID.test(id)) return null;
  const t = (parsed.searchParams.get("t") ?? parsed.searchParams.get("start") ?? "").match(/^(\d+)s?$/);
  const start = t ? Number(t[1]) : undefined;
  return start ? { id, start } : { id };
}

/**
 * The privacy-enhanced player for a YouTube embed, or null if it isn't one.
 * youtube-nocookie.com doesn't set cookies until someone plays the video.
 * `autoplay` starts it at once, for a player that loads when it's clicked.
 */
export function youtubePlayer(
  embed: Pick<SavedEmbed, "url" | "video">,
  { autoplay = false }: { autoplay?: boolean } = {}
): string | null {
  const video = youtubeVideo(embed.video?.url) ?? youtubeVideo(embed.url);
  if (!video) return null;
  const player = new URL(`https://www.youtube-nocookie.com/embed/${video.id}`);
  if (video.start) player.searchParams.set("start", String(video.start));
  if (autoplay) player.searchParams.set("autoplay", "1");
  return player.toString();
}

/**
 * The thumbnail to show before a YouTube video is played: Discord's copy of
 * the one in the embed, so nothing loads from YouTube until it's clicked.
 * Null when Discord didn't give its own copy.
 */
export function youtubeThumbnail<M extends SavedMedia>(embed: { thumbnail?: M }): (M & { proxyUrl: string }) | null {
  const thumbnail = embed.thumbnail;
  return thumbnail?.proxyUrl ? (thumbnail as M & { proxyUrl: string }) : null;
}

// ------------------------------------------------------- images for Claude

/** Images an AI answer looks at, from the question and the message it replies to together. */
export const ANSWER_IMAGES = { max: 2, longEdge: 1568, bytes: 5 * 1024 * 1024 } as const;

/** How much of a GIF an AI answer looks at. Past `frames`, only its start is read; past `bytes` or `ms`, only its first frame. */
export const GIF_MOMENTS = { max: 9, frames: 300, longEdge: 480, bytes: 8 * 1024 * 1024, ms: 10_000 } as const;

/** An image in a Discord message, by Discord's proxy link, which can resize it. `gif` when it moves. */
export type MessageImage = { url: string; width: number; height: number; gif?: boolean };

/** Embeds that show a picture: an image link, and a GIF from a site like Tenor or Klipy. */
export const isPictureEmbed = (embed: ApiEmbed) => embed.type === "image" || embed.type === "gifv";

/** The images in a message: uploads first, then image and GIF links Discord shows as pictures. */
export function messageImages(message: {
  attachments: { contentType: string | null; proxyURL: string; width: number | null; height: number | null }[];
  embeds: ApiEmbed[];
}): MessageImage[] {
  const uploads = message.attachments
    .filter((file) => file.contentType?.startsWith("image/"))
    .map((file) => ({ url: file.proxyURL, width: file.width, height: file.height, gif: file.contentType === "image/gif" }));
  const links = message.embeds
    .filter(isPictureEmbed)
    .map(({ type, thumbnail }) => ({
      url: thumbnail?.proxy_url,
      width: thumbnail?.width,
      height: thumbnail?.height,
      gif: type === "gifv" || thumbnail?.content_type === "image/gif",
    }));
  return [...uploads, ...links].flatMap(({ url, width, height, gif }) =>
    url && width && height ? [{ url, width, height, ...(gif ? { gif } : {}) }] : [],
  );
}

/** The link to a WebP copy no larger than `longEdge` a side. Null unless it's on Discord's image proxy. */
export function resizedImageUrl({ url, width, height }: MessageImage, longEdge: number = ANSWER_IMAGES.longEdge) {
  const parsed = parse(url);
  if (!parsed || parsed.protocol !== "https:" || !PROXY_HOST.test(parsed.hostname)) return null;
  const scale = Math.min(1, longEdge / Math.max(width, height));
  parsed.searchParams.set("width", String(Math.max(1, Math.round(width * scale))));
  parsed.searchParams.set("height", String(Math.max(1, Math.round(height * scale))));
  parsed.searchParams.set("format", "webp");
  return parsed.toString();
}

/** The link to a small animated WebP copy of a GIF. Null unless it's on Discord's image proxy. */
export function animatedImageUrl(image: MessageImage) {
  const url = resizedImageUrl(image, GIF_MOMENTS.longEdge);
  return url && `${url}&animated=true`;
}
