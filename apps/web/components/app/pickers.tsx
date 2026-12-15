"use client"

import * as React from "react"

import { useGuild } from "@/components/app/guild-context"
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor,
} from "@/components/ui/combobox"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

/** Pick any number of roles. Values are role ids. */
export function RolePicker({
  value,
  onChange,
  disabled,
  id,
}: {
  value: string[]
  onChange: (value: string[]) => void
  disabled?: boolean
  id?: string
}) {
  const { resources, roleName, guildId } = useGuild()
  const anchor = useComboboxAnchor()
  const roleIds = React.useMemo(
    () => (resources?.roles ?? []).filter((r) => r.id !== guildId && !r.managed).map((r) => r.id),
    [resources, guildId],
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
              <ComboboxChipsInput id={id} placeholder={values.length ? "" : "Add roles…"} />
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
}: {
  value: string[]
  onChange: (value: string[]) => void
  id?: string
}) {
  const { resources } = useGuild()
  const anchor = useComboboxAnchor()
  const channels = React.useMemo(() => {
    const all = resources?.allChannels ?? []
    const byPosition = (a: { position: number; type: number }, b: { position: number; type: number }) =>
      // Discord lists text-like channels before voice ones within a category.
      Number(a.type === 2 || a.type === 13) - Number(b.type === 2 || b.type === 13) || a.position - b.position
    const categories = all.filter((c) => c.type === CATEGORY).sort((a, b) => a.position - b.position)
    const inside = (parentId: string | null) => all.filter((c) => c.type !== CATEGORY && c.parentId === parentId).sort(byPosition)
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
              <ComboboxChipsInput id={id} placeholder={values.length ? "" : "Add channels or categories…"} />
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

/** Pick a text or announcement channel. */
export function ChannelSelect({
  value,
  onChange,
  id,
}: {
  value: string | null
  onChange: (value: string | null) => void
  id?: string
}) {
  const { resources } = useGuild()
  const items = [
    { label: "Pick a channel", value: null },
    ...(resources?.channels ?? []).map((c) => ({ label: `#${c.name}`, value: c.id })),
  ]
  return (
    <Select items={items} value={value} onValueChange={(v) => onChange(v as string | null)}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item.value ?? "none"} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

/** Pick one role to ping, @everyone, or nobody. */
export function PingRoleSelect({
  value,
  onChange,
  id,
}: {
  value: string | null
  onChange: (value: string | null) => void
  id?: string
}) {
  const { resources, guildId } = useGuild()
  const items = [
    { label: "Don't ping anyone", value: null },
    { label: "@everyone", value: guildId },
    ...(resources?.roles ?? [])
      .filter((r) => r.id !== guildId && !r.managed)
      .map((r) => ({ label: `@${r.name}`, value: r.id })),
  ]
  return (
    <Select items={items} value={value} onValueChange={(v) => onChange(v as string | null)}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item.value ?? "none"} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
