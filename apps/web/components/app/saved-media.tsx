"use client"

import * as React from "react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import { isRefreshable, youtubePlayer, youtubeThumbnail } from "@repo/backend/convex/lib/media"
import {
  ArrowExpand01Icon,
  Attachment01Icon,
  File01Icon,
  Image01Icon,
  MusicNote01Icon,
  PlayIcon,
  Refresh01Icon,
  Video01Icon,
} from "@hugeicons/core-free-icons"

import { DiscordMarkdown, type MentionNames } from "@/components/app/discord-markdown"
import { type LightboxMedia, useLightbox } from "@/components/app/image-lightbox"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

type Saved = FunctionReturnType<typeof api.saved.list>["page"][number]
type SavedFile = Saved["files"][number]
type SavedEmbed = Saved["embeds"][number]
type Media = NonNullable<SavedEmbed["image"]>

/**
 * What the board knows about the page it's drawing: when it opened, whether
 * refreshing links failed, and how to ask Discord again for one file now.
 */
export type MediaContext = {
  now: number
  refreshFailed: boolean
  retry: (id: Saved["_id"], url: string) => Promise<void>
}

/**
 * Whether to show a link: "show" it, "wait" for a fresh one (it expired and
 * the board is asking Discord for another), or it's "gone" (no link, or
 * Discord wouldn't refresh it), so show the file's name instead.
 */
function linkState(link: { url?: string; expiresAt?: number; failed?: boolean }, ctx: MediaContext) {
  if (!link.url) return "gone"
  if (link.expiresAt !== undefined && link.expiresAt <= ctx.now) {
    return link.failed || ctx.refreshFailed ? "gone" : "wait"
  }
  return "show"
}

/** Whether a link that's "gone" is one Discord might still refresh: its own file link, expired. */
function canRetry(link: { url?: string }) {
  return !!link.url && isRefreshable(link.url)
}

/** Asks Discord for a fresh link to one file now, skipping the wait after a failure. */
function TryAgain({ name, onRetry }: { name: string; onRetry: () => Promise<void> }) {
  const [busy, setBusy] = React.useState(false)
  return (
    <Button
      variant="ghost"
      size="xs"
      disabled={busy}
      aria-label={`Try again to load ${name}`}
      onClick={() => {
        setBusy(true)
        onRetry().finally(() => setBusy(false))
      }}
    >
      {busy ? <Spinner data-icon="inline-start" /> : <Icon icon={Refresh01Icon} data-icon="inline-start" />}
      Try again
    </Button>
  )
}

/** Files Discord plays itself: its own uploads, or a link straight to a video file. */
function playable(url: string) {
  return isRefreshable(url) || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url)
}

/**
 * Where to load an image or video from: Discord's copy for one from another
 * site, so that site doesn't see who's looking, or the link itself.
 */
function source(media: { url: string; proxyUrl?: string }) {
  return media.proxyUrl ?? media.url
}

/** Images and videos fit in this box, like Discord's. */
const BOX = { width: 400, height: 300 }
const MEDIA = "h-auto max-w-full rounded-lg border bg-muted"

/**
 * The size to draw an image or video: its own, scaled down to fit the box. It
 * keeps its shape when a phone makes it narrower, and before it loads.
 * Without a size, it just stays inside the box.
 */
function mediaBox(media: { width?: number; height?: number }): {
  className: string
  style?: React.CSSProperties
} {
  if (!media.width || !media.height) return { className: cn(MEDIA, "max-h-[300px] w-auto object-contain") }
  const scale = Math.min(1, BOX.width / media.width, BOX.height / media.height)
  return {
    className: cn(MEDIA, "object-cover"),
    style: { width: Math.round(media.width * scale), aspectRatio: `${media.width} / ${media.height}` },
  }
}

/**
 * An image. Inside a `LightboxGroup` it opens in the viewer; otherwise it's
 * linked to the full-size file. Shows `fallback` if it won't load.
 */
function MediaImage({
  media,
  alt,
  href,
  fallback,
}: {
  media: { url: string; proxyUrl?: string; width?: number; height?: number }
  alt: string
  href?: string
  fallback: React.ReactNode
}) {
  const [broken, setBroken] = React.useState(false)
  const view = useLightbox(source(media))
  if (broken) return fallback
  const image = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={source(media)}
      width={media.width}
      height={media.height}
      alt={alt}
      loading="lazy"
      onError={() => setBroken(true)}
      {...mediaBox(media)}
    />
  )
  if (view) {
    return (
      <button
        type="button"
        onClick={view}
        aria-label={alt ? `View ${alt}` : "View image"}
        aria-haspopup="dialog"
        className="block max-w-full cursor-zoom-in rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {image}
      </button>
    )
  }
  return (
    <a href={href ?? media.url} target="_blank" rel="noreferrer" className="block max-w-full">
      {image}
    </a>
  )
}

/**
 * A video, playable where it is. Inside a `LightboxGroup` a button in its
 * corner opens it in the viewer (the video itself keeps its clicks for its
 * own controls).
 */
function MediaVideo({
  media,
  label,
  fallback,
  loop,
}: {
  media: { url: string; proxyUrl?: string; width?: number; height?: number }
  label: string
  fallback: React.ReactNode
  loop?: boolean
}) {
  const [broken, setBroken] = React.useState(false)
  const video = React.useRef<HTMLVideoElement>(null)
  const view = useLightbox(source(media))
  if (broken) return fallback
  const player = (
    <video
      ref={video}
      src={source(media)}
      width={media.width}
      height={media.height}
      controls
      preload="metadata"
      loop={loop}
      onError={() => setBroken(true)}
      {...mediaBox(media)}
    />
  )
  if (!view) return player
  return (
    <div className="relative w-fit max-w-full">
      {player}
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={label ? `View ${label} larger` : "View larger"}
              aria-haspopup="dialog"
              onClick={() => {
                // The viewer plays it, so stop it here.
                video.current?.pause()
                view()
              }}
              className="absolute end-2 top-2 bg-black/60 text-white hover:bg-black/80 hover:text-white focus-visible:bg-black/80"
            />
          }
        >
          <Icon icon={ArrowExpand01Icon} />
        </TooltipTrigger>
        <TooltipContent>View larger</TooltipContent>
      </Tooltip>
    </div>
  )
}

/** A gray box the size of the image or video, while the board gets a fresh link. */
function Waiting({ media }: { media: { width?: number; height?: number } }) {
  const box = mediaBox(media)
  return <Skeleton className={cn("max-w-full rounded-lg", !box.style && "size-48")} style={box.style} />
}

/**
 * Every image and video the board shows for a message, in the order it shows
 * them, for the viewer. It follows the same rules as `SavedFiles` and `Embed`;
 * one it misses just opens its link instead of the viewer.
 */
export function savedMedia(item: Saved, ctx: MediaContext): LightboxMedia[] {
  const list: LightboxMedia[] = []
  const add = (media: Media, kind: "image" | "video" | "gifv", label: string) => {
    if (linkState(media, ctx) !== "show") return
    list.push({
      kind: kind === "image" ? "image" : "video",
      src: source(media),
      original: media.url,
      label,
      width: media.width,
      height: media.height,
      loop: kind === "gifv",
    })
  }

  for (const file of item.files) {
    if ((file.kind === "image" || file.kind === "video") && file.url) add({ ...file, url: file.url }, file.kind, file.name)
  }
  for (const embed of item.embeds) {
    const picture = embed.image ?? embed.thumbnail
    const hasText = !!(embed.title || embed.description || embed.authorName || embed.footerText)
    const label = embed.title ?? embed.providerName ?? "Image"
    if (embed.type === "image" && picture) add(picture, "image", label)
    else if ((embed.type === "gifv" || embed.type === "video") && embed.video && playable(embed.video.url) && !hasText) {
      add(embed.video, embed.type, embed.title ?? (embed.type === "gifv" ? "GIF" : "Video"))
    } else if (hasText || embed.providerName) {
      if (youtubePlayer(embed)) continue
      if (embed.video && playable(embed.video.url)) add(embed.video, "video", embed.title ?? "Video")
      else if (embed.image) add(embed.image, "image", label)
    } else if (!embed.url && picture) add(picture, "image", label)
  }
  return list
}

const FILE_ICONS = { image: Image01Icon, video: Video01Icon, audio: MusicNote01Icon, file: File01Icon }
const CHIP =
  "inline-flex h-7 min-w-0 max-w-full items-center gap-1.5 border px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"

/** A file by name. Opens the file while its link works, and the message in Discord otherwise. */
function FileChip({ file, href, title }: { file: SavedFile; href: string; title: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" title={title} className={CHIP}>
      <Icon icon={FILE_ICONS[file.kind]} className="size-3.5 shrink-0" />
      <span className="truncate">{file.name}</span>
    </a>
  )
}

/**
 * The message's files: images and videos inline, other files by name. Older
 * saves have no links (or only a count), so they're listed by name and open
 * the message in Discord.
 */
export function SavedFiles({ item, ctx }: { item: Saved; ctx: MediaContext }) {
  const unnamed = item.attachments - item.files.length
  if (item.attachments === 0) return null

  const chipFor = (file: SavedFile) =>
    linkState(file, ctx) === "show" ? (
      <FileChip file={file} href={file.url!} title="Open the file" />
    ) : (
      <FileChip file={file} href={item.url} title="Open the message to see it" />
    )

  const visual = item.files.filter(
    (file) => (file.kind === "image" || file.kind === "video") && linkState(file, ctx) !== "gone"
  )
  const others = item.files.filter((file) => !visual.includes(file))

  return (
    <>
      {visual.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Images and videos">
          {visual.map((file, i) => {
            const fallback = chipFor({ ...file, url: undefined })
            return (
              <li key={i} className="max-w-full">
                {linkState(file, ctx) === "wait" ? (
                  <Waiting media={file} />
                ) : file.kind === "image" ? (
                  <MediaImage media={{ ...file, url: file.url! }} alt={file.name} fallback={fallback} />
                ) : (
                  <MediaVideo media={{ ...file, url: file.url! }} label={file.name} fallback={fallback} />
                )}
              </li>
            )
          })}
        </ul>
      )}
      {(others.length > 0 || unnamed > 0) && (
        <ul className="flex flex-wrap gap-2" aria-label="Files">
          {others.map((file, i) => (
            <li key={i} className="flex max-w-full items-center gap-1">
              {chipFor(file)}
              {linkState(file, ctx) === "gone" && canRetry(file) && (
                <TryAgain name={file.name} onRetry={() => ctx.retry(item._id, file.url!)} />
              )}
            </li>
          ))}
          {unnamed > 0 && (
            <li>
              <a href={item.url} target="_blank" rel="noreferrer" title="Open the message to see them" className={CHIP}>
                <Icon icon={Attachment01Icon} className="size-3.5 shrink-0" />
                {item.files.length > 0 ? `${unnamed} more ${unnamed === 1 ? "file" : "files"}` : unnamed === 1 ? "1 file" : `${unnamed} files`}
              </a>
            </li>
          )}
        </ul>
      )}
    </>
  )
}

/** The message's embeds: link previews as cards, images and videos inline, anything else as a link. */
export function SavedEmbeds({ item, ctx }: { item: Saved; ctx: MediaContext }) {
  if (item.embeds.length === 0) return null
  return (
    <ul className="flex flex-col items-start gap-2" aria-label="Embeds">
      {item.embeds.map((embed, i) => (
        <li key={i} className="max-w-full">
          <Embed embed={embed} mentions={item.mentions} ctx={ctx} onRetry={(url) => ctx.retry(item._id, url)} />
        </li>
      ))}
    </ul>
  )
}

function PlainLink({ url }: { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="block max-w-full truncate text-sm text-info underline-offset-4 hover:underline"
    >
      {url}
    </a>
  )
}

type Retry = (url: string) => Promise<void>

/** One image or video from an embed, or a link to it if it can't be shown. */
function EmbedMedia({ media, kind, href, ctx, alt, onRetry }: {
  media: Media
  kind: "image" | "video" | "gifv"
  href?: string
  ctx: MediaContext
  alt: string
  onRetry: Retry
}) {
  const state = linkState(media, ctx)
  const fallback = <PlainLink url={href ?? media.url} />
  if (state === "gone") {
    if (!canRetry(media)) return fallback
    return (
      <div className="flex max-w-full items-center gap-1">
        <div className="min-w-0">{fallback}</div>
        <TryAgain name={alt || "this"} onRetry={() => onRetry(media.url)} />
      </div>
    )
  }
  if (state === "wait") return <Waiting media={media} />
  if (kind === "image") return <MediaImage media={media} alt={alt} href={href} fallback={fallback} />
  return <MediaVideo media={media} label={alt} loop={kind === "gifv"} fallback={fallback} />
}

function Embed({
  embed,
  mentions,
  ctx,
  onRetry,
}: {
  embed: SavedEmbed
  mentions: MentionNames
  ctx: MediaContext
  onRetry: Retry
}) {
  const picture = embed.image ?? embed.thumbnail
  const hasText = !!(embed.title || embed.description || embed.authorName || embed.footerText)

  // A posted image or GIF: Discord shows just the picture.
  if (embed.type === "image" && picture) {
    return <EmbedMedia media={picture} kind="image" href={embed.url} ctx={ctx} alt={embed.title ?? ""} onRetry={onRetry} />
  }
  if ((embed.type === "gifv" || embed.type === "video") && embed.video && playable(embed.video.url) && !hasText) {
    return <EmbedMedia media={embed.video} kind={embed.type} ctx={ctx} alt={embed.title ?? ""} onRetry={onRetry} />
  }
  if (hasText || embed.providerName) return <EmbedCard embed={embed} mentions={mentions} ctx={ctx} onRetry={onRetry} />
  if (embed.url) return <PlainLink url={embed.url} />
  if (picture) return <EmbedMedia media={picture} kind="image" ctx={ctx} alt="" onRetry={onRetry} />
  return null
}

/**
 * A YouTube video, click to play. Until it's clicked it's Discord's copy of
 * the thumbnail with a play button, so nothing loads from YouTube. Clicking
 * swaps in the youtube-nocookie.com player, which starts at once. It fills
 * the card's width at 16:9, so it fits a phone.
 */
function YouTubePlayer({ embed, ctx }: { embed: SavedEmbed; ctx: MediaContext }) {
  const [playing, setPlaying] = React.useState(false)
  const [broken, setBroken] = React.useState(false)
  const player = React.useRef<HTMLIFrameElement>(null)
  const title = embed.title ?? "YouTube video"
  const src = youtubePlayer(embed, { autoplay: true })
  const thumbnail = youtubeThumbnail(embed)
  const picture = thumbnail && !broken && linkState(thumbnail, ctx) === "show" ? thumbnail : undefined

  // Keep keyboard focus on the video when the button turns into it.
  React.useEffect(() => {
    if (playing) player.current?.focus()
  }, [playing])

  if (!src) return null
  if (playing) {
    return (
      <iframe
        ref={player}
        src={src}
        title={title}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        referrerPolicy="strict-origin-when-cross-origin"
        allowFullScreen
        className="mt-1 aspect-video w-full rounded-md border-0 bg-muted"
      />
    )
  }
  return (
    <button
      type="button"
      aria-label={`Play ${title}`}
      onClick={() => setPlaying(true)}
      className="group/play relative mt-1 flex aspect-video w-full items-center justify-center overflow-hidden rounded-md bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {picture && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={picture.proxyUrl}
          alt=""
          loading="lazy"
          onError={() => setBroken(true)}
          className="absolute inset-0 size-full object-cover"
        />
      )}
      <span className="relative flex size-12 items-center justify-center rounded-full bg-black/70 text-white transition-colors group-hover/play:bg-black/85 group-focus-visible/play:bg-black/85">
        <Icon icon={PlayIcon} aria-hidden className="size-6 translate-x-px" />
      </span>
    </button>
  )
}

/**
 * A link preview or bot embed: a card with the embed's color down the left,
 * the site, the title linked, three lines of description and a thumbnail. A
 * YouTube video plays in the card.
 */
function EmbedCard({
  embed,
  mentions,
  ctx,
  onRetry,
}: {
  embed: SavedEmbed
  mentions: MentionNames
  ctx: MediaContext
  onRetry: Retry
}) {
  const color = embed.color ? `#${embed.color.toString(16).padStart(6, "0")}` : undefined
  const thumbnail = embed.thumbnail && linkState(embed.thumbnail, ctx) === "show" ? embed.thumbnail : undefined
  const youtube = youtubePlayer(embed)
  const video = !youtube && embed.video && playable(embed.video.url) ? embed.video : undefined
  const image = embed.image

  return (
    <div
      className={cn("flex w-lg max-w-full gap-3 rounded-lg border border-l-4 p-3", !color && "border-l-muted-foreground/30")}
      style={color ? { borderLeftColor: color } : undefined}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {embed.providerName && <p className="truncate text-xs text-muted-foreground">{embed.providerName}</p>}
        {embed.authorName && <p className="truncate text-xs font-medium">{embed.authorName}</p>}
        {embed.title &&
          (embed.url ? (
            <a
              href={embed.url}
              target="_blank"
              rel="noreferrer"
              className="line-clamp-2 text-sm font-medium text-info underline-offset-4 hover:underline"
            >
              {embed.title}
            </a>
          ) : (
            <p className="line-clamp-2 text-sm font-medium">{embed.title}</p>
          ))}
        {embed.description && (
          <div className="line-clamp-3 text-muted-foreground">
            <DiscordMarkdown text={embed.description} mentions={mentions} className="block" />
          </div>
        )}
        {youtube ? (
          <YouTubePlayer embed={embed} ctx={ctx} />
        ) : video ? (
          <div className="mt-1">
            <EmbedMedia media={video} kind="video" href={embed.url} ctx={ctx} alt={embed.title ?? ""} onRetry={onRetry} />
          </div>
        ) : (
          image && (
            <div className="mt-1">
              <EmbedMedia media={image} kind="image" href={embed.url} ctx={ctx} alt={embed.title ?? ""} onRetry={onRetry} />
            </div>
          )
        )}
        {embed.footerText && <p className="truncate text-xs text-muted-foreground">{embed.footerText}</p>}
      </div>
      {thumbnail && !video && !youtube && (
        <a href={embed.url ?? thumbnail.url} target="_blank" rel="noreferrer" className="shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={source(thumbnail)}
            alt=""
            loading="lazy"
            className="size-16 rounded-md bg-muted object-cover"
          />
        </a>
      )}
    </div>
  )
}
