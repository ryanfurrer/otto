"use client"

import * as React from "react"
import { useAction } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

import { useGuild } from "@/components/app/guild-context"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor,
} from "@/components/ui/combobox"

/** Pick any number of roles. Values are role ids. */
export function RolePicker({
  value,
  onChange,
  disabled,
  id,
  "aria-label": ariaLabel,
}: {
  value: string[]
  onChange: (value: string[]) => void
  disabled?: boolean
  id?: string
  "aria-label"?: string
}) {
  const { resources, roleName, guildId } = useGuild()
  const anchor = useComboboxAnchor()
  const roleIds = React.useMemo(
    () => (resources?.roles ?? []).filter((r) => r.id !== guildId && !r.managed).map((r) => r.id),
    [resources, guildId]
  )

  return (
    <Combobox
      multiple
      autoHighlight
      items={roleIds}
      value={value}
      onValueChange={(next) => onChange(next as string[])}
      itemToStringLabel={(roleId: string) => roleName(roleId)}
      disabled={disabled}
    >
      <ComboboxChips ref={anchor}>
        <ComboboxValue>
          {(values: string[]) => (
            <React.Fragment>
              {values.map((roleId) => (
                <ComboboxChip key={roleId}>{roleName(roleId)}</ComboboxChip>
              ))}
              <ComboboxChipsInput id={id} aria-label={ariaLabel} placeholder={values.length ? "" : "Add roles…"} />
            </React.Fragment>
          )}
        </ComboboxValue>
      </ComboboxChips>
      <ComboboxContent anchor={anchor}>
        <ComboboxEmpty>{resources ? "No roles found." : "Loading roles…"}</ComboboxEmpty>
        <ComboboxList>
          {(roleId: string) => (
            <ComboboxItem key={roleId} value={roleId}>
              {roleName(roleId)}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

const CATEGORY = 4
const KIND_LABELS: Record<number, string> = { 2: "voice", 13: "stage", 15: "forum", 16: "media" }

/**
 * Pick any number of channels and categories, for channel filters. Listed in
 * Discord's order, and marked when Otto can't read them.
 */
export function ChannelPicker({
  value,
  onChange,
  id,
  "aria-label": ariaLabel,
}: {
  value: string[]
  onChange: (value: string[]) => void
  id?: string
  "aria-label"?: string
}) {
  const { resources } = useGuild()
  const anchor = useComboboxAnchor()
  const channels = React.useMemo(() => {
    const all = resources?.allChannels ?? []
    const byPosition = (a: { position: number; type: number }, b: { position: number; type: number }) =>
      // Discord lists text-like channels before voice ones within a category.
      Number(a.type === 2 || a.type === 13) - Number(b.type === 2 || b.type === 13) || a.position - b.position
    const categories = all.filter((c) => c.type === CATEGORY).sort((a, b) => a.position - b.position)
    const inside = (parentId: string | null) =>
      all.filter((c) => c.type !== CATEGORY && c.parentId === parentId).sort(byPosition)
    return [...inside(null), ...categories.flatMap((c) => [c, ...inside(c.id)])]
  }, [resources])
  const byId = React.useMemo(() => new Map(channels.map((c) => [c.id, c])), [channels])
  const label = (channelId: string) => {
    const c = byId.get(channelId)
    if (!c) return "#unknown channel"
    return c.type === CATEGORY ? c.name : `#${c.name}`
  }

  return (
    <Combobox
      multiple
      autoHighlight
      items={channels.map((c) => c.id)}
      value={value}
      onValueChange={(next) => onChange(next as string[])}
      itemToStringLabel={label}
    >
      <ComboboxChips ref={anchor}>
        <ComboboxValue>
          {(values: string[]) => (
            <React.Fragment>
              {values.map((channelId) => (
                <ComboboxChip key={channelId}>{label(channelId)}</ComboboxChip>
              ))}
              <ComboboxChipsInput
                id={id}
                aria-label={ariaLabel}
                placeholder={values.length ? "" : "Add channels or categories…"}
              />
            </React.Fragment>
          )}
        </ComboboxValue>
      </ComboboxChips>
      <ComboboxContent anchor={anchor}>
        <ComboboxEmpty>{resources ? "No channels found." : "Loading channels…"}</ComboboxEmpty>
        <ComboboxList>
          {(channelId: string) => {
            const c = byId.get(channelId)!
            const notes = [
              c.type === CATEGORY ? "category" : KIND_LABELS[c.type],
              c.readable ? undefined : "Otto can't read it",
            ].filter(Boolean)
            return (
              <ComboboxItem key={channelId} value={channelId} className={c.parentId ? "pl-6" : undefined}>
                <span className={c.type === CATEGORY ? "font-medium" : undefined}>{label(channelId)}</span>
                {notes.length > 0 && <span className="text-muted-foreground">({notes.join(", ")})</span>}
              </ComboboxItem>
            )
          }}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

/** Pick any number of text or announcement channels, for where to post. */
export function PostChannelsPicker({
  value,
  onChange,
  id,
  placeholder = "Add channels…",
}: {
  value: string[]
  onChange: (value: string[]) => void
  id?: string
  placeholder?: string
}) {
  const { resources, channelName } = useGuild()
  const anchor = useComboboxAnchor()
  const channels = resources?.channels ?? []

  return (
    <Combobox
      multiple
      autoHighlight
      items={channels.map((c) => c.id)}
      value={value}
      onValueChange={(next) => onChange(next as string[])}
      itemToStringLabel={channelName}
    >
      <ComboboxChips ref={anchor}>
        <ComboboxValue>
          {(values: string[]) => (
            <React.Fragment>
              {values.map((channelId) => (
                <ComboboxChip key={channelId}>{channelName(channelId)}</ComboboxChip>
              ))}
              <ComboboxChipsInput id={id} placeholder={values.length ? "" : placeholder} />
            </React.Fragment>
          )}
        </ComboboxValue>
      </ComboboxChips>
      <ComboboxContent anchor={anchor}>
        <ComboboxEmpty>{resources ? "No channels found." : "Loading channels…"}</ComboboxEmpty>
        <ComboboxList>
          {(channelId: string) => (
            <ComboboxItem key={channelId} value={channelId}>
              {channelName(channelId)}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

/** Pick a text or announcement channel. Type to search. `clearable` adds a button to pick none. */
export function ChannelSelect({
  value,
  onChange,
  id,
  clearable = false,
}: {
  value: string | null
  onChange: (value: string | null) => void
  id?: string
  clearable?: boolean
}) {
  const { resources, channelName } = useGuild()
  return (
    <Combobox
      autoHighlight
      items={(resources?.channels ?? []).map((c) => c.id)}
      value={value}
      onValueChange={(next) => onChange((next as string | null) ?? null)}
      itemToStringLabel={channelName}
    >
      <ComboboxInput id={id} placeholder="Pick a channel" className="w-full" showClear={clearable && !!value} />
      <ComboboxContent>
        <ComboboxEmpty>{resources ? "No channels found." : "Loading channels…"}</ComboboxEmpty>
        <ComboboxList>
          {(channelId: string) => (
            <ComboboxItem key={channelId} value={channelId}>
              {channelName(channelId)}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

/** Pick roles to ping, including @everyone (the guild id). Empty pings nobody. */
export function PingRolesPicker({
  value,
  onChange,
  id,
}: {
  value: string[]
  onChange: (value: string[]) => void
  id?: string
}) {
  const { resources, guildId } = useGuild()
  const anchor = useComboboxAnchor()
  const roles = [
    { id: guildId, name: "@everyone" },
    ...(resources?.roles ?? [])
      .filter((r) => r.id !== guildId && !r.managed)
      .map((r) => ({ id: r.id, name: `@${r.name}` })),
  ]
  const byId = new Map(roles.map((r) => [r.id, r.name]))
  const label = (roleId: string) => byId.get(roleId) ?? "@unknown role"

  return (
    <Combobox
      multiple
      autoHighlight
      items={roles.map((r) => r.id)}
      value={value}
      onValueChange={(next) => onChange(next as string[])}
      itemToStringLabel={label}
    >
      <ComboboxChips ref={anchor}>
        <ComboboxValue>
          {(values: string[]) => (
            <React.Fragment>
              {values.map((roleId) => (
                <ComboboxChip key={roleId}>{label(roleId)}</ComboboxChip>
              ))}
              <ComboboxChipsInput id={id} placeholder={values.length ? "" : "Don't ping anyone"} />
            </React.Fragment>
          )}
        </ComboboxValue>
      </ComboboxChips>
      <ComboboxContent anchor={anchor}>
        <ComboboxEmpty>{resources ? "No roles found." : "Loading roles…"}</ComboboxEmpty>
        <ComboboxList>
          {(roleId: string) => (
            <ComboboxItem key={roleId} value={roleId}>
              {label(roleId)}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

export type PickedMember = { userId: string; name: string }
type MemberOption = PickedMember & { username?: string; avatarUrl?: string }

/**
 * Pick server members by searching Discord as you type (the start of a name
 * or nickname, or a user id). Values keep the name, so chips show without
 * another lookup.
 */
export function MemberPicker({
  value,
  onChange,
  max,
  id,
  "aria-label": ariaLabel,
}: {
  value: PickedMember[]
  onChange: (value: PickedMember[]) => void
  max: number
  id?: string
  "aria-label"?: string
}) {
  const { guildId } = useGuild()
  const search = useAction(api.replies.searchMembers)
  const anchor = useComboboxAnchor()
  const [query, setQuery] = React.useState("")
  const [results, setResults] = React.useState<MemberOption[]>([])
  const [state, setState] = React.useState<"idle" | "searching" | "failed">("idle")
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latest = React.useRef("")
  const full = value.length >= max

  const onInput = (text: string) => {
    setQuery(text)
    clearTimeout(timer.current)
    const q = text.trim()
    latest.current = q
    if (!q) {
      setResults([])
      setState("idle")
      return
    }
    setState("searching")
    timer.current = setTimeout(() => {
      search({ guildId, query: q })
        .then((found) => {
          if (latest.current !== q) return
          setResults(found)
          setState("idle")
        })
        .catch(() => {
          if (latest.current !== q) return
          setResults([])
          setState("failed")
        })
    }, 250)
  }
  React.useEffect(() => () => clearTimeout(timer.current), [])

  const empty = full
    ? `A reply can listen to ${max} members at most.`
    : !query.trim()
      ? "Type a name to search."
      : state === "searching"
        ? "Searching…"
        : state === "failed"
          ? "Couldn't search. Try their user id."
          : "No members found."

  return (
    <Combobox<MemberOption, true>
      multiple
      autoHighlight
      items={full ? [] : results}
      filter={null}
      value={value}
      onValueChange={(next) => onChange(next.map((m) => ({ userId: m.userId, name: m.name })))}
      inputValue={query}
      onInputValueChange={onInput}
      itemToStringLabel={(m) => m.name}
      itemToStringValue={(m) => m.userId}
      isItemEqualToValue={(a, b) => a.userId === b.userId}
    >
      <ComboboxChips ref={anchor}>
        <ComboboxValue>
          {(values: MemberOption[]) => (
            <React.Fragment>
              {values.map((m) => (
                <ComboboxChip key={m.userId}>{m.name}</ComboboxChip>
              ))}
              <ComboboxChipsInput
                id={id}
                aria-label={ariaLabel}
                placeholder={values.length ? "" : "Search members…"}
              />
            </React.Fragment>
          )}
        </ComboboxValue>
      </ComboboxChips>
      <ComboboxContent anchor={anchor}>
        <ComboboxEmpty>{empty}</ComboboxEmpty>
        <ComboboxList>
          {(m: MemberOption) => (
            <ComboboxItem key={m.userId} value={m}>
              <Avatar size="sm">
                {m.avatarUrl && <AvatarImage src={m.avatarUrl} alt="" />}
                <AvatarFallback>{m.name.slice(0, 1).toUpperCase()}</AvatarFallback>
              </Avatar>
              <span className="truncate">{m.name}</span>
              {m.username && <span className="truncate text-muted-foreground">@{m.username}</span>}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
