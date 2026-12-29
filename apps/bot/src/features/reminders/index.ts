import {
  ActionRowBuilder,
  ApplicationCommandType,
  ButtonBuilder,
  ButtonStyle,
  ContextMenuCommandBuilder,
  Events,
  InteractionContextType,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import type { FunctionReturnType } from "convex/server";
import { api, convex, errorMessage, secret } from "../../core/convex";
import { env } from "../../core/env";
import { on, type Feature, type MentionCommand, type MessageMenuCommand, type SlashCommand } from "../../core/types";

type Created = FunctionReturnType<typeof api.reminders.create>;
type Deliver = "dm" | "channel";
type Confirm = "me" | "everyone";
type Prefs = FunctionReturnType<typeof api.reminders.preferences>;

const DELIVER_CHOICES = [
  { name: "By DM", value: "dm" },
  { name: "In this channel", value: "channel" },
] as const;
const CONFIRM_CHOICES = [
  { name: "Only me", value: "me" },
  { name: "Everyone in this channel", value: "everyone" },
] as const;

const WHEN_EXAMPLES = `"in 2 hours", "tomorrow at 9am" or "friday 5pm"`;

const stamp = (ms: number, style: "F" | "R" | "f") => `<t:${Math.floor(ms / 1000)}:${style}>`;

/** "⏰ Okay! I'll DM you Wed, Dec 16 at 9:00 AM (in 10 hours): call mom" */
function confirmation(r: Created) {
  const how = r.deliver === "dm" ? "DM you" : "remind you here";
  const lines = [`⏰ Okay! I'll ${how} ${stamp(r.dueAt, "F")} (${stamp(r.dueAt, "R")})${r.what ? `: ${r.what}` : "."}`];
  if (r.timeZone) {
    lines.push(`-# Times are read in ${r.timeZone} time. [Set your own timezone](<${env.dashboardUrl}/account#timezone>)`);
  }
  return lines.join("\n");
}

/** Otto's reply to /remind and the Apps menu: just for them, or for the channel if they chose. */
function confirmationReply(r: Created) {
  return r.confirm === "everyone"
    ? { content: confirmation(r), allowedMentions: { parse: [] } }
    : { content: confirmation(r), flags: MessageFlags.Ephemeral as const };
}

function describePrefs(prefs: Prefs, changed: boolean) {
  return [
    changed ? "**Saved your reminder settings**" : "**Your reminder settings**",
    `Where they go off: ${prefs.deliver === "dm" ? "by DM" : "in the channel you set them in"}`,
    `Who sees Otto's reply when you set one: ${prefs.confirm === "me" ? "only you" : "everyone in the channel"}`,
    `Hide the note when it goes off (channel reminders only): ${
      prefs.confirm === "everyone"
        ? "off while Otto's reply is for everyone, since it already shows your note"
        : prefs.private
          ? "on, so Otto only pings you"
          : "off"
    }`,
    `-# Change them with \`/remind settings\`, or on the [dashboard](<${env.dashboardUrl}/account#reminders>). "@Otto remind me" always replies for everyone.`,
  ].join("\n");
}

function shorten(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// ------------------------------------------------------------ /remind

const remind: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("remind")
    .setDescription("Get a reminder later.")
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) =>
      s
        .setName("me")
        .setDescription("Set a reminder.")
        .addStringOption((o) =>
          o.setName("when").setDescription(`e.g. ${WHEN_EXAMPLES}`).setRequired(true).setMaxLength(100),
        )
        .addStringOption((o) => o.setName("what").setDescription("What to remind you of").setMaxLength(500))
        .addStringOption((o) =>
          o
            .setName("where")
            .setDescription("Where to remind you (default: your setting, or by DM)")
            .addChoices(...DELIVER_CHOICES),
        )
        .addStringOption((o) =>
          o
            .setName("reply")
            .setDescription("Who sees Otto's reply. Everyone also shows your note when it goes off (default: your setting)")
            .addChoices(...CONFIRM_CHOICES),
        ),
    )
    .addSubcommand((s) => s.setName("list").setDescription("See your reminders that haven't gone off yet."))
    .addSubcommand((s) =>
      s
        .setName("settings")
        .setDescription("See or change your reminder settings. Leave the options out to just see them.")
        .addStringOption((o) =>
          o.setName("where").setDescription("Where reminders go off when you don't say").addChoices(...DELIVER_CHOICES),
        )
        .addStringOption((o) =>
          o
            .setName("reply")
            .setDescription("Who sees Otto's reply when you set one. Everyone also shows your note when it goes off")
            .addChoices(...CONFIRM_CHOICES),
        )
        .addBooleanOption((o) =>
          o
            .setName("private")
            .setDescription("Hide your note when a reminder goes off in a channel. Off while Otto's reply is for everyone."),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("cancel")
        .setDescription("Cancel a reminder.")
        .addStringOption((o) =>
          o.setName("reminder").setDescription("Which one").setRequired(true).setAutocomplete(true),
        ),
    ),

  async autocomplete(interaction) {
    const typed = interaction.options.getFocused().toLowerCase();
    const mine = await convex().query(api.reminders.listMine, { secret: secret(), userId: interaction.user.id });
    // Autocomplete can't show Discord timestamps, so say how far off each one is.
    const when = (ms: number) => {
      const minutes = Math.max(1, Math.round((ms - Date.now()) / 60000));
      if (minutes < 60) return `in ${minutes} min`;
      const hours = Math.round(minutes / 60);
      if (hours < 48) return `in ${hours} hour${hours === 1 ? "" : "s"}`;
      return `in ${Math.round(hours / 24)} days`;
    };
    await interaction.respond(
      mine
        .filter((r) => r.what.toLowerCase().includes(typed))
        .slice(0, 25)
        .map((r) => ({ name: shorten(`${r.what || "Reminder"} (${when(r.dueAt)})`, 100), value: r.id })),
    );
  },

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    if (sub === "me") {
      const created = await convex().mutation(api.reminders.create, {
        secret: secret(),
        guildId: interaction.guildId,
        channelId: interaction.channelId,
        userId: interaction.user.id,
        when: interaction.options.getString("when", true),
        what: interaction.options.getString("what") ?? undefined,
        deliver: (interaction.options.getString("where") ?? undefined) as Deliver | undefined,
        confirm: (interaction.options.getString("reply") ?? undefined) as Confirm | undefined,
      });
      return interaction.reply(confirmationReply(created));
    }

    if (sub === "settings") {
      const changes = {
        deliver: (interaction.options.getString("where") ?? undefined) as Deliver | undefined,
        confirm: (interaction.options.getString("reply") ?? undefined) as Confirm | undefined,
        private: interaction.options.getBoolean("private") ?? undefined,
      };
      const changed = Object.values(changes).some((value) => value !== undefined);
      const prefs = changed
        ? await convex().mutation(api.reminders.updatePreferences, {
            secret: secret(),
            userId: interaction.user.id,
            ...changes,
          })
        : await convex().query(api.reminders.preferences, { secret: secret(), userId: interaction.user.id });
      return interaction.reply({ content: describePrefs(prefs, changed), flags: MessageFlags.Ephemeral });
    }

    if (sub === "list") {
      const mine = await convex().query(api.reminders.listMine, { secret: secret(), userId: interaction.user.id });
      const content =
        mine.length === 0
          ? "You don't have any reminders waiting. Set one with `/remind me`."
          : [
              "**Your reminders**",
              ...mine.map(
                (r) =>
                  `${stamp(r.dueAt, "f")} (${stamp(r.dueAt, "R")}): ${r.what || "no note"}` +
                  `${r.deliver === "dm" ? "" : ` in <#${r.channelId}>`}`,
              ),
              "-# Cancel one with `/remind cancel`.",
            ].join("\n");
      return interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    }

    const cancelled = await convex().mutation(api.reminders.cancel, {
      secret: secret(),
      userId: interaction.user.id,
      id: interaction.options.getString("reminder", true),
    });
    return interaction.reply({
      content: `Cancelled your reminder for ${stamp(cancelled.dueAt, "f")}${cancelled.what ? `: ${cancelled.what}` : "."}`,
      flags: MessageFlags.Ephemeral,
    });
  },
};

// ------------------------------------------------------------ Apps → Remind me about this

const remindAboutThis: MessageMenuCommand = {
  data: new ContextMenuCommandBuilder()
    .setName("Remind me about this")
    .setType(ApplicationCommandType.Message)
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const modalId = `remind:${interaction.id}`;
    // Start on where they usually want reminders. A quick read, well inside Discord's 3 seconds.
    const usual = await convex()
      .query(api.reminders.preferences, { secret: secret(), userId: interaction.user.id })
      .catch((): Pick<Prefs, "deliver" | "confirm"> => ({ deliver: "dm", confirm: "me" }));
    await interaction.showModal(
      new ModalBuilder()
        .setCustomId(modalId)
        .setTitle("Remind me about this")
        .addLabelComponents(
          new LabelBuilder()
            .setLabel("When?")
            .setTextInputComponent(
              new TextInputBuilder()
                .setCustomId("when")
                .setStyle(TextInputStyle.Short)
                .setPlaceholder(`e.g. ${WHEN_EXAMPLES}`)
                .setMaxLength(100)
                .setRequired(true),
            ),
          new LabelBuilder()
            .setLabel("Note")
            .setDescription("Optional. The reminder links back to the message either way.")
            .setTextInputComponent(
              new TextInputBuilder().setCustomId("what").setStyle(TextInputStyle.Short).setMaxLength(500).setRequired(false),
            ),
          new LabelBuilder()
            .setLabel("Where")
            .setStringSelectMenuComponent(
              new StringSelectMenuBuilder()
                .setCustomId("where")
                .addOptions(
                  DELIVER_CHOICES.map((c) => ({ label: c.name, value: c.value, default: usual.deliver === c.value })),
                ),
            ),
          new LabelBuilder()
            .setLabel("Who sees Otto's reply")
            .setDescription("Otto's reply shows your note. If it's for everyone, so does the reminder when it goes off.")
            .setStringSelectMenuComponent(
              new StringSelectMenuBuilder()
                .setCustomId("reply")
                .addOptions(
                  CONFIRM_CHOICES.map((c) => ({ label: c.name, value: c.value, default: usual.confirm === c.value })),
                ),
            ),
        ),
    );

    const submitted = await interaction
      .awaitModalSubmit({ time: 10 * 60 * 1000, filter: (i) => i.customId === modalId })
      .catch(() => null);
    if (!submitted) return;
    try {
      const created = await convex().mutation(api.reminders.create, {
        secret: secret(),
        guildId: interaction.guildId,
        channelId: interaction.channelId,
        userId: interaction.user.id,
        when: submitted.fields.getTextInputValue("when"),
        what: submitted.fields.getTextInputValue("what") || undefined,
        linkUrl: interaction.targetMessage.url,
        deliver: (submitted.fields.getStringSelectValues("where")[0] ?? usual.deliver) as Deliver,
        confirm: (submitted.fields.getStringSelectValues("reply")[0] ?? usual.confirm) as Confirm,
      });
      await submitted.reply(confirmationReply(created));
    } catch (error) {
      await submitted.reply({ content: errorMessage(error), flags: MessageFlags.Ephemeral });
    }
  },
};

// ------------------------------------------------------------ @Otto remind me …

/**
 * "@Otto remind me in 2 hours to stretch". As a reply to a message, the
 * reminder links to that message ("@Otto remind me about this tomorrow").
 * Goes where they chose on the dashboard (by DM if they haven't) unless they
 * say "here" or "by DM" ("@Otto remind me here in 10 minutes"). Otto replies
 * for everyone, so the note isn't hidden when it goes off either.
 */
const remindMention: MentionCommand = {
  name: "remind",
  pattern: /^remind\s+me\b\s*(.*)$/is,
  async handle(message, match) {
    let text = match[1].trim();
    let deliver: Deliver | undefined;
    if (/^here\b/i.test(text)) {
      deliver = "channel";
      text = text.replace(/^here\b\s*/i, "");
    } else if (/^(?:by|in|over)\s+dms?\b/i.test(text)) {
      deliver = "dm";
      text = text.replace(/^(?:by|in|over)\s+dms?\b\s*/i, "");
    }
    const replyTo = message.reference?.messageId
      ? `https://discord.com/channels/${message.guildId}/${message.reference.channelId ?? message.channelId}/${message.reference.messageId}`
      : message.url;
    try {
      const created = await convex().mutation(api.reminders.create, {
        secret: secret(),
        guildId: message.guildId,
        channelId: message.channelId,
        userId: message.author.id,
        text,
        linkUrl: replyTo,
        deliver,
        // The reply below is for everyone, so the note shows when it goes off too.
        confirm: "everyone",
      });
      await message.reply({ content: confirmation(created), allowedMentions: { parse: [], repliedUser: false } });
    } catch (error) {
      await message
        .reply({ content: errorMessage(error), allowedMentions: { parse: [], repliedUser: false } })
        .catch(() => {});
    }
  },
};

// ------------------------------------------------------------ Show reminder (private reminders)

/**
 * A private reminder posts in the channel as just a ping and this button. The
 * reminder itself is only ever shown to them, as a reply nobody else sees.
 */
const showPrivateReminder = on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isButton() || !interaction.customId.startsWith("reminder:show:")) return;
  try {
    const held = await convex().query(api.reminders.showHeld, {
      secret: secret(),
      userId: interaction.user.id,
      id: interaction.customId.slice("reminder:show:".length),
    });
    const link = held.linkUrl
      ? [
          new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Go to message").setURL(held.linkUrl),
          ),
        ]
      : [];
    await interaction.reply({
      content: `⏰ ${held.what}\n-# You set this ${stamp(held.setAt, "R")}.`,
      components: link,
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    await interaction.reply({ content: errorMessage(error), flags: MessageFlags.Ephemeral }).catch(() => {});
  }
});

/** Reminders: /remind, Apps → Remind me about this, and "@Otto remind me …". */
export const reminders: Feature = {
  name: "reminders",
  commands: [remind],
  messageMenus: [remindAboutThis],
  mentions: [remindMention],
  events: [showPrivateReminder],
};
