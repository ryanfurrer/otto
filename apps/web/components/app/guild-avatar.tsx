import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("")
}

export function GuildAvatar({
  name,
  iconUrl,
  className,
  fallbackClassName,
}: {
  name: string
  iconUrl?: string
  className?: string
  /** For small avatars, a smaller size for the initials so they fit. */
  fallbackClassName?: string
}) {
  return (
    <Avatar className={className}>
      {iconUrl && <AvatarImage src={iconUrl} alt="" />}
      <AvatarFallback className={fallbackClassName}>{initials(name)}</AvatarFallback>
    </Avatar>
  )
}

export function UserAvatar({ name, avatarUrl, className }: { name: string; avatarUrl?: string; className?: string }) {
  return (
    <Avatar className={className}>
      {avatarUrl && <AvatarImage src={avatarUrl} alt="" />}
      <AvatarFallback>{initials(name)}</AvatarFallback>
    </Avatar>
  )
}
