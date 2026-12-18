/**
 * Starts PostHog. Only loaded (with `import()`) when analytics is on, so
 * posthog-js isn't in the bundle anyone downloads otherwise. The options are
 * in options.ts.
 */
import posthog from "posthog-js"

import { POSTHOG_PROJECT_TOKEN } from "./config"
import { posthogOptions } from "./options"

export function startPostHog() {
  posthog.init(POSTHOG_PROJECT_TOKEN, posthogOptions(window.location.origin))
  return posthog
}
