import { assertDemoModeAllowed } from "./guard"

// These are read with the full `process.env.X` spelling so Next inlines them at build.
// With the flag unset, `DEMO_MODE` is the constant `false` and the demo code behind it
// is dropped from the bundle.
const env = {
  NEXT_PUBLIC_DEMO_MODE: process.env.NEXT_PUBLIC_DEMO_MODE,
  NEXT_PUBLIC_DEMO_ALLOW_PRODUCTION: process.env.NEXT_PUBLIC_DEMO_ALLOW_PRODUCTION,
  NODE_ENV: process.env.NODE_ENV,
}

if (env.NEXT_PUBLIC_DEMO_MODE === "1") assertDemoModeAllowed(env)

/** True when the dashboard runs on fixture data. Off by default. See `guard.ts`. */
export const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === "1"
