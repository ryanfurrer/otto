"use client"

import * as React from "react"
import { useQuery } from "convex/react"
import { useAuthActions } from "@convex-dev/auth/react"
import { api } from "@repo/backend/convex/_generated/api"
import { Icon } from "@/components/ui/icon"
import {
  BubbleChatAddIcon,
  Logout01Icon,
  PaintBoardIcon,
  ShieldUserIcon,
  UserSettings01Icon,
} from "@hugeicons/core-free-icons"
import { useTheme } from "next-themes"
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
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { track } from "@/lib/analytics"

/**
 * The account menu at the top right, the same in every mode: Account settings,
 * the theme, send feedback, sign out, and the Otto staff area for staff. The
 * theme is saved to their account by ThemeSync, like the Appearance card in
 * Account settings. Admin and Member mode are the tabs at the top of the
 * sidebar.
 */
export function UserMenu() {
  const me = useQuery(api.users.me)
  const staff = useQuery(api.staff.status, me ? {} : "skip")
  const { signOut } = useAuthActions()
  const router = useRouter()
  const [feedbackOpen, setFeedbackOpen] = React.useState(false)
  const { theme, setTheme } = useTheme()
  if (!me) return null

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Open account menu" />}>
          <UserAvatar name={me.name} avatarUrl={me.avatarUrl} className="size-7" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{me.name}</DropdownMenuLabel>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem render={<Link href="/account" />}>
              <Icon icon={UserSettings01Icon} />
              Account settings
            </DropdownMenuItem>
            {staff && (
              <DropdownMenuItem render={<Link href="/staff" />}>
                <Icon icon={ShieldUserIcon} />
                Otto staff
              </DropdownMenuItem>
            )}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Icon icon={PaintBoardIcon} />
                Appearance
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={(value) => setTheme(value)}>
                  <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuItem onClick={() => setFeedbackOpen(true)}>
              <Icon icon={BubbleChatAddIcon} />
              Send feedback
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={async () => {
                await signOut()
                track("sign_out_completed", { from: "menu" })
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
