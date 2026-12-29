// Runs in the browser before the app starts. Starts loading PostHog when
// analytics is on (see lib/analytics); otherwise this does nothing.
import { initAnalytics } from "@/lib/analytics"

initAnalytics()
