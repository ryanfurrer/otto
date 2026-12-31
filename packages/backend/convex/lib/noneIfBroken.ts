/**
 * Reads an extra in an answer that's mostly about something else, like matchups in someone's tracker
 * counts. If the extra can't be read, the answer goes out without it. Queries can't report errors
 * (lib/reportError.ts), so it's only logged here.
 */
export async function noneIfBroken<T>(what: string, read: () => Promise<T[]>): Promise<T[]> {
  try {
    return await read();
  } catch (error) {
    console.error(`Left out ${what}`, error);
    return [];
  }
}
