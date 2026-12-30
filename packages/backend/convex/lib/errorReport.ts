/**
 * Error reports for PostHog (docs/analytics.md, "Errors"). Shared by the
 * backend, the bot and the website, so all three strip the same private data
 * before anything is sent. No server imports.
 *
 * A report says what failed (`context`, always fixed text from the code), the
 * error's type, its message with private data removed, and where in the code it
 * happened.
 */

export type ReportingApp = "backend" | "bot" | "website";

/** What's kept of a stack frame. PostHog's SDKs add source lines and variables, which stay out. */
const FRAME_KEYS = ["platform", "lang", "function", "lineno", "colno", "in_app", "resolved", "chunk_id"];

type Frame = Record<string, unknown>;
type Exception = {
  type?: unknown;
  value?: unknown;
  mechanism?: { handled?: boolean; synthetic?: boolean };
  stacktrace?: { type?: string; frames?: Frame[] };
};

const MESSAGE_MAX = 300;
const FRAMES_MAX = 30;
const SEND_TIMEOUT_MS = 5_000;

/**
 * Error text without what could identify a person or a server, or show what
 * they wrote. Quoted text and {data} go whole, from the first mark to the last,
 * since a message can hold quotes of its own. Only "(reading 'name')" keeps its
 * quote: JavaScript puts a property name from the code there.
 */
export function redact(text: string): string {
  return text
    .slice(0, 5_000)
    .replace(/\bhttps?:\/\/([^\s/?#"'`)]+)[^\s"'`)]*/gi, "https://$1")
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
    .replace(/\{[\s\S]*\}?/g, "[data]")
    .replace(/["“][\s\S]*["”]|["“][\s\S]*$/g, "[text]")
    .replace(/`[\s\S]*`|`[\s\S]*$/g, "[text]")
    .replace(/(?<!\w|\((?:reading|setting) )'(?:[\s\S]*'(?!\w)|[\s\S]*$)/g, "[text]")
    .replace(/(?<!\d|\[Request ID: )\d{15,}/g, "[id]")
    .replace(/(?<![\w-])(?=[\w-]*\d)[\w-]{20,}/g, "[id]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MESSAGE_MAX);
}

/** True for errors made with `fail`: messages written for the person using Otto, not bugs. */
export function isExpected(error: unknown) {
  return error instanceof Error && error.name === "ConvexError";
}

/** Script addresses can be page addresses, which hold server ids and tracker names. */
function cleanFilename(filename: string) {
  const path = filename.split(/[?#]/)[0];
  if (!/^https?:/i.test(path)) return path.replace(/\d{15,}/g, "[id]");
  const asset = path.indexOf("/_next/");
  return asset < 0 ? "[page]" : path.slice(asset);
}

function cleanFrame(frame: Frame): Frame {
  const kept = Object.fromEntries(FRAME_KEYS.filter((key) => key in frame).map((key) => [key, frame[key]]));
  return typeof frame.filename === "string" ? { ...kept, filename: cleanFilename(frame.filename) } : kept;
}

/**
 * Cleans a `$exception` event's properties, and groups the same failure into one
 * issue even when ids, counts and request ids in its message differ.
 */
export function cleanExceptionProperties(
  properties: Record<string, unknown>,
  app: ReportingApp,
): Record<string, unknown> & { $exception_fingerprint: string } {
  const { $exception_list, $exception_steps: _steps, context, ...rest } = properties;
  const label = typeof context === "string" ? context : "Uncaught error";
  const list = (Array.isArray($exception_list) ? ($exception_list as Exception[]) : []).map((exception, i) => {
    const type = redact(String(exception.type ?? "Error")).slice(0, 100);
    const message = redact(String(exception.value ?? ""));
    return {
      type,
      value: i === 0 ? `${label}: ${message}` : message,
      mechanism: { handled: exception.mechanism?.handled ?? true, synthetic: exception.mechanism?.synthetic ?? false },
      ...(exception.stacktrace?.frames
        ? { stacktrace: { ...exception.stacktrace, frames: exception.stacktrace.frames.map(cleanFrame) } }
        : {}),
    };
  });
  const pattern = (list[0]?.value ?? label).replace(/\[Request ID: \w+\]/g, "").replace(/\d+/g, "#");
  return {
    ...rest,
    app,
    context: label,
    $exception_list: list,
    $exception_fingerprint: `${app}|${list[0]?.type ?? "Error"}|${pattern}`,
  };
}

/** Says no to a failure already reported in the last minute, so a loop of errors sends one report, not thousands. */
export function repeatGuard(now: () => number = Date.now) {
  const lastSent = new Map<string, number>();
  return (fingerprint: string) => {
    for (const [key, at] of lastSent) if (now() - at >= 60_000) lastSent.delete(key);
    if (lastSent.has(fingerprint)) return false;
    lastSent.set(fingerprint, now());
    return true;
  };
}

/** The code locations in a V8 stack trace, oldest call first like PostHog's SDKs. Never the message above them. */
function stackFrames(stack: string | undefined) {
  const frames = [];
  for (const line of (stack ?? "").split("\n")) {
    const match = line.match(/^\s*at (?:(?:async )?([\w$.<>[\] ]+) \()?([^\s()]+):(\d+):(\d+)\)?$/);
    if (!match) continue;
    const [, name, filename, lineno, colno] = match;
    frames.push({
      platform: "custom",
      lang: "javascript",
      function: name ?? "<anonymous>",
      filename,
      lineno: Number(lineno),
      colno: Number(colno),
      resolved: true,
      in_app: !/node_modules|^node:/.test(filename),
    });
    if (frames.length === FRAMES_MAX) break;
  }
  return frames.reverse();
}

/** A `$exception` event for PostHog's HTTP API, for places its SDKs don't run (Convex, Next's server). */
export function exceptionEvent(token: string, app: ReportingApp, context: string, error: unknown) {
  const frames = error instanceof Error ? stackFrames(error.stack) : [];
  return {
    token,
    event: "$exception",
    distinct_id: `otto-${app}`,
    properties: {
      ...cleanExceptionProperties(
        {
          context,
          $exception_list: [
            {
              type: error instanceof Error ? error.name : "Error",
              value: error instanceof Error ? error.message : String(error),
              ...(frames.length > 0 ? { stacktrace: { type: "raw", frames } } : {}),
            },
          ],
        },
        app,
      ),
      $process_person_profile: false,
      $geoip_disable: true,
    },
  };
}

/** Send one report. Never throws: a report that can't be sent must not break what was running. */
export async function sendException(
  to: { token: string; host: string },
  app: ReportingApp,
  context: string,
  error: unknown,
) {
  if (isExpected(error)) return;
  try {
    const response = await fetch(`${to.host.replace(/\/$/, "")}/i/v0/e/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(exceptionEvent(to.token, app, context, error)),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (!response.ok) console.warn(`PostHog refused an error report: ${response.status}`);
  } catch (failure) {
    console.warn("Couldn't send an error report", failure);
  }
}
