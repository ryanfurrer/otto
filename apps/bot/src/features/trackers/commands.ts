import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ComponentType,
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import type { FunctionReturnType } from "convex/server";
import { api, botAuth, convex, convexLive, errorMessage, secret } from "../../core/convex";
import { UserError } from "../../core/errors";
import { reportError } from "../../core/report";
import type { SlashCommand } from "../../core/types";
import {
  ANNOUNCE_PLACEHOLDERS,
  ANNOUNCE_TEMPLATE_MAX,
  DEFAULT_RESCIND_TEMPLATE,
  defaultAnnounceTemplate,
} from "@repo/backend/convex/lib/announce";
import { allowOttoText } from "@repo/backend/convex/lib/postProblems";
import { matchText, PATTERN_MAX } from "@repo/backend/convex/lib/pattern";
import { DESCRIPTION_MAX, splitEmojis, splitPhrases } from "@repo/backend/convex/lib/trackerLists";
import { autocompleteTracker } from "./shared";

const stats: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("stats")
    .setDescription("Show someone's counts for every tracker.")
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName("user").setDescription("Who (default: you)")),
  async execute(interaction) {
    const user = interaction.options.getUser("user") ?? interaction.user;
    const result = await convex().query(api.leaderboards.userStats, {
      botSecret: secret(),
      guildId: interaction.guildId,
      userId: user.id,
    });
    const member = interaction.options.getMember("user") ?? (user.id === interaction.user.id ? interaction.member : null);
    const embed = new EmbedBuilder()
      .setAuthor({
        name: member?.displayName ?? user.displayName,
        iconURL: (member ?? user).displayAvatarURL(),
      })
      .setColor(0x5865f2);
    if (result.stats.length === 0) embed.setDescription("This server has no trackers yet.");
    for (const { tracker, counts } of result.stats) {
      embed.addFields({
        name: `${tracker.emojiDisplay} ${tracker.name}`,
        value: `**${counts.day}** today, **${counts.week}** this week, **${counts.month}** this month, **${counts.year}** this year, **${counts.all}** all time`,
      });
    }
    await interaction.reply({ embeds: [embed] });
  },
};

const tracker: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("tracker")
    .setDescription("Manage trackers. Needs Manage Server.")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName("list").setDescription("List this server's trackers."))
    .addSubcommand((s) =>
      s
        .setName("create")
        .setDescription("Create a tracker that gives a message's author a point when someone reacts with its emoji.")
        .addStringOption((o) => o.setName("name").setDescription("Tracker name, e.g. Kudos (up to 32 characters)").setRequired(true).setMaxLength(32))
        .addStringOption((o) =>
          o.setName("emoji").setDescription("One or more standard or this server's custom emoji, e.g. 🙌 👏 (up to 10)").setRequired(true),
        )
        .addStringOption((o) =>
          o.setName("description").setDescription("What it's for, shown with its leaderboard").setMaxLength(DESCRIPTION_MAX),
        )
        .addBooleanOption((o) =>
          o.setName("restricted").setDescription("Only managers and roles added with /tracker role can react (default: no)"),
        )
        .addBooleanOption((o) => o.setName("allow-self").setDescription("Count people reacting to their own messages (default: no)")),
    )
    .addSubcommand((s) =>
      s
        .setName("create-phrase")
        .setDescription("Create a tracker that counts messages containing a phrase.")
        .addStringOption((o) => o.setName("name").setDescription("Tracker name, e.g. Ayo WTF (up to 32 characters)").setRequired(true).setMaxLength(32))
        .addStringOption((o) =>
          o
            .setName("phrase")
            .setDescription("The words to look for, e.g. ayo wtf. Separate several with commas (up to 10).")
            .setMinLength(2)
            .setMaxLength(1100),
        )
        .addStringOption((o) =>
          o
            .setName("pattern")
            .setDescription("Advanced: a regular expression, used with or without phrases")
            .setMaxLength(PATTERN_MAX),
        )
        .addStringOption((o) => o.setName("emoji").setDescription("Shown with its name (default: 💬)"))
        .addStringOption((o) =>
          o.setName("description").setDescription("What it's for, shown with its leaderboard").setMaxLength(DESCRIPTION_MAX),
        )
        .addBooleanOption((o) => o.setName("match-case").setDescription("Only count exact capitalization (default: no)")),
    )
    .addSubcommand((s) =>
      s
        .setName("create-emoji-use")
        .setDescription("Create a tracker that counts who uses an emoji most in their messages.")
        .addStringOption((o) => o.setName("name").setDescription("Tracker name, e.g. Skull (up to 32 characters)").setRequired(true).setMaxLength(32))
        .addStringOption((o) =>
          o.setName("emoji").setDescription("One or more standard or this server's custom emoji, e.g. 💀 😭 (up to 10)").setRequired(true),
        )
        .addStringOption((o) =>
          o.setName("description").setDescription("What it's for, shown with its leaderboard").setMaxLength(DESCRIPTION_MAX),
        )
        .addBooleanOption((o) =>
          o
            .setName("count-reactions")
            .setDescription("Reacting to someone else's message with it counts too, once per message (default: yes)"),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("create-soundboard")
        .setDescription("Create a tracker that counts who plays soundboard sounds most in voice channels.")
        .addStringOption((o) => o.setName("name").setDescription("Tracker name, e.g. DJ (up to 32 characters)").setRequired(true).setMaxLength(32))
        .addStringOption((o) =>
          o
            .setName("sounds")
            .setDescription("Sound names to count, separated by commas (default: every sound)")
            .setMaxLength(1000),
        )
        .addChannelOption((o) =>
          o
            .setName("voice-channel")
            .setDescription("The voice channel Otto sits in to hear sounds")
            .addChannelTypes(ChannelType.GuildVoice),
        )
        .addBooleanOption((o) =>
          o.setName("follow-busiest").setDescription("Join whichever counted voice channel is busiest, instead of a fixed one"),
        )
        .addStringOption((o) => o.setName("emoji").setDescription("Shown with its name (default: 🔊)"))
        .addStringOption((o) =>
          o.setName("description").setDescription("What it's for, shown with its leaderboard").setMaxLength(DESCRIPTION_MAX),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("edit")
        .setDescription("Change a tracker.")
        .addStringOption((o) => o.setName("tracker").setDescription("Which tracker").setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName("name").setDescription("New name").setMaxLength(32))
        .addStringOption((o) =>
          o
            .setName("description")
            .setDescription('What it\'s for, shown with its leaderboard. Type "none" to remove it.')
            .setMaxLength(DESCRIPTION_MAX),
        )
        .addStringOption((o) =>
          o
            .setName("emoji")
            .setDescription("Reaction and emoji use trackers: every emoji to count, e.g. 🙌 👏. Phrase trackers: the emoji shown."),
        )
        .addStringOption((o) =>
          o
            .setName("phrase")
            .setDescription('Phrase trackers: every phrase to count, separated by commas. Type "none" to remove them.')
            .setMinLength(2)
            .setMaxLength(1100),
        )
        .addStringOption((o) =>
          o
            .setName("pattern")
            .setDescription('Phrase trackers: a regular expression to count too. Type "none" to remove it.')
            .setMaxLength(PATTERN_MAX),
        )
        .addBooleanOption((o) => o.setName("match-case").setDescription("Phrase trackers: only count exact capitalization"))
        .addBooleanOption((o) =>
          o.setName("count-reactions").setDescription("Emoji use trackers: also count reactions people add with it"),
        )
        .addStringOption((o) =>
          o
            .setName("sounds")
            .setDescription('Soundboard trackers: sound names separated by commas, or "all"')
            .setMaxLength(1000),
        )
        .addChannelOption((o) =>
          o
            .setName("voice-channel")
            .setDescription("Soundboard trackers: the voice channel Otto sits in")
            .addChannelTypes(ChannelType.GuildVoice),
        )
        .addBooleanOption((o) =>
          o.setName("follow-busiest").setDescription("Soundboard trackers: join whichever counted voice channel is busiest"),
        )
        .addBooleanOption((o) => o.setName("restricted").setDescription("Reaction trackers: only managers and roles added with /tracker role can react"))
        .addBooleanOption((o) => o.setName("allow-self").setDescription("Reaction trackers: count people reacting to their own messages"))
        .addBooleanOption((o) =>
          o.setName("show-top-reactors").setDescription("Reaction trackers: add a Top reactors view to the leaderboard"),
        )
        .addBooleanOption((o) => o.setName("enabled").setDescription("Turn the tracker on or off. Off also removes its leaderboard command.")),
    )
    .addSubcommand((s) =>
      s
        .setName("describe")
        .setDescription("Have AI suggest a description for a tracker. Nothing changes until you pick Use it.")
        .addStringOption((o) => o.setName("tracker").setDescription("Which tracker").setRequired(true).setAutocomplete(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("role")
        .setDescription("Allow or disallow a role to use a restricted tracker.")
        .addStringOption((o) => o.setName("tracker").setDescription("Which tracker").setRequired(true).setAutocomplete(true))
        .addStringOption((o) =>
          o.setName("action").setDescription("Whether to add or remove the role").setRequired(true).addChoices(
            { name: "Add", value: "add" },
            { name: "Remove", value: "remove" },
          ),
        )
        .addRoleOption((o) => o.setName("role").setDescription("The role").setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("channels")
        .setDescription("Choose where a tracker counts. Leave the options empty to see its current channels.")
        .addStringOption((o) => o.setName("tracker").setDescription("Which tracker").setRequired(true).setAutocomplete(true))
        .addStringOption((o) =>
          o.setName("mode").setDescription("Where it counts").addChoices(
            { name: "All channels", value: "all" },
            { name: "Only chosen channels", value: "only" },
            { name: "All except chosen channels", value: "except" },
          ),
        )
        .addChannelOption((o) =>
          o
            .setName("channel")
            .setDescription("A channel or category to add or remove. Threads follow their channel. Soundboards: voice only.")
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildAnnouncement,
              ChannelType.GuildVoice,
              ChannelType.GuildStageVoice,
              ChannelType.GuildForum,
              ChannelType.GuildMedia,
              ChannelType.GuildCategory,
            ),
        )
        .addStringOption((o) =>
          o.setName("action").setDescription("Add or remove the channel (default: add)").addChoices(
            { name: "Add", value: "add" },
            { name: "Remove", value: "remove" },
          ),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("backfill")
        .setDescription("Count past messages for a tracker. Safe to run again: nothing counts twice.")
        .addStringOption((o) => o.setName("tracker").setDescription("Which tracker").setRequired(true).setAutocomplete(true))
        .addStringOption((o) =>
          o.setName("range").setDescription("How far back (default: 90 days)").addChoices(
            { name: "Last 30 days", value: "30d" },
            { name: "Last 90 days", value: "90d" },
            { name: "Last year", value: "1y" },
            { name: "All time", value: "all" },
          ),
        )
        .addStringOption((o) =>
          o.setName("notify").setDescription("Where to tell you it's done (default: DM me)").addChoices(
            { name: "DM me", value: "dm" },
            { name: "Post in a channel", value: "channel" },
            { name: "Don't notify", value: "off" },
          ),
        )
        .addChannelOption((o) =>
          o
            .setName("notify-channel")
            .setDescription("Where to post when it's done (default: this channel)")
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("announce")
        .setDescription("Post in a channel each time a reaction or emoji use counts. Leave options empty to see the setup.")
        .addStringOption((o) => o.setName("tracker").setDescription("Which tracker").setRequired(true).setAutocomplete(true))
        .addChannelOption((o) =>
          o
            .setName("channel")
            .setDescription("Where to post (turns announcements on)")
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        )
        .addStringOption((o) =>
          o
            .setName("message")
            .setDescription("What to post. Placeholders: {emoji} {name} {target} {reactor} {count} {link}")
            .setMaxLength(ANNOUNCE_TEMPLATE_MAX),
        )
        .addStringOption((o) =>
          o
            .setName("take-back-message")
            .setDescription("Posted when someone takes their reaction back. Same placeholders.")
            .setMaxLength(ANNOUNCE_TEMPLATE_MAX),
        )
        .addBooleanOption((o) => o.setName("ping").setDescription("Ping the person who got the point (default: no)"))
        .addBooleanOption((o) =>
          o.setName("quote").setDescription("Quote the message that got the reaction (skipped for channels not everyone can see)"),
        )
        .addBooleanOption((o) => o.setName("off").setDescription("Turn announcements off")),
    )
    .addSubcommand((s) =>
      s
        .setName("delete")
        .setDescription("Delete a tracker and all of its counts.")
        .addStringOption((o) => o.setName("tracker").setDescription("Which tracker").setRequired(true).setAutocomplete(true))
        .addBooleanOption((o) => o.setName("confirm").setDescription("Set to true to delete the tracker and all its counts").setRequired(true)),
    ),
  autocomplete: (interaction) => autocompleteTracker(interaction),
  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const base = { guildId: interaction.guildId, bot: botAuth(interaction) };
    const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

    const trackers = await convex().query(api.trackers.list, base);
    const find = () => {
      const key = interaction.options.getString("tracker", true);
      const found = trackers.find((t) => t.key === key);
      if (!found) {
        throw new UserError(`No tracker called "${key}". Pick one from the list that shows as you type, or run \`/tracker list\`.`);
      }
      return found;
    };
    const describe = (t: (typeof trackers)[number]) =>
      `${t.emojiDisplay} **${t.name}** (\`/${t.key}\`): ${t.enabled ? "on" : "**off**"}, ` +
      countsText(t) +
      channelsText(t) +
      (t.announce ? `, announces in <#${t.announce.channelId}>` : "") +
      (t.description ? `\n-# ${t.description}` : "");

    switch (sub) {
      case "list":
        return reply(trackers.length ? trackers.map(describe).join("\n") : "No trackers yet. Make one with `/tracker create` (reactions), `/tracker create-phrase`, `/tracker create-emoji-use` or `/tracker create-soundboard`.");
      case "create": {
        const created = await convex().mutation(api.trackers.create, {
          ...base,
          name: interaction.options.getString("name", true),
          description: interaction.options.getString("description") ?? undefined,
          emojis: splitEmojis(interaction.options.getString("emoji", true)),
          access: interaction.options.getBoolean("restricted") ? "roles" : "everyone",
          allowSelf: interaction.options.getBoolean("allow-self") ?? false,
        });
        return reply(
          `Created ${describe(created)}` +
            (created.access === "roles" && created.roleIds.length === 0
              ? "\n-# Only managers can react with it. Add roles with `/tracker role`."
              : ""),
        );
      }
      case "create-phrase": {
        const phrase = interaction.options.getString("phrase");
        const pattern = interaction.options.getString("pattern");
        if (!phrase && !pattern) throw new UserError("Give it a phrase to look for, a pattern, or both.");
        const created = await convex().mutation(api.trackers.create, {
          ...base,
          kind: "phrase",
          name: interaction.options.getString("name", true),
          description: interaction.options.getString("description") ?? undefined,
          phrases: splitPhrases(phrase ?? ""),
          pattern: pattern ?? undefined,
          emoji: interaction.options.getString("emoji") ?? "💬",
          matchCase: interaction.options.getBoolean("match-case") ?? false,
        });
        return reply(`Created ${describe(created)}\nWant earlier messages counted too? Try \`/tracker backfill\`.`);
      }
      case "create-emoji-use": {
        const created = await convex().mutation(api.trackers.create, {
          ...base,
          kind: "emojiUse",
          name: interaction.options.getString("name", true),
          description: interaction.options.getString("description") ?? undefined,
          emojis: splitEmojis(interaction.options.getString("emoji", true)),
          countReactions: interaction.options.getBoolean("count-reactions") ?? true,
        });
        return reply(`Created ${describe(created)}\nWant earlier messages counted too? Try \`/tracker backfill\`.`);
      }
      case "create-soundboard": {
        const sounds = interaction.options.getString("sounds");
        const voiceSeat = seatFromOptions(interaction);
        if (!voiceSeat) {
          return reply(
            "Choose where Otto listens: set `voice-channel`, or set `follow-busiest` to true.",
          );
        }
        const created = await convex().mutation(api.trackers.create, {
          ...base,
          kind: "soundboard",
          name: interaction.options.getString("name", true),
          description: interaction.options.getString("description") ?? undefined,
          emoji: interaction.options.getString("emoji") ?? "🔊",
          sounds: sounds === null ? [] : await resolveSounds(base, sounds),
          voiceSeat,
        });
        return reply(
          `Created ${describe(created)}\n` +
            "-# Discord only tells Otto about sounds played in the voice channel it's in, so Otto joins (muted and deafened) while people are there, and leaves when everyone has.\n" +
            `-# ${soundboardPermissionsText(created.voiceSeat)}`,
        );
      }
      case "edit": {
        const restricted = interaction.options.getBoolean("restricted");
        const t = find();
        const given = interaction.options.data[0]?.options?.filter((option) => option.name !== "tracker") ?? [];
        if (given.length === 0) throw new UserError("Nothing to change. Set at least one option.");
        const emoji = interaction.options.getString("emoji");
        const phrase = interaction.options.getString("phrase");
        const sounds = interaction.options.getString("sounds");
        const voiceSeat = seatFromOptions(interaction);
        if (voiceSeat && t.kind !== "soundboard") throw new UserError("Only soundboard trackers sit in voice.");
        const pattern = interaction.options.getString("pattern");
        // "none" removes them, like description. The tracker has to keep one or the other.
        const none = (text: string | null) => text?.trim().toLowerCase() === "none";
        const description = interaction.options.getString("description");
        const updated = await convex().mutation(api.trackers.update, {
          ...base,
          trackerId: t._id,
          name: interaction.options.getString("name") ?? undefined,
          description: description === null ? undefined : description.trim().toLowerCase() === "none" ? "" : description,
          ...(emoji === null ? {} : t.kind === "phrase" ? { emoji } : { emojis: splitEmojis(emoji) }),
          phrases: phrase === null ? undefined : none(phrase) ? [] : splitPhrases(phrase),
          pattern: pattern === null ? undefined : none(pattern) ? "" : pattern,
          matchCase: interaction.options.getBoolean("match-case") ?? undefined,
          countReactions: interaction.options.getBoolean("count-reactions") ?? undefined,
          sounds: sounds === null ? undefined : await resolveSounds(base, sounds),
          voiceSeat,
          access: restricted === null ? undefined : restricted ? "roles" : "everyone",
          allowSelf: interaction.options.getBoolean("allow-self") ?? undefined,
          showTopReactors: interaction.options.getBoolean("show-top-reactors") ?? undefined,
          enabled: interaction.options.getBoolean("enabled") ?? undefined,
        });
        return reply(`Updated ${describe(updated)}`);
      }
      case "describe":
        return suggestDescription(interaction, base, find());
      case "role": {
        const t = find();
        const role = interaction.options.getRole("role", true);
        const roleIds =
          interaction.options.getString("action", true) === "add"
            ? [...t.roleIds, role.id]
            : t.roleIds.filter((r) => r !== role.id);
        const updated = await convex().mutation(api.trackers.update, {
          ...base,
          trackerId: t._id,
          roleIds,
          // Adding a role only makes sense on a restricted tracker.
          access: roleIds.length > 0 ? "roles" : undefined,
        });
        const nowRestricted = t.kind === "reaction" && t.access === "everyone" && updated.access === "roles";
        return interaction.reply({
          content:
            `Updated ${describe(updated)}` +
            (nowRestricted ? "\n-# It was open to everyone. Now only managers and the roles above can react with it." : ""),
          flags: MessageFlags.Ephemeral,
          allowedMentions: { parse: [] },
        });
      }
      case "channels": {
        const t = find();
        const mode = interaction.options.getString("mode") as "all" | "only" | "except" | null;
        const channel = interaction.options.getChannel("channel");
        if (!mode && !channel) return reply(`${t.emojiDisplay} **${t.name}** counts ${channelsText(t, true)}.`);

        let ids = t.channelIds;
        if (channel) {
          const removing = interaction.options.getString("action") === "remove";
          // Soundboard sounds are only played in voice channels. Removing any channel is still fine.
          if (
            t.kind === "soundboard" &&
            !removing &&
            channel.type !== ChannelType.GuildVoice &&
            channel.type !== ChannelType.GuildCategory
          ) {
            throw new UserError("Soundboard trackers count in voice channels. Pick a voice channel or a category.");
          }
          ids = removing ? ids.filter((id) => id !== channel.id) : [...new Set([...ids, channel.id])];
        }
        let nextMode = mode ?? t.channelMode;
        if (channel && nextMode === "all") {
          throw new UserError("Pick a `mode` too: only the chosen channels, or all except them.");
        }
        // Removing the last channel means it counts everywhere again.
        const emptied = nextMode !== "all" && ids.length === 0;
        if (emptied) nextMode = "all";
        const updated = await convex().mutation(api.trackers.update, {
          ...base,
          trackerId: t._id,
          channelMode: nextMode,
          channelIds: nextMode === "all" ? [] : ids,
        });
        return reply(
          `${updated.emojiDisplay} **${updated.name}** now counts ${channelsText(updated, true)}.\n` +
            (emptied ? "-# No channels are chosen, so it counts in all channels.\n" : "") +
            (updated.kind === "soundboard"
              ? `-# Counts made so far stay. ${soundboardPermissionsText(updated.voiceSeat)}`
              : "-# Counts made so far stay. To count past messages in newly included channels, use `/tracker backfill`."),
        );
      }
      case "backfill": {
        const t = find();
        const range = (interaction.options.getString("range") ?? "90d") as "30d" | "90d" | "1y" | "all";
        const channel = interaction.options.getChannel("notify-channel");
        // Picking a channel implies posting there.
        const notify = (interaction.options.getString("notify") ?? (channel ? "channel" : "dm")) as "dm" | "channel" | "off";
        const notifyChannelId = notify === "channel" ? (channel?.id ?? interaction.channelId) : undefined;
        const jobId = await convex().mutation(api.backfill.start, { ...base, trackerId: t._id, range, notify, notifyChannelId });
        const where = notify === "dm" ? "Otto will DM you" : notify === "channel" ? `Otto will post in <#${notifyChannelId}>` : "";
        const note =
          (range === "all"
            ? "\n-# All time can take a while on a busy server. Otto will keep this message updated for up to 14 minutes."
            : "") +
          (where ? `\n-# ${where} when it's done.` : "");
        await reply(`Counting past messages for ${t.emojiDisplay} **${t.name}**...${note}`);
        followBackfill(interaction, base, jobId, `${t.emojiDisplay} **${t.name}**`, note);
        return;
      }
      case "announce": {
        const t = find();
        if (t.kind === "phrase" || t.kind === "soundboard") {
          throw new UserError(
            `Announcements work for reaction and emoji use trackers. ${t.emojiDisplay} **${t.name}** is a ${t.kind} tracker.`,
          );
        }
        const channel = interaction.options.getChannel("channel");
        const message = interaction.options.getString("message");
        const rescind = interaction.options.getString("take-back-message");
        const ping = interaction.options.getBoolean("ping");
        const quote = interaction.options.getBoolean("quote");
        if (interaction.options.getBoolean("off")) {
          await convex().mutation(api.trackers.update, { ...base, trackerId: t._id, announce: null });
          return reply(
            `${t.emojiDisplay} **${t.name}** won't announce anymore. Its message settings are cleared, so turning it on again starts from the default messages.`,
          );
        }
        if (!channel && message === null && rescind === null && ping === null && quote === null) {
          if (!t.announce) {
            return reply(
              `${t.emojiDisplay} **${t.name}** doesn't announce. Pick a \`channel\` to post in every time it counts.`,
            );
          }
          return reply(announceText(t, t.announce, t.announceError));
        }
        const channelId = channel?.id ?? t.announce?.channelId;
        if (!channelId) throw new UserError("Pick a `channel` to post in.");
        const updated = await convex().mutation(api.trackers.update, {
          ...base,
          trackerId: t._id,
          announce: {
            channelId,
            template: message ?? t.announce?.template ?? defaultAnnounceTemplate(t.kind),
            rescindTemplate: rescind ?? t.announce?.rescindTemplate ?? DEFAULT_RESCIND_TEMPLATE,
            // Dashboard only; keep whatever is set there.
            pileOnTemplate: t.announce?.pileOnTemplate,
            pileOnRescindTemplate: t.announce?.pileOnRescindTemplate,
            ping: ping ?? t.announce?.ping ?? false,
            quote: quote ?? t.announce?.quote ?? false,
          },
        });
        return reply(announceText(updated, updated.announce!, undefined));
      }
      case "delete": {
        const t = find();
        if (!interaction.options.getBoolean("confirm", true)) {
          return reply(`Nothing deleted. Set \`confirm\` to true to delete ${t.emojiDisplay} **${t.name}** and its counts.`);
        }
        await convex().mutation(api.trackers.remove, { ...base, trackerId: t._id });
        return reply(`Deleted ${t.emojiDisplay} **${t.name}** and its counts.`);
      }
    }
  },
};

/**
 * Ask Claude for a description and let the manager keep it, try again or
 * leave it. Only the tracker's name, emoji, phrases and pattern are sent.
 */
async function suggestDescription(
  interaction: Parameters<SlashCommand["execute"]>[0],
  base: { guildId: string; bot: ReturnType<typeof botAuth> },
  tracker: FunctionReturnType<typeof api.trackers.list>[number],
) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const label = `${tracker.emojiDisplay} **${tracker.name}**`;
  const ask = async (current?: string) =>
    (
      await convex().action(api.aiHelpers.trackerDescription, {
        ...base,
        name: tracker.name,
        kind: tracker.kind,
        emojis: tracker.emojis.map((e) => e.emojiDisplay),
        phrases: tracker.phrases,
        pattern: tracker.pattern ?? undefined,
        current,
      })
    ).description;
  const buttons = (disabled = false) =>
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("use").setLabel("Use it").setStyle(ButtonStyle.Primary).setDisabled(disabled),
      new ButtonBuilder().setCustomId("again").setLabel("Try another").setStyle(ButtonStyle.Secondary).setDisabled(disabled),
    );
  let shown = "";
  const show = (suggestion: string) => {
    shown =
      `Suggested description for ${label}:\n> ${suggestion}` +
      (tracker.description ? `\n-# Now: ${tracker.description}` : "") +
      "\n-# Only the tracker's name, emoji, phrases and pattern go to the AI.";
    return interaction.editReply({ content: shown, components: [buttons()] });
  };

  let suggestion = await ask(tracker.description);
  let message = await show(suggestion);
  for (;;) {
    const click = await message
      .awaitMessageComponent({
        componentType: ComponentType.Button,
        filter: (i) => i.user.id === interaction.user.id,
        time: 5 * 60 * 1000,
      })
      .catch(() => null);
    if (!click) {
      await interaction
        .editReply({ content: `${shown}\n-# This suggestion expired. Run \`/tracker describe\` again.`, components: [buttons(true)] })
        .catch(() => {});
      return;
    }
    if (click.customId === "use") {
      await click.deferUpdate();
      await convex().mutation(api.trackers.update, { ...base, trackerId: tracker._id, description: suggestion });
      await interaction.editReply({ content: `Saved. ${label} is now described as:\n> ${suggestion}`, components: [] });
      return;
    }
    await click.update({ components: [buttons(true)] });
    try {
      suggestion = await ask(suggestion);
    } catch (error) {
      await interaction.editReply({ content: errorMessage(error), components: [] });
      return;
    }
    message = await show(suggestion);
  }
}

/**
 * Keep the reply updated with the job's progress. Interaction replies can only
 * be edited for 15 minutes, so long jobs stop updating here (the dashboard
 * still shows them).
 */
function followBackfill(
  interaction: Parameters<SlashCommand["execute"]>[0],
  base: { guildId: string; bot: ReturnType<typeof botAuth> },
  jobId: string,
  label: string,
  /** Shown under the progress while it runs. */
  note = "",
) {
  let lastEdit = 0;
  let done = false;
  let unsubscribe: (() => void) | undefined;
  const stop = () => {
    done = true;
    clearTimeout(timeout);
    unsubscribe?.();
  };
  const timeout = setTimeout(
    () => {
      interaction.editReply({ content: `Still counting past messages for ${label}. This message won't update anymore.` }).catch(() => {});
      stop();
    },
    14 * 60 * 1000,
  );
  unsubscribe = convexLive().onUpdate(
    api.backfill.latest,
    base,
    (jobs) => {
      const job = jobs.find((j) => j._id === jobId);
      if (!job || done) return;
      const finished = job.status !== "running";
      // Edits are rate limited, so at most one every few seconds until it ends.
      if (!finished && Date.now() - lastEdit < 4000) return;
      lastEdit = Date.now();
      const countedOf = `**${job.counted}** from **${job.scanned.toLocaleString("en-US")}** messages`;
      const found = `**${job.counted}** counted from **${job.scanned.toLocaleString("en-US")}** messages checked`;
      const skipped = job.skipped.length ? `\nSkipped (no access): ${channelList(job.skipped)}` : "";
      const limited = job.stoppedAtLimit
        ? `\n-# Stopped at this server's limit of ${(job.maxMessages ?? job.scanned).toLocaleString("en-US")} messages, so it didn't read everything.`
        : "";
      const content =
        job.status === "running"
          ? `Counting past messages for ${label}: ${found} so far` +
            (job.currentChannel ? ` (in #${job.currentChannel}, channel ${job.channelIndex + 1} of ${job.channelCount})` : "") +
            note
          : job.status === "done"
            ? `Done counting past messages for ${label}: ${found}.${skipped}${limited}`
            : job.status === "cancelled"
              ? `Stopped counting past messages for ${label}: ${found}.`
              : `Couldn't finish counting past messages for ${label}: ${job.error ?? "something went wrong"}\nCounted ${countedOf} before it stopped. Run \`/tracker backfill\` again to retry.`;
      interaction.editReply({ content }).catch(() => {});
      if (finished) stop();
    },
    (error) => reportError("Backfill progress failed", error),
  );
  // In case it finished before onUpdate returned.
  if (done) unsubscribe();
}

/** What a tracker counts, and for reaction trackers who can react, for /tracker list. */
function countsText(t: FunctionReturnType<typeof api.trackers.list>[number]) {
  switch (t.kind) {
    case "phrase":
      // Phrases alone read as a short list; with a pattern, as a sentence.
      return `${t.pattern ? `counts messages that ${matchText(t, true)}` : `counts ${t.phrases.map((p) => `"${p}"`).join(", ")}`}${t.matchCase ? " (exact case)" : ""}`;
    case "soundboard":
      return (
        `counts who plays ${t.sounds.length ? t.sounds.map((s) => `"${s.name}"`).join(", ") : "soundboard sounds"} in voice, ` +
        (t.voiceSeat === "busiest" || !t.voiceSeat
          ? "Otto follows the busiest voice channel"
          : `Otto sits in <#${t.voiceSeat.channelId}>`)
      );
    case "emojiUse":
      return (
        `counts who uses ${t.emojis.map((e) => e.emojiDisplay).join(" ")} in messages` +
        (t.countReactions ? " and reactions" : "")
      );
    default:
      return (
        (t.emojis.length > 1 ? `counts ${t.emojis.map((e) => e.emojiDisplay).join(" ")}, ` : "") +
        (t.access === "everyone"
          ? "anyone can react"
          : `managers${t.roleIds.length ? " and " + t.roleIds.map((r) => `<@&${r}>`).join(" ") : " only"}`) +
        (t.allowSelf ? ", self-reactions count" : "") +
        (t.pileOns ? ", pile-ons count against the reactor" : "") +
        (t.showTopReactors ? ", shows top reactors" : "")
      );
  }
}

/**
 * Where Otto sits, from the `voice-channel` and `follow-busiest` options.
 * Undefined when neither says where.
 */
function seatFromOptions(interaction: ChatInputCommandInteraction<"cached">) {
  const channel = interaction.options.getChannel("voice-channel", false, [ChannelType.GuildVoice]);
  const busiest = interaction.options.getBoolean("follow-busiest");
  if (channel && busiest) throw new UserError("Pick a `voice-channel` or `follow-busiest`, not both.");
  if (channel) return { channelId: channel.id };
  return busiest ? ("busiest" as const) : undefined;
}

/** Sound names someone typed, as the sounds to save. "all" means every sound. */
async function resolveSounds(base: { guildId: string; bot: ReturnType<typeof botAuth> }, text: string) {
  if (text.trim().toLowerCase() === "all") return [];
  const available = await convex().action(api.soundboard.list, base);
  return splitPhrases(text).map((typed) => {
    const found = available.find((s) => s.name.toLowerCase() === typed.toLowerCase());
    if (!found) throw new UserError(`There's no sound called "${typed}" in this server's soundboard. Names ignore capitals.`);
    return { id: found.id, name: found.name, ...(found.emoji ? { emoji: found.emoji } : {}) };
  });
}

/** Where a tracker counts: ", only in #a #b" for lists, or "in all channels" when `standalone`. */
function channelsText(
  t: { channelMode: "all" | "only" | "except"; channelIds: string[]; kind?: string },
  standalone = false,
) {
  const voice = t.kind === "soundboard";
  const list = t.channelIds.map((id) => `<#${id}>`).join(" ");
  if (t.channelMode === "only") return `${standalone ? "" : ", "}only in ${list}`;
  if (t.channelMode === "except") {
    return `${standalone ? "" : ", "}${voice ? "in every voice channel" : "everywhere"} except ${list}`;
  }
  return standalone ? (voice ? "in all voice channels" : "in all channels") : "";
}

function soundboardPermissionsText(seat: "busiest" | { channelId: string } | null | undefined) {
  const named = seat && seat !== "busiest" ? `<#${seat.channelId}>` : "each voice channel it counts in";
  const settings = seat && seat !== "busiest" ? named : "each channel";
  return `Otto needs View Channel and Connect in ${named}. ${allowOttoText(["View Channel", "Connect"], settings)}`;
}

/** "#a, #b, #c and 4 more" */
function channelList(names: string[], max = 5) {
  const shown = names.slice(0, max).map((c) => `#${c}`).join(", ");
  return names.length > max ? `${shown} and ${names.length - max} more` : shown;
}

export const trackerCommands = [stats, tracker];

function announceText(
  t: { emojiDisplay: string; name: string; kind: string },
  announce: { channelId: string; template: string; rescindTemplate?: string; ping: boolean; quote?: boolean },
  error: string | undefined,
) {
  const isUse = t.kind === "emojiUse";
  return (
    `${t.emojiDisplay} **${t.name}** announces every ${isUse ? "counted use" : "counted reaction"} in <#${announce.channelId}>` +
    (announce.ping ? ", pinging the person who got the point." : " (names show without pinging).") +
    (announce.quote
      ? ` Quotes the message that ${isUse ? "counted" : "got the reaction"}, except from channels not everyone can see.`
      : "") +
    `\nMessage: \`${announce.template.replace(/`/g, "'")}\`` +
    (isUse
      ? ""
      : `\nWhen taken back: \`${(announce.rescindTemplate ?? DEFAULT_RESCIND_TEMPLATE).replace(/`/g, "'")}\``) +
    (error ? `\n⚠️ ${error}` : "") +
    `\n-# ${ANNOUNCE_PLACEHOLDERS.map((p) => `{${p.key}} ${p.description}`).join("; ")}`
  );
}
