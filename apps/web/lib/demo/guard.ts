/**
 * Demo mode renders the dashboard on made-up data, with no sign-in and no Convex
 * connection. It's for screenshots and design review, so it can never be on where
 * real people sign in. This file holds the rule; `next.config.ts` runs it at build
 * and start, `enabled.ts` runs it again in the browser bundle, and a test covers it.
 *
 * - `NEXT_PUBLIC_DEMO_MODE=1` turns it on.
 * - Any Vercel build or preview (`VERCEL`, `VERCEL_ENV`) refuses it, production or not.
 * - A production build or start (`NODE_ENV=production`) refuses it too, unless
 *   `NEXT_PUBLIC_DEMO_ALLOW_PRODUCTION=1` says it's a local `next build` check.
 */

export type DemoEnv = Record<string, string | undefined>

export const DEMO_FLAG = "NEXT_PUBLIC_DEMO_MODE"
export const DEMO_PRODUCTION_FLAG = "NEXT_PUBLIC_DEMO_ALLOW_PRODUCTION"

/** Whether the flag is set, whether or not it's allowed to be. */
export function demoModeRequested(env: DemoEnv) {
  return env[DEMO_FLAG] === "1"
}

/** Why demo mode can't run with this environment, or null when it's fine (or off). */
export function demoModeProblem(env: DemoEnv): string | null {
  if (!demoModeRequested(env)) return null
  if (env.VERCEL || env.VERCEL_ENV) {
    return `${DEMO_FLAG}=1 can't be used in a Vercel build or deployment (VERCEL_ENV=${env.VERCEL_ENV ?? "unset"}). Demo mode is for local screenshots only.`
  }
  if (env.NODE_ENV === "production" && env[DEMO_PRODUCTION_FLAG] !== "1") {
    return `${DEMO_FLAG}=1 can't be used in a production build or server (NODE_ENV=production). For a local \`next build\` check, also set ${DEMO_PRODUCTION_FLAG}=1.`
  }
  return null
}

/** Throws when demo mode is on where it must not be. */
export function assertDemoModeAllowed(env: DemoEnv) {
  const problem = demoModeProblem(env)
  if (problem) throw new Error(`Refusing to start: ${problem}`)
}
