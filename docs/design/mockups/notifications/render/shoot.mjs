import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { spawn } from "node:child_process"
import path from "node:path"
const [, , outDir, shotDir] = process.argv
mkdirSync(shotDir, { recursive: true })
const manifest = JSON.parse(readFileSync(path.join(outDir, "manifest.json"), "utf8"))
const pages = []
for (const [name, member] of Object.entries(manifest)) {
  const body = readFileSync(path.join(outDir, `${name}.body.html`), "utf8")
  for (const theme of ["dark", "light"]) {
    const html = `<!doctype html><html lang="en" class="${theme}" ${member ? 'data-mode="member"' : ""} style="color-scheme:${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono&display=swap" rel="stylesheet">
<link rel="stylesheet" href="app.css"><style>:root{--font-sans:"Geist",ui-sans-serif,system-ui,sans-serif;--font-mono:"Geist Mono",ui-monospace,monospace}</style></head>
<body class="antialiased font-sans bg-background text-foreground">${body}</body></html>`
    const file = path.join(outDir, `${name}-${theme}.html`)
    writeFileSync(file, html)
    pages.push({ name, theme, file: path.resolve(file) })
  }
}
const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
const port = 9333
const proc = spawn(edge, ["--headless=new", `--remote-debugging-port=${port}`, "--hide-scrollbars", "--no-first-run", `--user-data-dir=${path.resolve(outDir, "profile")}`, "about:blank"], { stdio: "ignore" })
let ver
for (let i = 0; i < 50 && !ver; i++) { try { ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json() } catch { await new Promise(r => setTimeout(r, 200)) } }
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const ws = new WebSocket(targets.find(t => t.type === "page").webSocketDebuggerUrl)
await new Promise(r => ws.addEventListener("open", r))
let id = 0; const waiting = new Map(); const events = []
ws.addEventListener("message", (m) => { const d = JSON.parse(m.data); if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id) } else events.push(d) })
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; waiting.set(i, (d) => d.error ? rej(new Error(method + " " + JSON.stringify(d.error))) : res(d.result)); ws.send(JSON.stringify({ id: i, method, params })) })
await send("Page.enable")
for (const p of pages) for (const width of [1280, 390]) {
  await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 500 })
  await send("Page.navigate", { url: "file:///" + p.file.replace(/\\/g, "/") })
  await new Promise(r => setTimeout(r, 1500))
  await send("Runtime.evaluate", { expression: "document.fonts.ready", awaitPromise: true })
  const { result } = await send("Runtime.evaluate", { expression: "Math.ceil(document.documentElement.scrollHeight)", returnByValue: true })
  const height = Math.max(result.value, width < 500 ? 700 : 720)
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 })
  await new Promise(r => setTimeout(r, 300))
  const shot = await send("Page.captureScreenshot", { format: "png" })
  const out = path.join(shotDir, `${p.name}-${p.theme}-${width}.png`)
  writeFileSync(out, Buffer.from(shot.data, "base64")); console.log(out, height)
}
ws.close(); proc.kill()
