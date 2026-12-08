import {
  SlashCommandBuilder,
  EmbedBuilder,
  type ChatInputCommandInteraction,
  type Client
} from "discord.js";
import type { BotCommand } from "../types/command.js";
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
    .setDescription("Focus timers, nested Pomodoro presets, custom work/break & cancel")
    .addSubcommandGroup(group =>
      group
        .setName("pomodoro")
        .setDescription("Pomodoro presets, breaks & quick check-in")
        .addSubcommand(sub =>
          sub
            .setName("25m")
            .setDescription("25m Focus + 5m Break")
            .addStringOption(opt =>
              opt.setName("label").setDescription("Focus label (optional)").setRequired(false)
            )
        )
        .addSubcommand(sub =>
          sub
            .setName("50m")
            .setDescription("50m Deep Study + 10m Break")
            .addStringOption(opt =>
              opt.setName("label").setDescription("Focus label (optional)").setRequired(false)
            )
        )
        .addSubcommand(sub =>
          sub
            .setName("15m")
            .setDescription("15m Quick Sprint + 3m Break")
            .addStringOption(opt =>
              opt.setName("label").setDescription("Focus label (optional)").setRequired(false)
            )
        )
        .addSubcommand(sub =>
          sub
            .setName("break")
            .setDescription("Take a 5m or 15m break")
            .addStringOption(opt =>
              opt
                .setName("duration")
                .setDescription("Break length")
                .addChoices(
                  { name: "☕ 5m Short Break", value: "5" },
                  { name: "🌿 15m Long Break", value: "15" }
                )
                .setRequired(true)
            )
        )
        .addSubcommand(sub =>
          sub
            .setName("checkin")
            .setDescription("Quick daily check-in")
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
              opt.setName("notes").setDescription("Optional notes").setRequired(false)
            )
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
          opt.setName("label").setDescription("Focus label (e.g. Study DSA)").setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("cancel")
        .setDescription("Stop and cancel your running focus timer")
    )
    .addSubcommand(sub =>
      sub
        .setName("status")
        .setDescription("View remaining time on your active timer")
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const group = interaction.options.getSubcommandGroup(false);
    const subcommand = interaction.options.getSubcommand();
    const userId = interaction.user.id;
    const channelId = interaction.channelId;

    if (group === "pomodoro") {
      if (subcommand === "checkin") {
        const type = interaction.options.getString("type", true);
        const summary = interaction.options.getString("summary", true);
        const notes = interaction.options.getString("notes") ?? "";

        if (type === "morning") {
          await saveMorningCheckin({ userId, topPriorities: summary, notes });
          const streak = await recordDailyTaskActivity(userId);
          const embed = new EmbedBuilder()
            .setColor(0x8B5CF6)
            .setTitle("🌅 Morning Check-In Logged")
            .setDescription(`**Priorities:** ${summary}${notes ? `\n**Notes:** ${notes}` : ""}`)
            .setFooter({ text: `🔥 Streak: ${streak.currentStreak}d` });
          await interaction.reply({ embeds: [embed], ephemeral: true });
          return;
        }

        await saveNightCheckin({ userId, completedSummary: summary, incompleteReasons: "", notes });
        const streak = await recordDailyTaskActivity(userId);
        const embed = new EmbedBuilder()
          .setColor(0x8B5CF6)
          .setTitle("🌙 Night Check-In Logged")
          .setDescription(`**Accomplished:** ${summary}${notes ? `\n**Tomorrow:** ${notes}` : ""}`)
          .setFooter({ text: `🔥 Streak: ${streak.currentStreak}d` });
        await interaction.reply({ embeds: [embed], ephemeral: true });
        return;
      }

      let workMins = 25;
      let breakMins = 5;
      let sessionType: "POMODORO" | "DEEP_STUDY" | "SHORT_BREAK" | "LONG_BREAK" = "POMODORO";
      let defaultLabel = "25m Pomodoro";

      if (subcommand === "50m") {
        workMins = 50;
        breakMins = 10;
        sessionType = "DEEP_STUDY";
        defaultLabel = "50m Deep Study";
      } else if (subcommand === "15m") {
        workMins = 15;
        breakMins = 3;
        sessionType = "POMODORO";
        defaultLabel = "15m Quick Sprint";
      } else if (subcommand === "break") {
        const dur = interaction.options.getString("duration", true);
        workMins = dur === "15" ? 15 : 5;
        breakMins = 0;
        sessionType = dur === "15" ? "LONG_BREAK" : "SHORT_BREAK";
        defaultLabel = dur === "15" ? "15m Long Break" : "5m Short Break";
      }

      const customLabel = subcommand === "break" ? null : interaction.options.getString("label")?.trim();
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

      const { embed, components, files } = buildPomodoroStartedCard(
        userId,
        interaction.user.username,
        label,
        workMins,
        endsAt,
        breakMins || undefined
      );

      await interaction.reply({ embeds: [embed], components, files, ephemeral: true });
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

      const { embed, components, files } = buildPomodoroStartedCard(
        userId,
        interaction.user.username,
        label,
        workMins,
        endsAt,
        breakMins || undefined
      );

      await interaction.reply({ embeds: [embed], components, files, ephemeral: true });
      return;
    }

    if (subcommand === "status") {
      const active = activeTimers.get(userId);
      const study = activeStudySessions.get(userId);
      const taskTimer = await getActiveOrPausedUserTimer(userId);

      if (!active && !study && !taskTimer) {
        await interaction.reply({
          content: "⚪ You don't have an active timer. Start one with `/timer pomodoro 25m` or `/timer custom`!",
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
  }
};
