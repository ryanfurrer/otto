#!/usr/bin/env node
// Writes demo fixtures for the backend functions the dashboard's pages call that have none.
// Usage: `pnpm demo:scaffold` (write) or `pnpm demo:scaffold --check` (write nothing, exit 1 when
// anything is missing, for CI). How it works and what to do with the stubs: docs/demo-mode.md.
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const WEB = path.join(ROOT, "apps", "web")
const BACKEND = path.join(ROOT, "packages", "backend")
const CONVEX = path.join(BACKEND, "convex")

const HELP = `pnpm demo:scaffold [--check]

Finds the backend functions the dashboard's pages call that have no demo fixture, and writes a typed
stub for each into apps/web/lib/demo/fixtures-scaffolded.ts. The data is made up from the function's
returns validator, else guessed from the schema table it reads, else a TODO that fails loudly.
It never changes an existing fixture, and running it twice changes nothing.

  --check   Write nothing. Print what is missing and exit 1 if anything is (for CI).`

const args = process.argv.slice(2)
if (args.includes("--help") || args.includes("-h")) {
  console.log(HELP)
  process.exit(0)
}
const unknown = args.filter((a) => a !== "--check")
if (unknown.length) {
  console.error(`demo:scaffold: unknown option ${unknown[0]}.\n\n${HELP}`)
  process.exit(1)
}

// The scaffold is TypeScript with relative imports, and so are the Convex modules. Vite reads both.
const { createServer } = createRequire(path.join(BACKEND, "package.json"))("vite")
const server = await createServer({
  root: ROOT,
  configFile: false,
  appType: "custom",
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true },
})

let result
try {
  const { scaffoldDemo, functionSource } = await server.ssrLoadModule(path.join(WEB, "lib", "demo", "scaffold.ts"))

  const backend = []
  const loadProblems = []
  const modules = fs
    .readdirSync(CONVEX)
    .filter((f) => f.endsWith(".ts") && !/\.(test|setup)\.ts$|\.d\.ts$/.test(f) && !["schema.ts", "convex.config.ts", "auth.config.ts", "http.ts", "crons.ts"].includes(f))
  for (const file of modules) {
    const module = file.replace(/\.ts$/, "")
    let exports
    try {
      exports = await server.ssrLoadModule(path.join(CONVEX, file))
    } catch (error) {
      loadProblems.push(`packages/backend/convex/${file} wouldn't load (${error instanceof Error ? error.message.split("\n")[0] : error}), so its functions can't be checked.`)
      continue
    }
    const text = fs.readFileSync(path.join(CONVEX, file), "utf8")
    for (const [name, fn] of Object.entries(exports)) {
      const kind = fn?.isQuery ? "query" : fn?.isMutation ? "mutation" : fn?.isAction ? "action" : null
      if (!kind || !fn.isPublic) continue
      const returns = JSON.parse(fn.exportReturns())
      backend.push({ name: `${module}:${name}`, kind, returns, source: functionSource(text, name) })
    }
  }

  let tables = {}
  try {
    const schema = (await server.ssrLoadModule(path.join(CONVEX, "schema.ts"))).default
    tables = Object.fromEntries(Object.entries(schema.tables).map(([name, table]) => [name, JSON.parse(JSON.stringify(table.validator.json))]))
  } catch (error) {
    loadProblems.push(`packages/backend/convex/schema.ts wouldn't load (${error instanceof Error ? error.message.split("\n")[0] : error}), so data can't be guessed from tables.`)
  }

  result = scaffoldDemo({ webDir: WEB, backend, tables, check: args.includes("--check"), loadProblems })
} finally {
  await server.close()
}

if (result.wrote) {
  // Same style as the rest of the fixtures. Only after a write, so a second run changes nothing.
  const file = path.join(WEB, "lib", "demo", "fixtures-scaffolded.ts")
  try {
    const fromWeb = createRequire(path.join(WEB, "package.json"))
    const prettier = fromWeb("prettier")
    const options = (await prettier.resolveConfig(file)) ?? {}
    // Plugins are looked up from the folder the command runs in, so give their paths.
    options.plugins = (options.plugins ?? []).map((p) => (typeof p === "string" ? fromWeb.resolve(p) : p))
    fs.writeFileSync(file, await prettier.format(fs.readFileSync(file, "utf8"), { ...options, filepath: file }))
  } catch (error) {
    console.warn(`(Couldn't format ${path.relative(ROOT, file)}: ${error instanceof Error ? error.message : error}. Run pnpm --filter web format.)`)
  }
}

console.log(result.report)
process.exit(result.exitCode)
