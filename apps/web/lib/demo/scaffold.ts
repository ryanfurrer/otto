import fs from "node:fs"
import path from "node:path"

import { fixturedFunctions, NEEDS_NO_FIXTURE, queriesNoScenarioChanges, usedFunctions } from "./coverage"
import { deriveRoutes } from "./routes"

/**
 * `pnpm demo:scaffold`: finds the backend functions the pages call that have no fixture, and writes
 * a typed stub for each into `fixtures-scaffolded.ts`. The stub's data is made up from the function's
 * `returns` validator, else guessed from the schema table it reads, else it is a TODO that
 * typechecks and fails loudly. `scripts/demo-scaffold.mjs` loads the backend and calls `scaffoldDemo`.
 *
 * Everything that needs the Convex modules arrives as plain data (`BackendFunction`, `tables`), so
 * the tests run it on a made-up backend. Fake data only: invented names, "Demo Server", no real people.
 */

// ------------------------------------------------------------------ the backend, as data

export type BackendFunction = {
  /** "trackers:list" */
  name: string
  kind: "query" | "mutation" | "action"
  /** The `returns` validator as JSON (what `exportReturns()` prints), or null when there isn't one. */
  returns: unknown | null
  /** The function's source text, used to find the table it reads. */
  source: string
}
/** Each table's document validator as JSON (`schema.tables.x.validator.json`). */
export type SchemaTables = Record<string, unknown>

/** The text of one function's definition in its module's source. */
export function functionSource(moduleText: string, exportName: string): string {
  const start = moduleText.search(new RegExp(`export const ${exportName}\\s*=`))
  if (start === -1) return ""
  const rest = moduleText.slice(start + 1)
  const next = rest.search(/\nexport /)
  return next === -1 ? rest : rest.slice(0, next)
}

// ------------------------------------------------------------------ fake data

/** 2026-12-18, so dates in the stubs look like the demo's "now". */
const NOW = 1797552000000
const PEOPLE = ["Mira Vale", "Theo Marsh", "Juno Park", "Sol Okafor", "Ines Calder"]
const IMAGE = "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA="

type Json = { type: string; [key: string]: unknown }
type Gen = { imports: Set<string>; table?: string }

const quote = (text: string) => JSON.stringify(text)
const key = (name: string) => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : quote(name))
const indent = (code: string, by: string) => code.replaceAll("\n", `\n${by}`)

/** Made-up text for a string field, from what the field is called. */
export function fakeString(name: string, gen: Gen): string {
  const n = name.toLowerCase()
  // `name` means different things in different tables.
  if (/^(name|title)$/.test(n) && gen.table) {
    if (/guild|server/i.test(gen.table)) return quote("Demo Server")
    if (/tracker/i.test(gen.table)) return quote("Kudos")
  }
  if (n === "guildid") return (gen.imports.add("DEMO_IDS"), "DEMO_IDS.guild")
  if (/^(user|author|owner|viewer|member|actor|target|creator)id$/.test(n))
    return (gen.imports.add("DEMO_IDS"), "DEMO_IDS.viewer")
  if (/id$/.test(n)) return quote("1000000000000000200")
  if (/email/.test(n)) return quote("mira@demo.invalid")
  if (/(avatar|icon|image|picture|banner|logo)/.test(n)) return quote(IMAGE)
  if (/(url|link|href)/.test(n)) return quote("https://demo.invalid/example")
  if (/(guild|server)name|^guild$|^server$/.test(n)) return quote("Demo Server")
  if (/(user|member|author|owner|person|display|actor|creator)name|^(name|nickname|username|handle)$/.test(n))
    return quote(PEOPLE[0])
  if (/tracker/.test(n) && /(key|name)/.test(n)) return quote(/key/.test(n) ? "kudos" : "Kudos")
  if (/channel/.test(n)) return quote("general")
  if (/key$|slug$/.test(n)) return quote("demo-key")
  if (/emoji/.test(n)) return quote("🎉")
  if (/(date|day|bucket)/.test(n)) return quote("2026-12-14")
  if (/timezone/.test(n)) return quote("America/Chicago")
  if (/(content|message|text|body|description|summary|reason|detail|note|title|label)/.test(n))
    return quote("A short made-up message for the demo.")
  return quote(`Demo ${name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase() || "text"}`)
}

function fakeNumber(name: string): string {
  const n = name.toLowerCase()
  if (n === "_creationtime" || /(at|time|timestamp|until|since)$/.test(n)) return String(NOW)
  if (/(hour)$/.test(n)) return "9"
  if (/(percent|ratio|rate)$/.test(n)) return "0.5"
  if (/(count|total|points|score|max|limit|used|n|num|number|messages|cost)$/.test(n)) return "12"
  return "3"
}

/** TypeScript code for made-up data that fits a Convex validator (as JSON). `name` is the field it's for. */
export function fakeData(validator: unknown, name: string, gen: Gen): string {
  const j = validator as Json
  switch (j.type) {
    case "null":
      return "null"
    case "any":
      return "null"
    case "boolean":
      return "true"
    case "number":
      return fakeNumber(name)
    case "bigint":
      return "0n"
    case "bytes":
      return "new ArrayBuffer(0)"
    case "string":
      return fakeString(name, gen)
    case "literal":
      // `as const`, so a literal in a union isn't widened to string.
      return `${typeof j.value === "string" ? quote(j.value) : String(j.value)} as const`
    case "id":
      return (gen.imports.add("Id"), `${quote(`demo_${j.tableName}_1`)} as Id<${quote(String(j.tableName))}>`)
    case "array":
      return `[${indent(fakeData(j.value, name, gen), "")}]`
    case "record": {
      const values = (j.values as { fieldType: unknown }).fieldType
      return `{ ${quote("demo")}: ${fakeData(values, name, gen)} }`
    }
    case "object": {
      const fields = Object.entries(j.value as Record<string, { fieldType: unknown }>)
      if (fields.length === 0) return "{}"
      const lines = fields.map(([field, { fieldType }]) => `${key(field)}: ${fakeData(fieldType, field, gen)},`)
      return `{\n  ${indent(lines.join("\n"), "  ")}\n}`
    }
    case "union": {
      const members = j.value as Json[]
      // The most useful member to look at: not null, and the fullest object.
      const best = members.find((m) => m.type !== "null") ?? members[0]
      return fakeData(best, name, gen)
    }
    default:
      return "null"
  }
}

// ------------------------------------------------------------------ one stub

export type Stub = {
  name: string
  kind: BackendFunction["kind"]
  /** Where the data came from. "todo" and "schema" need a human to look. */
  how: "returns" | "schema" | "todo"
  code: string
  imports: Set<string>
  /** The query looks like a state worth a scenario (notices, limits, banners). */
  scenario: boolean
  /** The table it was guessed from. */
  table?: string
}

/** Words in a function's name or the table it reads that suggest a design wants it in more than one state. */
const SCENARIO_WORDS = /notice|notification|limit|banner|problem|failure|permission|alert|quota|budget|warning|unread/i

const apiRef = (name: string) => `api.${name.replace(":", ".")}`

function docValidator(table: unknown): Json {
  const object = table as Json
  return {
    type: "object",
    value: {
      _id: { fieldType: { type: "id", tableName: "TABLE" }, optional: false },
      _creationTime: { fieldType: { type: "number" }, optional: false },
      ...(object.value as object),
    },
  }
}

/** The table a function reads, from `ctx.db.query("table")` in its source. */
export function tableRead(source: string, tables: SchemaTables): string | undefined {
  for (const [, table] of source.matchAll(/\.query\(\s*["'](\w+)["']\s*\)/g)) if (table in tables) return table
  for (const [, table] of source.matchAll(/\.insert\(\s*["'](\w+)["']/g)) if (table in tables) return table
  return undefined
}

function guessFromTable(fn: BackendFunction, table: string, tables: SchemaTables, gen: Gen): string {
  gen.table = table
  const doc = JSON.parse(JSON.stringify(docValidator(tables[table])).replaceAll('"TABLE"', quote(table)))
  const one = fakeData(doc, table, gen)
  if (/\.paginate\(/.test(fn.source)) return `{ page: [${one}], isDone: true, continueCursor: "" }`
  if (/\.(collect|take)\(/.test(fn.source)) return `[${one}]`
  return one
}

export function stubFor(fn: BackendFunction, tables: SchemaTables): Stub {
  const gen: Gen = { imports: new Set(["api", fn.kind]) }
  const table = tableRead(fn.source, tables)
  const scenario = fn.kind === "query" && SCENARIO_WORDS.test(`${fn.name} ${table ?? ""}`)
  const base = { name: fn.name, kind: fn.kind, imports: gen.imports, scenario }
  if (fn.returns !== null && fn.returns !== undefined) {
    const code = fakeData(fn.returns, fn.name.split(":")[1], gen)
    return { ...base, how: "returns", code: `() => ${code.startsWith("{") ? `(${code})` : code}` }
  }
  if (table && fn.kind === "query") {
    const code = guessFromTable(fn, table, tables, gen)
    return {
      ...base,
      how: "schema",
      table,
      code: `() =>\n  // The shape is a guess, so it isn't type checked. Compare it with what the page shows.\n  ${code.startsWith("{") ? `(${indent(code, "  ")})` : indent(code, "  ")} as never`,
    }
  }
  gen.imports.add("DemoError")
  const what = `${fn.kind} ${fn.name}`
  return {
    ...base,
    how: "todo",
    code: `() => {\n  throw new DemoError(\n    ${quote(`TODO: write the fixture for the ${what}, in apps/web/lib/demo/fixtures-scaffolded.ts (or move it to fixtures.ts).`)}\n  )\n}`,
  }
}

/** The stub as source text, with a comment that says where its data came from. */
export function renderStub(stub: Stub): string {
  const how = {
    returns: "data made up from its `returns` validator",
    schema: `data guessed from the "${stub.table}" table: check it`,
    todo: "no validator or table to make data from: write it by hand",
  }[stub.how]
  const lines = [`// ${stub.name} (${stub.kind}): ${how}.`]
  if (stub.scenario) {
    lines.push(
      "// SCENARIO? This looks like a state worth showing (notices, limits, banners). To show it in a scenario:",
      "// add the scenario to DEMO_SCENARIOS (ids.ts), change the world for it in createWorld (world.ts),",
      '// and read the world here: ({ guildId }, world) => ... (docs/demo-mode.md, "Add a scenario").'
    )
  }
  lines.push(`${stub.kind}(${apiRef(stub.name)}, ${stub.code})`)
  return lines.join("\n")
}

// ------------------------------------------------------------------ the stubs file

export const STUB_FILE = "fixtures-scaffolded.ts"
const PLACEHOLDER = "export {} // demo:scaffold placeholder"
const MARKER = "// ---- stubs written by `pnpm demo:scaffold` go below ----"

/** What the stubs file is before there are any stubs. */
export const STUB_FILE_START = `/**
 * Fixtures written by \`pnpm demo:scaffold\`: a stub for every backend function a page calls that
 * had none. Edit them here, or move them into fixtures.ts once they're real. The scaffold never
 * changes or removes a fixture that exists. See docs/demo-mode.md.
 */

${PLACEHOLDER}

${MARKER}
`

const IMPORTS: Record<string, { from: string; type?: boolean; name: string }> = {
  api: { from: "@repo/backend/convex/_generated/api", name: "api" },
  Id: { from: "@repo/backend/convex/_generated/dataModel", name: "Id", type: true },
  query: { from: "./registry", name: "query" },
  mutation: { from: "./registry", name: "mutation" },
  action: { from: "./registry", name: "action" },
  DemoError: { from: "./registry", name: "DemoError" },
  DEMO_IDS: { from: "./ids", name: "DEMO_IDS" },
}

/** Add `names` to the file's import lines, merging into a line from the same module when there is one. */
export function ensureImports(text: string, names: Iterable<string>): string {
  let out = text
  for (const wanted of names) {
    const spec = IMPORTS[wanted]
    if (!spec) continue
    const lines = out.split("\n")
    const has = lines.some(
      (l) => l.startsWith("import ") && new RegExp(`[{,\\s]${spec.name}[},\\s]`).test(l.replace(/from .*$/, ""))
    )
    if (has) continue
    const kind = spec.type ? "import type" : "import"
    const at = lines.findIndex((l) => l.startsWith(`${kind} {`) && l.includes(`from "${spec.from}"`))
    if (at >= 0) {
      lines[at] = lines[at].replace(
        /\{\s*([^}]*?)\s*\}/,
        (_, inside: string) => `{ ${[...inside.split(/\s*,\s*/).filter(Boolean), spec.name].join(", ")} }`
      )
      out = lines.join("\n")
    } else {
      const line = `${kind} { ${spec.name} } from "${spec.from}"`
      const rows = out.split("\n")
      const last = rows.map((l) => l.startsWith("import ")).lastIndexOf(true)
      if (last >= 0) rows.splice(last + 1, 0, line)
      else {
        // The first import goes under the file's opening comment.
        const end = rows.findIndex((l) => l.trim() === "*/")
        rows.splice(end + 1, 0, "", line)
      }
      out = rows.join("\n")
    }
  }
  return out
}

/** The stubs file with these stubs added at the end. Anything already in it is left as it is. */
export function addStubs(fileText: string, stubs: Stub[]): string {
  if (stubs.length === 0) return fileText
  let text = fileText.includes(MARKER) ? fileText : `${fileText.trimEnd()}\n\n${MARKER}\n`
  text = text.replace(`${PLACEHOLDER}\n\n`, "")
  text = `${text.trimEnd()}\n\n${stubs.map(renderStub).join("\n\n")}\n`
  return ensureImports(text, new Set(stubs.flatMap((s) => [...s.imports])))
}

// ------------------------------------------------------------------ the whole run

export type ScaffoldInput = {
  webDir: string
  backend: BackendFunction[]
  tables: SchemaTables
  /** Report what's missing and write nothing. */
  check?: boolean
  /** Problems loading the backend (a module that wouldn't load). Reported, and they fail `check`. */
  loadProblems?: string[]
}

export type ScaffoldResult = {
  /** Non-zero when `check` found anything missing, or something couldn't be done. */
  exitCode: 0 | 1
  /** Functions with no fixture (before this run). */
  missing: string[]
  added: Stub[]
  /** Things a person has to do: a TODO stub, a guessed shape, an unknown function, a route with no demo value. */
  needsHuman: string[]
  wrote: boolean
  report: string
}

export function scaffoldDemo(input: ScaffoldInput): ScaffoldResult {
  const { webDir, backend, tables, check = false, loadProblems = [] } = input
  const fixtured = fixturedFunctions(webDir)
  const missing = usedFunctions(webDir).filter((name) => !fixtured.has(name) && !NEEDS_NO_FIXTURE.includes(name))
  const byName = new Map(backend.map((f) => [f.name, f]))

  const needsHuman: string[] = [...loadProblems]
  const stubs: Stub[] = []
  for (const name of missing) {
    const fn = byName.get(name)
    if (!fn)
      needsHuman.push(
        `${name}: a page calls it, but the backend has no public function with that name (a typo, or its module didn't load).`
      )
    else stubs.push(stubFor(fn, tables))
  }

  try {
    deriveRoutes(webDir)
  } catch (error) {
    needsHuman.push(error instanceof Error ? error.message : String(error))
  }

  const file = path.join(webDir, "lib", "demo", STUB_FILE)
  let wrote = false
  if (!check && stubs.length > 0) {
    const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : STUB_FILE_START
    const after = addStubs(before, stubs)
    if (after !== before) {
      fs.writeFileSync(file, after)
      wrote = true
    }
  }
  for (const stub of stubs) {
    if (stub.how === "todo")
      needsHuman.push(
        `${stub.name}: TODO stub. It has no \`returns\` validator and no table to guess from, so write its data.`
      )
    if (stub.how === "schema")
      needsHuman.push(`${stub.name}: data guessed from the "${stub.table}" table. Check it against the page.`)
  }

  const lines: string[] = []
  const verb = check ? "Missing a fixture" : wrote ? "Added a stub" : "Missing a fixture"
  if (missing.length === 0) lines.push("Every backend function a page calls has a fixture.")
  for (const stub of stubs)
    lines.push(
      `${verb}: ${stub.name} (${stub.kind}, ${stub.how === "returns" ? "data from its returns validator" : stub.how === "schema" ? `guessed from the ${stub.table} table` : "TODO stub"})`
    )
  if (wrote)
    lines.push(
      `\nWrote ${stubs.length} stub${stubs.length === 1 ? "" : "s"} to apps/web/lib/demo/${STUB_FILE}. Look at each one, then run pnpm shots --check.`
    )
  if (check && missing.length > 0) lines.push("\nRun pnpm demo:scaffold to write them.")
  if (needsHuman.length) lines.push("", "Needs a person:", ...needsHuman.map((m) => `- ${m}`))
  const scenarioStubs = stubs.filter((s) => s.scenario).map((s) => s.name)
  if (scenarioStubs.length)
    lines.push(
      "",
      `These look like a state worth a scenario (notices, limits, banners): ${scenarioStubs.join(", ")}.`,
      `The stub says how: add a scenario (docs/demo-mode.md, "Add a scenario") so a design can show it.`
    )
  const fixed = queriesNoScenarioChanges(webDir)
  const noScenario = [...new Set([...stubs.filter((s) => s.kind === "query").map((s) => s.name), ...fixed])].sort()
  if (noScenario.length)
    lines.push(
      "",
      `Queries no scenario changes (they don't read the demo world), ${noScenario.length}: ${noScenario.join(", ")}.`,
      "If a design needs one of these empty, full or broken, put its data in the world (world.ts) and read it in the fixture."
    )

  const failed = needsHuman.some((m) => !/TODO stub|guessed from/.test(m)) || (check && missing.length > 0)
  return { exitCode: failed ? 1 : 0, missing, added: wrote ? stubs : [], needsHuman, wrote, report: lines.join("\n") }
}
