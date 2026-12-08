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
import {
  buildTimerCompletionPayload,
  startStudySession,
  cancelStudySession,
  activeStudySessions
} from "../modules/study/studyService.js";
import { buildPomodoroStartedCard } from "../ui/dashboards/enzoDashboard.js";
import { getActiveOrPausedUserTimer, stopTaskTimer } from "../bots/enzo/modules/taskTimerService.js";
import { saveMorningCheckin, saveNightCheckin } from "../modules/checkins/checkinService.js";
import { recordDailyTaskActivity } from "../modules/users/userService.js";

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
  const cancelledStudy = cancelStudySession(userId);
  if (!existing) return cancelledStudy;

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
  cancelUserTimer(params.userId);

  const now = Date.now();
  const endsAt = new Date(now + params.durationMs);

  const timeoutHandle = setTimeout(async () => {
    activeTimers.delete(params.userId);

    try {
      const durationMinutes = Math.max(1, Math.round(params.durationMs / (60 * 1000)));
      const channel = await params.client.channels.fetch(params.channelId).catch(() => null);

      if (channel && channel.isSendable()) {
        const payload = buildTimerCompletionPayload({
          userId: params.userId,
          label: params.label,
          durationMinutes,
          isBreak: false
        });

        await channel.send(payload);
      }

      const user = await params.client.users.fetch(params.userId).catch(() => null);
      if (user) {
        await user.send({
          content: `🔔 **Timer Complete!** Your focus timer (**${params.label}**) just finished!`
        }).catch(() => null);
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
    .setDescription("Focus timers, Pomodoro sprints, custom work/break blocks & check-ins")
    .addSubcommand(sub =>
      sub
        .setName("pomodoro")
        .setDescription("Start a Pomodoro or break preset directly")
        .addStringOption(opt =>
          opt
            .setName("preset")
            .setDescription("Choose focus/break preset (default: 25m / 5m)")
            .addChoices(
              { name: "🍅 25m Focus / 5m Break", value: "25_5" },
              { name: "⚡ 50m Deep Study / 10m Break", value: "50_10" },
              { name: "🚀 15m Quick Sprint / 3m Break", value: "15_3" },
              { name: "☕ 5m Short Break", value: "break_5" },
              { name: "🌿 15m Long Break", value: "break_15" }
            )
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt
            .setName("label")
            .setDescription("What are you focusing on?")
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("25m")
        .setDescription("Instant 25m Pomodoro sprint (with 5m break)")
        .addStringOption(opt =>
          opt.setName("label").setDescription("Focus label (optional)").setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("50m")
        .setDescription("Instant 50m Deep Study block (with 10m break)")
        .addStringOption(opt =>
          opt.setName("label").setDescription("Focus label (optional)").setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("custom")
        .setDescription("Custom timer with work & break sections")
        .addIntegerOption(opt =>
          opt
            .setName("work")
            .setDescription("Work section duration in minutes (e.g. 45)")
            .setMinValue(1)
            .setMaxValue(240)
            .setRequired(true)
        )
        .addIntegerOption(opt =>
          opt
            .setName("break")
            .setDescription("Break section duration in minutes (e.g. 10)")
            .setMinValue(0)
            .setMaxValue(60)
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt
            .setName("label")
            .setDescription("Focus label (e.g. Study DSA)")
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("start")
        .setDescription("Start a custom countdown with duration & unit")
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
            .setDescription("What are you focusing on?")
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("status")
        .setDescription("View remaining time on your active timer")
    )
    .addSubcommand(sub =>
      sub
        .setName("cancel")
        .setDescription("Stop and cancel your running focus timer")
    )
    .addSubcommand(sub =>
      sub
        .setName("checkin")
        .setDescription("Quick daily check-in (no popup)")
        .addStringOption(opt =>
          opt
            .setName("type")
            .setDescription("Morning priorities or Night reflection")
            .addChoices(
              { name: "🌅 Morning Check-In", value: "morning" },
              { name: "🌙 Night Check-In", value: "night" }
            )
            .setRequired(true)
        )
        .addStringOption(opt =>
          opt
            .setName("summary")
            .setDescription("Top priorities (morning) or what you accomplished (night)")
            .setRequired(true)
        )
        .addStringOption(opt =>
          opt
            .setName("notes")
            .setDescription("Optional notes or tomorrow's focus")
            .setRequired(false)
        )
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const subcommand = interaction.options.getSubcommand();
    const userId = interaction.user.id;
    const channelId = interaction.channelId;

    if (subcommand === "pomodoro" || subcommand === "25m" || subcommand === "50m") {
      const preset = subcommand === "25m"
        ? "25_5"
        : subcommand === "50m"
          ? "50_10"
          : (interaction.options.getString("preset") ?? "25_5");

      const customLabel = interaction.options.getString("label")?.trim();

      let workMins = 25;
      let breakMins = 5;
      let sessionType: "POMODORO" | "DEEP_STUDY" | "SHORT_BREAK" | "LONG_BREAK" = "POMODORO";
      let defaultLabel = "25m Pomodoro Sprint";

      if (preset === "50_10") {
        workMins = 50;
        breakMins = 10;
        sessionType = "DEEP_STUDY";
        defaultLabel = "50m Deep Study Block";
      } else if (preset === "15_3") {
        workMins = 15;
        breakMins = 3;
        sessionType = "POMODORO";
        defaultLabel = "15m Quick Sprint";
      } else if (preset === "break_5") {
        workMins = 5;
        breakMins = 0;
        sessionType = "SHORT_BREAK";
        defaultLabel = "5m Short Break";
      } else if (preset === "break_15") {
        workMins = 15;
        breakMins = 0;
        sessionType = "LONG_BREAK";
        defaultLabel = "15m Long Break";
      }

      const label = customLabel || defaultLabel;
      cancelUserTimer(userId);
      const { endsAt } = startStudySession({
        client: interaction.client,
        userId,
        channelId,
        sessionType,
        label,
        durationMinutes: workMins
      });

      const { embed, components } = buildPomodoroStartedCard(
        userId,
        interaction.user.username,
        label,
        workMins,
        endsAt,
        breakMins || undefined
      );

      await interaction.reply({ embeds: [embed], components, ephemeral: true });
      return;
    }

    if (subcommand === "custom") {
      const workMins = interaction.options.getInteger("work", true);
      const breakMins = interaction.options.getInteger("break") ?? 0;
      const label = interaction.options.getString("label")?.trim() || `${workMins}m Custom Focus`;

      cancelUserTimer(userId);
      const { endsAt } = startStudySession({
        client: interaction.client,
        userId,
        channelId,
        sessionType: "CUSTOM",
        label,
        durationMinutes: workMins
      });

      const { embed, components } = buildPomodoroStartedCard(
        userId,
        interaction.user.username,
        label,
        workMins,
        endsAt,
        breakMins || undefined
      );

      await interaction.reply({ embeds: [embed], components, ephemeral: true });
      return;
    }

    if (subcommand === "start") {
      const duration = interaction.options.getInteger("duration", true);
      const unit = interaction.options.getString("unit") ?? "minutes";
      const label = interaction.options.getString("label") ?? "Focus Session";

      let multiplier = 60 * 1000;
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
        .setColor(0x8B5CF6)
        .setTitle("⏱️ Focus Timer Running")
        .setDescription(
          `🎯 **Focus:** **${label}**\n` +
          `⏳ **Remaining:** <t:${Math.floor(endsAt.getTime() / 1000)}:R>\n` +
          `🕒 **Ends At:** <t:${Math.floor(endsAt.getTime() / 1000)}:T>`
        )
        .setFooter({ text: "You'll get an alert ping when time is up! 🔔" });

      await interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
      return;
    }

    if (subcommand === "status") {
      const active = activeTimers.get(userId);
      const study = activeStudySessions.get(userId);
      const taskTimer = await getActiveOrPausedUserTimer(userId);

      if (!active && !study && !taskTimer) {
        await interaction.reply({
          content: "⚪ You don't have an active timer. Start one with `/timer 25m`, `/timer 50m`, or `/timer custom`!",
          ephemeral: true
        });
        return;
      }

      const label = active?.label ?? study?.label ?? taskTimer?.label ?? "Focus";
      const endsAt = active?.endsAt ?? study?.endsAt;

      const embed = new EmbedBuilder()
        .setColor(0x8B5CF6)
        .setTitle("⏱️ Active Timer Status")
        .setDescription(
          `🎯 **Focus:** **${label}**\n` +
          (endsAt
            ? `⏳ **Remaining:** <t:${Math.floor(endsAt.getTime() / 1000)}:R>\n🕒 **Ends At:** <t:${Math.floor(endsAt.getTime() / 1000)}:T>`
            : `🟢 **Status:** ${taskTimer?.status}`)
        );

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (subcommand === "cancel") {
      const cancelledLocal = cancelUserTimer(userId);
      const stoppedTask = await stopTaskTimer(userId, interaction.client);

      if (!cancelledLocal && !stoppedTask) {
        await interaction.reply({
          content: "⚪ You don't have an active timer running to cancel.",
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

    if (subcommand === "checkin") {
      const type = interaction.options.getString("type", true);
      const summary = interaction.options.getString("summary", true);
      const notes = interaction.options.getString("notes") ?? "";

      if (type === "morning") {
        await saveMorningCheckin({
          userId,
          topPriorities: summary,
          notes
        });
        const streak = await recordDailyTaskActivity(userId);

        const embed = new EmbedBuilder()
          .setColor(0x8B5CF6)
          .setTitle("🌅 Morning Check-In Logged")
          .setDescription(`**Priorities:** ${summary}${notes ? `\n**Notes:** ${notes}` : ""}`)
          .setFooter({ text: `🔥 Streak: ${streak.currentStreak}d` });

        await interaction.reply({ embeds: [embed], ephemeral: true });
        return;
      }

      await saveNightCheckin({
        userId,
        completedSummary: summary,
        incompleteReasons: "",
        notes
      });
      const streak = await recordDailyTaskActivity(userId);

      const embed = new EmbedBuilder()
        .setColor(0x8B5CF6)
        .setTitle("🌙 Night Check-In Logged")
        .setDescription(`**Accomplished:** ${summary}${notes ? `\n**Tomorrow:** ${notes}` : ""}`)
        .setFooter({ text: `🔥 Streak: ${streak.currentStreak}d` });

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }
  }
};
