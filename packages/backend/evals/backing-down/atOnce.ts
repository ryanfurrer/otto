const LIMIT = Number(process.env.AT_ONCE ?? 5);
const waiting: (() => void)[] = [];
let running = 0;

/** Runs `task` once fewer than AT_ONCE others are, so a run never floods the API. */
export async function atOnce<T>(task: () => Promise<T>): Promise<T> {
  if (running >= LIMIT) await new Promise<void>((resolve) => waiting.push(resolve));
  else running++;
  try {
    return await task();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}
