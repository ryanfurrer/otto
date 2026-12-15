import { ConvexError } from "convex/values"

/** A message fit for a toast, from anything a Convex call threw. */
export function errorMessage(error: unknown): string {
  if (error instanceof ConvexError) {
    const data = error.data as { message?: string } | string
    if (typeof data === "string") return data
    if (data?.message) return data.message
  }
  console.error(error)
  return "Something went wrong. Please try again."
}

export function errorCode(error: unknown): string | undefined {
  if (error instanceof ConvexError) {
    return (error.data as { code?: string })?.code
  }
  return undefined
}
