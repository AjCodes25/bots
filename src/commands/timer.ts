import {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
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
  buildLiveClockCard,
  pendingPomodoroLabels
} from "../ui/dashboards/enzoDashboard.js";
import { createCustomPomodoroModal } from "../ui/modals/allModals.js";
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

export function cancelUserTimer(userId: string, recordElapsed: boolean = false): boolean {
  const existing = activeTimers.get(userId);
  const cancelledStudy = cancelStudySession(userId, recordElapsed);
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
    .setDescription("Focus timers — pick an option above or press Enter for the menu")
    .addStringOption(opt =>
      opt
        .setName("pomodoro")
        .setDescription("Start a Pomodoro preset")
        .addChoices(
          { name: "🍅 Pomodoro (25m / 5m)", value: "25_5" },
          { name: "📚 Deep Study (50m / 10m)", value: "50_10" },
          { name: "⚡ Quick Sprint (15m / 3m)", value: "15_3" },
          { name: "🧠 Ultra Deep (90m / 30m)", value: "90_30" }
        )
        .setRequired(false)
    )
    .addStringOption(opt =>
      opt
        .setName("custom")
        .setDescription("Custom timer (e.g. '45m' or '45m / 10m', or type 'popup')")
        .setRequired(false)
    )
    .addBooleanOption(opt =>
      opt
        .setName("status")
        .setDescription("View your active timer status")
        .setRequired(false)
    )
    .addBooleanOption(opt =>
      opt
        .setName("cancel")
        .setDescription("Stop and cancel your active timer")
        .setRequired(false)
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const userId = interaction.user.id;
    const channelId = interaction.channelId;

    const pomoChoice = interaction.options.getString("pomodoro");
    const customInput = interaction.options.getString("custom")?.trim();
    const wantStatus = interaction.options.getBoolean("status");
    const wantCancel = interaction.options.getBoolean("cancel");

    if (wantCancel) {
      const cancelledLocal = cancelUserTimer(userId);
      const stoppedTask = await stopTaskTimer(userId, interaction.client);
      await interaction.reply({
        content: cancelledLocal || stoppedTask
          ? "⏹️ Your active timer has been stopped and cancelled."
          : "⚪ You don't have an active timer running to cancel.",
        ephemeral: true
      });
      return;
    }

    if (wantStatus) {
      const { embed, components } = await buildLiveClockCard(userId, interaction.user.username);
      await interaction.reply({ embeds: [embed], components, ephemeral: true });
      return;
    }

    if (pomoChoice) {
      const presets: Record<string, { work: number; break: number; type: "POMODORO" | "DEEP_STUDY"; label: string }> = {
        "25_5": { work: 25, break: 5, type: "POMODORO", label: "Pomodoro (25m)" },
        "50_10": { work: 50, break: 10, type: "DEEP_STUDY", label: "Deep Study (50m)" },
        "15_3": { work: 15, break: 3, type: "POMODORO", label: "Quick Sprint (15m)" },
        "90_30": { work: 90, break: 30, type: "DEEP_STUDY", label: "Ultra Deep (90m)" }
      };
      const cfg = presets[pomoChoice] ?? presets["25_5"]!;
      cancelUserTimer(userId);
      const { endsAt } = startStudySession({
        client: interaction.client,
        userId,
        channelId,
        sessionType: cfg.type,
        label: cfg.label,
        durationMinutes: cfg.work,
        ephemeralFollowUp: opts => interaction.followUp(opts)
      });
      const { embed, components, files } = buildPomodoroStartedCard(
        userId,
        interaction.user.username,
        cfg.label,
        cfg.work,
        endsAt,
        cfg.break
      );
      await interaction.reply({ embeds: [embed], components, files, ephemeral: true });
      return;
    }

    if (customInput) {
      if (customInput.toLowerCase() === "popup") {
        await interaction.showModal(createCustomPomodoroModal());
        return;
      }
      const nums = customInput.match(/\d+/g);
      const workMins = Math.max(1, Math.min(240, parseInt(nums?.[0] ?? "25", 10) || 25));
      const breakMins = nums?.[1] ? Math.max(0, Math.min(60, parseInt(nums[1], 10))) : 5;
      const label = `${workMins}m Custom Focus`;

      cancelUserTimer(userId);
      const { endsAt } = startStudySession({
        client: interaction.client,
        userId,
        channelId,
        sessionType: "CUSTOM",
        label,
        durationMinutes: workMins,
        ephemeralFollowUp: opts => interaction.followUp(opts)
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

    // Default (just /timer + Enter): open the interactive Timer Hub
    const { embed, components, files } = buildPomodoroPresetMenu(
      userId,
      interaction.user.username
    );

    const extraRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:view_clock:${userId}`)
        .setLabel("Status")
        .setEmoji("📊")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`btn:enzo:halt_session:${userId}`)
        .setLabel("Cancel Timer")
        .setEmoji("⏹️")
        .setStyle(ButtonStyle.Danger)
    );

    await interaction.reply({
      embeds: [embed],
      components: [...components, extraRow],
      files,
      ephemeral: true
    });
  }
};
