"use client"

import * as React from "react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@repo/backend/convex/_generated/api"
import { isRefreshable } from "@repo/backend/convex/lib/media"
import {
  Attachment01Icon,
  File01Icon,
  Image01Icon,
  MusicNote01Icon,
  Video01Icon,
} from "@hugeicons/core-free-icons"

import { DiscordMarkdown, type MentionNames } from "@/components/app/discord-markdown"
import { Icon } from "@/components/ui/icon"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

type Saved = FunctionReturnType<typeof api.saved.list>["page"][number]
type SavedFile = Saved["files"][number]
type SavedEmbed = Saved["embeds"][number]
type Media = NonNullable<SavedEmbed["image"]>

/** What the board knows about the page it's drawing: when it opened, and whether refreshing links failed. */
export type MediaContext = { now: number; refreshFailed: boolean }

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

/** Files Discord plays itself: its own uploads, or a link straight to a video file. */
function playable(url: string) {
  return isRefreshable(url) || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url)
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

/** An image, linked to the full-size file. Shows `fallback` if it won't load. */
function MediaImage({
  media,
  alt,
  href,
  fallback,
}: {
  media: { url: string; width?: number; height?: number }
  alt: string
  href?: string
  fallback: React.ReactNode
}) {
  const [broken, setBroken] = React.useState(false)
  if (broken) return fallback
  return (
    <a href={href ?? media.url} target="_blank" rel="noreferrer" className="block max-w-full">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={media.url}
        width={media.width}
        height={media.height}
        alt={alt}
        loading="lazy"
        onError={() => setBroken(true)}
        {...mediaBox(media)}
      />
    </a>
  )
}

function MediaVideo({
  media,
  fallback,
  loop,
}: {
  media: { url: string; width?: number; height?: number }
  fallback: React.ReactNode
  loop?: boolean
}) {
  const [broken, setBroken] = React.useState(false)
  if (broken) return fallback
  return (
    <video
      src={media.url}
      width={media.width}
      height={media.height}
      controls
      preload="metadata"
      loop={loop}
      onError={() => setBroken(true)}
      {...mediaBox(media)}
    />
  )
}

/** A gray box the size of the image or video, while the board gets a fresh link. */
function Waiting({ media }: { media: { width?: number; height?: number } }) {
  const box = mediaBox(media)
  return <Skeleton className={cn("max-w-full rounded-lg", !box.style && "size-48")} style={box.style} />
}

const FILE_ICONS = { image: Image01Icon, video: Video01Icon, audio: MusicNote01Icon, file: File01Icon }
const CHIP =
  "inline-flex h-7 max-w-full items-center gap-1.5 border px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"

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
                  <MediaVideo media={{ ...file, url: file.url! }} fallback={fallback} />
                )}
              </li>
            )
          })}
        </ul>
      )}
      {(others.length > 0 || unnamed > 0) && (
        <ul className="flex flex-wrap gap-2" aria-label="Files">
          {others.map((file, i) => (
            <li key={i} className="max-w-full">
              {chipFor(file)}
            </li>
          ))}
          {unnamed > 0 && (
            <li>
              <a href={item.url} target="_blank" rel="noreferrer" title="Open the message to see them" className={CHIP}>
                <Icon icon={Attachment01Icon} className="size-3.5 shrink-0" />
                {item.files.length > 0 ? `${unnamed} more` : unnamed === 1 ? "1 file" : `${unnamed} files`}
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
          <Embed embed={embed} mentions={item.mentions} ctx={ctx} />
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

/** One image or video from an embed, or a link to it if it can't be shown. */
function EmbedMedia({ media, kind, href, ctx, alt }: {
  media: Media
  kind: "image" | "video" | "gifv"
  href?: string
  ctx: MediaContext
  alt: string
}) {
  const state = linkState(media, ctx)
  const fallback = <PlainLink url={href ?? media.url} />
  if (state === "gone") return fallback
  if (state === "wait") return <Waiting media={media} />
  if (kind === "image") return <MediaImage media={media} alt={alt} href={href} fallback={fallback} />
  return <MediaVideo media={media} loop={kind === "gifv"} fallback={fallback} />
}

function Embed({ embed, mentions, ctx }: { embed: SavedEmbed; mentions: MentionNames; ctx: MediaContext }) {
  const picture = embed.image ?? embed.thumbnail
  const hasText = !!(embed.title || embed.description || embed.authorName || embed.footerText)

  // A posted image or GIF: Discord shows just the picture.
  if (embed.type === "image" && picture) {
    return <EmbedMedia media={picture} kind="image" href={embed.url} ctx={ctx} alt={embed.title ?? ""} />
  }
  if ((embed.type === "gifv" || embed.type === "video") && embed.video && playable(embed.video.url) && !hasText) {
    return <EmbedMedia media={embed.video} kind={embed.type} ctx={ctx} alt={embed.title ?? ""} />
  }
  if (hasText || embed.providerName) return <EmbedCard embed={embed} mentions={mentions} ctx={ctx} />
  if (embed.url) return <PlainLink url={embed.url} />
  if (picture) return <EmbedMedia media={picture} kind="image" ctx={ctx} alt="" />
  return null
}

/**
 * A link preview or bot embed: a card with the embed's color down the left,
 * the site, the title linked, three lines of description and a thumbnail.
 */
function EmbedCard({ embed, mentions, ctx }: { embed: SavedEmbed; mentions: MentionNames; ctx: MediaContext }) {
  const color = embed.color ? `#${embed.color.toString(16).padStart(6, "0")}` : undefined
  const thumbnail = embed.thumbnail && linkState(embed.thumbnail, ctx) === "show" ? embed.thumbnail : undefined
  const video = embed.video && playable(embed.video.url) ? embed.video : undefined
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
        {video ? (
          <div className="mt-1">
            <EmbedMedia media={video} kind="video" href={embed.url} ctx={ctx} alt={embed.title ?? ""} />
          </div>
        ) : (
          image && (
            <div className="mt-1">
              <EmbedMedia media={image} kind="image" href={embed.url} ctx={ctx} alt={embed.title ?? ""} />
            </div>
          )
        )}
        {embed.footerText && <p className="truncate text-xs text-muted-foreground">{embed.footerText}</p>}
      </div>
      {thumbnail && !video && (
        <a href={embed.url ?? thumbnail.url} target="_blank" rel="noreferrer" className="shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={thumbnail.url}
            alt=""
            loading="lazy"
            className="size-16 rounded-md bg-muted object-cover"
          />
        </a>
      )}
    </div>
  )
}
