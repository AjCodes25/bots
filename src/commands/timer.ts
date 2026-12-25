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
    .setDescription("Open your focus timer hub"),

  async execute(interaction: ChatInputCommandInteraction) {
    const userId = interaction.user.id;
    const activeTask = await getActiveOrPausedUserTimer(userId);
    const activeStudy = activeStudySessions.get(userId);
    const hasActive = Boolean(activeTask || activeStudy);

    const { embed, components, files } = buildPomodoroPresetMenu(
      userId,
      interaction.user.username
    );

    const extraRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:timer_start_picker:${userId}`)
        .setLabel("Today's Task Timer")
        .setEmoji("📋")
        .setStyle(ButtonStyle.Primary)
    );

    if (hasActive) {
      extraRow.addComponents(
        new ButtonBuilder()
          .setCustomId(`btn:enzo:view_clock:${userId}`)
          .setLabel("Status")
          .setEmoji("📊")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`btn:enzo:halt_session:${userId}`)
          .setLabel("Stop Timer")
          .setEmoji("⏹️")
          .setStyle(ButtonStyle.Danger)
      );
    }

    await interaction.reply({
      embeds: [embed],
      components: [...components, extraRow],
      files,
      ephemeral: true
    });
  }
};
