import {
  SlashCommandBuilder,
  EmbedBuilder,
  type ChatInputCommandInteraction,
  type Client
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import { renderProgressBar } from "../utils/theme.js";
import {
  buildTimerCompletionPayload,
  startStudySession,
  cancelStudySession,
  activeStudySessions
} from "../modules/study/studyService.js";
import {
  buildPomodoroStartedCard,
  buildPomodoroPresetMenu,
  pendingPomodoroLabels
} from "../ui/dashboards/enzoDashboard.js";
import { getActiveOrPausedUserTimer, stopTaskTimer } from "../bots/enzo/modules/taskTimerService.js";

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
    .setDescription("Focus timers, interactive Pomodoro presets, custom work/break & status")
    .addSubcommand(sub =>
      sub
        .setName("pomodoro")
        .setDescription("Open the interactive Pomodoro preset selection menu")
        .addStringOption(opt =>
          opt
            .setName("label")
            .setDescription("Optional focus label (e.g. Study DSA)")
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("custom")
        .setDescription("Start a custom timer with configurable work & break durations")
        .addIntegerOption(opt =>
          opt
            .setName("work")
            .setDescription("Work duration in minutes (e.g. 45)")
            .setMinValue(1)
            .setMaxValue(240)
            .setRequired(true)
        )
        .addIntegerOption(opt =>
          opt
            .setName("break")
            .setDescription("Break duration in minutes (default: 5)")
            .setMinValue(0)
            .setMaxValue(60)
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt
            .setName("label")
            .setDescription("Optional session label (e.g. Study DSA)")
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("cancel")
        .setDescription("Immediately stop and cancel your active timer")
    )
    .addSubcommand(sub =>
      sub
        .setName("status")
        .setDescription("View your currently active timer, remaining time & progress")
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const subcommand = interaction.options.getSubcommand();
    const userId = interaction.user.id;
    const channelId = interaction.channelId;

    if (subcommand === "pomodoro") {
      const label = interaction.options.getString("label")?.trim();
      if (label) {
        pendingPomodoroLabels.set(userId, label);
      } else {
        pendingPomodoroLabels.delete(userId);
      }

      const { embed, components, files } = buildPomodoroPresetMenu(
        userId,
        interaction.user.username,
        label
      );

      await interaction.reply({ embeds: [embed], components, files, ephemeral: true });
      return;
    }

    if (subcommand === "custom") {
      const workMins = interaction.options.getInteger("work", true);
      const breakMins = interaction.options.getInteger("break") ?? 5;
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

      const { embed, components, files } = buildPomodoroStartedCard(
        userId,
        interaction.user.username,
        label,
        workMins,
        endsAt,
        breakMins > 0 ? breakMins : undefined
      );

      await interaction.reply({ embeds: [embed], components, files, ephemeral: true });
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
        content: "⏹️ Your active timer has been stopped and cancelled.",
        ephemeral: true
      });
      return;
    }

    if (subcommand === "status") {
      const active = activeTimers.get(userId);
      const study = activeStudySessions.get(userId);
      const taskTimer = await getActiveOrPausedUserTimer(userId);

      if (!active && !study && !taskTimer) {
        await interaction.reply({
          content: "⚪ No timer is currently running. Start one with `/timer pomodoro` or `/timer custom`.",
          ephemeral: true
        });
        return;
      }

      let label = "Focus Session";
      let timerType = "Timer";
      let statusText = "🟢 Running";
      let elapsedSeconds = 0;
      let totalSeconds = 25 * 60;
      let endsUnix: number | null = null;

      if (study) {
        label = study.label;
        timerType = study.sessionType === "DEEP_STUDY"
          ? "Deep Study"
          : study.sessionType === "CUSTOM"
            ? "Custom Timer"
            : "Pomodoro";
        totalSeconds = study.durationMinutes * 60;
        elapsedSeconds = Math.max(0, Math.floor((Date.now() - study.startedAt.getTime()) / 1000));
        endsUnix = Math.floor(study.endsAt.getTime() / 1000);
      } else if (active) {
        label = active.label;
        timerType = "Countdown";
        totalSeconds = Math.max(1, Math.floor((active.endsAt.getTime() - active.startedAt.getTime()) / 1000));
        elapsedSeconds = Math.max(0, Math.floor((Date.now() - active.startedAt.getTime()) / 1000));
        endsUnix = Math.floor(active.endsAt.getTime() / 1000);
      } else if (taskTimer) {
        label = taskTimer.task ? taskTimer.task.title : taskTimer.label;
        timerType = "Task Timer";
        statusText = taskTimer.status === "RUNNING" ? "🟢 Running" : "🟡 Paused";
        const estMins = taskTimer.task?.estimatedMinutes && taskTimer.task.estimatedMinutes > 0
          ? taskTimer.task.estimatedMinutes
          : 25;
        totalSeconds = estMins * 60;
        elapsedSeconds = taskTimer.status === "RUNNING"
          ? taskTimer.accumulatedSeconds + Math.max(0, Math.floor((Date.now() - taskTimer.lastResumedAt.getTime()) / 1000))
          : taskTimer.accumulatedSeconds;
        const remaining = Math.max(0, totalSeconds - elapsedSeconds);
        if (taskTimer.status === "RUNNING") {
          endsUnix = Math.floor(Date.now() / 1000) + remaining;
        }
      }

      const progressBar = renderProgressBar(elapsedSeconds, totalSeconds);

      const embed = new EmbedBuilder()
        .setColor(0x8B5CF6)
        .setTitle("⏱️ Active Timer Status")
        .setDescription(
          `🎯 **Label:** **${label}**\n` +
          `🏷️ **Type:** \`${timerType}\` • **Status:** ${statusText}\n` +
          (endsUnix
            ? `⏳ **Remaining:** <t:${endsUnix}:R> (ends at <t:${endsUnix}:t>)\n\n`
            : "\n") +
          `${progressBar}`
        );

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }
  }
};
