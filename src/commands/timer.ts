import {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type ChatInputCommandInteraction,
  type Client
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import { THEME } from "../utils/theme.js";
import { buildTimerCompletionPayload } from "../modules/study/studyService.js";

interface ActiveTimer {
  userId: string;
  channelId: string;
  label: string;
  startedAt: Date;
  endsAt: Date;
  timeoutHandle: NodeJS.Timeout;
}

export const activeTimers = new Map<string, ActiveTimer>();

export function cancelUserTimer(userId: string): boolean {
  const existing = activeTimers.get(userId);
  if (!existing) return false;

  clearTimeout(existing.timeoutHandle);
  activeTimers.delete(userId);
  return true;
}

export function startUserTimer(params: {
  client: Client;
  userId: string;
  channelId: string;
  label: string;
  durationMs: number;
}): { endsAt: Date } {
  // Cancel any existing timer first
  cancelUserTimer(params.userId);

  const now = Date.now();
  const endsAt = new Date(now + params.durationMs);

  const timeoutHandle = setTimeout(async () => {
    activeTimers.delete(params.userId);

    try {
      const channel = await params.client.channels.fetch(params.channelId).catch(() => null);

      if (channel && channel.isSendable()) {
        const payload = buildTimerCompletionPayload({
          userId: params.userId,
          label: params.label,
          durationMinutes: Math.round(params.durationMs / (60 * 1000)),
          isBreak: false
        });

        await channel.send(payload);
      }
    } catch (err) {
      console.error("Failed to deliver timer alarm:", err);
    }
  }, params.durationMs);

  activeTimers.set(params.userId, {
    userId: params.userId,
    channelId: params.channelId,
    label: params.label,
    startedAt: new Date(now),
    endsAt,
    timeoutHandle
  });

  return { endsAt };
}

export const timerCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("timer")
    .setDescription("Personal focus timer and Pomodoro sprints")
    .addSubcommand(sub =>
      sub
        .setName("start")
        .setDescription("Start a personal focus timer")
        .addIntegerOption(opt =>
          opt
            .setName("duration")
            .setDescription("Duration number (e.g. 25, 45, 15)")
            .setMinValue(1)
            .setMaxValue(720)
            .setRequired(true)
        )
        .addStringOption(opt =>
          opt
            .setName("unit")
            .setDescription("Measure of time (default: Minutes)")
            .addChoices(
              { name: "Minutes", value: "minutes" },
              { name: "Hours", value: "hours" },
              { name: "Seconds", value: "seconds" }
            )
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt
            .setName("label")
            .setDescription("What are you focusing on? (e.g. Deep Work, Reading, Coding)")
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("pomodoro")
        .setDescription("Start a classic 25-minute Pomodoro focus sprint")
        .addStringOption(opt =>
          opt
            .setName("label")
            .setDescription("Session label (default: 25-min Pomodoro Sprint)")
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("status")
        .setDescription("Check the remaining time on your active focus timer")
    )
    .addSubcommand(sub =>
      sub
        .setName("cancel")
        .setDescription("Stop and cancel your running focus timer")
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const subcommand = interaction.options.getSubcommand();
    const userId = interaction.user.id;
    const channelId = interaction.channelId;

    if (subcommand === "start") {
      const duration = interaction.options.getInteger("duration", true);
      const unit = interaction.options.getString("unit") ?? "minutes";
      const label = interaction.options.getString("label") ?? "Focus Session";

      let multiplier = 60 * 1000; // minutes
      if (unit === "seconds") multiplier = 1000;
      if (unit === "hours") multiplier = 3600 * 1000;

      const durationMs = duration * multiplier;

      const { endsAt } = startUserTimer({
        client: interaction.client,
        userId,
        channelId,
        label,
        durationMs
      });

      const cancelBtn = new ButtonBuilder()
        .setCustomId(`timer_cancel_${userId}`)
        .setLabel("Cancel Timer")
        .setStyle(ButtonStyle.Danger)
        .setEmoji("⏹️");

      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(cancelBtn);

      const embed = new EmbedBuilder()
        .setColor(THEME.WARNING)
        .setTitle("⏱️ Personal Focus Timer Running")
        .setDescription(`>>> 🎯 **Focus Target:** **${label}**\n\n⏳ **Remaining:** <t:${Math.floor(endsAt.getTime() / 1000)}:R>\n🕒 **Ends At:** <t:${Math.floor(endsAt.getTime() / 1000)}:T>`)
        .setFooter({ text: "Stay focused! The bot will alert you when time is up." })
        .setTimestamp();

      await interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
      return;
    }

    if (subcommand === "pomodoro") {
      const label = interaction.options.getString("label") ?? "25-min Pomodoro Sprint";
      const durationMs = 25 * 60 * 1000;

      const { endsAt } = startUserTimer({
        client: interaction.client,
        userId,
        channelId,
        label,
        durationMs
      });

      const cancelBtn = new ButtonBuilder()
        .setCustomId(`timer_cancel_${userId}`)
        .setLabel("Cancel Pomodoro")
        .setStyle(ButtonStyle.Danger)
        .setEmoji("⏹️");

      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(cancelBtn);

      const embed = new EmbedBuilder()
        .setColor(THEME.PRIMARY)
        .setTitle("🍅 Pomodoro Focus Block Started (25m)")
        .setDescription(`>>> 🎯 **Sprint:** **${label}**\n\n⏳ **Time Remaining:** <t:${Math.floor(endsAt.getTime() / 1000)}:R>\n🕒 **Ends At:** <t:${Math.floor(endsAt.getTime() / 1000)}:T>`)
        .setFooter({ text: "Lock in! Put away distractions until the timer ends." })
        .setTimestamp();

      await interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
      return;
    }

    if (subcommand === "status") {
      const active = activeTimers.get(userId);

      if (!active) {
        await interaction.reply({
          content: "You don't have any active timers running! Start one with `/timer start` or `/timer pomodoro`.",
          ephemeral: true
        });
        return;
      }

      const embed = new EmbedBuilder()
        .setColor(THEME.WARNING)
        .setTitle("⏱️ Active Timer Status")
        .setDescription(`>>> 🎯 **Focus:** **${active.label}**\n\n⏳ **Time Left:** <t:${Math.floor(active.endsAt.getTime() / 1000)}:R>\n🕒 **Ends At:** <t:${Math.floor(active.endsAt.getTime() / 1000)}:T>`)
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (subcommand === "cancel") {
      const cancelled = cancelUserTimer(userId);

      if (!cancelled) {
        await interaction.reply({
          content: "You don't have an active timer running to cancel.",
          ephemeral: true
        });
        return;
      }

      await interaction.reply({
        content: "⏹️ Your active focus timer has been stopped and cancelled.",
        ephemeral: true
      });
      return;
    }
  }
};

