import { ConvexError } from "convex/values"

import { reportError } from "@/lib/analytics"

/** A message fit for a toast, from anything a Convex call threw. */
export function errorMessage(error: unknown): string {
  if (error instanceof ConvexError) {
    const data = error.data as { message?: string } | string
    if (typeof data === "string") return data
    if (data?.message) return data.message
  }
  reportError("Something went wrong for a user", error)
  return "Something went wrong. Please try again."
}

export function errorCode(error: unknown): string | undefined {
  if (error instanceof ConvexError) {
    return (error.data as { code?: string })?.code
  }
  return undefined
}
