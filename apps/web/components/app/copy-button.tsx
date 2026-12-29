"use client"

import * as React from "react"
import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { cn } from "cn"

import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { toast } from "@/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

/** What to put on the clipboard: some text, or the PNG at `image` (a URL on this site). */
export type CopyContent = string | { image: string }

type CopyToast = {
  /** "Copied *thing*", like "Copied Lavender". */
  title: string
  /** Usually the value itself, when it's short. */
  description?: string
  /** Default: "Couldn't copy". */
  failTitle?: string
  /** Runs once the clipboard write has succeeded. */
  onCopied?: () => void
}

async function pngBlob(src: string) {
  const response = await fetch(src)
  if (!response.ok) throw new Error(`The image didn't load (${response.status}).`)
  // Typed by hand, since some servers send PNGs without a content type and the clipboard needs it.
  return new Blob([await response.arrayBuffer()], { type: "image/png" })
}

/**
 * Copies to the clipboard and says so in a toast. `copied` is true for two seconds after, so the button can
 * show a check.
 */
export function useCopy() {
  const [copied, setCopied] = React.useState(false)
  const reset = React.useRef<ReturnType<typeof setTimeout>>(undefined)
  React.useEffect(() => () => clearTimeout(reset.current), [])

  const copy = async (content: CopyContent, message: CopyToast) => {
    try {
      // The write starts before anything is awaited: Safari only allows it during the click itself, so the
      // image goes in as a promise that resolves once it's fetched.
      const write =
        typeof content === "string"
          ? navigator.clipboard.writeText(content)
          : navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob(content.image) })])
      await write
      message.onCopied?.()
      toast.add({ title: message.title, description: message.description, type: "success" })
      setCopied(true)
      clearTimeout(reset.current)
      reset.current = setTimeout(() => setCopied(false), 2000)
    } catch (error) {
      toast.add({
        title: message.failTitle ?? "Couldn't copy",
        description: error instanceof Error ? error.message : undefined,
        type: "error",
      })
    }
  }

  return { copied, copy }
}

const subscribeNever = () => () => {}

function imagesCopyable() {
  return (
    typeof ClipboardItem !== "undefined" &&
    typeof navigator.clipboard?.write === "function" &&
    (typeof ClipboardItem.supports !== "function" || ClipboardItem.supports("image/png"))
  )
}

/** Whether this browser can put an image on the clipboard. Some (older Firefox) can only copy text. */
export function useCanCopyImages() {
  // The server can't tell, so it assumes yes and the button turns off after loading where it can't.
  return React.useSyncExternalStore(subscribeNever, imagesCopyable, () => true)
}

const CANT_COPY_IMAGES = "Your browser can't copy images. Download it instead."

/**
 * A button that copies something and shows a check for a moment after. With `iconOnly` it's a ghost icon
 * button with a tooltip (put it beside the thing it copies); otherwise an outline button that says "Copy",
 * then "Copied". Images that this browser can't copy turn the button off, with a tooltip saying so.
 */
export function CopyButton({
  content,
  label,
  toast: message,
  iconOnly,
  size = "sm",
  className,
  children = "Copy",
}: {
  content: CopyContent
  /** The accessible name, starting with "Copy", like "Copy the logo image". Also the icon button's tooltip. */
  label: string
  toast: CopyToast
  iconOnly?: boolean
  size?: "xs" | "sm"
  className?: string
  children?: React.ReactNode
}) {
  const { copied, copy } = useCopy()
  const canCopyImages = useCanCopyImages()
  const disabled = typeof content !== "string" && !canCopyImages
  const icon = <Icon icon={copied ? Tick02Icon : Copy01Icon} data-icon={iconOnly ? undefined : "inline-start"} />

  const button = iconOnly ? (
    <Button
      variant="ghost"
      size={size === "xs" ? "icon-xs" : "icon-sm"}
      aria-label={label}
      disabled={disabled}
      onClick={() => copy(content, message)}
      className={className}
    >
      {icon}
    </Button>
  ) : (
    <Button
      variant="outline"
      size={size}
      aria-label={label}
      disabled={disabled}
      onClick={() => copy(content, message)}
      className={className}
    >
      {icon}
      {copied ? "Copied" : children}
    </Button>
  )

  if (!iconOnly && !disabled) return button
  return (
    <Tooltip>
      {/* A disabled button doesn't get hover events, so the wrapper carries the tooltip. */}
      <TooltipTrigger render={<span tabIndex={disabled ? 0 : -1} className="inline-flex" />}>{button}</TooltipTrigger>
      <TooltipContent className="max-w-64">{disabled ? CANT_COPY_IMAGES : copied ? "Copied" : label}</TooltipContent>
    </Tooltip>
  )
}

/**
 * A value you can click to copy, like a token name or a class list: the text itself, with a small copy icon
 * after it that turns into a check. It copies what it shows, unless `copy` says otherwise (a token shown as
 * `--border` copies `var(--border)`); then a tooltip says what it copies. It takes its text styles from
 * `className`, so it reads like the text it replaces.
 */
export function CopyValue({
  value,
  copy: content = value,
  toast: message,
  className,
}: {
  value: string
  /** What's copied, when it isn't exactly `value`. */
  copy?: string
  /** Default: "Copied", with the copied text as the description. */
  toast?: CopyToast
  className?: string
}) {
  const { copied, copy } = useCopy()
  const label = `Copy ${content}`
  const button = (
    <button
      type="button"
      aria-label={label}
      onClick={() => copy(content, message ?? { title: "Copied", description: content })}
      className={cn(
        "group/copy inline-flex max-w-full items-center gap-1.5 rounded-sm text-start outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
        className
      )}
    >
      <span className="trim-y min-w-0 break-words">{value}</span>
      <Icon
        icon={copied ? Tick02Icon : Copy01Icon}
        className={cn(
          "size-3 shrink-0",
          copied ? "text-success" : "text-muted-foreground/70 group-hover/copy:text-foreground"
        )}
      />
    </button>
  )

  if (content === value) return button
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent>{copied ? "Copied" : label}</TooltipContent>
    </Tooltip>
  )
}
