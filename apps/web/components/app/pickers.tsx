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
