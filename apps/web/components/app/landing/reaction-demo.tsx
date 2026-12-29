"use client"

import * as React from "react"
import { SentIcon } from "@hugeicons/core-free-icons"
import { matchesPhrase } from "@repo/backend/convex/lib/phrase"

import { EmojiGlyph } from "@/components/app/emoji"
import { UserAvatar } from "@/components/app/guild-avatar"
import { MockChannel, MockEmbed, MockMessage, Mention } from "@/components/app/landing/discord-mock"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

const BOARD = [
  { name: "maya", count: 41 },
  { name: "devon", count: 37 },
  { name: "sam", count: 29 },
]

const MEDALS = ["🥇", "🥈", "🥉"]

/** The phrase tracker: messages that say "gg" count, the way the real ones match. */
const PHRASE = "gg"
const PHRASE_TRACKER = "🎮 GG"
const PHRASE_START = 12

/** What the visitor did last, so the note under the demo can say what happened. */
type Last = "none" | "reaction" | "phrase-hit" | "phrase-miss"

/**
 * The home page's "try it": react 🙌 to maya's message and Otto counts it on
 * the leaderboard below, the way a kudos tracker does. Press it again to take
 * the reaction back. Or send a message that says "gg" and the 🎮 GG phrase
 * tracker counts it. Nothing leaves the page.
 */
export function ReactionDemo() {
  const [reacted, setReacted] = React.useState(false)
  const [message, setMessage] = React.useState("")
  const [phraseCount, setPhraseCount] = React.useState(PHRASE_START)
  const [last, setLast] = React.useState<Last>("none")
  const inputId = React.useId()
  const hintId = React.useId()
  const kudos = 3 + (reacted ? 1 : 0)
  const said = phraseCount > PHRASE_START

  function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!message.trim()) return
    if (matchesPhrase(message, PHRASE)) {
      setPhraseCount((count) => count + 1)
      setLast("phrase-hit")
    } else {
      setLast("phrase-miss")
    }
    setMessage("")
  }

  const note =
    last === "phrase-hit"
      ? `Otto counted it. ${PHRASE_TRACKER} is at ${phraseCount} now.`
      : last === "phrase-miss"
        ? `That one didn't say "${PHRASE}", so it doesn't count. Try again.`
        : reacted
          ? "Otto counted it. Press 🙌 again to take it back, and the count goes down too."
          : `Try it: give maya a 🙌, or say "${PHRASE}" in #general.`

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
              onClick={() => {
                setReacted((r) => !r)
                setLast("reaction")
              }}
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

        {/* Discord's message box, with the phrase tracker it feeds beside the hint. */}
        <form onSubmit={send} className="flex flex-col gap-2">
          <label htmlFor={inputId} className="sr-only">
            Message #general
          </label>
          <div className="flex gap-2">
            <Input
              id={inputId}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="Message #general"
              maxLength={200}
              autoComplete="off"
              aria-describedby={hintId}
              className="flex-1 rounded-md bg-background"
            />
            <Button type="submit" size="icon" aria-label="Send">
              <Icon icon={SentIcon} />
            </Button>
          </div>
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span id={hintId} className="text-pretty">
              Counts &ldquo;{PHRASE}&rdquo; for {PHRASE_TRACKER}
            </span>
            <span
              className={cn(
                "flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2 font-medium tabular-nums transition-colors",
                said
                  ? "border-[#5865f2] bg-[#5865f2]/15 text-[#4752c4] dark:text-[#c9cdfb]"
                  : "bg-background text-foreground"
              )}
            >
              <span className="sr-only">{PHRASE_TRACKER} count:</span>
              <span aria-hidden className="flex">
                <EmojiGlyph display="🎮" className="size-4" />
              </span>
              <span key={phraseCount} className="inline-block motion-safe:animate-in motion-safe:zoom-in-150">
                {phraseCount}
              </span>
            </span>
          </div>
        </form>
      </MockChannel>
      <p aria-live="polite" className="text-sm text-pretty text-muted-foreground">
        {note}
      </p>
    </div>
  )
}
