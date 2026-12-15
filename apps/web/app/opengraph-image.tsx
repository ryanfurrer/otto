import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { ImageResponse } from "next/og"

import { BRAND } from "@/lib/site"

// The link-preview image for every page. Rendered once at build time.
export const alt = "Otto, a friendly Discord bot with emoji leaderboards and Twitch live alerts"
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

// The site's dark theme, converted from the oklch values in globals.css
// (the image renderer only understands hex/rgb).
const C = {
  background: "#0c090c",
  card: "#1d161e",
  muted: "#2a212c",
  mutedForeground: "#a89ea9",
  faint: "#6f6570",
  foreground: "#fafafa",
  border: "rgba(255,255,255,0.10)",
}

const ROWS = [
  { medal: "🥇", name: "Maya", count: 42 },
  { medal: "🥈", name: "Jordan", count: 37 },
  { medal: "🥉", name: "Sam", count: 29 },
  { medal: "4", name: "Priya", count: 21 },
]

export default async function Image() {
  const [regular, semibold, logo] = await Promise.all([
    readFile(join(process.cwd(), "assets/fonts/Geist-400.ttf")),
    readFile(join(process.cwd(), "assets/fonts/Geist-600.ttf")),
    readFile(join(process.cwd(), "public", BRAND.logo)),
  ])
  const logoSrc = `data:image/png;base64,${logo.toString("base64")}`

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          gap: 72,
          padding: "72px 80px",
          background: C.background,
          color: C.foreground,
          fontFamily: "Geist",
        }}
      >
        {/* Left: name and pitch */}
        <div style={{ display: "flex", flexDirection: "column", flex: 1, height: "100%" }}>
          <div
            style={{
              display: "flex",
              alignSelf: "flex-start",
              padding: "8px 16px",
              border: `1px solid ${C.border}`,
              fontSize: 22,
              color: C.mutedForeground,
            }}
          >
            Discord bot
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 20, marginTop: 36 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logoSrc} width={150} height={150} alt="" style={{ marginLeft: -14 }} />
            <div style={{ fontSize: 156, fontWeight: 600, letterSpacing: -7, lineHeight: 1 }}>Otto</div>
          </div>
          <div style={{ fontSize: 36, lineHeight: 1.35, color: C.mutedForeground, marginTop: 28, maxWidth: 540 }}>
            A friendly bot that celebrates your members and keeps your server in the loop.
          </div>
          <div style={{ display: "flex", marginTop: "auto", fontSize: 22, color: C.faint }}>
            otto-discord-bot.vercel.app
          </div>
        </div>

        {/* Right: a leaderboard, like the bot posts */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            width: 440,
            padding: 36,
            background: C.card,
            border: `1px solid ${C.border}`,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 36, fontWeight: 600 }}>
            <span>🙌</span>
            <span>Kudos</span>
          </div>
          <div style={{ fontSize: 22, color: C.mutedForeground, marginTop: 6, marginBottom: 18 }}>This month</div>
          {ROWS.map((row) => (
            <div
              key={row.name}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 16,
                padding: "16px 0",
                borderTop: `1px solid ${C.border}`,
                fontSize: 28,
              }}
            >
              <div style={{ display: "flex", width: 36, justifyContent: "center", color: C.mutedForeground }}>
                {row.medal}
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 40,
                  height: 40,
                  background: C.muted,
                  color: C.mutedForeground,
                  fontSize: 20,
                  fontWeight: 600,
                }}
              >
                {row.name[0]}
              </div>
              <div style={{ display: "flex", flex: 1 }}>{row.name}</div>
              <div style={{ display: "flex", fontWeight: 600 }}>{row.count}</div>
            </div>
          ))}
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Geist", data: regular, weight: 400, style: "normal" },
        { name: "Geist", data: semibold, weight: 600, style: "normal" },
      ],
    },
  )
}
