#!/usr/bin/env node
// Screenshots of the dashboard on demo data, and publishing them to a PR.
// Usage and options: docs/demo-mode.md, or run `pnpm shots --help`.
import { spawn, spawnSync } from "node:child_process"
import fs from "node:fs"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"

// Node 24 reads TypeScript that only has types stripped, and ids.ts has no imports.
import { DEMO_IDS, DEMO_SCENARIO_NAMES } from "../apps/web/lib/demo/ids.ts"
import { DEMO_ROUTES } from "../apps/web/lib/demo/routes.ts"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const WEB = path.join(ROOT, "apps", "web")
const SHOTS = path.join(ROOT, "shots")
/** Where `--publish` checks out the `pr-screenshots` branch. It's inside `shots/`, which git ignores. */
const PUBLISH_WORKTREE = path.join(SHOTS, ".pr-screenshots")
const REPO = "ryanfurrer/otto"
const GIT_IDENTITY = ["-c", "user.name=Ryan Furrer", "-c", "user.email=40150036+ryanfurrer@users.noreply.github.com"]

/** --no-sandbox and --disable-dev-shm-usage are for CI containers, where Chrome runs as root with a small /dev/shm. */
const BROWSER_ARGS = ["--no-sandbox", "--disable-dev-shm-usage", "--hide-scrollbars"]
const WIDTHS = { 1280: 800, 390: 844 }
const THEMES = ["dark", "light"]
/** The height of each slice of a very tall page (Chrome can't draw one image much taller than this). */
const SLICE = 6000
/** Pages up to this tall are shot by making the window that tall. Taller ones are shot in slices and stitched. */
const MAX_RESIZE = 6000
/** Hidden in every shot: Next's dev badge, and the "Add Otto" panel on /servers. */
const ALWAYS_HIDE = ["nextjs-portal", "#add-otto"]

const HELP = `pnpm shots <route>... [options]     Take screenshots of pages in demo mode.
pnpm shots --publish <pr> [options] Commit the shots to the pr-screenshots branch and put them in the PR's body.

Routes start with / (or not: on Git Bash, write g/{guild}/trackers, since it rewrites a leading /; "home" is /) and may use {guild}, {guild2}, {guild3} for the demo servers:
  pnpm shots /g/{guild} /g/{guild}/trackers /me

Each route makes dark-1280, light-1280, dark-390 and light-390, written to
shots/<name>/<slug>-<theme>-<width>.png (shots/ is not tracked by git).

Taking shots
  --name <name>       Folder under shots/. Default: the branch name.
  --scenario <name>   Demo state: ${DEMO_SCENARIO_NAMES.join(", ")}.
  --label <slug>      File name for the route (one route), instead of one made from the path.
  --click <selector>  Click this before shooting (repeat for several). "text=Save" clicks the button or link with that text.
  --type <css>=<text> Type this into the field the selector finds (repeat for several), after any --click. For a box like "Try a question".
  --wait-for <css>    Wait until this exists before shooting.
  --viewport-only     Just the window, not the whole page. Use it with --click for an open menu.
  --selector <css>    Crop to one element.
  --full              The whole page (the default). With --selector, shoots the page and not the element.
  --only <list>       Some of dark-1280, light-1280, dark-390, light-390 (comma separated).
  --scale <n>         Device pixel ratio. Default 1.
  --hide <css>        Hide more (repeat). Always hidden: ${ALWAYS_HIDE.join(", ")}.
  --port <n>          Dev server port. Default 3100. Never 3000.
  --url <origin>      Use a demo server that's already running instead of starting one.
  --serve             Just run the demo server (pnpm demo), so you can look around.
  --production        Build the dashboard (next build) and serve that, instead of next dev. Faster and steadier for
                      --check (CI uses it). It overwrites apps/web/.next. Add --no-build to serve a build you already made.

Checking
  --check             Open every page demo mode covers (found from apps/web/app) and fail on any error: a missing
                      fixture, a crash, a page that never finishes loading. Each page gets a second try. Takes no routes.

Publishing
  --publish <pr>      Needs gh and push access. Prints what it will do first with --dry-run.
  --note <text>       Line under the table. Default says the data is made up.
  --dry-run           Print the PR section and change nothing.

Chrome: set CHROME_PATH, or it's found in the usual places (Chrome, then Edge; /usr/bin/google-chrome on GitHub's
Ubuntu runners). No browser is downloaded.`

// ------------------------------------------------------------------ arguments

function parseArgs(argv) {
  const opts = { routes: [], click: [], type: [], hide: [], port: 3100, scale: 1 }
  const needsValue = new Set(["name", "scenario", "label", "click", "type", "wait-for", "selector", "only", "scale", "hide", "port", "url", "publish", "note"])
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg.startsWith("--")) {
      opts.routes.push(arg)
      continue
    }
    const key = arg.slice(2)
    if (!needsValue.has(key)) {
      opts[key.replace(/-(\w)/g, (_, c) => c.toUpperCase())] = true
      continue
    }
    const value = argv[++i]
    if (value === undefined) fail(`--${key} needs a value.`)
    if (key === "click" || key === "type" || key === "hide") opts[key].push(value)
    else opts[key.replace(/-(\w)/g, (_, c) => c.toUpperCase())] = value
  }
  opts.port = Number(opts.port)
  opts.scale = Number(opts.scale)
  return opts
}

function fail(message) {
  console.error(`shots: ${message}`)
  process.exit(1)
}

const run = (cmd, args, options = {}) => {
  const result = spawnSync(cmd, args, { encoding: "utf8", shell: false, ...options })
  if (result.error) fail(`${cmd} failed to start: ${result.error.message}`)
  return result
}
const git = (args, cwd = ROOT) => {
  const result = run("git", args, { cwd })
  if (result.status !== 0) fail(`git ${args.join(" ")} failed:\n${result.stderr || result.stdout}`)
  return result.stdout.trim()
}

const slugify = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
const branchName = () => slugify(git(["rev-parse", "--abbrev-ref", "HEAD"]))

/** Routes can be written without the leading slash (Git Bash rewrites one), and "home" means /. */
function normalizeRoute(route) {
  if (/^[A-Za-z]:[\\/]/.test(route)) fail(`"${route}" looks like Git Bash turned your route into a Windows path. Drop the leading slash (g/{guild}/trackers) or set MSYS_NO_PATHCONV=1.`)
  if (route === "home" || route === ".") return "/"
  return route.startsWith("/") ? route : `/${route}`
}

/** `/g/{guild}/trackers` becomes `/g/1000.../trackers`. */
function expandRoute(route) {
  return route
    .replaceAll("{guild}", DEMO_IDS.guild)
    .replaceAll("{guild2}", DEMO_IDS.guild2)
    .replaceAll("{guild3}", DEMO_IDS.guild3)
}

/** A file name for a route: `/g/{guild}/trackers` is `g-trackers`, `/` is `home`. */
function routeSlug(route) {
  const slug = slugify(route.replace(/\{guild\d?\}/g, "").replace(/[?#].*$/, ""))
  return slug || "home"
}

// ------------------------------------------------------------------ the dev server

const portOpen = (port) =>
  new Promise((resolve) => {
    const socket = net.connect({ port, host: "127.0.0.1" })
    socket.once("connect", () => (socket.destroy(), resolve(true)))
    socket.once("error", () => resolve(false))
  })

async function startServer(opts) {
  if (opts.url) return { origin: opts.url.replace(/\/$/, ""), stop: () => {} }
  if (opts.port === 3000) fail("Port 3000 is the real dashboard. Use another port (the default is 3100).")
  const origin = `http://localhost:${opts.port}`
  if (await portOpen(opts.port)) {
    console.log(`Using the server already running on ${origin}.`)
    return { origin, stop: () => {} }
  }
  const next = createRequire(path.join(WEB, "package.json")).resolve("next/dist/bin/next")
  const env = { ...process.env, NEXT_PUBLIC_DEMO_MODE: "1", NEXT_TELEMETRY_DISABLED: "1" }
  if (opts.production) {
    // A production build is refused in demo mode unless it says it's a local check (apps/web/lib/demo/guard.ts).
    env.NEXT_PUBLIC_DEMO_ALLOW_PRODUCTION = "1"
    if (!opts.noBuild) {
      console.log("Building the dashboard in demo mode (next build)...")
      const build = spawnSync(process.execPath, [next, "build"], { cwd: WEB, env, stdio: "inherit" })
      if (build.status !== 0) fail("next build failed.")
    } else if (!fs.existsSync(path.join(WEB, ".next", "BUILD_ID"))) {
      fail("--no-build needs a build to serve. Run pnpm shots --production once without it.")
    }
  }
  console.log(`Starting the dashboard in demo mode on ${origin}${opts.production ? " (production build)" : ""}...`)
  const child = spawn(process.execPath, [next, opts.production ? "start" : "dev", "-p", String(opts.port)], {
    cwd: WEB,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  })
  let log = ""
  child.stdout.on("data", (d) => (log += d))
  child.stderr.on("data", (d) => (log += d))
  const stop = () => {
    if (child.exitCode !== null) return
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"])
    else child.kill("SIGTERM")
  }
  process.on("exit", stop)
  const started = Date.now()
  while (Date.now() - started < 120_000) {
    if (child.exitCode !== null) fail(`The dev server stopped:\n${log}`)
    if (/Ready in/.test(log)) return { origin, stop }
    await new Promise((r) => setTimeout(r, 250))
  }
  stop()
  fail(`The dev server didn't start in two minutes:\n${log}`)
}

// ------------------------------------------------------------------ the browser

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    path.join(process.env.LOCALAPPDATA ?? "", "Google\\Chrome\\Application\\chrome.exe"),
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
  ]
  const found = candidates.find((p) => p && fs.existsSync(p))
  if (!found) fail("No Chrome or Edge found. Install one, or set CHROME_PATH to its executable.")
  return found
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Wait for data to land: no skeletons or spinners, fonts loaded, and the page's height holding still. */
async function settle(page, waitFor) {
  if (waitFor) await page.waitForSelector(waitFor, { timeout: 30_000 })
  const loaded = await page
    .waitForFunction(
      () => !document.querySelector('[data-slot="skeleton"], [data-slot="spinner"], [role="progressbar"]'),
      { timeout: 30_000 }
    )
    .then(() => true, () => false)
  if (!loaded) console.warn("  (skeletons were still showing after 30s)")
  await page.evaluate(() => document.fonts.ready)
  let last = -1
  for (let i = 0; i < 20; i++) {
    const height = await page.evaluate(() => document.documentElement.scrollHeight)
    if (height === last) break
    last = height
    await sleep(250)
  }
  await sleep(300)
  return loaded
}

async function setTheme(page, theme) {
  // Only the class and color scheme change. Saved settings and localStorage stay as they were.
  await page.evaluate((theme) => {
    const root = document.documentElement
    root.classList.remove("dark", "light")
    root.classList.add(theme)
    root.style.colorScheme = theme
  }, theme)
  await sleep(150)
}

async function clickThing(page, selector) {
  const text = selector.startsWith("text=") ? selector.slice(5) : null
  if (text) {
    const handle = await page.evaluateHandle((text) => {
      const wanted = text.trim().toLowerCase()
      return [...document.querySelectorAll("button, a, [role=button], [role=tab], [role=menuitem]")].find(
        (el) => el.textContent?.trim().toLowerCase() === wanted
      )
    }, text)
    const element = handle.asElement()
    if (!element) fail(`--click: nothing with the text "${text}".`)
    await element.click()
  } else {
    await page.waitForSelector(selector, { timeout: 15_000 }).catch(() => fail(`--click: nothing matches ${selector}.`))
    // The first match that's on screen (a page can hold a hidden copy, like a desktop and a phone one).
    let target = null
    for (const handle of await page.$$(selector)) {
      const box = await handle.boundingBox()
      if (box && box.width > 0 && box.height > 0) {
        target = handle
        break
      }
    }
    if (!target) fail(`--click: ${selector} matches, but nothing that's showing.`)
    await target.click()
  }
  await sleep(500)
}

/** "css=text": click the field the selector finds and type the text into it. */
async function typeThing(page, entry) {
  const at = entry.indexOf("=")
  if (at < 1) fail(`--type needs <css>=<text>, got "${entry}".`)
  const selector = entry.slice(0, at)
  await page.waitForSelector(selector, { timeout: 15_000 }).catch(() => fail(`--type: nothing matches ${selector}.`))
  await page.click(selector)
  await page.type(selector, entry.slice(at + 1))
  await sleep(300)
}

async function shoot(page, sharp, file, opts) {
  if (opts.selector && !opts.full) {
    const element = await page.$(opts.selector)
    if (!element) fail(`--selector: nothing matches ${opts.selector}.`)
    await element.screenshot({ path: file })
    return
  }
  if (opts.viewportOnly) {
    await page.screenshot({ path: file })
    return
  }
  const measure = () =>
    page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      height: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
    }))
  let { width, height } = await measure()
  if (height <= MAX_RESIZE) {
    // Make the window as tall as the page, so things sized to the window (the sidebar) fill it
    // and things stuck to the bottom (a toast, the Ask Otto link) sit at the bottom of the page.
    const original = page.viewport()
    for (let i = 0; i < 3; i++) {
      await page.setViewport({ ...original, height: Math.max(height, original.height) })
      await sleep(150)
      const next = await measure()
      if (next.height === height) break
      height = next.height
    }
    await page.screenshot({ path: file })
    await page.setViewport(original)
    return
  }
  const slices = []
  for (let y = 0; y < height; y += SLICE) {
    const h = Math.min(SLICE, height - y)
    const buffer = await page.screenshot({ clip: { x: 0, y, width, height: h }, captureBeyondViewport: true })
    slices.push({ input: Buffer.from(buffer), top: Math.round(y * opts.scale), left: 0 })
  }
  await sharp({ create: { width: Math.round(width * opts.scale), height: Math.round(height * opts.scale), channels: 4, background: "#000" } })
    .composite(slices)
    .png()
    .toFile(file)
}

async function capture(opts) {
  if (opts.routes.length === 0) fail(`Give at least one route, like /g/{guild}/trackers. See pnpm shots --help.`)
  if (opts.label && opts.routes.length > 1) fail("--label names one route's files, so use it with one route.")
  const scenario = opts.scenario ?? "default"
  if (!DEMO_SCENARIO_NAMES.includes(scenario)) fail(`Unknown scenario "${scenario}". Use one of: ${DEMO_SCENARIO_NAMES.join(", ")}.`)
  const only = opts.only ? opts.only.split(",").map((s) => s.trim()) : null
  const name = opts.name ?? branchName()
  const outDir = path.join(SHOTS, name)
  fs.mkdirSync(outDir, { recursive: true })

  const sharp = createRequire(path.join(ROOT, "package.json"))("sharp")
  const puppeteer = createRequire(path.join(ROOT, "package.json"))("puppeteer-core")
  const server = await startServer(opts)
  const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: BROWSER_ARGS })
  const problems = []
  const manifestPath = path.join(outDir, "manifest.json")
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : []

  try {
    for (const given of opts.routes) {
      const route = normalizeRoute(given)
      const slug = (opts.label ? slugify(opts.label) : routeSlug(route)) + (scenario === "default" ? "" : `-${scenario}`)
      for (const [width, height] of Object.entries(WIDTHS)) {
        const wanted = THEMES.filter((t) => !only || only.includes(`${t}-${width}`))
        if (wanted.length === 0) continue
        const page = await browser.newPage()
        page.on("console", (msg) => {
          if (msg.type() === "error" && msg.text().includes("[demo]")) problems.push(`${route}: ${msg.text()}`)
        })
        page.on("pageerror", (error) => problems.push(`${route}: ${error.message}`))
        await page.setViewport({ width: Number(width), height, deviceScaleFactor: opts.scale, isMobile: Number(width) < 600, hasTouch: Number(width) < 600 })
        await page.emulateMediaFeatures([
          { name: "prefers-color-scheme", value: "dark" },
          { name: "prefers-reduced-motion", value: "reduce" },
        ])
        const url = new URL(expandRoute(route), server.origin)
        if (scenario !== "default") url.searchParams.set("demo", scenario)
        await page.goto(url.href, { waitUntil: "load", timeout: 120_000 })
        const inDemo = await page.waitForFunction(() => window.__ottoDemo !== undefined, { timeout: 30_000 }).then(() => true, () => false)
        if (!inDemo) fail(`${server.origin} isn't running in demo mode (NEXT_PUBLIC_DEMO_MODE=1). Refusing to shoot it.`)
        await page.addStyleTag({ content: [...ALWAYS_HIDE, ...opts.hide].map((s) => `${s}{display:none!important}`).join("\n") })
        await settle(page, opts.waitFor)
        for (const target of opts.click) await clickThing(page, target)
        if (opts.click.length) await settle(page)
        for (const entry of opts.type) await typeThing(page, entry)
        if (opts.type.length) await settle(page)

        for (const theme of wanted) {
          await setTheme(page, theme)
          const file = path.join(outDir, `${slug}-${theme}-${width}.png`)
          await shoot(page, sharp, file, opts)
          console.log(`  ${path.relative(ROOT, file)}`)
          const entry = { file: path.basename(file), slug, route, scenario, theme, width: Number(width), label: opts.label ?? null }
          const at = manifest.findIndex((m) => m.file === entry.file)
          if (at >= 0) manifest[at] = entry
          else manifest.push(entry)
        }
        await page.close()
      }
    }
  } finally {
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2))
    await browser.close()
    server.stop()
  }
  if (problems.length) {
    console.error(`\nThe pages reported problems (a missing fixture, usually):\n- ${[...new Set(problems)].join("\n- ")}`)
    process.exitCode = 1
  }
  console.log(`\nLook at every image before you publish them: ${path.relative(ROOT, outDir)}`)
}

/** What on a page means demo mode broke it: a [demo] message (a missing fixture, a TODO stub), or a crash screen. */
const BROKEN_PAGE = /\[demo\][^\n]*|Application error: a client-side exception[^\n]*/

/** Open one page and say what's wrong with it, if anything. */
async function problemsOnPage(browser, server, { route, scenario = "default" }) {
  const page = await browser.newPage()
  const problems = []
  page.on("console", (msg) => {
    if (msg.type() === "error" && msg.text().includes("[demo]")) problems.push(msg.text())
  })
  page.on("pageerror", (error) => problems.push(error.message))
  try {
    await page.setViewport({ width: 1280, height: 800 })
    const url = new URL(expandRoute(route), server.origin)
    if (scenario !== "default") url.searchParams.set("demo", scenario)
    await page.goto(url.href, { waitUntil: "load", timeout: 90_000 })
    const inDemo = await page.waitForFunction(() => window.__ottoDemo !== undefined, { timeout: 30_000 }).then(() => true, () => false)
    if (!inDemo) fail(`${server.origin} isn't running in demo mode (NEXT_PUBLIC_DEMO_MODE=1). Refusing to open it.`)
    if (!(await settle(page))) problems.push("still loading after 30 seconds (a query with no answer?)")
    const shown = await page.evaluate(() => document.body.innerText).catch(() => "")
    const message = BROKEN_PAGE.exec(shown)
    if (message) problems.push(`the page shows: ${message[0].trim()}`)
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error))
  } finally {
    await page.close().catch(() => {})
  }
  return [...new Set(problems)]
}

/**
 * Open every page demo mode covers, and fail on any error. For when a backend query or a page changes,
 * and for CI. A page that fails gets a second try, so a slow first compile or a hiccup isn't a failure,
 * but a missing fixture (which fails every time) is.
 */
async function check(opts) {
  const puppeteer = createRequire(path.join(ROOT, "package.json"))("puppeteer-core")
  const server = await startServer(opts)
  const executablePath = findChrome()
  console.log(`Browser: ${executablePath}`)
  const browser = await puppeteer.launch({ executablePath, headless: true, args: BROWSER_ARGS })
  let failed = 0
  try {
    for (const entry of DEMO_ROUTES) {
      const label = `${entry.route}${entry.scenario ? ` (${entry.scenario})` : ""}`
      let message = await problemsOnPage(browser, server, entry)
      let retried = false
      if (message.length) {
        retried = true
        message = await problemsOnPage(browser, server, entry)
      }
      console.log(`${message.length ? "FAIL" : "ok  "} ${label}${retried && !message.length ? " (passed on the second try)" : ""}`)
      for (const m of message) console.log(`       ${m}`)
      if (message.length) failed++
    }
  } finally {
    await browser.close()
    server.stop()
  }
  if (failed) fail(`${failed} of ${DEMO_ROUTES.length} pages had problems.`)
  console.log(`All ${DEMO_ROUTES.length} pages open without errors.`)
}

// ------------------------------------------------------------------ publishing

function prepareWorktree() {
  const remote = run("git", ["ls-remote", "--heads", "origin", "pr-screenshots"], { cwd: ROOT }).stdout.trim() !== ""
  if (remote) git(["fetch", "origin", "pr-screenshots"])
  if (fs.existsSync(path.join(PUBLISH_WORKTREE, ".git"))) {
    if (git(["status", "--porcelain"], PUBLISH_WORKTREE)) fail(`${PUBLISH_WORKTREE} has uncommitted files. Clean it up or delete it, then try again.`)
    if (remote) git(["checkout", "--detach", "origin/pr-screenshots"], PUBLISH_WORKTREE)
    return remote
  }
  fs.mkdirSync(SHOTS, { recursive: true })
  git(["worktree", "prune"])
  // Detached, so it works even when another checkout has the pr-screenshots branch.
  if (remote) git(["worktree", "add", "--detach", PUBLISH_WORKTREE, "origin/pr-screenshots"])
  else {
    git(["worktree", "add", "--detach", PUBLISH_WORKTREE, "HEAD"])
    git(["checkout", "--orphan", "pr-screenshots-local"], PUBLISH_WORKTREE)
    git(["rm", "-rf", "."], PUBLISH_WORKTREE)
  }
  return remote
}

function rawUrl(pr, file, version) {
  return `https://raw.githubusercontent.com/${REPO}/pr-screenshots/pr-${pr}/${file}?v=${version}`
}

/** The "## Screenshots" table: one row per page and width, dark and light side by side. */
export function screenshotsSection({ pr, files, manifest, version, note }) {
  const info = (file) => {
    const m = manifest.find((x) => x.file === file)
    if (m) return m
    const parsed = /^(.*)-(dark|light)-(\d+)\.png$/.exec(file)
    return parsed ? { slug: parsed[1], theme: parsed[2], width: Number(parsed[3]), route: parsed[1], scenario: "default" } : null
  }
  const rows = new Map()
  for (const file of files) {
    const m = info(file)
    if (!m) continue
    const key = `${m.slug}|${m.width}`
    const row = rows.get(key) ?? { m, dark: null, light: null }
    row[m.theme] = file
    rows.set(key, row)
  }
  const cell = (file, width) => (file ? `<img src="${rawUrl(pr, file, version)}" width="${width === 1280 ? 480 : 240}">` : "")
  const lines = ["## Screenshots", "", "| | Dark | Light |", "|---|---|---|"]
  for (const { m, dark, light } of [...rows.values()].sort((a, b) => a.m.slug.localeCompare(b.m.slug) || b.m.width - a.m.width)) {
    const what = m.label ? m.label.replace(/-/g, " ") : m.route.replace(/\{guild\d?\}/g, "…")
    const scenario = m.scenario && m.scenario !== "default" ? `, ${m.scenario}` : ""
    lines.push(`| \`${what}\`${scenario}, ${m.width} | ${cell(dark, m.width)} | ${cell(light, m.width)} |`)
  }
  lines.push("", note)
  return lines.join("\n")
}

/** Swap the body's "## Screenshots" section for a new one, or add it before "## Deploy notes". */
export function replaceSection(body, section) {
  const lines = body.replace(/\r\n/g, "\n").split("\n")
  const start = lines.findIndex((l) => /^## Screenshots\s*$/.test(l))
  if (start === -1) {
    const deploy = lines.findIndex((l) => /^## Deploy notes/.test(l))
    if (deploy === -1) return `${lines.join("\n").trimEnd()}\n\n${section}\n`
    return [...lines.slice(0, deploy), section, "", ...lines.slice(deploy)].join("\n")
  }
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l))
  if (end === -1) end = lines.length
  return [...lines.slice(0, start), section, "", ...lines.slice(end)].join("\n")
}

async function publish(opts) {
  const pr = String(opts.publish)
  if (!/^\d+$/.test(pr)) fail("--publish takes the PR number, like --publish 72.")
  const name = opts.name ?? branchName()
  const dir = path.join(SHOTS, name)
  if (!fs.existsSync(dir)) fail(`${path.relative(ROOT, dir)} doesn't exist. Take shots first (pnpm shots <route>), or pass --name.`)
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".png")).sort()
  if (files.length === 0) fail(`No .png files in ${path.relative(ROOT, dir)}.`)
  const manifestPath = path.join(dir, "manifest.json")
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : []
  const note = opts.note ?? "Demo mode: the data is made up. No real servers, people or accounts."

  const body = run("gh", ["pr", "view", pr, "--repo", REPO, "--json", "body", "-q", ".body"]).stdout
  if (!body) fail(`Couldn't read PR #${pr}. Is gh signed in?`)

  if (opts.dryRun) {
    console.log(`Would copy ${files.length} images to pr-screenshots/pr-${pr}/ and set the PR body's section to:\n`)
    console.log(screenshotsSection({ pr, files, manifest, version: "<commit>", note }))
    return
  }

  prepareWorktree()
  const target = path.join(PUBLISH_WORKTREE, `pr-${pr}`)
  fs.mkdirSync(target, { recursive: true })
  for (const file of files) fs.copyFileSync(path.join(dir, file), path.join(target, file))
  git(["add", `pr-${pr}`], PUBLISH_WORKTREE)
  if (git(["status", "--porcelain"], PUBLISH_WORKTREE)) {
    git([...GIT_IDENTITY, "commit", "-m", `Add PR #${pr} screenshots`], PUBLISH_WORKTREE)
    const push = run("git", ["push", "origin", "HEAD:refs/heads/pr-screenshots"], { cwd: PUBLISH_WORKTREE })
    if (push.status !== 0) {
      // Someone else added shots meanwhile. Their files are elsewhere, so replay ours on top.
      git(["fetch", "origin", "pr-screenshots"], PUBLISH_WORKTREE)
      git([...GIT_IDENTITY, "rebase", "origin/pr-screenshots"], PUBLISH_WORKTREE)
      git(["push", "origin", "HEAD:refs/heads/pr-screenshots"], PUBLISH_WORKTREE)
    }
  } else {
    console.log("The images were already published, so there was nothing new to commit.")
  }
  const version = git(["rev-parse", "--short=7", "HEAD"], PUBLISH_WORKTREE)

  const section = screenshotsSection({ pr, files, manifest, version, note })
  const next = replaceSection(body, section)
  const bodyFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "otto-shots-")), "body.md")
  fs.writeFileSync(bodyFile, next)
  const edit = run("gh", ["pr", "edit", pr, "--repo", REPO, "--body-file", bodyFile])
  if (edit.status !== 0) fail(`gh pr edit failed:\n${edit.stderr}`)
  console.log(`Published ${files.length} images and updated the Screenshots section of PR #${pr}.`)
}

// ------------------------------------------------------------------ main

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.serve) {
    const server = await startServer(opts)
    console.log(`Demo mode is running at ${server.origin}. Add ?demo=<scenario> to the address to change the state. Ctrl+C stops it.`)
    await new Promise(() => {})
  } else if (opts.check) {
    await check(opts)
  } else if (opts.help || (opts.routes.length === 0 && !opts.publish)) {
    console.log(HELP)
  } else if (opts.publish) {
    await publish(opts)
  } else {
    await capture(opts)
  }
}
