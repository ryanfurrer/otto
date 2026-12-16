"use client"

import * as React from "react"
import { useQuery } from "convex/react"
import { useAuthActions } from "@convex-dev/auth/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import { BubbleChatAddIcon, Logout01Icon } from "@hugeicons/core-free-icons"
import { useRouter } from "next/navigation"

import { FeedbackDialog } from "@/components/app/feedback-dialog"
import { UserAvatar } from "@/components/app/guild-avatar"
import { MODE_HOME, MODE_LABEL, type Mode } from "@/components/app/mode"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

/**
 * The account menu at the top right: switch between Admin and Member mode,
 * send feedback, sign out. `mode` is the page's mode; pages outside both
 * (like the home page) leave it out and the menu shows the last one used.
 */
export function UserMenu({ mode }: { mode?: Mode }) {
  const me = useQuery(api.users.me)
  const { signOut } = useAuthActions()
  const router = useRouter()
  const [feedbackOpen, setFeedbackOpen] = React.useState(false)
  if (!me) return null
  const current = mode ?? me.mode ?? "manage"

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Account" />}>
          <UserAvatar name={me.name} avatarUrl={me.avatarUrl} className="size-7" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{me.name}</DropdownMenuLabel>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel className="text-xs text-muted-foreground">Mode</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={current}
              onValueChange={(value) => {
                const next = value as Mode
                if (next !== mode) router.push(MODE_HOME[next])
              }}
            >
              {(["manage", "member"] as const).map((m) => (
                <DropdownMenuRadioItem key={m} value={m}>
                  <span className="flex flex-col">
                    {MODE_LABEL[m]}
                    <span className="text-xs text-muted-foreground">
                      {m === "manage" ? "Servers you manage" : "Your stats and saves"}
                    </span>
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => setFeedbackOpen(true)}>
              <Icon icon={BubbleChatAddIcon} />
              Send feedback
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={async () => {
                await signOut()
                router.push("/")
              }}
            >
              <Icon icon={Logout01Icon} />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />
    </>
  )
}
