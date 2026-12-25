import fs from "fs";
import path from "path";
import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type Client
} from "discord.js";
import { THEME } from "../../utils/theme.js";
import { prisma } from "../../database/prisma.js";

export interface StudySession {
  userId: string;
  channelId: string;
  sessionType: "POMODORO" | "DEEP_STUDY" | "SHORT_BREAK" | "LONG_BREAK" | "CUSTOM";
  label: string;
  durationMinutes: number;
  autoBreakMinutes?: number;
  taskId?: number | null;
  startedAt: Date;
  endsAt: Date;
  timeoutHandle: NodeJS.Timeout;
  ephemeralFollowUp?: (options: any) => Promise<any>;
}

export const activeStudySessions = new Map<string, StudySession>();
export const pendingTimerCompletions = new Map<string, ReturnType<typeof buildTimerCompletionPayload>>();

function recordStudyTimerSession(params: {
  userId: string;
  sessionType: StudySession["sessionType"];
  label: string;
  startedAt: Date;
  elapsedSeconds: number;
  targetDurationMinutes: number;
  taskId?: number | null;
}): void {
  const isBreak = params.sessionType === "SHORT_BREAK" || params.sessionType === "LONG_BREAK";
  if (isBreak || params.elapsedSeconds <= 0) return;

  prisma.timerSession
    .create({
      data: {
        userId: params.userId,
        taskId: params.taskId ?? null,
        sessionType: params.sessionType,
        label: params.label,
        targetDurationSeconds: params.targetDurationMinutes * 60,
        accumulatedSeconds: params.elapsedSeconds,
        status: "COMPLETED",
        startedAt: params.startedAt,
        lastResumedAt: params.startedAt,
        endedAt: new Date()
      }
    })
    .catch(console.error);
}

export function cancelStudySession(userId: string, recordElapsed: boolean = false): boolean {
  const existing = activeStudySessions.get(userId);
  if (!existing) return false;

  clearTimeout(existing.timeoutHandle);
  activeStudySessions.delete(userId);

  if (recordElapsed) {
    const isBreak = existing.sessionType === "SHORT_BREAK" || existing.sessionType === "LONG_BREAK";
    const elapsedSeconds = Math.max(0, Math.floor((Date.now() - existing.startedAt.getTime()) / 1000));
    const elapsedMinutes = Math.floor(elapsedSeconds / 60);
    if (!isBreak && elapsedSeconds > 0) {
      recordStudyTimerSession({
        userId,
        sessionType: existing.sessionType,
        label: existing.label,
        startedAt: existing.startedAt,
        elapsedSeconds,
        targetDurationMinutes: existing.durationMinutes,
        taskId: existing.taskId
      });
    }
    if (!isBreak && elapsedMinutes > 0) {
      prisma.userProfile.upsert({
        where: { userId },
        create: {
          userId,
          totalFocusMinutes: elapsedMinutes,
          weeklyFocusMinutes: elapsedMinutes
        },
        update: {
          totalFocusMinutes: { increment: elapsedMinutes },
          weeklyFocusMinutes: { increment: elapsedMinutes }
        }
      }).catch(console.error);
    }
    if (!isBreak && existing.taskId && elapsedSeconds > 0) {
      prisma.task.update({
        where: { id: existing.taskId },
        data: { actualDurationSeconds: { increment: elapsedSeconds } }
      }).catch(console.error);
    }
  }

  return true;
}

export function buildStudyStationEmbed(): {
  embed: EmbedBuilder;
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const embed = new EmbedBuilder()
    .setColor(THEME.PRIMARY)
    .setTitle("📚 Bizzies Study & Pomodoro Station")
    .setDescription(
      ">>> **Welcome to your personal deep work hub!**\nChoose a study block or break below to start an automated countdown timer. The bot will notify you when it's time to rest or start your next block."
    )
    .addFields(
      {
        name: "🍅 25m Pomodoro Focus",
        value: "The gold standard: 25 minutes of high-intensity focus with zero distractions.",
        inline: true
      },
      {
        name: "📚 50m Deep Study Block",
        value: "Extended deep-work block for complex problem solving or writing.",
        inline: true
      },
      {
        name: "☕ 5m Short Break",
        value: "Rest your eyes, hydrate, and stretch before your next sprint.",
        inline: true
      },
      {
        name: "🌿 15m Long Rest",
        value: "Take a walk and disconnect after 3-4 consecutive study sprints.",
        inline: true
      }
    )
    .setFooter({ text: "Click any button below to start your study timer immediately!" })
    .setTimestamp();

  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("study_pomodoro_25")
      .setLabel("🍅 25m Pomodoro")
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId("study_deep_50")
      .setLabel("📚 50m Deep Study")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("study_break_5")
      .setLabel("☕ 5m Short Break")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId("study_break_15")
      .setLabel("🌿 15m Long Break")
      .setStyle(ButtonStyle.Secondary)
  );

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("study_custom_open")
      .setLabel("⚙️ Custom Study Timer")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("study_status_check")
      .setLabel("⏱️ Check Remaining Time")
      .setStyle(ButtonStyle.Secondary)
  );

  return { embed, components: [row1, row2] };
}

export function buildTimerCompletionPayload(params: {
  userId: string;
  label: string;
  durationMinutes: number;
  isBreak: boolean;
  autoBreakEndsAt?: Date;
  autoBreakMinutes?: number;
  taskId?: number | null;
  currentStreak?: number;
}): {
  content: string;
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
  files?: Array<{ attachment: string; name: string }>;
} {
  const bannerPath = path.join(process.cwd(), "assets", "images", "enzo_session_complete.png");
  const hasBanner = fs.existsSync(bannerPath);
  const files: Array<{ attachment: string; name: string }> = hasBanner
    ? [{ attachment: bannerPath, name: "enzo_session_complete.png" }]
    : [];

  if (params.isBreak) {
    const bellPath = path.join(process.cwd(), "assets", "sounds", "bell.wav");
    const breakFiles = fs.existsSync(bellPath) ? [{ attachment: bellPath, name: "bell_alarm.wav" }] : [];
    const embed = new EmbedBuilder()
      .setColor(THEME.PRIMARY)
      .setTitle("☕ Break Complete! Ready to Focus?")
      .setDescription(
        `>>> 🔔 **Time's up, <@${params.userId}>!**\nYour **${params.durationMinutes}-minute break** has ended. Hope you're refreshed and energized!\n\n**Ready to lock back in?** Choose an option below to dive back into deep work:`
      )
      .setFooter({ text: "Bizzies Study System • Deep Work Protocol" })
      .setTimestamp();

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`study_pomodoro_25_${params.userId}`)
        .setLabel("🍅 Start 25m Pomodoro")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`study_deep_50_${params.userId}`)
        .setLabel("📚 Start 50m Deep Study")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`study_break_5_${params.userId}`)
        .setLabel("☕ Extend Break 5m")
        .setStyle(ButtonStyle.Secondary)
    );

    return {
      content: `🔔 **DING DING DING!** 🔔 <@${params.userId}> **Your break is complete! Time to focus!**`,
      embeds: [embed],
      components: [row],
      files: breakFiles
    };
  }

  if (!params.taskId && params.autoBreakEndsAt && params.autoBreakMinutes) {
    const breakUnix = Math.floor(params.autoBreakEndsAt.getTime() / 1000);
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:halt_session:${params.userId}`)
        .setLabel("End Break")
        .setEmoji("⏹️")
        .setStyle(ButtonStyle.Secondary)
    );
    return {
      content:
        `<@${params.userId}> Focus session completed! (**${params.label}** — ${params.durationMinutes}m)\n` +
        `☕ **Compulsory ${params.autoBreakMinutes}m break started automatically** — ends <t:${breakUnix}:R> (<t:${breakUnix}:t>).`,
      embeds: [],
      components: [row],
      files: []
    };
  }

  const row = params.taskId
    ? new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`btn:enzo:add_time_more`)
          .setLabel("Add More Time")
          .setEmoji("➕")
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(`btn:enzo:task_in_progress_${params.taskId}`)
          .setLabel("Mark Incomplete")
          .setEmoji("⏳")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`btn:enzo:task_done_${params.taskId}`)
          .setLabel("Mark Completed")
          .setEmoji("✅")
          .setStyle(ButtonStyle.Success)
      )
    : new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`btn:enzo:add_time_more`)
          .setLabel("Add More Time")
          .setEmoji("➕")
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(`study_break_5_${params.userId}`)
          .setLabel("5m Break")
          .setEmoji("☕")
          .setStyle(ButtonStyle.Secondary)
      );

  return {
    content: `<@${params.userId}> Your timer is completed! (**${params.label}** — ${params.durationMinutes}m)`,
    embeds: [],
    components: [row],
    files: []
  };
}

export function buildTimerCheckpointPayload(params: {
  userId: string;
  label: string;
  elapsedMinutes: number;
  remainingMinutes: number;
  endsAtUnix: number;
}): {
  content: string;
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const embed = new EmbedBuilder()
    .setColor(0x8B5CF6)
    .setTitle("⏱️ 14-Minute Focus Checkpoint")
    .setDescription(
      `✅ **${params.elapsedMinutes}m** completed on **${params.label}**!\n` +
      `⏳ **${params.remainingMinutes}m** remaining (ends <t:${params.endsAtUnix}:R>).\n\n` +
      `Click **Continue Timer** below so your final **Focus Session Complete!** alert stays dismissible in this chat.`
    );

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:continue_timer:${params.userId}`)
      .setLabel("Continue Timer")
      .setEmoji("▶️")
      .setStyle(ButtonStyle.Primary)
  );

  return {
    content: `<@${params.userId}>`,
    embeds: [embed],
    components: [row]
  };
}

export async function deliverTimerAlert(params: {
  client: Client;
  userId: string;
  channelId?: string | null;
  payload: ReturnType<typeof buildTimerCompletionPayload>;
  ephemeralFollowUp?: (options: any) => Promise<any>;
}): Promise<void> {
  // Always deliver timer completion alerts via private DM (never in #to-dos)
  try {
    const user = await params.client.users.fetch(params.userId);
    await user.send(params.payload);
  } catch {
    // Ignore if user has DMs closed
  }
}

export function scheduleStudyCheckpoint(_session: StudySession): void {
  // Timers run continuously without mid-session checkpoint interruptions.
}

export function startStudySession(params: {
  client: Client;
  userId: string;
  channelId: string;
  sessionType: "POMODORO" | "DEEP_STUDY" | "SHORT_BREAK" | "LONG_BREAK" | "CUSTOM";
  label: string;
  durationMinutes: number;
  autoBreakMinutes?: number;
  taskId?: number | null;
  ephemeralFollowUp?: (options: any) => Promise<any>;
}): { endsAt: Date } {
  cancelStudySession(params.userId, true);

  const now = Date.now();
  const durationMs = params.durationMinutes * 60 * 1000;
  const endsAt = new Date(now + durationMs);
  let completed = false;

  const fireCompletion = async () => {
    if (completed) return;
    completed = true;
    clearTimeout(timeoutHandle);
    clearInterval(driftGuard);
    const current = activeStudySessions.get(params.userId);
    activeStudySessions.delete(params.userId);

    let currentStreak = 1;
    const isBreak = params.sessionType === "SHORT_BREAK" || params.sessionType === "LONG_BREAK";
    if (!isBreak && params.durationMinutes > 0) {
      recordStudyTimerSession({
        userId: params.userId,
        sessionType: params.sessionType,
        label: params.label,
        startedAt: new Date(now),
        elapsedSeconds: params.durationMinutes * 60,
        targetDurationMinutes: params.durationMinutes,
        taskId: params.taskId
      });

      const updatedProfile = await prisma.userProfile.upsert({
        where: { userId: params.userId },
        create: {
          userId: params.userId,
          totalFocusMinutes: params.durationMinutes,
          weeklyFocusMinutes: params.durationMinutes
        },
        update: {
          totalFocusMinutes: { increment: params.durationMinutes },
          weeklyFocusMinutes: { increment: params.durationMinutes }
        }
      }).catch(() => null);
      if (updatedProfile) currentStreak = updatedProfile.currentStreak;
    }

    let autoBreakEndsAt: Date | undefined;
    if (!isBreak && params.autoBreakMinutes && params.autoBreakMinutes > 0) {
      const breakRes = startStudySession({
        client: params.client,
        userId: params.userId,
        channelId: params.channelId,
        sessionType: params.autoBreakMinutes >= 15 ? "LONG_BREAK" : "SHORT_BREAK",
        label: `${params.autoBreakMinutes}m Break`,
        durationMinutes: params.autoBreakMinutes
      });
      autoBreakEndsAt = breakRes.endsAt;
    }

    const payload = buildTimerCompletionPayload({
      userId: params.userId,
      label: params.label,
      durationMinutes: params.durationMinutes,
      isBreak,
      autoBreakEndsAt,
      autoBreakMinutes: params.autoBreakMinutes,
      taskId: params.taskId,
      currentStreak
    });

    await deliverTimerAlert({
      client: params.client,
      userId: params.userId,
      channelId: params.channelId,
      payload,
      ephemeralFollowUp: current?.ephemeralFollowUp ?? params.ephemeralFollowUp
    });
  };

  const timeoutHandle = setTimeout(() => {
    void fireCompletion();
  }, durationMs);

  // Guard against setTimeout drift on long timers
  const driftGuard = setInterval(() => {
    if (!activeStudySessions.has(params.userId)) {
      clearInterval(driftGuard);
      return;
    }
    if (Date.now() >= endsAt.getTime()) {
      void fireCompletion();
    }
  }, 5000);

  const session: StudySession = {
    userId: params.userId,
    channelId: params.channelId,
    sessionType: params.sessionType,
    label: params.label,
    durationMinutes: params.durationMinutes,
    autoBreakMinutes: params.autoBreakMinutes,
    taskId: params.taskId,
    startedAt: new Date(now),
    endsAt,
    timeoutHandle,
    ephemeralFollowUp: params.ephemeralFollowUp
  };

  activeStudySessions.set(params.userId, session);

  return { endsAt };
}

