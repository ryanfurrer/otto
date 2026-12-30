/**
 * Soundboard trackers: who plays soundboard sounds most.
 *
 * Discord only tells a bot about soundboard sounds played in the voice channel
 * the bot itself is in (the VOICE_CHANNEL_EFFECT_SEND event, which needs the
 * GuildVoiceStates intent). So in a server with a soundboard tracker, Otto
 * joins a voice channel, muted and deafened, while people are in it, and
 * leaves when everyone has. Each tracker has a seat: the voice channel a
 * manager picked, or "busiest" for the busiest voice channel it counts in.
 * Otto can only be in one voice channel per server, so sounds played in other
 * channels at the same time aren't counted.
 *
 * If a moderator disconnects Otto, it stays out of that channel until
 * everyone has left it.
 */
import { getVoiceConnection, joinVoiceChannel } from "@discordjs/voice";
import { countsInChannel } from "@repo/backend/convex/lib/channels";
import {
  ChannelType,
  Events,
  Routes,
  type APISoundboardSound,
  type Client,
  type Guild,
  type SoundboardSound,
  type VoiceChannel,
} from "discord.js";
import { api, convex, secret } from "../../core/convex";
import { reportError } from "../../core/report";
import { on } from "../../core/types";
import { soundboardTrackers, watchTrackers, type LiveTracker } from "./live";

/** Channels a moderator pulled Otto out of, by server. Otto stays out until they empty. */
const stayOut = new Map<string, string>();
/** Servers where Otto is leaving voice on purpose, so its own leaving isn't taken for a moderator's. */
const leaving = new Set<string>();

type NamedSound = { name: string; emoji?: string };

const HOUR = 60 * 60 * 1000;
/** Discord's built-in sounds by id, fetched on the first play and again after a day. */
let builtIn: { at: number; sounds: Map<string, NamedSound> } | null = null;
/** "guild:sound" ids a server doesn't have (sounds from other servers), until when, so they aren't fetched each play. */
const notHere = new Map<string, number>();

function namedSound(sound: SoundboardSound): NamedSound {
  // Server emoji can't show outside Discord, so only unicode ones are kept.
  const emoji = sound.emoji && !sound.emoji.id ? sound.emoji.name : null;
  return { name: sound.name, ...(emoji ? { emoji } : {}) };
}

/** Discord's own sounds, which discord.js has no typed fetch for. */
async function fetchBuiltIn(client: Client) {
  const sounds = (await client.rest.get(Routes.soundboardDefaultSounds())) as APISoundboardSound[];
  return new Map(
    sounds.map((s): [string, NamedSound] => [
      String(s.sound_id),
      { name: s.name, ...(s.emoji_name && !s.emoji_id ? { emoji: s.emoji_name } : {}) },
    ]),
  );
}

/**
 * A played sound's name and emoji, when it's one of Discord's or this
 * server's. Undefined for sounds from other servers: they still count, as
 * "Sounds from other servers", since Otto can't name them reliably.
 */
async function nameSound(guild: Guild, soundId: string): Promise<NamedSound | undefined> {
  if (!builtIn || Date.now() - builtIn.at > 24 * HOUR) {
    const sounds = await fetchBuiltIn(guild.client).catch(() => null);
    if (sounds) builtIn = { at: Date.now(), sounds };
  }
  const discords = builtIn?.sounds.get(soundId);
  if (discords) return discords;
  const cached = guild.soundboardSounds.cache.get(soundId);
  if (cached) return namedSound(cached);
  const key = `${guild.id}:${soundId}`;
  if ((notHere.get(key) ?? 0) > Date.now()) return undefined;
  const fetched = await guild.soundboardSounds.fetch(soundId).catch(() => null);
  if (fetched) return namedSound(fetched);
  if (notHere.size > 1000) notHere.clear();
  notHere.set(key, Date.now() + HOUR);
  return undefined;
}

/** The channel, then its category: what channel filters match on. */
function pathOf(channel: VoiceChannel) {
  return channel.parentId ? [channel.id, channel.parentId] : [channel.id];
}

/** People (not bots) in a voice channel. */
function people(channel: VoiceChannel) {
  return channel.members.filter((m) => !m.user.bot).size;
}

/** Whether a voice channel is somewhere a tracker wants Otto: its picked channel, or any it counts in for "busiest". */
function seatsIn(tracker: LiveTracker, channel: VoiceChannel) {
  const seat = tracker.voiceSeat ?? "busiest";
  return seat === "busiest" ? countsInChannel(tracker, pathOf(channel)) : seat.channelId === channel.id;
}

/**
 * Where Otto should be. The candidates are each tracker's picked voice
 * channel, plus every voice channel a "busiest" tracker counts in. Otto stays
 * where it is while its channel still has people, rather than hop around;
 * otherwise it goes to the busiest candidate with people in it. Null = nowhere.
 */
function bestChannel(guild: Guild): VoiceChannel | null {
  const trackers = soundboardTrackers(guild.id);
  if (trackers.length === 0) return null;
  const current = guild.members.me?.voice.channelId ?? null;

  const out = stayOut.get(guild.id);
  if (out) {
    const channel = guild.channels.cache.get(out);
    if (!channel || channel.type !== ChannelType.GuildVoice || people(channel) === 0) stayOut.delete(guild.id);
  }

  const candidates = guild.channels.cache
    .filter((c): c is VoiceChannel => c.type === ChannelType.GuildVoice)
    .filter((c) => c.id !== stayOut.get(guild.id))
    .filter((c) => trackers.some((t) => seatsIn(t, c)))
    // Otto needs View Channel and Connect, and room (unless it's already in).
    .filter((c) => c.id === current || c.joinable)
    .filter((c) => people(c) > 0);
  const stay = current ? candidates.get(current) : undefined;
  if (stay) return stay;
  return candidates.sort((a, b) => people(b) - people(a)).first() ?? null;
}

function sync(guild: Guild) {
  const best = bestChannel(guild);
  const current = guild.members.me?.voice.channelId ?? null;
  const target = best?.id ?? null;
  if (target === current && (target === null || getVoiceConnection(guild.id))) return;
  if (best) {
    leaving.delete(guild.id);
    const connection = joinVoiceChannel({
      channelId: best.id,
      guildId: guild.id,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: true,
      selfMute: true,
    });
    // An unhandled "error" would crash the bot. Otto sends no audio, so a broken connection only means fewer counts.
    if (connection.listenerCount("error") === 0) {
      connection.on("error", (error) => reportError("Voice connection failed", error, { guild: guild.name }));
    }
    console.log(`Listening for soundboard sounds in #${best.name} (${guild.name})`);
    return;
  }
  const connection = getVoiceConnection(guild.id);
  if (connection || current) {
    leaving.add(guild.id);
    connection?.destroy();
    if (!connection) void guild.members.me?.voice.disconnect().catch(() => {});
  }
}

function syncAll(client: Client<true>) {
  for (const guild of client.guilds.cache.values()) {
    try {
      sync(guild);
    } catch (error) {
      reportError("Couldn't update voice", error, { guild: guild.name });
    }
  }
}

const ready = on(
  Events.ClientReady,
  (client) => {
    // Trackers arrive (and change) from Convex: join or leave whenever they do.
    watchTrackers(() => syncAll(client));
  },
  true,
);

const voiceChanged = on(Events.VoiceStateUpdate, (before, after) => {
  const guild = after.guild;
  if (after.id === guild.client.user.id && before.channelId && !after.channelId) {
    // Otto left voice. If it didn't mean to, a moderator disconnected it: respect that.
    if (!leaving.delete(guild.id)) {
      stayOut.set(guild.id, before.channelId);
      getVoiceConnection(guild.id)?.destroy();
    }
  }
  sync(guild);
});

const played = on(Events.VoiceChannelEffectSend, async (effect) => {
  // Emoji effects come through here too; only sounds count.
  if (effect.soundId === null || effect.soundId === undefined) return;
  const channel = effect.channel;
  if (!channel) return;
  const member =
    effect.guild.members.cache.get(effect.userId) ??
    (await effect.guild.members.fetch(effect.userId).catch(() => null));
  if (!member || member.user.bot) return;
  const soundId = String(effect.soundId);
  const sound = await nameSound(effect.guild, soundId);
  const result = await convex().mutation(api.trackers.recordSound, {
    secret: secret(),
    guildId: effect.guild.id,
    channelId: channel.id,
    channelPath: pathOf(channel),
    soundId,
    ...(sound ? { sound } : {}),
    player: {
      userId: member.id,
      username: member.user.username,
      displayName: member.displayName,
      avatarUrl: member.displayAvatarURL({ size: 128 }),
    },
  });
  if (result.counted.length > 0) console.log(`${member.user.username} played a sound: ${result.counted.join(", ")}`);
});

export const soundboardEvents = [ready, voiceChanged, played];
