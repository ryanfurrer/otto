import { execFileSync } from "node:child_process"
import { setTimeout as sleep } from "node:timers/promises"

const SERVICE = "otto"
const POLL_MS = Number(process.env.DEPLOY_POLL_MS ?? 5_000)
const TIMEOUT_MS = Number(process.env.DEPLOY_TIMEOUT_MS ?? 15 * 60_000)
const FAILED = new Set(["FAILED", "CRASHED", "REMOVED", "REMOVING", "NEEDS_APPROVAL"])

const railway = (...args) =>
  execFileSync("railway", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], timeout: 120_000 })

function readDeployment(id) {
  try {
    return JSON.parse(railway("deployment", "list", "--service", SERVICE, "--json")).find((d) => d.id === id)
  } catch (error) {
    console.warn(`Couldn't read the deployment, trying again: ${error.message}`)
    return undefined
  }
}

function printLogs(kind, id) {
  try {
    console.log(railway("logs", "--service", SERVICE, kind, "--lines", "100", id))
  } catch (error) {
    console.warn(`Couldn't read the logs: ${error.message}`)
  }
}

// `railway up --ci` waits forever when Railway skips a deploy because no watched files changed,
// so this starts the deploy detached and reads its status here.
const message = process.env.GITHUB_SHA ?? "Manual deploy"
const started = railway("up", "--detach", "--json", "--service", SERVICE, "--message", message)
const { deploymentId, logsUrl } = JSON.parse(started.trim().split("\n").at(-1))
console.log(`Railway deployment: ${logsUrl}`)

const deadline = Date.now() + TIMEOUT_MS
let lastStatus
while (Date.now() < deadline) {
  const deployment = readDeployment(deploymentId)
  const status = deployment?.status
  if (status && status !== lastStatus) console.log(status)
  lastStatus = status ?? lastStatus

  if (status === "SUCCESS") process.exit(0)
  if (status === "SKIPPED") {
    console.log(`The bot is unchanged: ${deployment.meta?.skippedReason ?? "Railway gave no reason"}`)
    process.exit(0)
  }
  if (FAILED.has(status)) {
    printLogs("--build", deploymentId)
    printLogs("--deployment", deploymentId)
    console.error(`The bot didn't deploy: ${status}`)
    process.exit(1)
  }
  await sleep(POLL_MS)
}
console.error(`The bot deploy didn't finish in time. Last status: ${lastStatus ?? "unknown"}`)
process.exit(1)
