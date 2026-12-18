"use client"

import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  ArrowUpRight01Icon,
  Cancel01Icon,
  ImageNotFound01Icon,
  LinkSquare02Icon,
} from "@hugeicons/core-free-icons"

import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogOverlay, DialogPortal, DialogTitle } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"
import { cn } from "@/lib/utils"

/** One image or video in the viewer. */
export type LightboxMedia = {
  kind: "image" | "video"
  /** What to load. */
  src: string
  /** Where "Open original" goes: the file itself. */
  original: string
  /** Its name or description, shown at the top and read out. */
  label: string
  width?: number
  height?: number
  /** A GIF sent as a video: plays on a loop, muted, like Discord. */
  loop?: boolean
}

/**
 * A full-screen viewer for a group of images (and videos), like a message's
 * attachments: a dark scrim, the picture fit to the screen, arrows (and the
 * arrow keys) to move between them, and links to the original file and, when
 * there is one, the message in Discord. Esc, the close button or a click
 * outside the picture closes it.
 *
 * It's always dark, in light mode too, so pictures stand out.
 */
export function ImageLightbox({
  items,
  index,
  onIndexChange,
  open,
  onOpenChange,
  discordUrl,
}: {
  items: LightboxMedia[]
  index: number
  onIndexChange: (index: number) => void
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The message in Discord, for "Open in Discord". */
  discordUrl?: string
}) {
  const current = Math.min(index, items.length - 1)
  const item = items[current]
  const many = items.length > 1
  const go = (step: number) => onIndexChange((current + step + items.length) % items.length)
  // Keep the area's palette (member pages are neutral) in the dark version. It only renders while open.
  const mode = open && typeof document !== "undefined" ? document.documentElement.dataset.mode : undefined

  return (
    <Dialog open={open && !!item} onOpenChange={onOpenChange}>
      <DialogPortal>
        <DialogOverlay className="bg-black/95 supports-backdrop-filter:backdrop-blur-none" />
        <DialogPrimitive.Popup
          data-slot="image-lightbox"
          aria-roledescription="Image viewer"
          data-mode={mode}
          onKeyDown={(event) => {
            // A video's own controls use the arrow keys to seek.
            if (!many || event.defaultPrevented || event.target instanceof HTMLMediaElement) return
            if (event.key === "ArrowLeft") go(-1)
            else if (event.key === "ArrowRight") go(1)
            else return
            event.preventDefault()
          }}
          className={cn(
            // `dark` so the bars and buttons are drawn for the black scrim, in light mode too.
            "dark fixed inset-0 z-50 flex flex-col text-sm text-foreground outline-none",
            "duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
            "motion-safe:data-open:zoom-in-95 motion-safe:data-closed:zoom-out-95"
          )}
        >
          {item && (
            <>
              <div className="flex items-center gap-3 p-3 ps-4">
                <DialogTitle className="min-w-0 flex-1 truncate text-sm">{item.label}</DialogTitle>
                {many && (
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {current + 1} of {items.length}
                  </span>
                )}
                <DialogClose render={<Button variant="ghost" size="icon" />}>
                  <Icon icon={Cancel01Icon} />
                  <span className="sr-only">Close</span>
                </DialogClose>
              </div>

              <div className="relative min-h-0 flex-1">
                {/* A click on the space around the picture closes the viewer, like a click on the scrim. */}
                <div
                  className="absolute inset-0 flex items-center justify-center p-2 sm:px-16 sm:py-4"
                  onClick={(event) => {
                    if (event.target === event.currentTarget) onOpenChange(false)
                  }}
                >
                  <Slide key={`${current}-${item.src}`} item={item} active={open} />
                </div>
                {many && (
                  <>
                    <StepButton label="Previous" icon={ArrowLeft01Icon} onClick={() => go(-1)} className="start-2" />
                    <StepButton label="Next" icon={ArrowRight01Icon} onClick={() => go(1)} className="end-2" />
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 p-3">
                <Button variant="ghost" size="sm" render={<a href={item.original} target="_blank" rel="noreferrer" />}>
                  <Icon icon={ArrowUpRight01Icon} data-icon="inline-start" />
                  Open original
                </Button>
                {discordUrl && (
                  <Button variant="ghost" size="sm" render={<a href={discordUrl} target="_blank" rel="noreferrer" />}>
                    <Icon icon={LinkSquare02Icon} data-icon="inline-start" />
                    Open in Discord
                  </Button>
                )}
              </div>
            </>
          )}
        </DialogPrimitive.Popup>
      </DialogPortal>
    </Dialog>
  )
}

function StepButton({
  label,
  icon,
  onClick,
  className,
}: {
  label: string
  icon: typeof ArrowLeft01Icon
  onClick: () => void
  className: string
}) {
  return (
    <Button
      variant="secondary"
      size="icon-lg"
      aria-label={label}
      onClick={onClick}
      className={cn("absolute top-1/2 -translate-y-1/2 rounded-full bg-secondary/80 shadow-md", className)}
    >
      <Icon icon={icon} />
    </Button>
  )
}

/**
 * The picture or video, as big as the screen allows and never bigger than it
 * is. A video plays when you reach it and stops when you step away or close.
 */
function Slide({ item, active }: { item: LightboxMedia; active: boolean }) {
  const [broken, setBroken] = React.useState(false)
  const video = React.useRef<HTMLVideoElement>(null)
  const fit = "max-h-full max-w-full rounded-md object-contain"

  // Closing fades the viewer out first, so stop the sound at once. Stepping away unmounts it.
  React.useEffect(() => {
    const player = video.current
    if (!active) player?.pause()
    return () => player?.pause()
  }, [active])

  if (broken) {
    return (
      <div className="flex max-w-xs flex-col items-center gap-3 text-center text-muted-foreground">
        <Icon icon={ImageNotFound01Icon} className="size-8" />
        <p className="trim-y text-pretty">
          This {item.kind === "video" ? "video" : "image"} didn&apos;t load. Its link may have expired. Open the
          message in Discord to see it.
        </p>
      </div>
    )
  }
  if (item.kind === "video") {
    return (
      <video
        ref={video}
        src={item.src}
        width={item.width}
        height={item.height}
        controls={!item.loop}
        autoPlay
        muted={item.loop}
        loop={item.loop}
        playsInline
        aria-label={item.label}
        onError={() => setBroken(true)}
        className={cn(fit, "h-auto w-auto bg-black")}
      />
    )
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={item.src}
      width={item.width}
      height={item.height}
      alt={item.label}
      onError={() => setBroken(true)}
      className={cn(fit, "h-auto w-auto")}
    />
  )
}

type Opener = (src: string) => (() => void) | undefined
const LightboxContext = React.createContext<Opener | null>(null)

/**
 * Lets the images inside it open in one shared viewer, so the arrows move
 * between them. Pass every image and video the group shows, in order; an
 * image or video calls `useLightbox(src)` to get a function that opens it.
 */
export function LightboxGroup({
  items,
  discordUrl,
  children,
}: {
  items: LightboxMedia[]
  discordUrl?: string
  children: React.ReactNode
}) {
  const [open, setOpen] = React.useState(false)
  const [index, setIndex] = React.useState(0)

  const opener = React.useCallback<Opener>(
    (src) => {
      const at = items.findIndex((item) => item.src === src)
      if (at < 0) return undefined
      return () => {
        setIndex(at)
        setOpen(true)
      }
    },
    [items]
  )

  return (
    <LightboxContext.Provider value={opener}>
      {children}
      {items.length > 0 && (
        <ImageLightbox
          items={items}
          index={index}
          onIndexChange={setIndex}
          open={open}
          onOpenChange={setOpen}
          discordUrl={discordUrl}
        />
      )}
    </LightboxContext.Provider>
  )
}

/** Opens `src` in the surrounding `LightboxGroup`'s viewer, or undefined if it isn't in one. */
export function useLightbox(src: string) {
  return React.useContext(LightboxContext)?.(src)
}
