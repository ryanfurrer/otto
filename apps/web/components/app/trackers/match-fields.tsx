"use client"

import * as React from "react"
import { useAction } from "convex/react"
import { AiMagicIcon } from "@hugeicons/core-free-icons"
import { api } from "@repo/backend/convex/_generated/api"
import { checkPattern, matchesTracker, PATTERN_MAX, PATTERN_REQUEST_MAX } from "@repo/backend/convex/lib/pattern"
import { PHRASE_MAX } from "@repo/backend/convex/lib/phrase"
import { MAX_PHRASES } from "@repo/backend/convex/lib/trackerLists"

import { useGuild } from "@/components/app/guild-context"
import { PhraseInput } from "@/components/app/phrase-input"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"

/** What a phrase tracker looks for, as a form holds it. Both lists are kept, so switching back loses nothing. */
export type MatchDraft = {
  mode: "phrases" | "pattern"
  phrases: string[]
  pattern: string
  matchCase: boolean
}

export function matchDraft(tracker: { phrases: string[]; pattern: string | null; matchCase: boolean }): MatchDraft {
  return {
    mode: tracker.pattern ? "pattern" : "phrases",
    phrases: tracker.phrases,
    pattern: tracker.pattern ?? "",
    matchCase: tracker.matchCase,
  }
}

/** Just the picked mode's values, as the server will store them. Set it when saving, so the form isn't left dirty. */
export function savedMatch(draft: MatchDraft): MatchDraft {
  return draft.mode === "pattern" ? { ...draft, phrases: [], pattern: draft.pattern.trim() } : { ...draft, pattern: "" }
}

/** What to send to trackers.create or update: the phrases or the pattern, whichever is picked. */
export function matchChanges(draft: MatchDraft) {
  return draft.mode === "pattern"
    ? { pattern: draft.pattern.trim(), matchCase: draft.matchCase }
    : { phrases: draft.phrases, matchCase: draft.matchCase }
}

/** Why the form can't be saved yet, or null. Patterns get the same check the server does. */
export function matchProblem(draft: MatchDraft): string | null {
  if (draft.mode === "phrases") {
    if (draft.phrases.length === 0) return "Add a phrase to look for."
    if (draft.phrases.some((p) => p.length < 2)) return "Phrases need at least 2 characters."
    return null
  }
  if (!draft.pattern.trim()) return "Type a pattern to look for."
  const checked = checkPattern(draft.pattern, draft.matchCase)
  return checked.ok ? null : checked.error
}

/**
 * A phrase tracker's phrases or pattern, match case, and a box to try a
 * message against them. The tracker page and the New tracker dialog share it.
 */
export function MatchFields({
  idPrefix,
  value,
  onChange,
}: {
  idPrefix: string
  value: MatchDraft
  onChange: (value: MatchDraft) => void
}) {
  const [examples, setExamples] = React.useState<string[]>([])
  const [building, setBuilding] = React.useState(false)
  const patternError = value.mode === "pattern" && value.pattern.trim() ? matchProblem(value) : null
  const pattern = value.mode === "pattern" && !patternError ? value.pattern.trim() : null
  const ready = value.mode === "phrases" ? value.phrases.length > 0 : pattern !== null
  const counts = (text: string) =>
    matchesTracker(text, {
      phrases: value.mode === "phrases" ? value.phrases : [],
      pattern,
      matchCase: value.matchCase,
    })

  return (
    <>
      <Field>
        <FieldLabel>Look for</FieldLabel>
        <SegmentedControl
          aria-label="Look for"
          value={value.mode}
          onValueChange={(mode) => onChange({ ...value, mode })}
          options={[
            { value: "phrases", label: "Phrases" },
            { value: "pattern", label: "A pattern" },
          ]}
        />
      </Field>
      {value.mode === "phrases" ? (
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-phrases`}>{value.phrases.length > 1 ? "Phrases" : "Phrase"}</FieldLabel>
          <PhraseInput
            id={`${idPrefix}-phrases`}
            value={value.phrases}
            onChange={(phrases) => onChange({ ...value, phrases })}
            max={MAX_PHRASES}
            maxLength={PHRASE_MAX}
            placeholder="ayo wtf"
          />
          <FieldDescription>
            Press Enter or type a comma after each one, up to {MAX_PHRASES}. Matches whole words anywhere in a message,
            once per message, even if it says several of them. &quot;ayo wtf&quot; matches &quot;bro ayo wtf?!&quot; but
            not &quot;kayo wtf&quot;.
          </FieldDescription>
        </Field>
      ) : (
        <Field data-invalid={patternError ? true : undefined}>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor={`${idPrefix}-pattern`}>Pattern</FieldLabel>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="text-foreground"
              aria-expanded={building}
              aria-controls={`${idPrefix}-describe`}
              onClick={() => setBuilding(!building)}
            >
              <Icon icon={AiMagicIcon} data-icon="inline-start" />
              Build with AI
            </Button>
          </div>
          {building && (
            <BuildWithAI
              idPrefix={idPrefix}
              value={value}
              onBuilt={(built, texts) => {
                onChange({ ...value, pattern: built })
                setExamples(texts)
              }}
            />
          )}
          <Input
            id={`${idPrefix}-pattern`}
            className="font-mono"
            maxLength={PATTERN_MAX}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-invalid={patternError ? true : undefined}
            value={value.pattern}
            onChange={(e) => onChange({ ...value, pattern: e.target.value })}
            placeholder="\bclank(a|er)s?\b"
          />
          {patternError ? (
            <FieldError>{patternError}</FieldError>
          ) : (
            <FieldDescription>
              A regular expression. A message counts once if it matches anywhere, however many times. Use \b at the ends
              of words, so &quot;clanker&quot; doesn&apos;t count inside &quot;clankerific&quot;.
            </FieldDescription>
          )}
        </Field>
      )}
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor={`${idPrefix}-case`}>Match case</FieldLabel>
          <FieldDescription>
            Only count {value.mode === "pattern" ? "matches" : "them"} with this exact capitalization.
          </FieldDescription>
        </FieldContent>
        <Switch
          id={`${idPrefix}-case`}
          checked={value.matchCase}
          onCheckedChange={(matchCase) => onChange({ ...value, matchCase })}
        />
      </Field>
      <TryIt idPrefix={idPrefix} ready={ready} counts={counts} examples={value.mode === "pattern" ? examples : []} />
    </>
  )
}

/** Whether a message would count, as you type it. Examples from Build with AI are listed under it. */
function TryIt({
  idPrefix,
  ready,
  counts,
  examples,
}: {
  idPrefix: string
  ready: boolean
  counts: (text: string) => boolean
  examples: string[]
}) {
  const [text, setText] = React.useState("")
  const result = ready && text.trim() ? counts(text) : null

  return (
    <Field>
      <FieldLabel htmlFor={`${idPrefix}-try`}>Try a message</FieldLabel>
      <InputGroup>
        <InputGroupInput
          id={`${idPrefix}-try`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          // It's only a test: Enter shouldn't save the form.
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          placeholder="Type a message to see if it counts"
          aria-describedby={`${idPrefix}-try-result`}
        />
        {result !== null && (
          <InputGroupAddon align="inline-end">
            <CountsBadge counts={result} />
          </InputGroupAddon>
        )}
      </InputGroup>
      <span id={`${idPrefix}-try-result`} className="sr-only" aria-live="polite">
        {result === null ? "" : result ? "Counts" : "Doesn't count"}
      </span>
      {examples.length > 0 && (
        <ul className="flex flex-col gap-2 text-sm" aria-label="Examples">
          {examples.map((example) => (
            <li key={example} className="flex items-start justify-between gap-3">
              <span className="min-w-0 break-words">{example}</span>
              {ready && <CountsBadge counts={counts(example)} />}
            </li>
          ))}
        </ul>
      )}
    </Field>
  )
}

function CountsBadge({ counts }: { counts: boolean }) {
  return counts ? <Badge variant="success">Counts</Badge> : <Badge variant="outline">Doesn&apos;t count</Badge>
}

/**
 * "Build with AI": describe what to count in plain words and get a pattern,
 * with example messages for the tester. Only the description goes to the AI, and it counts
 * toward the server's AI suggestions. Nothing saves until they press Save.
 */
function BuildWithAI({
  idPrefix,
  value,
  onBuilt,
}: {
  idPrefix: string
  value: MatchDraft
  onBuilt: (pattern: string, examples: string[]) => void
}) {
  const { guildId } = useGuild()
  const build = useAction(api.aiHelpers.trackerPattern)
  const [description, setDescription] = React.useState("")
  const [builtFor, setBuiltFor] = React.useState<string | null>(null)
  const [pending, setPending] = React.useState(false)
  const again = builtFor !== null && builtFor === description.trim()

  const run = async () => {
    if (!description.trim() || pending) return
    setPending(true)
    try {
      const built = await build({
        guildId,
        description,
        matchCase: value.matchCase,
        current: again ? value.pattern || undefined : undefined,
      })
      setBuiltFor(description.trim())
      onBuilt(
        built.pattern,
        built.examples.map((e) => e.text)
      )
    } catch (error) {
      toast.add({ title: "Couldn't build one", description: errorMessage(error), type: "error" })
    } finally {
      setPending(false)
    }
  }

  return (
    <InputGroup>
      <InputGroupInput
        id={`${idPrefix}-describe`}
        aria-label="Describe what to count"
        autoFocus
        maxLength={PATTERN_REQUEST_MAX}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        onKeyDown={(e) => {
          // Inside the tracker's form, Enter builds instead of saving.
          if (e.key === "Enter") {
            e.preventDefault()
            void run()
          }
        }}
        placeholder="clanker, clanka and their plurals"
      />
      <InputGroupAddon align="inline-end">
        <InputGroupButton variant="secondary" disabled={pending || !description.trim()} onClick={() => void run()}>
          {pending && <Spinner data-icon="inline-start" />}
          {again ? "Try another" : "Build"}
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  )
}
