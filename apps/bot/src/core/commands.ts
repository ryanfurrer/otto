import { DiscordAPIError, type Client } from "discord.js";
import { inviteLink } from "@repo/backend/convex/lib/permissions";
import { env } from "./env";
import { reportError } from "./report";
import type { Feature, MessageMenuCommand, SlashCommand } from "./types";

const PUSH_DELAY_MS = 1500;

/**
 * Every slash command the bot knows, and keeping Discord's copy in sync.
 *
 * - Static commands (`feature.commands`) register globally: every server the
 *   bot is in, including ones it joins later, gets them. Ones marked `devOnly`
 *   register only in the DEV_GUILD_ID test server.
 * - Per-server commands (`feature.guildCommands`) register to their server.
 *
 * Static commands register on startup; per-server ones on startup and whenever
 * they change. There's no separate deploy step.
 */
export class CommandRegistry {
  readonly static = new Map<string, SlashCommand>();
  /** Apps menu entries on messages, by name. */
  readonly messageMenus = new Map<string, MessageMenuCommand>();
  /** feature name -> guildId -> commands */
  private readonly perGuild = new Map<string, Map<string, SlashCommand[]>>();
  /** What we last sent Discord per guild, to skip no-op updates. */
  private readonly pushed = new Map<string, string>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly features: Feature[]) {
    for (const feature of features) {
      for (const command of feature.commands ?? []) {
        if (this.static.has(command.data.name)) {
          throw new Error(`Duplicate command /${command.data.name} (feature ${feature.name})`);
        }
        this.static.set(command.data.name, command);
      }
      for (const menu of feature.messageMenus ?? []) {
        if (this.messageMenus.has(menu.data.name)) {
          throw new Error(`Duplicate message menu "${menu.data.name}" (feature ${feature.name})`);
        }
        this.messageMenus.set(menu.data.name, menu);
      }
    }
  }

  /** The command to run for an interaction in a server. */
  resolve(guildId: string, name: string): SlashCommand | undefined {
    const command = this.static.get(name);
    if (command && !command.devOnly) return command;
    // Dev-only commands come first in the test server's list.
    return this.guildCommands(guildId).find((c) => c.data.name === name);
  }

  /** Register static commands and start every per-server source. Call once on ready. */
  async start(client: Client<true>) {
    const slash = [...this.static.values()].filter((c) => !c.devOnly).map((c) => c.data.toJSON());
    const menus = [...this.messageMenus.values()].map((m) => m.data.toJSON());
    await client.application.commands.set([...slash, ...menus]);
    console.log(
      `Registered ${slash.length} global commands: ${slash.map((c) => `/${c.name}`).join(", ")}` +
        (menus.length ? `, and message menus: ${menus.map((m) => `"${m.name}"`).join(", ")}` : ""),
    );

    for (const feature of this.features) {
      if (!feature.guildCommands) continue;
      const byGuild = new Map<string, SlashCommand[]>();
      this.perGuild.set(feature.name, byGuild);
      feature.guildCommands.start(client, (guildId, commands) => {
        byGuild.set(guildId, commands);
        this.schedule(client, guildId);
      });
    }

    // Also clears out old server-only commands, e.g. from the earlier dev-server setup.
    for (const guildId of client.guilds.cache.keys()) this.schedule(client, guildId);

    const devOnly = [...this.static.values()].filter((c) => c.devOnly);
    if (devOnly.length > 0 && !env.devGuildId) {
      console.warn(`Skipping dev-only commands (no DEV_GUILD_ID): ${devOnly.map((c) => `/${c.data.name}`).join(", ")}`);
    }
  }

  /** Re-register one server's commands after a short delay (changes come in bursts). */
  schedule(client: Client<true>, guildId: string) {
    clearTimeout(this.timers.get(guildId));
    this.timers.set(
      guildId,
      setTimeout(() => {
        this.timers.delete(guildId);
        // One at a time, to stay well inside Discord's rate limits.
        this.queue = this.queue.then(() => this.push(client, guildId));
      }, PUSH_DELAY_MS),
    );
  }

  private guildCommands(guildId: string) {
    const commands: SlashCommand[] = [];
    if (guildId === env.devGuildId) commands.push(...[...this.static.values()].filter((c) => c.devOnly));
    for (const byGuild of this.perGuild.values()) commands.push(...(byGuild.get(guildId) ?? []));
    return commands;
  }

  private async push(client: Client<true>, guildId: string) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) return;

    const commands: SlashCommand[] = [];
    for (const command of this.guildCommands(guildId)) {
      const name = command.data.name;
      const global = this.static.get(name);
      if ((global && !global.devOnly) || commands.some((c) => c.data.name === name)) {
        console.warn(`[${guild.name}] Skipping /${name}: a command with that name already exists.`);
      } else {
        commands.push(command);
      }
    }

    const body = commands.map((c) => c.data.toJSON());
    const json = JSON.stringify(body);
    if (this.pushed.get(guildId) === json) return;
    try {
      await client.application.commands.set(body, guildId);
      this.pushed.set(guildId, json);
      console.log(`[${guild.name}] Registered ${body.length} commands: ${body.map((c) => `/${c.name}`).join(", ")}`);
    } catch (error) {
      if (error instanceof DiscordAPIError && error.code === 50001) {
        console.error(
          `[${guild.name}] Can't register commands: the bot was invited without the ` +
            `applications.commands scope. Re-invite it with:\n  ${inviteLink({ clientId: client.user.id })}`,
        );
      } else {
        reportError("Registering a server's commands failed", error, { guild: guild.name });
      }
    }
  }
}
