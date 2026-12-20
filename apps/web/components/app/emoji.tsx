"use client"

import * as React from "react"
import { Icon } from "@/components/ui/icon"
import { Add01Icon, Cancel01Icon, Search01Icon, SmileIcon } from "@hugeicons/core-free-icons"

import { useGuild } from "@/components/app/guild-context"
import { Button } from "@/components/ui/button"
import { EmojiPicker, EmojiPickerContent, EmojiPickerFooter, EmojiPickerSearch } from "@/components/ui/emoji-picker"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"

/** Twemoji, the emoji art Discord uses. Pinned so a release can't change it under us. */
const TWEMOJI_BASE = "https://cdn.jsdelivr.net/gh/jdecked/twemoji@17.0.3/assets/svg/"

/**
 * Twemoji's file for a unicode emoji: its code points in hex, joined by "-".
 * The U+FE0F variation selector is left out, except in sequences joined with
 * U+200D (like 🧑‍💻), which is how Twemoji names its files.
 */
export function twemojiUrl(emoji: string) {
  const text = emoji.includes("‍") ? emoji : emoji.replace(/️/g, "")
  const codePoints = [...text].map((c) => c.codePointAt(0)!.toString(16))
  return `${TWEMOJI_BASE}${codePoints.join("-")}.svg`
}

/**
 * Shows an emoji as an image: a custom emoji's own image, or Twemoji for a
 * unicode one. Images, not text, because every OS draws emoji text with its
 * own font, sitting at its own height, so it never lines up the same way
 * twice. Size it with `size-*`. If there's no Twemoji for it, the text shows.
 */
export function EmojiGlyph({
  display,
  imageUrl,
  className,
}: {
  display: string
  imageUrl?: string
  className?: string
}) {
  const src = imageUrl ?? twemojiUrl(display)
  // Remembers which image failed, so a different emoji gets a fresh try.
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null)

  if (failedSrc === src) {
    return (
      <span className={cn("inline-flex size-6 shrink-0 items-center justify-center leading-none", className)}>
        {display}
      </span>
    )
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={display}
      draggable={false}
      onError={() => setFailedSrc(src)}
      className={cn("inline-block size-6 shrink-0 object-contain", className)}
    />
  )
}

/** The CDN image for a custom emoji like `<:kudos:123>`, if it is one. */
export function customEmojiImage(display: string) {
  const id = /^<a?:\w+:(\d+)>$/.exec(display)?.[1]
  return id ? `https://cdn.discordapp.com/emojis/${id}.png` : undefined
}

const EMOJI_IN_TEXT =
  /<a?:\w+:\d+>|\p{Extended_Pictographic}(?:\u{FE0F}|\u{200D}\p{Extended_Pictographic}|\p{Emoji_Modifier})*/gu

/**
 * Text with its emoji drawn as images, the way Discord shows them: unicode
 * ones as Twemoji and custom ones (`<:name:id>`) as the server's own image.
 * They're the height of a line, so it works in one truncated line.
 */
export function EmojiText({ text }: { text: string }) {
  const out: React.ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(EMOJI_IN_TEXT)) {
    const token = match[0]
    const at = match.index ?? 0
    if (at > last) out.push(text.slice(last, at))
    last = at + token.length
    const custom = /^<a?:(\w+):(\d+)>$/.exec(token)
    out.push(
      <EmojiGlyph
        key={at}
        display={custom ? `:${custom[1]}:` : token}
        imageUrl={custom ? customEmojiImage(token) : undefined}
        className="size-[1.25em] align-[-0.25em]"
      />
    )
  }
  if (last < text.length) out.push(text.slice(last))
  return <>{out}</>
}

/**
 * Several emoji, shown as chips you can remove, plus a picker to add one.
 * The first is the one shown next to the tracker's name.
 */
export function EmojiListField({
  value,
  onChange,
  max,
  id,
}: {
  value: string[]
  onChange: (value: string[]) => void
  max: number
  id?: string
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {value.map((display, i) => (
        <span key={display} className="flex h-9 items-center gap-1 border ps-2">
          <EmojiGlyph display={display} imageUrl={customEmojiImage(display)} className="size-5" />
          {i === 0 && value.length > 1 && <span className="text-xs text-muted-foreground">(shown)</span>}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove ${display}`}
            disabled={value.length === 1}
            onClick={() => onChange(value.filter((e) => e !== display))}
          >
            <Icon icon={Cancel01Icon} />
          </Button>
        </span>
      ))}
      {value.length < max && (
        <EmojiField
          id={id}
          value=""
          placeholder={value.length === 0 ? "Pick an emoji" : "Add emoji"}
          placeholderIcon={value.length === 0 ? undefined : Add01Icon}
          onChange={(emoji) => {
            if (!value.includes(emoji)) onChange([...value, emoji])
          }}
        />
      )}
    </div>
  )
}

/**
 * Pick a tracker's emoji: any standard emoji, or one of the server's own.
 * The value is what the backend expects: the unicode emoji, or `<:name:id>`.
 */
export function EmojiField({
  value,
  onChange,
  id,
  placeholder = "Pick an emoji",
  placeholderIcon = SmileIcon,
  animated = false,
  finalFocus,
  compact = false,
}: {
  value: string
  onChange: (value: string) => void
  id?: string
  placeholder?: string
  placeholderIcon?: typeof SmileIcon
  /** Include the server's animated emoji. Reacting with one needs Nitro, so trackers leave them out; a bot's message can use them. */
  animated?: boolean
  /** Where focus goes when the picker closes. By default, back to its button. */
  finalFocus?: React.RefObject<HTMLElement | null>
  /** A small ghost button, to sit in a label row. */
  compact?: boolean
}) {
  const { resources } = useGuild()
  const serverEmojis = (resources?.emojis ?? []).filter((e) => animated || !e.animated)
  const [open, setOpen] = React.useState(false)
  const [search, setSearch] = React.useState("")
  const selectedCustom = serverEmojis.find((e) => e.display === value)
  const query = search.trim().toLowerCase().replace(/:/g, "")
  const shownServerEmojis = query ? serverEmojis.filter((e) => e.name.toLowerCase().includes(query)) : serverEmojis
  const pick = (emoji: string) => {
    onChange(emoji)
    setOpen(false)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setSearch("")
      }}
    >
      <PopoverTrigger
        render={
          compact ? (
            <Button id={id} type="button" variant="ghost" size="xs" />
          ) : (
            <Button id={id} type="button" variant="outline" className="w-fit justify-start" />
          )
        }
      >
        {value ? (
          <EmojiGlyph display={value} imageUrl={selectedCustom?.imageUrl} className="size-5" />
        ) : (
          <Icon icon={placeholderIcon} data-icon="inline-start" />
        )}
        {value ? (selectedCustom ? `:${selectedCustom.name}:` : "Change emoji") : placeholder}
      </PopoverTrigger>
      <PopoverContent align="start" finalFocus={finalFocus} className="w-fit gap-0 overflow-hidden p-0">
        <Tabs defaultValue={selectedCustom ? "server" : "standard"} className="gap-0">
          <TabsList className="m-2">
            <TabsTrigger value="standard">Standard</TabsTrigger>
            <TabsTrigger value="server">This server ({serverEmojis.length})</TabsTrigger>
          </TabsList>
          <TabsContent value="standard">
            <EmojiPicker className="h-80 border-t" columns={9} onEmojiSelect={({ emoji }) => pick(emoji)}>
              <EmojiPickerSearch placeholder="Search emoji…" autoFocus />
              <EmojiPickerContent />
              <EmojiPickerFooter />
            </EmojiPicker>
          </TabsContent>
          <TabsContent value="server" className="flex h-80 w-[18.5rem] flex-col border-t">
            <div className="flex h-9 items-center gap-2 border-b px-3">
              <Icon icon={Search01Icon} className="size-4 shrink-0 opacity-50" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search server emoji…"
                aria-label="Search server emoji"
                autoFocus
                className="flex h-10 w-full bg-transparent py-3 text-sm outline-hidden placeholder:text-muted-foreground"
              />
            </div>
            <div className="flex-1 overflow-y-auto p-2">
              {shownServerEmojis.length === 0 ? (
                <p className="p-2 text-sm text-muted-foreground">
                  {serverEmojis.length === 0
                    ? animated
                      ? "This server has no custom emoji."
                      : "This server has no custom emoji that can be used (animated ones need Nitro)."
                    : "No emoji found."}
                </p>
              ) : (
                <div className="grid grid-cols-7 gap-1">
                  {shownServerEmojis.map((emoji) => (
                    <Button
                      key={emoji.id}
                      type="button"
                      variant={emoji.display === value ? "secondary" : "ghost"}
                      size="icon"
                      onClick={() => pick(emoji.display)}
                      aria-label={emoji.name}
                      title={`:${emoji.name}:`}
                    >
                      <EmojiGlyph display={emoji.display} imageUrl={emoji.imageUrl} className="size-6" />
                    </Button>
                  ))}
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </PopoverContent>
    </Popover>
  )
}
