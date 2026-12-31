import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ComponentType,
  DiscordAPIError,
  Events,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  RESTJSONErrorCodes,
  SlashCommandBuilder,
  ThreadAutoArchiveDuration,
  type AnyThreadChannel,
  type ButtonInteraction,
  type Guild,
  type GuildMember,
  type GuildTextBasedChannel,
  type Message,
  type MessageActionRowComponent,
  type MessageReplyOptions,
  type TopLevelComponent,
} from "discord.js";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import type { Id } from "@repo/backend/convex/_generated/dataModel";
import { PLATFORM_NAMES } from "@repo/backend/convex/lib/streamTemplates";
import { api, convex, convexLive, errorMessage, memberAuth, secret } from "../../core/convex";
import { env } from "../../core/env";
import { canReplyIn, missingPermissionReply } from "../../core/permissions";
import { reportError } from "../../core/report";
import { NO_THREADS, threadPermissionProblem } from "./threadPermissions";
import { on, type Feature, type MentionCommand, type SlashCommand } from "../../core/types";
import { help } from "../help";
import { command } from "../help/message";
import { draftEmbed, KIND_NAMES, scheduleText, type Draft } from "./draft";
import { PLAIN_THREAD_NAME, SETUP_PATTERN, setupRequest, threadName } from "./trigger";

/**
 * Ask Otto in Discord: "@Otto set up …" (or "@Otto make a tracker …", see
 * trigger.ts) or /setup opens a thread, and the
 * conversation runs there on the same backend as the dashboard's Ask Otto page
 * (convex/agent.ts). Otto's choices are buttons; typing in the thread works too,
 * without @Otto. The draft is an embed with Save, Change something and Cancel.
 * Saving calls the same create functions as the dashboard, as the person who
 * started it, so every manager check still applies.
 *
 * Only the person who started a conversation can answer in it. The thread is
 * archived once it's saved or cancelled.
 */

type ConversationId = Id<"agentConversations">;
type Conversation = NonNullable<FunctionReturnType<typeof api.agent.get>>;
type Auth = ReturnType<typeof memberAuth>;

const NO_PINGS = { parse: [], repliedUser: false } as const;
const EXAMPLE = "`@Otto set up a tracker for 🔥 reactions`";
const newOne = (guild: Guild) => `To set up something else, say ${EXAMPLE} in a channel, or use ${command(guild, "setup")}.`;
/** How long to wait for Otto's turn before giving up on posting it. */
const WAIT_MS = 10 * 60 * 1000;
/** How long the typing dots show while Otto thinks. */
const TYPING_MS = 3 * 60 * 1000;

// ------------------------------------------------------------ helpers

function errorCode(error: unknown) {
  if (!(error instanceof ConvexError)) return undefined;
  const data = error.data as { code?: string } | string;
  return typeof data === "object" ? data?.code : undefined;
}

/** What to say when a conversation can't start: the daily limit, Ask Otto being off, or not being a manager. */
function startError(error: unknown) {
  if (errorCode(error) === "FORBIDDEN") return "Only server admins can set things up with Otto.";
  return errorMessage(error);
}

const THREAD_FAILED = "Discord didn't let Otto open a thread. Try again in a minute.";

/**
 * What's wrong with opening a thread in this channel, from what Otto can do in
 * its role and in the channel: the "Update permissions" button when its role
 * lacks a permission, a pointer to the channel's settings when they block it.
 */
function threadPermissionProblemIn(channel: GuildTextBasedChannel) {
  const me = otto(channel.guild);
  return threadPermissionProblem({
    guildId: channel.guildId,
    channel: `<#${channel.id}>`,
    role: me?.permissions.bitfield,
    inChannel: me ? channel.permissionsFor(me)?.bitfield : undefined,
  });
}

/**
 * The reply when starting a conversation failed: Discord refusing to open the
 * thread for want of a permission says which kind (see threadPermissions.ts),
 * any other Discord error gets a plain note, anything else the backend's own
 * message. When Otto can't tell why Discord refused, the role one is the
 * default, as it always was.
 */
function startFailure(error: unknown, guildId: string, channel: GuildTextBasedChannel | null) {
  if (error instanceof DiscordAPIError) {
    if (error.code !== RESTJSONErrorCodes.MissingPermissions) return { content: THREAD_FAILED };
    return (channel && threadPermissionProblemIn(channel)) ?? missingPermissionReply(NO_THREADS, guildId);
  }
  return { content: startError(error) };
}

const otto = (guild: Guild) => guild.members.me;

/** Otto opens a thread off a message, so it has to be in a text or announcement channel. */
function threadProblem(channel: GuildTextBasedChannel | null) {
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
    return { content: "Otto sets things up in a thread, so start this in a text channel." };
  }
  return threadPermissionProblemIn(channel);
}

/** "@Otto" or Otto's own role, taken out of what someone typed in the thread. */
function withoutMention(message: Message<true>) {
  const botId = message.client.user.id;
  const roleId = message.guild.roles.botRoleFor(message.client.user)?.id;
  const tag = new RegExp(`<@!?${botId}>${roleId ? `|<@&${roleId}>` : ""}`, "g");
  const mentioned = tag.test(message.content);
  return { mentioned, text: message.content.replace(tag, " ").replace(/\s+/g, " ").trim() };
}

async function forThread(guildId: string, threadId: string) {
  return await convex().query(api.agent.forThread, { secret: secret(), guildId, threadId });
}

async function memberOf(guild: Guild, userId: string) {
  return guild.members.cache.get(userId) ?? (await guild.members.fetch(userId).catch(() => null));
}

const isGone = (error: unknown) =>
  error instanceof DiscordAPIError &&
  (error.code === RESTJSONErrorCodes.UnknownChannel || error.code === RESTJSONErrorCodes.UnknownMessage);

/** End a conversation whose thread is gone, as its starter. Best effort: it's deleted after a week anyway. */
async function closeQuietly(guild: Guild, userId: string, conversationId: ConversationId) {
  watching.get(conversationId)?.();
  const member = await memberOf(guild, userId);
  if (!member) return;
  await convex()
    .mutation(api.agent.close, { guildId: guild.id, bot: memberAuth(member), conversationId })
    .catch(() => {});
}

async function archive(thread: AnyThreadChannel) {
  await thread.setArchived(true, "Ask Otto conversation ended").catch(() => {});
}

// ------------------------------------------------------------ buttons

/**
 * Button ids: `ask:<action>:<conversation>:<message index>[:<choice>]`. The
 * message index is where Otto's message sits in the conversation, so a button
 * on an older message can't answer a newer question.
 */
const PREFIX = "ask";
type Action = "pick" | "save" | "change" | "cancel" | "idea";

const buttonId = (action: Action, id: ConversationId, index: number, choice?: number) =>
  [PREFIX, action, id, index, ...(choice === undefined ? [] : [choice])].join(":");

function parseButtonId(customId: string) {
  const [prefix, action, id, index, choice] = customId.split(":");
  if (prefix !== PREFIX || !action || !id || index === undefined) return null;
  return {
    action: action as Action,
    conversationId: id as ConversationId,
    index: Number(index),
    choice: choice === undefined ? undefined : Number(choice),
  };
}

const row = (...buttons: ButtonBuilder[]) => new ActionRowBuilder<ButtonBuilder>().addComponents(...buttons);

/** Otto's choices, with the one picked highlighted once they're answered. */
function choiceRows(c: Conversation, index: number, picked?: number) {
  const choices = c.messages[index]?.choices ?? [];
  if (choices.length === 0) return [];
  return [
    row(
      ...choices.map((label, i) =>
        new ButtonBuilder()
          .setCustomId(buttonId("pick", c._id, index, i))
          .setLabel(label.slice(0, 80))
          .setStyle(i === picked ? ButtonStyle.Primary : ButtonStyle.Secondary)
          .setDisabled(picked !== undefined),
      ),
    ),
  ];
}

function draftRow(c: Conversation, index: number, draft: Draft) {
  return row(
    new ButtonBuilder()
      .setCustomId(buttonId("save", c._id, index))
      .setLabel(`Save ${KIND_NAMES[draft.kind]}`)
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(buttonId("change", c._id, index))
      .setLabel("Change something")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(buttonId("cancel", c._id, index)).setLabel("Cancel").setStyle(ButtonStyle.Secondary),
  );
}

function unsupportedRow(c: Conversation, index: number) {
  return row(
    new ButtonBuilder()
      .setCustomId(buttonId("idea", c._id, index))
      .setLabel("Send it as an idea")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(buttonId("cancel", c._id, index)).setLabel("Cancel").setStyle(ButtonStyle.Secondary),
  );
}

/** A message's buttons, all turned off, keeping their styles. */
function disabledRows(components: TopLevelComponent[]) {
  return components.flatMap((top) => {
    if (top.type !== ComponentType.ActionRow) return [];
    const buttons = (top.components as MessageActionRowComponent[])
      .filter((c) => c.type === ComponentType.Button)
      .map((c) => ButtonBuilder.from(c).setDisabled(true));
    return buttons.length ? [row(...buttons)] : [];
  });
}

/** Otto's latest message with buttons, per conversation, to turn them off once it's answered. */
const prompts = new Map<ConversationId, Message>();

async function retirePrompt(conversationId: ConversationId) {
  const message = prompts.get(conversationId);
  prompts.delete(conversationId);
  if (message?.components.length) {
    await message.edit({ components: disabledRows(message.components) }).catch(() => {});
  }
}

// ------------------------------------------------------------ Otto's turn

/** Conversations Otto is working on, with how to stop watching each. */
const watching = new Map<ConversationId, () => void>();

/**
 * Wait for Otto's turn to finish, then post it in the thread. Otto's turn runs
 * in Convex; this watches the conversation live until it's no longer thinking.
 */
function follow(thread: AnyThreadChannel, auth: Auth, conversationId: ConversationId) {
  watching.get(conversationId)?.();
  let done = false;
  let unsubscribe: (() => void) | undefined;
  const typing = () => void thread.sendTyping().catch(() => {});
  typing();
  const dots = setInterval(typing, 8000);
  const stopDots = setTimeout(() => clearInterval(dots), TYPING_MS);
  const stop = () => {
    if (done) return;
    done = true;
    clearInterval(dots);
    clearTimeout(stopDots);
    clearTimeout(giveUp);
    unsubscribe?.();
    if (watching.get(conversationId) === stop) watching.delete(conversationId);
  };
  const giveUp = setTimeout(stop, WAIT_MS);
  watching.set(conversationId, stop);

  unsubscribe = convexLive().onUpdate(
    api.agent.get,
    { guildId: thread.guildId, bot: auth, conversationId },
    (c) => {
      if (done || c?.status === "thinking") return;
      stop();
      if (!c || c.status === "saved" || c.status === "closed") return;
      show(thread, c).catch(async (error) => {
        if (isGone(error)) await closeQuietly(thread.guild, c.userId, c._id);
        else reportError("Posting Otto's reply failed", error);
      });
    },
    (error) => {
      stop();
      reportError("Watching an Ask Otto conversation failed", error);
    },
  );
  if (done) unsubscribe();
}

/**
 * Take Otto's reply to post. True once per reply, so a restart (see
 * resumeWaiting) or a second watcher can't post it twice. A post that fails
 * after this isn't retried: better a missing reply than a doubled one.
 */
async function claimReply(guildId: string, c: Conversation) {
  return await convex().mutation(api.agent.claimReply, {
    secret: secret(),
    guildId,
    conversationId: c._id,
    updatedAt: c.updatedAt,
  });
}

/** Post Otto's latest message: a question with choices, a draft, or a problem. */
async function show(thread: AnyThreadChannel, c: Conversation) {
  if (!(await claimReply(thread.guildId, c))) return;
  await retirePrompt(c._id);
  const index = c.messages.length - 1;
  const last = c.messages[index];

  if (c.status === "failed") {
    await thread.send({ content: `${c.error ?? "Something went wrong."}\n-# Say something here to try again.`, allowedMentions: NO_PINGS });
    return;
  }
  if (!last || last.role !== "otto") return;

  if (c.status === "draft" && c.draft) {
    // Name the thread after what it's setting up, once that's known.
    const name = `Set up a ${KIND_NAMES[c.draft.kind]} with Otto`;
    if (thread.name === PLAIN_THREAD_NAME) await thread.setName(name).catch(() => {});
    const sent = await thread.send({
      content: last.text,
      embeds: [draftEmbed(thread.guild, c.draft)],
      components: [draftRow(c, index, c.draft)],
      allowedMentions: NO_PINGS,
    });
    prompts.set(c._id, sent);
    return;
  }

  const counter =
    !c.unsupported && c.questions > 0 ? `\n-# Question ${c.questions} of up to ${c.maxQuestions}` : "";
  const sent = await thread.send({
    content: `${last.text}${counter}`,
    components: c.unsupported ? [unsupportedRow(c, index)] : choiceRows(c, index),
    allowedMentions: NO_PINGS,
  });
  if (sent.components.length) prompts.set(c._id, sent);
}

/**
 * When the bot starts: post the replies Otto finished (or is still working on)
 * while the bot was down. Only recent ones; see agent.waitingThreads.
 */
const resumeWaiting = on(
  Events.ClientReady,
  async (client) => {
    const waiting = await convex().query(api.agent.waitingThreads, { secret: secret() });
    for (const w of waiting) {
      const guild = client.guilds.cache.get(w.guildId);
      if (!guild) continue;
      try {
        const thread = await guild.channels.fetch(w.threadId);
        const member = await memberOf(guild, w.userId);
        if (!thread?.isThread() || !member) continue;
        follow(thread, memberAuth(member), w._id);
      } catch (error) {
        if (isGone(error)) await closeQuietly(guild, w.userId, w._id);
        else reportError("Picking up an Ask Otto conversation failed", error);
      }
    }
    if (waiting.length) console.log(`Picked up ${waiting.length} Ask Otto conversation(s) from before the restart.`);
  },
  true,
);

// ------------------------------------------------------------ starting

/**
 * Start the conversation, then open its thread. A thread started from a message
 * has that message's id, so the conversation can know its thread before the
 * thread exists, and a refusal (the daily limit, not a manager) never leaves an
 * empty thread behind.
 */
async function startConversation(message: Message<true>, member: GuildMember, request: string) {
  const auth = memberAuth(member);
  const conversationId = await convex().mutation(api.agent.start, {
    guildId: message.guildId,
    bot: auth,
    text: request,
    threadId: message.id,
  });
  let thread: AnyThreadChannel;
  try {
    thread = await message.startThread({
      name: threadName(request),
      autoArchiveDuration: ThreadAutoArchiveDuration.OneDay,
      reason: "Ask Otto",
    });
  } catch (error) {
    await convex()
      .mutation(api.agent.close, { guildId: message.guildId, bot: auth, conversationId })
      .catch(() => {});
    throw error;
  }
  follow(thread, auth, conversationId);
}

const setupMention: MentionCommand = {
  name: "set up",
  worksWithoutReplying: true,
  pattern: SETUP_PATTERN,
  async handle(message, match) {
    const reply = async (response: MessageReplyOptions) => {
      if (canReplyIn(message.channel)) await message.reply({ ...response, allowedMentions: NO_PINGS });
    };
    const setup = setupRequest(match[0]);
    if (!setup) return;
    if (!setup.details) {
      return reply({
        content: `Tell me what to set up, like ${EXAMPLE}. I can set up trackers, live alerts and scheduled summaries.`,
      });
    }
    // "Make", "create" and "add" can also be a feature request ("can you add a birthday
    // tracker?"). When Otto can't start a conversation for that person or place, it answers
    // the way it answers anything else said to @Otto.
    const answerInstead = () => help.mentionFallback?.(message, match.input, "mention");
    const problem = threadProblem(message.channel);
    if (problem) return setup.setUp ? reply(problem) : answerInstead();
    const member = message.member ?? (await memberOf(message.guild, message.author.id));
    if (!member) return;
    try {
      await startConversation(message, member, setup.request);
    } catch (error) {
      if (!setup.setUp && errorCode(error) === "FORBIDDEN") return answerInstead();
      await reply(startFailure(error, message.guildId, message.channel)).catch(() => {});
    }
  },
};

const setupCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("setup")
    .setDescription("Set up a tracker, live alert or scheduled summary by chatting with Otto (server admins).")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((o) =>
      o
        .setName("what")
        .setDescription("What to set up, like a tracker for 🔥 reactions")
        .setRequired(true)
        .setMaxLength(900),
    ),
  async execute(interaction) {
    const problem = threadProblem(interaction.channel);
    if (problem) return interaction.reply({ ...problem, flags: MessageFlags.Ephemeral });
    const what = interaction.options.getString("what", true).replace(/\s+/g, " ").trim();
    // "a tracker for 🔥" reads as "set up a tracker for 🔥", like the @Otto version.
    const request = setupRequest(what)?.request ?? `Set up ${what}`;
    const response = await interaction.reply({
      content: `${interaction.user} asked Otto to set up:\n> ${what}`,
      allowedMentions: { parse: [] },
      withResponse: true,
    });
    const message = response.resource?.message;
    if (!message?.inGuild()) return;
    try {
      await startConversation(message, interaction.member, request);
    } catch (error) {
      // Nothing started, so take the request back out of the channel and say why only to them.
      await interaction.deleteReply().catch(() => {});
      await interaction.followUp({
        ...startFailure(error, interaction.guildId, interaction.channel),
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};

// ------------------------------------------------------------ in the thread

/** How long Otto's note to someone else in the thread stays up. */
const NOTE_MS = 30 * 1000;
/** Thread and person pairs already told, so their later messages skip the backend. */
const told = new Set<string>();

/**
 * Someone other than the starter posted in the thread without @Otto. The first
 * time, Otto says whose conversation it is, in a note that deletes itself after
 * 30 seconds (Discord has no private replies to messages). After that it stays
 * quiet for them; agent.tellOnce remembers, even across restarts.
 */
async function tellOthersOnce(message: Message<true>, info: NonNullable<Awaited<ReturnType<typeof forThread>>>) {
  if (info.status === "saved" || info.status === "closed") return;
  const key = `${message.channelId}:${message.author.id}`;
  if (told.has(key)) return;
  if (told.size > 10_000) told.clear();
  told.add(key);
  const first = await convex().mutation(api.agent.tellOnce, {
    secret: secret(),
    guildId: message.guildId,
    threadId: message.channelId,
    userId: message.author.id,
  });
  if (!first) return;
  const what = info.status === "draft" ? "change this draft" : "answer Otto here";
  const note = await message
    .reply({ content: `Only <@${info.userId}> can ${what}. For anything else, mention Otto.`, allowedMentions: NO_PINGS })
    .catch(() => null);
  if (note) setTimeout(() => void note.delete().catch(() => {}), NOTE_MS);
}

/**
 * Every message in an Ask Otto thread comes here instead of the @Otto router.
 * The starter's messages answer Otto, with or without @Otto. Others are told
 * once that it's the starter's conversation, then left alone so people can chat
 * there; when they @Otto, it goes to the router like anywhere else.
 */
async function threadMessage(message: Message<true>): Promise<boolean> {
  const thread = message.channel;
  if (!thread.isThread() || thread.ownerId !== message.client.user.id) return false;
  const info = await forThread(message.guildId, thread.id);
  if (!info) return false;

  const reply = (content: string) => message.reply({ content, allowedMentions: NO_PINGS }).catch(() => {});
  const { mentioned, text } = withoutMention(message);
  if (message.author.id !== info.userId) {
    if (mentioned) return false;
    await tellOthersOnce(message, info);
    return true;
  }
  if (info.status === "saved" || info.status === "closed") {
    await reply(`This conversation is over. ${newOne(message.guild)}`);
    await archive(thread);
    return true;
  }
  if (!text) return true;

  const member = message.member ?? (await memberOf(message.guild, message.author.id));
  if (!member) return true;
  const auth = memberAuth(member);
  try {
    await convex().mutation(api.agent.reply, { guildId: message.guildId, bot: auth, conversationId: info._id, text });
  } catch (error) {
    await reply(errorMessage(error));
    return true;
  }
  await retirePrompt(info._id);
  follow(thread, auth, info._id);
  return true;
}

// ------------------------------------------------------------ button presses

/**
 * What Otto says once a draft is saved: "Saved.", a link to its page on the
 * dashboard, then what was made. Live alerts and summaries have no page of
 * their own, so they link to their list.
 */
const saved = (what: string, url: string) => `Saved. [Open it on the dashboard](${url})\n${what}`;

async function saveDraft(interaction: ButtonInteraction<"cached">, draft: Draft) {
  const guildId = interaction.guildId;
  const base = { guildId, bot: memberAuth(interaction.member) };
  const dashboard = `${env.dashboardUrl}/g/${guildId}`;
  if (draft.kind === "tracker") {
    const isPhrase = draft.trackerKind === "phrase";
    const created = await convex().mutation(api.trackers.create, {
      ...base,
      kind: draft.trackerKind,
      name: draft.name,
      ...(isPhrase
        ? { emoji: draft.emojis[0], phrases: draft.phrases }
        : { emojis: draft.emojis, access: draft.access, roleIds: draft.access === "roles" ? draft.roleIds : [] }),
      channelMode: draft.channelMode,
      channelIds: draft.channelMode === "all" ? [] : draft.channelIds,
    });
    return saved(
      `${created.emojiDisplay} **${created.name}** is set up, and its leaderboard is ${command(interaction.guild, created.key)}.`,
      `${dashboard}/trackers/${encodeURIComponent(created.key)}`,
    );
  }
  if (draft.kind === "alert") {
    const result = await convex().action(api.streams.add, {
      ...base,
      url: draft.url,
      channelId: draft.channelId,
      pingRoleIds: draft.pingRoleIds,
    });
    return saved(
      `Otto will post in <#${draft.channelId}> when ${result.displayName} goes live on ${PLATFORM_NAMES[result.platform]}.`,
      `${dashboard}/streams`,
    );
  }
  await convex().action(api.autoSummaries.save, {
    ...base,
    channelId: draft.channelId,
    postChannelIds: draft.postChannelIds,
    frequency: draft.frequency,
    hour: draft.hour,
    weekday: draft.frequency === "weekly" ? draft.weekday : undefined,
    minMessages: draft.minMessages,
  });
  return saved(
    `Otto will post a summary of <#${draft.channelId}> ${scheduleText(draft)} (server timezone).`,
    `${dashboard}/summaries`,
  );
}

/** Conversations with a Save or Cancel in progress, so a double click doesn't save twice. */
const busy = new Set<ConversationId>();

const pressButton = on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isButton() || !interaction.inCachedGuild()) return;
  const parsed = parseButtonId(interaction.customId);
  if (!parsed) return;
  const thread = interaction.channel;
  const note = (content: string) =>
    interaction.replied || interaction.deferred
      ? interaction.followUp({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } })
      : interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

  try {
    if (!thread?.isThread()) return;
    const info = await forThread(interaction.guildId, thread.id);
    if (!info || info._id !== parsed.conversationId) {
      return await note("This conversation is gone. " + newOne(interaction.guild));
    }
    if (interaction.user.id !== info.userId) {
      return await note(`Only <@${info.userId}> can answer Otto here. ${newOne(interaction.guild)}`);
    }
    if (info.status === "saved" || info.status === "closed") {
      await interaction.update({ components: disabledRows(interaction.message.components) });
      return await note("This conversation is over. " + newOne(interaction.guild));
    }
    if (parsed.action === "change") {
      return await note('Type what to change here, like "only count in #general" or "ping the Mods role too".');
    }

    const auth = memberAuth(interaction.member);
    const base = { guildId: interaction.guildId, bot: auth, conversationId: info._id };
    const c = await convex().query(api.agent.get, base);
    if (!c) return await note("This conversation is gone. " + newOne(interaction.guild));
    if (c.status === "thinking") return await note("Otto is still thinking.");
    if (parsed.index !== c.messages.length - 1) {
      await interaction.update({ components: disabledRows(interaction.message.components) });
      return await note("That was an earlier message. Answer Otto's latest one.");
    }

    if (parsed.action === "pick") {
      const label = c.messages[parsed.index]?.choices?.[parsed.choice ?? -1];
      if (!label || c.status !== "asking") return await note("That choice isn't available anymore.");
      await interaction.update({ components: choiceRows(c, parsed.index, parsed.choice) });
      prompts.delete(c._id);
      await convex().mutation(api.agent.reply, { ...base, text: label });
      follow(thread, auth, c._id);
      return;
    }

    if (parsed.action === "idea") {
      const asked = [...c.messages].reverse().find((m) => m.role === "user")?.text ?? "";
      await interaction.update({
        components: [
          row(
            new ButtonBuilder()
              .setCustomId(buttonId("idea", c._id, parsed.index))
              .setLabel("Sent as an idea")
              .setStyle(ButtonStyle.Secondary)
              .setDisabled(true),
          ),
        ],
      });
      await convex().mutation(api.feedback.submitFromBot, {
        secret: secret(),
        guildId: interaction.guildId,
        userId: interaction.user.id,
        userName: interaction.member.displayName,
        kind: "idea",
        note: `Asked Otto for: ${asked}`.slice(0, 1000),
      });
      return await note(`Thanks! Your idea is on its way to the people who make Otto. ${newOne(interaction.guild)}`);
    }

    if (busy.has(c._id)) return await note("Otto is already on it.");
    busy.add(c._id);
    try {
      if (parsed.action === "cancel") {
        await interaction.update({ components: disabledRows(interaction.message.components) });
        prompts.delete(c._id);
        await convex().mutation(api.agent.close, base);
        await thread.send({ content: "Cancelled. Nothing was saved.", allowedMentions: NO_PINGS });
        await archive(thread);
        return;
      }

      // Save
      if (c.status !== "draft" || !c.draft) return await note("There's no draft to save yet.");
      await interaction.update({ components: disabledRows(interaction.message.components) });
      let saved: string;
      try {
        saved = await saveDraft(interaction, c.draft);
      } catch (error) {
        // Nothing was made: put the buttons back so they can change it or try again.
        await interaction.message.edit({ components: [draftRow(c, parsed.index, c.draft)] }).catch(() => {});
        return await note(`Couldn't save it. ${errorMessage(error)}`);
      }
      prompts.delete(c._id);
      // Saved for real; marking the conversation done can fail without losing anything.
      await convex().mutation(api.agent.markSaved, base).catch(() => {});
      await thread.send({ content: saved, allowedMentions: NO_PINGS, flags: MessageFlags.SuppressEmbeds });
      await archive(thread);
    } finally {
      busy.delete(c._id);
    }
  } catch (error) {
    await note(errorMessage(error)).catch(() => {});
  }
});

// ------------------------------------------------------------ the thread going away

const threadDeleted = on(Events.ThreadDelete, async (thread) => {
  if (thread.ownerId !== thread.client.user.id) return;
  const info = await forThread(thread.guildId, thread.id);
  if (!info || info.status === "saved" || info.status === "closed") {
    if (info) watching.get(info._id)?.();
    return;
  }
  prompts.delete(info._id);
  await closeQuietly(thread.guild, info.userId, info._id);
});

/** "@Otto set up …" and /setup: set up a tracker, live alert or scheduled summary by chatting in a thread. */
export const askOtto: Feature = {
  name: "ask otto",
  commands: [setupCommand],
  mentions: [setupMention],
  claimMessage: threadMessage,
  events: [pressButton, threadDeleted, resumeWaiting],
};
