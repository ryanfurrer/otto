import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
  Client,
  ClientEvents,
  ContextMenuCommandBuilder,
  Message,
  MessageContextMenuCommandInteraction,
  SlashCommandBuilder,
  SlashCommandOptionsOnlyBuilder,
  SlashCommandSubcommandsOnlyBuilder,
} from "discord.js";

export type SlashCommand = {
  data: SlashCommandBuilder | SlashCommandOptionsOnlyBuilder | SlashCommandSubcommandsOnlyBuilder;
  /**
   * Only register in the DEV_GUILD_ID server, for trying out a new command before
   * every server gets it. Remove the flag to release it. Skipped if DEV_GUILD_ID is unset.
   */
  devOnly?: boolean;
  execute(interaction: ChatInputCommandInteraction<"cached">): Promise<unknown>;
  autocomplete?(interaction: AutocompleteInteraction<"cached">): Promise<unknown>;
};

/** An entry in a message's Apps menu (right-click or long-press a message). */
export type MessageMenuCommand = {
  data: ContextMenuCommandBuilder;
  execute(interaction: MessageContextMenuCommandInteraction<"cached">): Promise<unknown>;
};

/**
 * A reply to "@Otto <something>". The router tries each feature's mention
 * commands in order against the message text with Otto's mention taken out;
 * the first whose `pattern` matches handles it.
 */
export type MentionCommand = {
  name: string;
  pattern: RegExp;
  worksWithoutReplying?: boolean;
  handle(message: Message<true>, match: RegExpExecArray): Promise<unknown>;
};

export type EventHandler<E extends keyof ClientEvents = keyof ClientEvents> = {
  event: E;
  once?: boolean;
  handle(...args: ClientEvents[E]): Promise<unknown> | unknown;
};

/**
 * Commands that differ per server, like one command per tracker (/kudos, /bans).
 * `start` runs once the bot is logged in. Call `set` with every server's commands
 * once they're known and whenever they change; a server left out has none. The bot
 * leaves Discord's copy alone until the first call.
 */
export type GuildCommandSource = {
  start(client: Client<true>, set: (byGuild: Map<string, SlashCommand[]>) => void): void;
};

/**
 * A feature is a folder under src/features exporting one of these.
 * Add it to src/features/index.ts and its commands and events are live.
 * Commands register with Discord automatically when the bot starts.
 */
export type Feature = {
  name: string;
  /** The same in every server. */
  commands?: SlashCommand[];
  /** Different per server. */
  guildCommands?: GuildCommandSource;
  /** Apps menu entries on messages. Registered everywhere, like `commands`. */
  messageMenus?: MessageMenuCommand[];
  /**
   * Messages this feature takes before the "@Otto" router sees them, like every
   * message in an Ask Otto thread. Return true when it took the message.
   */
  claimMessage?: (message: Message<true>) => Promise<boolean>;
  /** Replies to "@Otto <something>". */
  mentions?: MentionCommand[];
  /**
   * What to do when someone starts a message with "@Otto" and nothing matches
   * (`how` is "mention"), speaks to Otto further into it ("mid-message"), or replies
   * to one of Otto's replies ("reply"). One feature sets this (help).
   */
  mentionFallback?: (message: Message<true>, text: string, how: "mention" | "mid-message" | "reply") => Promise<unknown>;
  /**
   * Runs on every message, to Otto or not, that no mention command matched.
   * Return true when it answered, and nothing else does. One feature sets this
   * (help, for any-message replies).
   */
  chatReply?: (message: Message<true>) => Promise<boolean>;
  /**
   * Runs on "@Otto" messages (the mention can be anywhere in it) that no
   * mention command matched, before the fallback. Return true when it
   * answered, and the fallback doesn't run. One feature sets this (help, for
   * member replies).
   */
  mentionMemberReply?: (message: Message<true>, text: string) => Promise<boolean>;
  events?: EventHandler<any>[];
};

/** Type helper so `event` and `handle` args line up. */
export function on<E extends keyof ClientEvents>(
  event: E,
  handle: (...args: ClientEvents[E]) => Promise<unknown> | unknown,
  once = false,
): EventHandler<E> {
  return { event, handle, once };
}
