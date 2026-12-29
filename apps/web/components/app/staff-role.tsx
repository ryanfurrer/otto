"use client"

import type * as React from "react"
import { useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

export type StaffRole = "viewer" | "editor" | "admin" | "owner"
/** The roles admins and the owner give out. The owner's own role comes from the deployment. */
export type GivenRole = Exclude<StaffRole, "owner">

export const ROLE_LABELS: Record<StaffRole, string> = {
  viewer: "Viewer",
  editor: "Editor",
  admin: "Admin",
  owner: "Owner",
}

/** What each role can do, in a few words, for the role picker and the People page. */
export const ROLE_HELP: Record<StaffRole, string> = {
  viewer: "Sees everything in the staff area and changes nothing.",
  editor:
    "Sees everything in the staff area, changes limits, retries feedback, reviews Not useful answers and files issues.",
  admin:
    "Does what editors do, and adds and removes staff, makes setup codes and changes roles, except the owner's and their own.",
  owner: "Does what admins do, picks AI models and the budget, and skips limits.",
}

/**
 * The signed-in person's role in the staff area, and what it lets them do. `undefined` while it loads, so
 * controls stay as they were rather than flashing off. The backend checks every change too.
 */
export function useStaffRole() {
  const status = useQuery(api.staff.status)
  return {
    role: status?.role,
    /** Viewers can't; everyone else can. True while loading. */
    canChange: status?.canChange ?? true,
    /** Admins and the owner. */
    managesStaff: status?.managesStaff ?? false,
  }
}

/**
 * Says why a control is off. A disabled control doesn't get hover or focus, so a wrapper carries the
 * tooltip, and it's focusable so keyboard users hear it too. With no `reason`, the control shows as it is.
 */
export function DisabledReason({
  reason,
  className,
  children,
}: {
  reason: string | null
  className?: string
  children: React.ReactNode
}) {
  if (!reason) return children
  return (
    <Tooltip>
      <TooltipTrigger render={<span tabIndex={0} className={cn("inline-flex", className)} />}>
        {children}
      </TooltipTrigger>
      <TooltipContent className="max-w-64">{reason}</TooltipContent>
    </Tooltip>
  )
}
