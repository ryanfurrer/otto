/**
 * Soundboard sounds a soundboard tracker can count: the server's own, and
 * Discord's built-in ones. Read from Discord each time, for the picker on a
 * tracker's page and /tracker sounds. Nothing is saved here.
 */
import { DiscordApiError, discordRequest } from "./lib/discord";
import { fail, managerAction } from "./lib/functions";
import { reportError } from "./lib/reportError";

type ApiSound = {
  name: string;
  sound_id: string | number;
  emoji_id?: string | null;
  emoji_name?: string | null;
  guild_id?: string;
  available?: boolean;
};

export type Sound = {
  id: string;
  name: string;
  /** A unicode emoji Discord shows with it. Server emoji are left out. */
  emoji?: string;
  /** The server's own sound, rather than one of Discord's. */
  server: boolean;
};

export function toSound(sound: ApiSound, server: boolean): Sound {
  return {
    id: String(sound.sound_id),
    name: sound.name,
    ...(sound.emoji_name && !sound.emoji_id ? { emoji: sound.emoji_name } : {}),
    server,
  };
}

/** The server's sounds (by name), then Discord's. */
export const list = managerAction({
  args: {},
  handler: async (_ctx, { guildId }): Promise<Sound[]> => {
    try {
      const [own, builtIn] = await Promise.all([
        discordRequest<{ items: ApiSound[] }>(`/guilds/${guildId}/soundboard-sounds`),
        discordRequest<ApiSound[]>("/soundboard-default-sounds"),
      ]);
      const byName = (a: Sound, b: Sound) => a.name.localeCompare(b.name);
      return [
        ...own.items.filter((s) => s.available !== false).map((s) => toSound(s, true)).sort(byName),
        ...builtIn.map((s) => toSound(s, false)),
      ];
    } catch (error) {
      if (error instanceof DiscordApiError && error.status === 403) {
        fail("INVALID", "Otto can't see this server's soundboard.");
      }
      await reportError("Couldn't list soundboard sounds", error);
      fail("UNAVAILABLE", "Couldn't get the soundboard from Discord. Try again in a moment.");
    }
  },
});
