import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { BRAND } from "@/lib/site"

/** Link-preview images are 1200x630, the size Discord, X and iMessage expect. */
export const OG_SIZE = { width: 1200, height: 630 }

/**
 * The site's dark theme, converted from the oklch values in globals.css
 * (the image renderer only understands hex/rgb).
 */
export const OG_COLORS = {
  background: "#0c090c",
  card: "#1d161e",
  muted: "#2a212c",
  mutedForeground: "#a89ea9",
  faint: "#6f6570",
  foreground: "#fafafa",
  border: "rgba(255,255,255,0.10)",
}

/** Geist for ImageResponse, plus the Otto logo as a data URL. */
export async function loadOgAssets() {
  const [regular, semibold, logo] = await Promise.all([
    readFile(join(process.cwd(), "assets/fonts/Geist-400.ttf")),
    readFile(join(process.cwd(), "assets/fonts/Geist-600.ttf")),
    readFile(join(process.cwd(), "public", BRAND.logo)),
  ])
  return {
    fonts: [
      { name: "Geist", data: regular, weight: 400 as const, style: "normal" as const },
      { name: "Geist", data: semibold, weight: 600 as const, style: "normal" as const },
    ],
    logoSrc: `data:image/png;base64,${logo.toString("base64")}`,
  }
}

/**
 * Fetches a remote image (an avatar, a server icon) as a data URL, or null if
 * it can't be loaded, so one broken picture can't break the whole preview.
 * Discord serves WebP by default, which the renderer can't read, so Discord
 * CDN links are asked for PNG instead.
 */
export async function loadRemoteImage(url: string | undefined): Promise<string | null> {
  if (!url) return null
  const src = url.startsWith("https://cdn.discordapp.com/") ? url.replace(/\.(webp|gif)(?=\?|$)/, ".png") : url
  try {
    const res = await fetch(src, { signal: AbortSignal.timeout(3000) })
    const type = res.headers.get("content-type") ?? ""
    if (!res.ok || !/^image\/(png|jpe?g)/.test(type)) return null
    const data = Buffer.from(await res.arrayBuffer()).toString("base64")
    return `data:${type.split(";")[0]};base64,${data}`
  } catch {
    return null
  }
}
