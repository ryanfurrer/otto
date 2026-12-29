import type * as React from "react"
import Image from "next/image"
import { Download04Icon } from "@hugeicons/core-free-icons"
import { cn } from "cn"

import { CopyButton } from "@/components/app/copy-button"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { SITE } from "@/lib/site"

import { BrandSection } from "../parts"

type Asset = {
  name: string
  /** The name inside a sentence, like "the logo". */
  called: string
  file: string
  /** Where it's served, when it isn't public/brand/. */
  src?: string
  /** Shown under the name, like "640 × 640 PNG, transparent". */
  format: string
  use: string
  /** How big to draw the preview, in pixels. */
  preview: number
  /** The artwork has a transparent background, so the preview shows a checkerboard behind it. */
  transparent?: boolean
  /** The PNG that Copy puts on the clipboard, when the file isn't one (the clipboard only takes PNGs). */
  copySrc?: string
}

const ASSETS: Asset[] = [
  {
    name: "Logo",
    called: "the logo",
    file: "otto-logo.png",
    // The same file the site uses as its logo, so there's only one copy.
    src: "/otto-logo.png",
    format: "640 × 640 PNG, transparent",
    use: "Websites, posts and anywhere the mascot sits on your own background.",
    preview: 120,
    transparent: true,
  },
  {
    name: "Discord avatar",
    called: "the Discord avatar",
    file: "otto-discord-avatar.png",
    format: "1024 × 1024 PNG",
    use: `${SITE.name}'s profile picture in Discord, on its dark background. Discord crops it to a circle.`,
    preview: 144,
  },
  {
    name: "App icon",
    called: "the app icon",
    file: "apple-touch-icon.png",
    format: "180 × 180 PNG",
    use: "Home screen icon on phones and tablets.",
    preview: 90,
  },
  {
    name: "Favicon",
    called: "the favicon",
    file: "favicon.ico",
    format: "ICO with 16, 32, 48 and 64px",
    use: "Browser tabs and bookmarks.",
    preview: 32,
    transparent: true,
    copySrc: "/brand/favicon-64x64.png",
  },
]

const FAVICON_PNGS = [16, 32, 48, 64]

const WORDS = [
  { label: "Name", text: SITE.name },
  { label: "One line", text: SITE.tagline },
  { label: "Headline", text: "The friendly bot that celebrates your community." },
]

const CHECKERBOARD =
  "bg-[repeating-conic-gradient(var(--color-muted)_0_25%,transparent_0_50%)] bg-size-[16px_16px] bg-background"

function Download({
  file,
  src = `/brand/${file}`,
  size = "sm",
  children,
}: {
  file: string
  src?: string
  size?: "xs" | "sm"
  children: React.ReactNode
}) {
  return (
    <Button variant="outline" size={size} render={<a href={src} download={file} />}>
      <Icon icon={Download04Icon} data-icon="inline-start" />
      {children}
    </Button>
  )
}

export default function BrandAssets() {
  return (
    <>
      <title>{`Assets (${SITE.name})`}</title>

      <BrandSection
        id="artwork"
        title="Artwork"
        description={`Use the artwork as it is, and link back to ${SITE.name} when you can. The Brand guide has the rules.`}
      >
        <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {ASSETS.map((asset) => (
            <div key={asset.file} className="flex flex-col gap-4">
              <div
                className={cn(
                  "flex aspect-[4/3] items-center justify-center rounded-2xl border",
                  asset.transparent ? CHECKERBOARD : "bg-muted"
                )}
              >
                <Image
                  src={asset.src ?? `/brand/${asset.file}`}
                  alt=""
                  width={asset.preview}
                  height={asset.preview}
                  unoptimized={asset.file.endsWith(".ico")}
                />
              </div>
              <div className="flex flex-col gap-3">
                <p className="trim-y text-sm font-medium">{asset.name}</p>
                <p className="trim-y text-xs text-muted-foreground">{asset.format}</p>
                <p className="trim-y text-sm text-pretty text-muted-foreground">{asset.use}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Download file={asset.file} src={asset.src}>
                  Download
                </Download>
                <CopyButton
                  content={{ image: asset.copySrc ?? asset.src ?? `/brand/${asset.file}` }}
                  label={`Copy ${asset.called} image`}
                  toast={{ title: `Copied ${asset.called}`, description: "Ready to paste as a PNG." }}
                />
              </div>
            </div>
          ))}

          <div className="flex flex-col gap-4">
            <div className={cn("flex aspect-[4/3] items-center justify-center gap-6 rounded-2xl border", CHECKERBOARD)}>
              {FAVICON_PNGS.map((size) => (
                <Image key={size} src={`/brand/favicon-${size}x${size}.png`} alt="" width={size} height={size} />
              ))}
            </div>
            <div className="flex flex-col gap-3">
              <p className="trim-y text-sm font-medium">Favicon PNGs</p>
              <p className="trim-y text-xs text-muted-foreground">16, 32, 48 and 64px PNG, transparent</p>
              <p className="trim-y text-sm text-pretty text-muted-foreground">
                For places that want one size, like a link in a docs site.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {FAVICON_PNGS.map((size) => (
                <Download key={size} file={`favicon-${size}x${size}.png`} size="xs">
                  {size}px
                </Download>
              ))}
            </div>
          </div>
        </div>
      </BrandSection>

      <BrandSection
        id="words"
        title="Name and description"
        description={`Ready to paste when you write about ${SITE.name}.`}
      >
        <dl className="flex flex-col gap-6 text-sm">
          {WORDS.map((words) => (
            <div key={words.label} className="flex flex-col gap-3">
              <dt className="flex items-center gap-2">
                <span className="trim-y font-medium">{words.label}</span>
                <CopyButton
                  iconOnly
                  size="xs"
                  content={words.text}
                  label={`Copy the ${words.label.toLowerCase()}`}
                  toast={{ title: `Copied the ${words.label.toLowerCase()}`, description: words.text }}
                />
              </dt>
              <dd className="max-w-prose trim-y text-pretty text-muted-foreground">{words.text}</dd>
            </div>
          ))}
        </dl>
      </BrandSection>
    </>
  )
}
