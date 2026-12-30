import { sendException } from "@repo/backend/convex/lib/errorReport"

import { ANALYTICS_ENABLED, POSTHOG_HOST, POSTHOG_PROJECT_TOKEN } from "@/lib/analytics/config"

/** reportError (lib/analytics) for code that runs on the server. `context` is fixed text: never names or ids. */
export async function reportServerError(context: string, error: unknown) {
  console.error(context, error)
  if (ANALYTICS_ENABLED)
    await sendException({ token: POSTHOG_PROJECT_TOKEN, host: POSTHOG_HOST }, "website", context, error)
}
