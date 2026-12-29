"use client"

import * as React from "react"
import { Cancel01Icon } from "@hugeicons/core-free-icons"
import { splitPhrases } from "@repo/backend/convex/lib/replies"

import { Badge } from "@/components/ui/badge"
import { Icon } from "@/components/ui/icon"
import { toast } from "@/components/ui/toast"

/**
 * Phrases as removable chips, with a text box to add more. Enter or a comma
 * adds one, so typing or pasting "clanker, clanka," adds both. Pasting a list
 * with one phrase per line adds them all at once. Used by saved replies and
 * phrase trackers.
 */
export function PhraseInput({
  id,
  value,
  onChange,
  max,
  maxLength,
  sameAs = (phrase) => phrase.toLowerCase(),
  placeholder,
}: {
  id: string
  value: string[]
  onChange: (phrases: string[]) => void
  /** How many phrases it can have. */
  max: number
  /** How long one phrase can be. */
  maxLength: number
  /** Phrases that come out the same here are duplicates. Default: ignoring case. */
  sameAs?: (phrase: string) => string
  /** Shown while it's empty. */
  placeholder: string
}) {
  const [text, setText] = React.useState("")
  const full = value.length >= max

  /** Add finished phrases, and leave `rest` in the box to keep typing. */
  const add = (pieces: string[], rest = "") => {
    const next = [...value]
    let leftOut = 0
    for (const raw of pieces) {
      const phrase = raw.replace(/\s+/g, " ").trim().slice(0, maxLength)
      const key = sameAs(phrase)
      if (!phrase || !key || next.some((p) => sameAs(p) === key)) continue
      if (next.length < max) next.push(phrase)
      else leftOut += 1
    }
    if (next.length !== value.length) onChange(next)
    if (leftOut > 0) {
      toast.add({
        title: `${leftOut} ${leftOut === 1 ? "phrase" : "phrases"} didn't fit`,
        description: `A reply can listen for ${max} phrases at most.`,
        type: "info",
      })
    }
    setText(rest)
  }

  return (
    <div
      className="flex max-h-48 min-h-8 w-full flex-wrap items-center gap-1.5 overflow-y-auto border border-field-border bg-input/50 px-1.5 py-1.5 transition-[color,box-shadow] duration-200 has-focus-visible:ring-3 has-focus-visible:ring-ring/30 has-[input:focus-visible]:border-ring"
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.querySelector("input")?.focus()
      }}
    >
      {value.map((phrase) => (
        // Secondary matches the box's fill in light mode, so use the role and channel chips' fill there.
        <Badge
          key={phrase}
          variant="secondary"
          className="h-6 gap-0.5 bg-input pe-0.5 text-sm font-normal dark:bg-secondary"
        >
          {phrase}
          <button
            type="button"
            aria-label={`Remove "${phrase}"`}
            className="inline-flex size-5 cursor-pointer items-center justify-center text-muted-foreground hover:text-foreground"
            onClick={() => onChange(value.filter((p) => p !== phrase))}
          >
            <Icon icon={Cancel01Icon} className="size-3" />
          </button>
        </Badge>
      ))}
      {!full && (
        <input
          id={id}
          value={text}
          maxLength={maxLength}
          placeholder={value.length ? "Add a phrase" : placeholder}
          className="h-6 min-w-32 flex-1 bg-transparent px-1 text-base outline-none placeholder:text-muted-foreground md:text-sm"
          onChange={(e) => {
            const pieces = e.target.value.split(",")
            if (pieces.length > 1) add(pieces.slice(0, -1), pieces.at(-1)!.trimStart())
            else setText(e.target.value)
          }}
          onPaste={(e) => {
            // A pasted list ("one per line" or "a, b, c") adds every phrase, not a mashed-together one.
            const pasted = e.clipboardData.getData("text")
            if (!/[,\r\n]/.test(pasted.trim())) return
            e.preventDefault()
            add(splitPhrases(`${text}${pasted}`))
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              add([text])
            } else if (e.key === "Backspace" && !text && value.length) {
              onChange(value.slice(0, -1))
            }
          }}
          onBlur={() => add([text])}
        />
      )}
    </div>
  )
}
