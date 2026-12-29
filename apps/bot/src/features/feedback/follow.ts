import type { FunctionReturnType } from "convex/server";
import { api, convexLive, errorMessage, secret } from "../../core/convex";

/** What the thanks says once Otto added the feedback to a request that's already open. */
export const ADDED_TO_EXISTING = "Thanks! It matches a request that's already on the list, so I added yours to it.";

/**
 * Watch the feedback until it reaches Linear. If it went onto an existing
 * issue, call `onAdded` so the thanks can say so. Gives up after a few
 * minutes (Linear may not be set up), and never throws.
 */
export function followFiling(id: FunctionReturnType<typeof api.feedback.submitFromBot>, onAdded: () => Promise<unknown>) {
  let done = false;
  let unsubscribe: (() => void) | undefined;
  const stop = () => {
    done = true;
    clearTimeout(timeout);
    unsubscribe?.();
  };
  const timeout = setTimeout(stop, 5 * 60 * 1000);
  unsubscribe = convexLive().onUpdate(
    api.feedback.filing,
    { secret: secret(), id },
    (filing) => {
      if (!filing || done) return;
      stop();
      if (filing.addedToExisting) onAdded().catch(() => {});
    },
    (error) => {
      console.warn("Following feedback failed", errorMessage(error));
      stop();
    },
  );
  // In case it finished before onUpdate returned.
  if (done) unsubscribe();
}
