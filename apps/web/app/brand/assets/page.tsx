import type * as React from "react"
import Image from "next/image"
import { Download04Icon } from "@hugeicons/core-free-icons"
import { cn } from "cn"

import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { SITE } from "@/lib/site"

import { BrandSection } from "../parts"

type Asset = {
  name: string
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
}

const ASSETS: Asset[] = [
  {
    name: "Logo",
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
    file: "otto-discord-avatar.png",
    format: "1024 × 1024 PNG",
    use: `${SITE.name}'s profile picture in Discord, on its dark background. Discord crops it to a circle.`,
    preview: 144,
  },
  {
    name: "App icon",
    file: "apple-touch-icon.png",
    format: "180 × 180 PNG",
    use: "Home screen icon on phones and tablets.",
    preview: 90,
  },
  {
    name: "Favicon",
    file: "favicon.ico",
    format: "ICO with 16, 32, 48 and 64px",
    use: "Browser tabs and bookmarks.",
    preview: 32,
    transparent: true,
  },
]

const FAVICON_PNGS = [16, 32, 48, 64]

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
        description={`Everything here is ${SITE.name}'s real artwork. Use it as it is (the Brand guide has the rules), and link people back to ${SITE.name} when you can.`}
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
              <div>
                <Download file={asset.file} src={asset.src}>
                  Download
                </Download>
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

      <BrandSection id="words" title="Name and description" description="Copy these as they are.">
        <dl className="flex flex-col gap-6 text-sm">
          <div className="flex flex-col gap-3">
            <dt className="trim-y font-medium">Name</dt>
            <dd className="trim-y text-muted-foreground">{SITE.name}</dd>
          </div>
          <div className="flex flex-col gap-3">
            <dt className="trim-y font-medium">One line</dt>
            <dd className="max-w-prose trim-y text-pretty text-muted-foreground">{SITE.tagline}</dd>
          </div>
          <div className="flex flex-col gap-3">
            <dt className="trim-y font-medium">Headline</dt>
            <dd className="max-w-prose trim-y text-pretty text-muted-foreground">
              The friendly bot that celebrates your community.
            </dd>
          </div>
        </dl>
      </BrandSection>
    </>
  )
}
