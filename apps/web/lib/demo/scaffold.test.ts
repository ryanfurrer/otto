import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { describe, expect, it } from "vitest"

import { addStubs, fakeData, scaffoldDemo, STUB_FILE, STUB_FILE_START, stubFor, type BackendFunction } from "./scaffold"

const THINGS_TABLE = {
  type: "object",
  value: {
    guildId: { fieldType: { type: "string" }, optional: false },
    name: { fieldType: { type: "string" }, optional: false },
    ownerEmail: { fieldType: { type: "string" }, optional: true },
    count: { fieldType: { type: "number" }, optional: false },
    kind: {
      fieldType: {
        type: "union",
        value: [
          { type: "literal", value: "a" },
          { type: "literal", value: "b" },
        ],
      },
      optional: false,
    },
  },
}

const BACKEND: BackendFunction[] = [
  { name: "things:old", kind: "query", returns: null, source: "" },
  { name: "things:list", kind: "query", returns: null, source: 'return await ctx.db.query("things").collect()' },
  { name: "things:count", kind: "query", returns: { type: "number" }, source: "" },
  {
    name: "things:noticeBanner",
    kind: "query",
    returns: {
      type: "union",
      value: [
        { type: "null" },
        { type: "object", value: { text: { fieldType: { type: "string" }, optional: false } } },
      ],
    },
    source: "",
  },
  { name: "things:rename", kind: "mutation", returns: null, source: "" },
  { name: "things:add", kind: "mutation", returns: { type: "id", tableName: "things" }, source: "" },
]

/** A made-up dashboard: a page that calls some functions, and a fixtures file that covers one of them. */
function tempWeb(calls: string[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "otto-scaffold-"))
  fs.mkdirSync(path.join(dir, "app"), { recursive: true })
  fs.mkdirSync(path.join(dir, "lib", "demo"), { recursive: true })
  fs.writeFileSync(path.join(dir, "app", "page.tsx"), `${calls.map((c) => `useQuery(${c})`).join("\n")}\n`)
  fs.writeFileSync(
    path.join(dir, "lib", "demo", "fixtures.ts"),
    "query(api.things.old, () => [1, 2, 3])\n\nquery(api.things.world, (args, world) => world.things)\n"
  )
  fs.writeFileSync(path.join(dir, "lib", "demo", STUB_FILE), STUB_FILE_START)
  return dir
}
const read = (dir: string, ...file: string[]) => fs.readFileSync(path.join(dir, ...file), "utf8")
const run = (dir: string, extra: object = {}) =>
  scaffoldDemo({ webDir: dir, backend: BACKEND, tables: { things: THINGS_TABLE }, ...extra })

describe("demo:scaffold", () => {
  it("writes a stub for a new query a page calls, from the table it reads", () => {
    const dir = tempWeb(["api.things.old", "api.things.list"])
    const result = run(dir)
    expect(result.missing).toEqual(["things:list"])
    expect(result.wrote).toBe(true)
    const stubs = read(dir, "lib", "demo", STUB_FILE)
    expect(stubs).toContain("query(api.things.list,")
    expect(stubs).toContain('name: "Mira Vale"')
    expect(stubs).toContain('"a" as const')
    expect(stubs).toContain("as never")
    expect(stubs).toContain('import { query } from "./registry"')
    expect(stubs).toContain('import type { Id } from "@repo/backend/convex/_generated/dataModel"')
    expect(result.report).toContain("Added a stub: things:list")
    expect(result.needsHuman.join("\n")).toContain('guessed from the "things" table')
    expect(result.exitCode).toBe(0)
  })

  it("treats a commented-out fixture as missing", () => {
    const dir = tempWeb(["api.things.old"])
    fs.writeFileSync(
      path.join(dir, "lib", "demo", "fixtures.ts"),
      "// query(api.things.old, () => [])\n/* query(api.things.other, () => []) */\n"
    )
    expect(run(dir, { check: true }).missing).toEqual(["things:old"])
  })

  it("makes data from a returns validator, and prefers the full member of a union", () => {
    const dir = tempWeb(["api.things.count", "api.things.noticeBanner", "api.things.add"])
    run(dir)
    const stubs = read(dir, "lib", "demo", STUB_FILE)
    expect(stubs).toContain("query(api.things.count, () => 12)")
    expect(stubs).toMatch(/query\(api\.things\.noticeBanner, \(\) => \(\{\s*text: "[^"]+",?\s*\}\)\)/)
    expect(stubs).toContain('"demo_things_1" as Id<"things">')
    expect(stubs).toContain("mutation(api.things.add,")
  })

  it("writes a TODO that typechecks and fails loudly when there is nothing to make data from", () => {
    const dir = tempWeb(["api.things.rename"])
    const result = run(dir)
    const stubs = read(dir, "lib", "demo", STUB_FILE)
    expect(stubs).toMatch(/mutation\(api\.things\.rename, \(\) => \{\s*throw new DemoError\(\s*"TODO/)
    expect(stubs).toContain('import { mutation, DemoError } from "./registry"')
    expect(result.needsHuman.join("\n")).toContain("things:rename: TODO stub")
  })

  it("reminds about a scenario for a query that looks like a state worth showing", () => {
    const dir = tempWeb(["api.things.noticeBanner", "api.things.count"])
    const result = run(dir)
    const stubs = read(dir, "lib", "demo", STUB_FILE)
    expect(stubs).toContain("// SCENARIO? This looks like a state worth showing")
    expect(stubs.match(/SCENARIO\?/g)).toHaveLength(1)
    expect(result.report).toContain("a state worth a scenario")
    expect(result.report).toContain("things:noticeBanner")
  })

  it("lists the queries no scenario changes, the new stubs included", () => {
    const dir = tempWeb(["api.things.old", "api.things.world", "api.things.count"])
    const { report } = run(dir)
    expect(report).toMatch(/Queries no scenario changes[^:]*: things:count, things:old\./)
  })

  it("is idempotent: a second run changes nothing", () => {
    const dir = tempWeb(["api.things.list", "api.things.rename", "api.things.count"])
    run(dir)
    const first = read(dir, "lib", "demo", STUB_FILE)
    const second = run(dir)
    expect(second.wrote).toBe(false)
    expect(second.missing).toEqual([])
    expect(second.exitCode).toBe(0)
    expect(read(dir, "lib", "demo", STUB_FILE)).toBe(first)
    expect(second.report).toContain("Every backend function a page calls has a fixture.")
  })

  it("never changes an existing fixture", () => {
    const dir = tempWeb(["api.things.old", "api.things.list"])
    const before = read(dir, "lib", "demo", "fixtures.ts")
    run(dir)
    expect(read(dir, "lib", "demo", "fixtures.ts")).toBe(before)
    expect(read(dir, "lib", "demo", STUB_FILE)).not.toContain("things.old")
    // A stub someone has edited stays as they left it.
    const file = path.join(dir, "lib", "demo", STUB_FILE)
    fs.writeFileSync(
      file,
      read(dir, "lib", "demo", STUB_FILE).replace(
        /query\(api\.things\.list[\s\S]*$/,
        "query(api.things.list, () => [])\n"
      )
    )
    run(dir)
    expect(read(dir, "lib", "demo", STUB_FILE)).toContain("query(api.things.list, () => [])")
  })

  it("--check writes nothing and fails while anything is missing", () => {
    const dir = tempWeb(["api.things.list"])
    const result = run(dir, { check: true })
    expect(result.exitCode).toBe(1)
    expect(result.wrote).toBe(false)
    expect(read(dir, "lib", "demo", STUB_FILE)).toBe(STUB_FILE_START)
    expect(result.report).toContain("Missing a fixture: things:list")
    run(dir)
    expect(run(dir, { check: true }).exitCode).toBe(0)
  })

  it("fails for a function the backend doesn't have, and for a module that wouldn't load", () => {
    const dir = tempWeb(["api.things.nothing"])
    const result = run(dir, { loadProblems: ["things.ts wouldn't load"] })
    expect(result.exitCode).toBe(1)
    expect(result.needsHuman.join("\n")).toContain(
      "things:nothing: a page calls it, but the backend has no public function"
    )
    expect(result.needsHuman).toContain("things.ts wouldn't load")
  })

  it("says so when a page has a dynamic segment with no demo value", () => {
    const dir = tempWeb([])
    fs.mkdirSync(path.join(dir, "app", "things", "[thingId]"), { recursive: true })
    fs.writeFileSync(
      path.join(dir, "app", "things", "[thingId]", "page.tsx"),
      "export default function P() { return null }\n"
    )
    const result = run(dir)
    expect(result.exitCode).toBe(1)
    expect(result.needsHuman.join("\n")).toContain("[thingId]")
  })

  it("doesn't scaffold what needs no fixture", () => {
    const dir = tempWeb(["api.auth.signOut", "api.agent.close"])
    expect(run(dir).missing).toEqual([])
  })
})

describe("fake data", () => {
  const gen = () => ({ imports: new Set<string>() })

  it("uses made-up names and demo ids, never a real-looking email or link", () => {
    const code = fakeData(THINGS_TABLE, "things", gen())
    expect(code).toContain("guildId: DEMO_IDS.guild")
    expect(code).not.toMatch(/@(?!demo\.invalid)/)
    expect(fakeData({ type: "string" }, "ownerEmail", gen())).toBe('"mira@demo.invalid"')
    expect(fakeData({ type: "string" }, "inviteUrl", gen())).toBe('"https://demo.invalid/example"')
    expect(fakeData({ type: "string" }, "guildName", gen())).toBe('"Demo Server"')
  })

  it("covers records, arrays, ids and literal unions", () => {
    const g = gen()
    expect(fakeData({ type: "array", value: { type: "boolean" } }, "flags", g)).toBe("[true]")
    expect(
      fakeData({ type: "record", keys: { type: "string" }, values: { fieldType: { type: "number" } } }, "byDay", g)
    ).toBe('{ "demo": 3 }')
    expect(fakeData({ type: "id", tableName: "users" }, "userId", g)).toBe('"demo_users_1" as Id<"users">')
    expect(g.imports.has("Id")).toBe(true)
    expect(
      fakeData(
        {
          type: "union",
          value: [
            { type: "literal", value: "x" },
            { type: "literal", value: "y" },
          ],
        },
        "kind",
        g
      )
    ).toBe('"x" as const')
  })

  it("makes a stub that names the backend function in its comment", () => {
    const stub = stubFor(BACKEND[3], {})
    expect(addStubs(STUB_FILE_START, [stub])).toContain(
      "// things:noticeBanner (query): data made up from its `returns` validator."
    )
  })
})
