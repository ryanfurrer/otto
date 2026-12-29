import fs from "node:fs"
import path from "node:path"

/**
 * What the dashboard's pages call, and what the demo has a fixture for. Read by
 * `fixtures.test.ts` (which fails on a gap) and `scaffold.ts` (which fills it). Node only.
 */

/**
 * Backend functions the pages call that need no fixture, and why. Everything else a page
 * calls must have one in a fixtures file, so a new query without a fixture fails in CI
 * and not as a broken screenshot.
 */
export const SIGN_IN_ONLY = [
  // The auth provider runs these over HTTP, and demo mode is always signed in or out from the start.
  "auth:refreshSession",
  "auth:signOut",
]
/** Mutations that do nothing in the demo: the page works the same, and nothing on screen depends on them. */
export const MUTATIONS_THAT_DO_NOTHING = [
  "agent:close",
  "agent:markSaved",
  "agent:reply",
  "guildData:restoreData",
  "staff:remove",
  "staff:retryFeedback",
  "staff:setAiBudget",
  "staff:setAiChoice",
  "staff:setLimit",
  "staff:setRole",
]
/** Actions that need no fixture: the pages call them for a side effect and show nothing from the answer. */
export const ACTIONS_THAT_DO_NOTHING = ["autoSummaries:runNow", "guildData:removeOtto"]

export const NEEDS_NO_FIXTURE = [...SIGN_IN_ONLY, ...MUTATIONS_THAT_DO_NOTHING, ...ACTIONS_THAT_DO_NOTHING]

/** The files fixtures live in (inside `lib/demo`). `fixtures-scaffolded.ts` is where `pnpm demo:scaffold` writes. */
export const FIXTURE_FILES = ["fixtures.ts", "fixtures-staff.ts", "fixtures-scaffolded.ts"]

export function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory())
      return entry.name === "node_modules" || entry.name === ".next" || full.endsWith(path.join("lib", "demo"))
        ? []
        : sourceFiles(full)
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [full] : []
  })
}

/** Every backend function the dashboard's code refers to, as "module:name". */
export function usedFunctions(webDir: string): string[] {
  const used = new Set<string>()
  for (const dir of ["app", "components", "lib", "hooks"]) {
    const root = path.join(webDir, dir)
    if (!fs.existsSync(root)) continue
    for (const file of sourceFiles(root)) {
      for (const [, module, name] of fs.readFileSync(file, "utf8").matchAll(/\bapi\.([a-zA-Z]+)\.([a-zA-Z]+)\b/g))
        used.add(`${module}:${name}`)
    }
  }
  return [...used].sort()
}

export type FixtureKind = "query" | "mutation" | "action"
const REGISTRATION = /\b(query|mutation|action)\(\s*api\.([a-zA-Z]+)\.([a-zA-Z]+)\b/g

/** Source without comments, so a fixture that's commented out doesn't count as one. */
export function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "")
}

/** The text of each fixtures file that exists (comments left out), with its name. */
export function fixtureSources(webDir: string): { file: string; text: string }[] {
  const dir = path.join(webDir, "lib", "demo")
  return FIXTURE_FILES.filter((f) => fs.existsSync(path.join(dir, f))).map((file) => ({
    file,
    text: withoutComments(fs.readFileSync(path.join(dir, file), "utf8")),
  }))
}

/** The functions that have a fixture, as "module:name", read from the source (the tests check the real registry). */
export function fixturedFunctions(webDir: string): Map<string, FixtureKind> {
  const found = new Map<string, FixtureKind>()
  for (const { text } of fixtureSources(webDir)) {
    for (const [, kind, module, name] of text.matchAll(REGISTRATION))
      found.set(`${module}:${name}`, kind as FixtureKind)
  }
  return found
}

/**
 * Query fixtures that never read the demo world, so no scenario can change what they return.
 * (A fixture reads the world through its second argument.) Worth a look when a design needs
 * the data empty, full or broken.
 */
export function queriesNoScenarioChanges(webDir: string): string[] {
  const names: string[] = []
  for (const { text } of fixtureSources(webDir)) {
    const starts = [...text.matchAll(REGISTRATION)]
    starts.forEach((match, i) => {
      if (match[1] !== "query") return
      const end = starts[i + 1]?.index ?? text.length
      const body = text.slice(match.index, end)
      if (!/\bworld\b/.test(body)) names.push(`${match[2]}:${match[3]}`)
    })
  }
  return names.sort()
}
