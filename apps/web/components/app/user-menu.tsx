"use client"

import * as React from "react"
import { useQuery } from "convex/react"
import { useAuthActions } from "@convex-dev/auth/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import {
  BubbleChatAddIcon,
  Logout01Icon,
  ServerStack01Icon,
} from "@hugeicons/core-free-icons"
import Link from "next/link"
import { useRouter } from "next/navigation"

import { FeedbackDialog } from "@/components/app/feedback-dialog"
import { UserAvatar } from "@/components/app/guild-avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

export function UserMenu() {
  const me = useQuery(api.users.me)
  const { signOut } = useAuthActions()
  const router = useRouter()
  const [feedbackOpen, setFeedbackOpen] = React.useState(false)
  if (!me) return null

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon" aria-label="Account" />}
        >
          <UserAvatar
            name={me.name}
            avatarUrl={me.avatarUrl}
            className="size-7"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{me.name}</DropdownMenuLabel>
            <DropdownMenuItem render={<Link href="/servers" />}>
              <Icon icon={ServerStack01Icon} />
              Your servers
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setFeedbackOpen(true)}>
              <Icon icon={BubbleChatAddIcon} />
              Send feedback
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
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
