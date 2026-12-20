/**
 * Fixtures written by `pnpm demo:scaffold`: a stub for every backend function a page calls that
 * had none. Edit them here, or move them into fixtures.ts once they're real. The scaffold never
 * changes or removes a fixture that exists. See docs/demo-mode.md.
 */

import { api } from "@repo/backend/convex/_generated/api"
import { action, DemoError } from "./registry"

export {} // demo:scaffold placeholder

// ---- stubs written by `pnpm demo:scaffold` go below ----

// soundboard:list: the sounds a tracker can count. The server's own come first, then Discord's.
action(api.soundboard.list, () => [
  { id: "1000000000000000701", name: "airhorn", emoji: "📣", server: true },
  { id: "1000000000000000702", name: "sad trombone", emoji: "🎺", server: true },
  { id: "1000000000000000703", name: "rimshot", server: true },
  { id: "1", name: "quack", emoji: "🦆", server: false },
  { id: "2", name: "wow", emoji: "😮", server: false },
])
