"use client"

import * as React from "react"

import { EmojiGlyph } from "@/components/app/emoji"
import { UserAvatar } from "@/components/app/guild-avatar"
import { MockChannel, MockEmbed, MockMessage, Mention } from "@/components/app/landing/discord-mock"
import { cn } from "@/lib/utils"

const BOARD = [
  { name: "maya", count: 41 },
  { name: "devon", count: 37 },
  { name: "sam", count: 29 },
]

const MEDALS = ["🥇", "🥈", "🥉"]

/**
 * The home page's "try it": react 🙌 to maya's message and Otto counts it on
 * the leaderboard below, the way a kudos tracker does. Press it again to take
 * the reaction back. Nothing leaves the page.
 */
export function ReactionDemo() {
  const [reacted, setReacted] = React.useState(false)
  const kudos = 3 + (reacted ? 1 : 0)

  return (
    <div className="flex flex-col gap-3">
      <MockChannel name="general">
        <MockMessage author="maya" time="Today at 4:12 PM">
          <p>
            Fixed the alert role, so <Mention>@Live Crew</Mention> gets pinged again when someone goes live.
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              aria-pressed={reacted}
              aria-label={`React with 🙌 (${kudos})`}
              onClick={() => setReacted((r) => !r)}
              className={cn(
                "flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs font-medium tabular-nums transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                reacted
                  ? "border-[#5865f2] bg-[#5865f2]/15 text-[#4752c4] dark:text-[#c9cdfb]"
                  : "border-border bg-background hover:border-foreground/30"
              )}
            >
              <EmojiGlyph display="🙌" className="size-4" />
              <span key={kudos} className="inline-block motion-safe:animate-in motion-safe:zoom-in-150">
                {kudos}
              </span>
            </button>
            <span className="flex h-7 items-center gap-1.5 rounded-md border bg-background px-2 text-xs font-medium tabular-nums">
              <EmojiGlyph display="🔥" className="size-4" />2
            </span>
          </div>
        </MockMessage>

        <MockMessage
          author="Otto"
          time="Today at 4:15 PM"
          replyTo={{ author: "devon", text: "/kudos period: This week" }}
        >
          <MockEmbed eyebrow="This week" title="🙌 Kudos">
            <ol className="flex flex-col gap-2">
              {BOARD.map((row, index) => {
                const count = row.count + (index === 0 && reacted ? 1 : 0)
                return (
                  <li key={row.name} className="flex items-center gap-2 text-foreground">
                    <span aria-hidden className="w-5">
                      {MEDALS[index]}
                    </span>
                    <UserAvatar name={row.name} className="size-5 text-[10px]" />
                    <span className="flex-1">{row.name}</span>
                    <span
                      key={count}
                      className="inline-block font-medium tabular-nums motion-safe:animate-in motion-safe:zoom-in-150"
                    >
                      {count}
                    </span>
                  </li>
                )
              })}
            </ol>
          </MockEmbed>
        </MockMessage>
      </MockChannel>
      <p aria-live="polite" className="text-sm text-pretty text-muted-foreground">
        {reacted
          ? "Otto counted it. Press 🙌 again to take it back, and the count goes down too."
          : "Try it: give maya a 🙌 and watch the leaderboard."}
      </p>
    </div>
  )
}
