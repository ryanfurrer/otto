/**
 * Error reporting for backend code, and the action builders to use so that
 * nothing fails unseen. Convex's own error reporting needs its Pro plan.
 *
 * Use `internalAction`, `action` and `httpAction` from here, never from
 * `_generated/server` (a test checks): these report what a handler throws.
 * Queries and mutations can't make requests. Their errors are reported by
 * whoever called them: the bot, the website, an action, or errorReports.ts for
 * crons and scheduled jobs.
 */
import {
  action as plainAction,
  httpAction as plainHttpAction,
  internalAction as plainInternalAction,
  type ActionCtx,
} from "../_generated/server";
import { optionalEnv } from "./env";
import { sendException } from "./errorReport";

async function send(context: string, error: unknown) {
  const token = optionalEnv("POSTHOG_PROJECT_TOKEN");
  if (!token) return;
  await sendException({ token, host: optionalEnv("POSTHOG_HOST") ?? "https://us.i.posthog.com" }, "backend", context, error);
}

/**
 * Log an error an action caught, and report it. `context` says what failed, in
 * fixed text: ids and names go in `details`, which is only logged.
 */
export async function reportError(context: string, error: unknown, details?: Record<string, unknown>) {
  console.error(context, ...(details ? [details] : []), error);
  await send(context, error);
}

type Handler = (ctx: ActionCtx, ...args: unknown[]) => unknown;

function reporting<Builder>(builder: Builder): Builder {
  const wrap =
    (handler: Handler): Handler =>
    async (ctx, ...args) => {
      try {
        return await handler(ctx, ...args);
      } catch (error) {
        await send((await ctx.meta.getFunctionMetadata()).name, error);
        throw error;
      }
    };
  const build = builder as (definition: unknown) => unknown;
  return ((definition: Handler | { handler: Handler }) =>
    build(
      typeof definition === "function" ? wrap(definition) : { ...definition, handler: wrap(definition.handler) },
    )) as Builder;
}

export const action = reporting(plainAction);
export const internalAction = reporting(plainInternalAction);

export const httpAction: typeof plainHttpAction = (handler) =>
  plainHttpAction(async (ctx, request) => {
    try {
      return await handler(ctx, request);
    } catch (error) {
      await send(`${request.method} ${new URL(request.url).pathname}`, error);
      throw error;
    }
  });
