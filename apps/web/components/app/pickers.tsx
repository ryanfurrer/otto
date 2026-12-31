"use client"

import * as React from "react"
import { useAction } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

import { useGuild, type Resources } from "@/components/app/guild-context"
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
const VOICE = 2
const KIND_LABELS: Record<number, string> = { 2: "voice", 13: "stage", 15: "forum", 16: "media" }

/**
 * Pick any number of channels and categories, for channel filters. Listed in
 * Discord's order, and marked when Otto can't read them. With `voice`, only
 * voice channels and the categories that hold them, for soundboard trackers.
 */
export function ChannelPicker({
  value,
  onChange,
  id,
  "aria-label": ariaLabel,
  voice = false,
}: {
  value: string[]
  onChange: (value: string[]) => void
  id?: string
  "aria-label"?: string
  voice?: boolean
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
      all.filter((c) => c.type !== CATEGORY && c.parentId === parentId && (!voice || c.type === VOICE)).sort(byPosition)
    return [
      ...inside(null),
      ...categories.flatMap((c) => {
        const children = inside(c.id)
        // A category with no voice channels in it has nothing to count sounds in.
        return voice && children.length === 0 ? [] : [c, ...children]
      }),
    ]
  }, [resources, voice])
  // Every channel, so ones picked before (or of another type) still show their name.
  const byId = React.useMemo(() => new Map((resources?.allChannels ?? []).map((c) => [c.id, c])), [resources])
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
                placeholder={
                  values.length ? "" : voice ? "Add voice channels or categories…" : "Add channels or categories…"
                }
              />
            </React.Fragment>
          )}
        </ComboboxValue>
      </ComboboxChips>
      <ComboboxContent anchor={anchor}>
        <ComboboxEmpty>
          {!resources ? "Loading channels…" : voice ? "No voice channels found." : "No channels found."}
        </ComboboxEmpty>
        <ComboboxList>
          {(channelId: string) => {
            const c = byId.get(channelId)!
            const notes = [
              c.type === CATEGORY ? "category" : voice ? undefined : KIND_LABELS[c.type],
              // Readable means reading message history. Joining voice needs Connect, which this doesn't know.
              c.readable || voice ? undefined : "Otto can't read it",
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

/** Pick text or announcement channels: any number of them, or up to `max`. `only` leaves the others out of the list. */
export function PostChannelsPicker({
  value,
  onChange,
  id,
  placeholder = "Add channels…",
  empty = "No channels found.",
  max = Infinity,
  only,
}: {
  value: string[]
  onChange: (value: string[]) => void
  id?: string
  placeholder?: string
  /** Shown when `only` leaves nothing to pick. */
  empty?: string
  max?: number
  only?: (channel: Resources["allChannels"][number]) => boolean
}) {
  const { resources, channelName } = useGuild()
  const anchor = useComboboxAnchor()
  const listed = only && new Set(resources?.allChannels.filter(only).map((c) => c.id))
  const channels = (resources?.channels ?? []).filter((c) => !listed || listed.has(c.id))

  return (
    <Combobox
      multiple
      autoHighlight
      items={channels.map((c) => c.id)}
      value={value}
      onValueChange={(next: string[]) => {
        if (next.length <= max) onChange(next)
      }}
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
        <ComboboxEmpty>
          {!resources ? "Loading channels…" : channels.length === 0 ? empty : "No channels found."}
        </ComboboxEmpty>
        <ComboboxList>
          {(channelId: string) => (
            <ComboboxItem
              key={channelId}
              value={channelId}
              disabled={value.length >= max && !value.includes(channelId)}
            >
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
    ? `A reply can have up to ${max} chosen members.`
    : !query.trim()
      ? "Type a name to search."
      : state === "searching"
        ? "Searching…"
        : state === "failed"
          ? "Couldn't search. Try their Discord user ID."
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
              <ComboboxChipsInput id={id} aria-label={ariaLabel} placeholder={values.length ? "" : "Search members…"} />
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

/** A soundboard sound to pick: the server's own, or one of Discord's. */
export type SoundOption = { id: string; name: string; emoji?: string; server?: boolean }

/** Pick any number of soundboard sounds. Values are sound ids; `sounds` names them. */
export function SoundPicker({
  sounds,
  loading,
  value,
  onChange,
  id,
  "aria-label": ariaLabel,
}: {
  sounds: SoundOption[]
  loading: boolean
  value: string[]
  onChange: (value: string[]) => void
  id?: string
  "aria-label"?: string
}) {
  const anchor = useComboboxAnchor()
  const byId = React.useMemo(() => new Map(sounds.map((s) => [s.id, s])), [sounds])
  const label = (soundId: string) => {
    const sound = byId.get(soundId)
    if (!sound) return "Unknown sound"
    return sound.emoji ? `${sound.emoji} ${sound.name}` : sound.name
  }

  return (
    <Combobox
      multiple
      autoHighlight
      items={sounds.map((s) => s.id)}
      value={value}
      onValueChange={(next) => onChange(next as string[])}
      itemToStringLabel={label}
    >
      <ComboboxChips ref={anchor}>
        <ComboboxValue>
          {(values: string[]) => (
            <React.Fragment>
              {values.map((soundId) => (
                <ComboboxChip key={soundId}>{label(soundId)}</ComboboxChip>
              ))}
              <ComboboxChipsInput id={id} aria-label={ariaLabel} placeholder={values.length ? "" : "Add sounds…"} />
            </React.Fragment>
          )}
        </ComboboxValue>
      </ComboboxChips>
      <ComboboxContent anchor={anchor}>
        <ComboboxEmpty>{loading ? "Loading sounds…" : "No sounds found."}</ComboboxEmpty>
        <ComboboxList>
          {(soundId: string) => {
            const sound = byId.get(soundId)
            return (
              <ComboboxItem key={soundId} value={soundId}>
                <span>{label(soundId)}</span>
                {sound?.server === false && <span className="text-muted-foreground">(Discord)</span>}
              </ComboboxItem>
            )
          }}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

/** Where Otto sits in voice for a soundboard tracker: one voice channel, or the busiest one it counts in. */
export type VoiceSeat = "busiest" | { channelId: string }

const BUSIEST = "busiest"

/**
 * Pick the voice channel Otto sits in, or "Follow the busiest channel". Voice
 * channels only, in Discord's order, with their category in muted text.
 */
export function VoiceSeatPicker({
  value,
  onChange,
  id,
  "aria-label": ariaLabel,
}: {
  value: VoiceSeat | null
  onChange: (value: VoiceSeat | null) => void
  id?: string
  "aria-label"?: string
}) {
  const { resources } = useGuild()
  const byId = React.useMemo(() => new Map((resources?.allChannels ?? []).map((c) => [c.id, c])), [resources])
  const items = React.useMemo(() => {
    const all = resources?.allChannels ?? []
    const categoryPosition = (parentId: string | null) => (parentId ? (byId.get(parentId)?.position ?? 0) : -1)
    const voice = all
      .filter((c) => c.type === VOICE)
      .sort((a, b) => categoryPosition(a.parentId) - categoryPosition(b.parentId) || a.position - b.position)
    return [BUSIEST, ...voice.map((c) => c.id)]
  }, [resources, byId])
  const label = (item: string) => {
    if (item === BUSIEST) return "Follow the busiest channel"
    const c = byId.get(item)
    return c ? `#${c.name}` : "#unknown channel"
  }

  return (
    <Combobox
      autoHighlight
      items={items}
      value={value === null ? null : value === "busiest" ? BUSIEST : value.channelId}
      onValueChange={(next) => {
        const item = next as string | null
        onChange(item === null ? null : item === BUSIEST ? "busiest" : { channelId: item })
      }}
      itemToStringLabel={label}
    >
      <ComboboxInput id={id} aria-label={ariaLabel} placeholder="Pick a voice channel" className="w-full" />
      <ComboboxContent>
        <ComboboxEmpty>{resources ? "No voice channels found." : "Loading channels…"}</ComboboxEmpty>
        <ComboboxList>
          {(item: string) => {
            const category = item === BUSIEST ? undefined : byId.get(byId.get(item)?.parentId ?? "")?.name
            return (
              <ComboboxItem key={item} value={item}>
                <span>{label(item)}</span>
                {category && <span className="text-muted-foreground">({category})</span>}
              </ComboboxItem>
            )
          }}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
