"use client"

import * as React from "react"
import { useAction } from "convex/react"
import { AiMagicIcon, Delete02Icon } from "@hugeicons/core-free-icons"
import { api } from "@repo/backend/convex/_generated/api"
import { checkPattern, matchesTracker, PATTERN_MAX, PATTERN_REQUEST_MAX } from "@repo/backend/convex/lib/pattern"
import { PHRASE_MAX } from "@repo/backend/convex/lib/phrase"
import {
  addTestMessages,
  MAX_PHRASES,
  MAX_TEST_MESSAGES,
  TEST_MESSAGE_MAX,
  type TestMessage,
} from "@repo/backend/convex/lib/trackerLists"

import { useGuild } from "@/components/app/guild-context"
import { PhraseInput } from "@/components/app/phrase-input"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/errors"

/**
 * What a phrase tracker looks for, as a form holds it: phrases, a pattern, or
 * both (an empty pattern means none), and its saved test messages.
 */
export type MatchDraft = {
  phrases: string[]
  pattern: string
  matchCase: boolean
  testMessages: TestMessage[]
}

export const EMPTY_MATCH: MatchDraft = { phrases: [], pattern: "", matchCase: false, testMessages: [] }

export function matchDraft(tracker: {
  phrases: string[]
  pattern: string | null
  matchCase: boolean
  testMessages: TestMessage[]
}): MatchDraft {
  return {
    phrases: tracker.phrases,
    pattern: tracker.pattern ?? "",
    matchCase: tracker.matchCase,
    testMessages: tracker.testMessages,
  }
}

/** The values as the server will store them. Set it when saving, so the form isn't left dirty. */
export function savedMatch(draft: MatchDraft): MatchDraft {
  return { ...draft, pattern: draft.pattern.trim() }
}

/** What to send to trackers.create or update. An empty pattern removes it. */
export function matchChanges(draft: MatchDraft) {
  return {
    phrases: draft.phrases,
    pattern: draft.pattern.trim(),
    matchCase: draft.matchCase,
    testMessages: draft.testMessages,
  }
}

/** Why the pattern can't be saved, or null. It gets the same check the server does. */
function patternProblem(draft: MatchDraft): string | null {
  if (!draft.pattern.trim()) return null
  const checked = checkPattern(draft.pattern, draft.matchCase)
  return checked.ok ? null : checked.error
}

function phrasesProblem(draft: MatchDraft): string | null {
  return draft.phrases.some((p) => p.length < 2) ? "Phrases need at least 2 characters." : null
}

/** Why the form can't be saved yet, or null. */
export function matchProblem(draft: MatchDraft): string | null {
  if (draft.phrases.length === 0 && !draft.pattern.trim()) return "Add a phrase or a pattern to look for."
  return phrasesProblem(draft) ?? patternProblem(draft)
}

/**
 * A phrase tracker's phrases, an optional pattern, match case, and its test
 * messages, tried against them as you type. A message counts once if it says
 * a phrase or matches the pattern. The tracker page and the New tracker dialog
 * share it.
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
  const [building, setBuilding] = React.useState(false)
  const patternError = patternProblem(value)
  const phraseError = phrasesProblem(value)
  // The tester uses the pattern only once it's valid, so a half-typed one doesn't hide the phrases' result.
  const pattern = value.pattern.trim() && !patternError ? value.pattern.trim() : null
  const ready = value.phrases.length > 0 || pattern !== null
  // A pattern that's typed but can't be used: the tester says so, rather than quietly leaving it out.
  const patternSkipped = patternError !== null
  const counts = (text: string) => matchesTracker(text, { phrases: value.phrases, pattern, matchCase: value.matchCase })

  return (
    <>
      <Field data-invalid={phraseError ? true : undefined}>
        <FieldLabel htmlFor={`${idPrefix}-phrases`}>{value.phrases.length > 1 ? "Phrases" : "Phrase"}</FieldLabel>
        <PhraseInput
          id={`${idPrefix}-phrases`}
          value={value.phrases}
          onChange={(phrases) => onChange({ ...value, phrases })}
          max={MAX_PHRASES}
          maxLength={PHRASE_MAX}
          placeholder="ayo wtf"
        />
        {phraseError && <FieldError className="text-pretty">{phraseError}</FieldError>}
        <FieldDescription>
          Up to {MAX_PHRASES}. Matches whole words anywhere in a message, once per message, even if it says several.
          &quot;ayo wtf&quot; matches &quot;bro ayo wtf?!&quot; but not &quot;kayo wtf&quot;.
        </FieldDescription>
      </Field>
      <Field data-invalid={patternError ? true : undefined}>
        <div className="flex items-center justify-between gap-2">
          <FieldLabel htmlFor={`${idPrefix}-pattern`}>
            Pattern <span className="font-normal text-muted-foreground">(optional)</span>
          </FieldLabel>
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
            onBuilt={(built, examples) => {
              // Its examples join the test messages, without repeats and up to the cap.
              const merged = addTestMessages(value.testMessages, examples)
              onChange({ ...value, pattern: built, testMessages: merged.list })
              if (merged.skipped > 0) {
                toast.add({
                  title: "Test messages are full",
                  description: `${merged.skipped === 1 ? "1 example wasn't" : `${merged.skipped} examples weren't`} added. A tracker keeps up to ${MAX_TEST_MESSAGES}.`,
                  type: "warning",
                })
              }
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
          <FieldError className="text-pretty">{patternError}</FieldError>
        ) : (
          <FieldDescription>
            A regular expression, for spellings and plurals the phrases don&apos;t cover. Use \b at the ends of words,
            so &quot;clanker&quot; doesn&apos;t count inside &quot;clankerific&quot;.
          </FieldDescription>
        )}
      </Field>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor={`${idPrefix}-case`}>Match case</FieldLabel>
          <FieldDescription>Only count phrases and matches with this exact capitalization.</FieldDescription>
        </FieldContent>
        <Switch
          id={`${idPrefix}-case`}
          checked={value.matchCase}
          onCheckedChange={(matchCase) => onChange({ ...value, matchCase })}
        />
      </Field>
      <TestMessages
        idPrefix={idPrefix}
        ready={ready}
        patternSkipped={patternSkipped}
        hasPhrases={value.phrases.length > 0}
        counts={counts}
        value={value.testMessages}
        onChange={(testMessages) => onChange({ ...value, testMessages })}
      />
    </>
  )
}

/**
 * Try a message as you type it, and keep it as a test message with whether it
 * should count. Saved ones are tried again on every change to the phrases,
 * pattern or match case, and pass or fail. Build with AI adds its examples here.
 * While the pattern can't be used, it says the messages are checked against
 * the phrases only.
 */
function TestMessages({
  idPrefix,
  ready,
  patternSkipped,
  hasPhrases,
  counts,
  value,
  onChange,
}: {
  idPrefix: string
  ready: boolean
  patternSkipped: boolean
  hasPhrases: boolean
  counts: (text: string) => boolean
  value: TestMessage[]
  onChange: (value: TestMessage[]) => void
}) {
  const [text, setText] = React.useState("")
  const result = ready && text.trim() ? counts(text) : null
  const full = value.length >= MAX_TEST_MESSAGES
  const passing = value.filter((m) => counts(m.text) === m.shouldCount).length

  const keep = (shouldCount: boolean) => {
    const merged = addTestMessages(value, [{ text, shouldCount }])
    if (merged.added > 0) onChange(merged.list)
    setText("")
  }

  return (
    <Field>
      <FieldLabel htmlFor={`${idPrefix}-try`}>Test messages</FieldLabel>
      {/* Below sm the result and Add test wrap under the message, so the message gets the full width. */}
      <InputGroup className="h-auto flex-wrap sm:h-8 sm:flex-nowrap">
        <InputGroupInput
          id={`${idPrefix}-try`}
          className="min-w-full sm:min-w-0"
          value={text}
          maxLength={TEST_MESSAGE_MAX}
          onChange={(e) => setText(e.target.value)}
          // It's only a test: Enter shouldn't save the form.
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          placeholder="Type a message to see if it counts"
          aria-describedby={`${idPrefix}-try-result`}
        />
        {(result !== null || text.trim()) && (
          <InputGroupAddon align="inline-end" className="ms-auto pt-0 sm:ms-0 sm:pt-1.5">
            {result !== null && <CountsBadge counts={result} />}
            <DropdownMenu>
              <DropdownMenuTrigger render={<InputGroupButton variant="secondary" disabled={full || !text.trim()} />}>
                Add test
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-auto min-w-40">
                <DropdownMenuItem onClick={() => keep(true)}>Should count</DropdownMenuItem>
                <DropdownMenuItem onClick={() => keep(false)}>Shouldn&apos;t count</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </InputGroupAddon>
        )}
      </InputGroup>
      <span id={`${idPrefix}-try-result`} className="sr-only" aria-live="polite">
        {result === null ? "" : result ? "Counts" : "Doesn't count"}
      </span>
      <FieldDescription>
        Test messages are rechecked whenever the phrases or pattern change. Build with AI adds its examples here. Up
        to {MAX_TEST_MESSAGES}.
      </FieldDescription>
      {patternSkipped && (
        <p className="text-sm text-pretty text-muted-foreground">
          {hasPhrases
            ? "Checked against phrases only. Fix the pattern to test it."
            : "Fix the pattern to test messages."}
        </p>
      )}
      {value.length > 0 && (
        <>
          <ul className="flex flex-col gap-3 text-sm" aria-label="Test messages">
            {value.map((message) => {
              const passes = counts(message.text) === message.shouldCount
              return (
                <li key={message.text} className="flex items-start gap-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="break-words">{message.text}</span>
                    <span className="text-xs text-muted-foreground">
                      {message.shouldCount ? "Should count" : "Shouldn't count"}
                    </span>
                  </div>
                  {ready && <Badge variant={passes ? "success" : "warning"}>{passes ? "Pass" : "Fail"}</Badge>}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Remove test message "${message.text}"`}
                    onClick={() => onChange(value.filter((m) => m.text !== message.text))}
                  >
                    <Icon icon={Delete02Icon} />
                  </Button>
                </li>
              )
            })}
          </ul>
          {ready && (
            <p className="text-sm text-pretty text-muted-foreground">
              {passing === value.length
                ? value.length === 1
                  ? "It passes."
                  : `All ${value.length} pass.`
                : `${passing} of ${value.length} pass.`}
            </p>
          )}
        </>
      )}
    </Field>
  )
}

function CountsBadge({ counts }: { counts: boolean }) {
  return counts ? <Badge variant="success">Counts</Badge> : <Badge variant="outline">Doesn&apos;t count</Badge>
}

/**
 * "Build with AI": describe what to count in plain words and get a pattern,
 * with example messages that join the test messages. Only the description
 * goes to the AI, and it counts toward the server's AI suggestions. Nothing
 * saves until they press Save.
 */
function BuildWithAI({
  idPrefix,
  value,
  onBuilt,
}: {
  idPrefix: string
  value: MatchDraft
  onBuilt: (pattern: string, examples: TestMessage[]) => void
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
      // What the AI meant each one to do, so a wrong guess shows as a failing test.
      onBuilt(
        built.pattern,
        built.examples.map((e) => ({ text: e.text, shouldCount: e.shouldCount }))
      )
    } catch (error) {
      toast.add({ title: "Couldn't build a pattern", description: errorMessage(error), type: "error" })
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
