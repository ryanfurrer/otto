/**
 * Run tasks that share a key one after another, in the order they arrive.
 * Tasks with different keys still run at the same time.
 *
 * discord.js doesn't wait for one event handler before starting the next, so
 * without this a quick react-then-unreact can reach Convex in the wrong order:
 * the add handler fetches the message and members first, the remove handler
 * doesn't, so the removal lands before there's anything to remove and the
 * point stays.
 */
export function inOrder() {
  const tails = new Map<string, Promise<void>>();
  return (key: string, task: () => Promise<unknown>): Promise<void> => {
    const previous = tails.get(key) ?? Promise.resolve();
    // A failed task doesn't stop the ones after it; its error still reaches the caller.
    const run = previous.then(task);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    tails.set(key, tail);
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return run.then(() => undefined);
  };
}
