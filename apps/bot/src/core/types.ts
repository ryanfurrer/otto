import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
  Client,
  ClientEvents,
  ContextMenuCommandBuilder,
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

export type EventHandler<E extends keyof ClientEvents = keyof ClientEvents> = {
  event: E;
  once?: boolean;
  handle(...args: ClientEvents[E]): Promise<unknown> | unknown;
};

/**
 * Commands that differ per server, like one command per tracker (/kudos, /bans).
 * `start` runs once the bot is logged in. Call `set` with a server's full list
 * whenever it changes; the bot registers it with Discord.
 */
export type GuildCommandSource = {
  start(client: Client<true>, set: (guildId: string, commands: SlashCommand[]) => void): void;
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
