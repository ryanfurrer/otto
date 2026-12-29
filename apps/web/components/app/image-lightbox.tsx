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
 * outside the picture closes it. On a phone, swipe sideways to step and down
 * to close.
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
  const swipe = useSwipe({ onStep: many ? go : undefined, onClose: () => onOpenChange(false) })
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
                {/* A click on the space around the picture closes the viewer, like a click on the scrim.
                    It's a size container, so the picture can fill it (see `Slide`). */}
                <div
                  {...swipe.handlers}
                  className="absolute inset-0 flex touch-pinch-zoom items-center justify-center p-2 [container-type:size] sm:px-16 sm:py-4"
                  onClick={(event) => {
                    if (swipe.justSwiped()) return
                    if (event.target === event.currentTarget) onOpenChange(false)
                  }}
                >
                  <Slide key={`${current}-${item.src}`} item={item} active={open} hasDiscordLink={!!discordUrl} />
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

/** How far a finger has to travel, in pixels, to step (sideways) or close (down). */
const SWIPE_STEP = 50
const SWIPE_CLOSE = 80
/** The bottom of a video with controls is its controls bar. Swipes that start there scrub the video. */
const CONTROLS_BAR = 64

/**
 * Swipe on a phone: left or right to step, down to close. Touch and pen only;
 * a mouse has the arrows. The picture follows the finger, unless the system
 * asks for reduced motion. A second finger (a pinch) cancels the swipe.
 */
function useSwipe({ onStep, onClose }: { onStep?: (step: number) => void; onClose: () => void }) {
  const area = React.useRef<HTMLDivElement | null>(null)
  const start = React.useRef<{ id: number; x: number; y: number; follow: boolean } | null>(null)
  const swiped = React.useRef(false)

  const shift = (x: number, y: number, animate = false) => {
    const el = area.current
    if (!el) return
    el.style.transition = animate ? "transform 150ms ease-out" : ""
    el.style.transform = x || y ? `translate(${x}px, ${y}px)` : ""
  }
  // Which way the finger has gone: sideways (when there's somewhere to step) or down.
  const travel = (event: React.PointerEvent) => {
    const from = start.current!
    const dx = event.clientX - from.x
    const dy = event.clientY - from.y
    return Math.abs(dx) > Math.abs(dy) ? { dx: onStep ? dx : 0, dy: 0 } : { dx: 0, dy: Math.max(dy, 0) }
  }
  const tracking = (event: React.PointerEvent) => start.current?.id === event.pointerId

  const handlers = {
    ref: area,
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
      swiped.current = false
      if (!event.isPrimary) {
        start.current = null
        shift(0, 0)
        return
      }
      if (event.pointerType === "mouse") return
      const target = event.target
      if (target instanceof HTMLVideoElement && target.controls) {
        if (event.clientY > target.getBoundingClientRect().bottom - CONTROLS_BAR) return
      }
      const follow = !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      start.current = { id: event.pointerId, x: event.clientX, y: event.clientY, follow }
    },
    onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
      if (!tracking(event) || !start.current!.follow) return
      const { dx, dy } = travel(event)
      shift(dx, dy)
    },
    onPointerUp: (event: React.PointerEvent<HTMLDivElement>) => {
      if (!tracking(event)) return
      const { dx, dy } = travel(event)
      const follow = start.current!.follow
      start.current = null
      if (onStep && Math.abs(dx) > SWIPE_STEP) {
        swiped.current = true
        shift(0, 0)
        onStep(dx < 0 ? 1 : -1)
      } else if (dy > SWIPE_CLOSE) {
        // Leave the picture where the finger left it while the viewer fades out.
        swiped.current = true
        onClose()
      } else if (follow) {
        shift(0, 0, true)
      }
    },
    onPointerCancel: (event: React.PointerEvent<HTMLDivElement>) => {
      if (!tracking(event)) return
      start.current = null
      shift(0, 0, true)
    },
  }

  return {
    handlers,
    /** Whether the click that ends a swipe is on its way, so it doesn't count as a click. */
    justSwiped: () => {
      const was = swiped.current
      swiped.current = false
      return was
    },
  }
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
 * The picture or video, as big as the viewer allows at its own shape, so a
 * small one scales up too. A video plays when you reach it and stops when you
 * step away or close.
 */
function Slide({ item, active, hasDiscordLink }: { item: LightboxMedia; active: boolean; hasDiscordLink: boolean }) {
  const [broken, setBroken] = React.useState(false)
  // Its own size, read once it loads, when the message didn't say.
  const [natural, setNatural] = React.useState<{ width: number; height: number } | null>(null)
  const video = React.useRef<HTMLVideoElement>(null)
  const fit = "max-h-full max-w-full rounded-md object-contain"

  // Fill the area (a size container): as wide as it is, or as tall, whichever comes first.
  // The box keeps the picture's shape, so a click beside it still closes and a video's
  // controls sit on the video. Until the size is known, it shows at its own size.
  const width = item.width || natural?.width
  const height = item.height || natural?.height
  const fill: React.CSSProperties | undefined =
    width && height ? { aspectRatio: `${width} / ${height}`, width: `min(100cqw, 100cqh * ${width / height})` } : undefined
  const measure = (size: { width: number; height: number }) => {
    if (!item.width || !item.height) setNatural(size)
  }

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
          This {item.kind === "video" ? "video" : "image"} didn&apos;t load. Its link may have expired.
          {hasDiscordLink && " Open the message in Discord to see it."}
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
        onLoadedMetadata={(event) =>
          measure({ width: event.currentTarget.videoWidth, height: event.currentTarget.videoHeight })
        }
        onError={() => setBroken(true)}
        style={fill}
        className={cn(fit, "h-auto bg-black", !fill && "w-auto")}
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
      onLoad={(event) => measure({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
      onError={() => setBroken(true)}
      style={fill}
      className={cn(fit, "h-auto", !fill && "w-auto")}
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
