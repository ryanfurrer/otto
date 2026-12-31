import { ImageResponse } from "next/og"

import { getLeaderboardPreview, PREVIEW_REFRESH_SECONDS } from "@/lib/leaderboard-preview"
import { loadOgAssets, loadRemoteImage, OG_COLORS as C, OG_SIZE } from "@/lib/og"
import { SITE } from "@/lib/site"

const MEDALS = ["🥇", "🥈", "🥉"]

/**
 * The preview image for a Public leaderboard link: the server, the tracker and
 * period from the link, and the top 3 (or a matchup's two scores). Other boards get a 404 here; their
 * links use the regular Otto image instead (see ../page.tsx).
 */
export async function GET(request: Request, ctx: RouteContext<"/hub/[guildId]/og">) {
  const { guildId } = await ctx.params
  const url = new URL(request.url)
  const preview = await getLeaderboardPreview(
    guildId,
    url.searchParams.get("tracker") ?? undefined,
    url.searchParams.get("period") ?? undefined
  )
  if (!preview || preview.visibility !== "public") {
    return new Response("Not found", { status: 404 })
  }
  const board = preview.board

  const [{ fonts, logoSrc }, guildIcon, emojiImage, avatars, sideImages] = await Promise.all([
    loadOgAssets(),
    loadRemoteImage(preview.iconUrl),
    loadRemoteImage(board?.tracker.emojiImageUrl),
    Promise.all((board?.entries ?? []).map((e) => loadRemoteImage(e.avatarUrl))),
    Promise.all((board?.sides ?? []).map((side) => loadRemoteImage(side.emojiImageUrl))),
  ])

  const truncate = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        padding: "56px 72px",
        background: C.background,
        color: C.foreground,
        fontFamily: "Geist",
      }}
    >
      {/* Server, tracker and period */}
      <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
        {guildIcon ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={guildIcon} width={96} height={96} alt="" style={{ borderRadius: "50%" }} />
        ) : (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 96,
              height: 96,
              borderRadius: "50%",
              background: C.muted,
              color: C.mutedForeground,
              fontSize: 44,
              fontWeight: 600,
            }}
          >
            {preview.name.slice(0, 1).toUpperCase()}
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
          <div
            style={{
              display: "block",
              fontSize: 56,
              fontWeight: 600,
              letterSpacing: -1.5,
              lineHeight: 1.1,
              ...truncate,
            }}
          >
            {preview.name}
          </div>
          {board && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                marginTop: 8,
                fontSize: 30,
                color: C.mutedForeground,
              }}
            >
              {emojiImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={emojiImage} width={32} height={32} alt="" />
              ) : board.tracker.emojiDisplay.startsWith("<") ? null : (
                <span>{board.tracker.emojiDisplay}</span>
              )}
              <span style={{ color: C.foreground }}>{board.tracker.name}</span>
              <span>({board.label})</span>
            </div>
          )}
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logoSrc} width={88} height={88} alt="" />
      </div>

      {/* Top 3 */}
      <div style={{ display: "flex", flexDirection: "column", flex: 1, marginTop: 36 }}>
        {!board ? (
          <div
            style={{
              display: "flex",
              flex: 1,
              alignItems: "center",
              justifyContent: "center",
              borderTop: `1px solid ${C.border}`,
              fontSize: 36,
              color: C.mutedForeground,
            }}
          >
            No leaderboards yet.
          </div>
        ) : board.sides ? (
          <div style={{ display: "flex", flex: 1, borderTop: `1px solid ${C.border}`, paddingTop: 44, gap: 48 }}>
            {board.sides.map((side, index) => (
              <div
                key={index}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  flex: 1,
                  minWidth: 0,
                  alignItems: index === 0 ? "flex-start" : "flex-end",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 40 }}>
                  {sideImages[index] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={sideImages[index]} width={42} height={42} alt="" />
                  ) : side.emojiDisplay.startsWith("<") ? null : (
                    <span>{side.emojiDisplay}</span>
                  )}
                  <div style={{ display: "block", maxWidth: 400, ...truncate }}>{side.name}</div>
                </div>
                <div style={{ display: "flex", fontSize: 128, fontWeight: 600, letterSpacing: -4, lineHeight: 1.15 }}>
                  {side.total.toLocaleString("en-US")}
                </div>
                <div style={{ display: "block", maxWidth: 480, fontSize: 28, color: C.mutedForeground, ...truncate }}>
                  {side.leader ? `${side.leader.displayName} leads by ${side.leader.lead}` : "Nobody yet"}
                </div>
              </div>
            ))}
          </div>
        ) : (
          [0, 1, 2].map((index) => {
            const entry = board.entries[index]
            const avatar = avatars[index]
            return (
              <div
                key={index}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 24,
                  padding: "18px 0",
                  borderTop: `1px solid ${C.border}`,
                  fontSize: 44,
                  // Empty places stay on the podium, faded, as an invitation.
                  opacity: entry ? 1 : 0.4,
                }}
              >
                <div style={{ display: "flex", width: 56, justifyContent: "center", color: C.mutedForeground }}>
                  {MEDALS[(entry?.rank ?? index + 1) - 1] ?? entry?.rank}
                </div>
                {avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatar} width={64} height={64} alt="" style={{ borderRadius: "50%" }} />
                ) : (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      width: 64,
                      height: 64,
                      borderRadius: "50%",
                      background: C.muted,
                      color: C.mutedForeground,
                      fontSize: 30,
                      fontWeight: 600,
                    }}
                  >
                    {entry?.displayName.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div
                  style={{
                    display: "block",
                    flex: 1,
                    minWidth: 0,
                    color: entry ? C.foreground : C.mutedForeground,
                    ...truncate,
                  }}
                >
                  {entry ? entry.displayName : "Up for grabs"}
                </div>
                {entry && <div style={{ display: "flex", fontWeight: 600 }}>{entry.count}</div>}
              </div>
            )
          })
        )}
      </div>

      <div style={{ display: "flex", fontSize: 22, color: C.faint, marginTop: 20 }}>{new URL(SITE.url).host}</div>
    </div>,
    {
      ...OG_SIZE,
      fonts,
      headers: {
        // Shared caches (Vercel's CDN) keep it for a few minutes; standings change slowly.
        "Cache-Control": `public, max-age=${PREVIEW_REFRESH_SECONDS}, s-maxage=${PREVIEW_REFRESH_SECONDS}, stale-while-revalidate=3600`,
      },
    }
  )
}
