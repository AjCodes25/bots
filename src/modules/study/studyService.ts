import fs from "fs";
import path from "path";
import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Events,
  type Client
} from "discord.js";
import { THEME } from "../../utils/theme.js";
import { prisma } from "../../database/prisma.js";
import { refreshUserPublicTaskBoard } from "../../ui/dashboards/enzoDashboard.js";
import { syncUserRankAcrossGuilds } from "../community/rankService.js";

function formatTimerMins(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

export interface StudySession {
  dbSessionId?: number;
  dbCreatePromise?: Promise<number | null>;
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
  driftGuard?: NodeJS.Timeout;
  ephemeralFollowUp?: (options: any) => Promise<any>;
}

export const activeStudySessions = new Map<string, StudySession>();
export const pendingTimerCompletions = new Map<string, ReturnType<typeof buildTimerCompletionPayload>>();

async function createRunningStudyDbSession(params: {
  userId: string;
  channelId: string;
  sessionType: StudySession["sessionType"];
  label: string;
  startedAt: Date;
  targetDurationMinutes: number;
  taskId?: number | null;
}): Promise<number | null> {
  try {
    await prisma.userProfile.upsert({
      where: { userId: params.userId },
      create: { userId: params.userId },
      update: {}
    });
    const row = await prisma.timerSession.create({
      data: {
        userId: params.userId,
        channelId: params.channelId || null,
        taskId: params.taskId ?? null,
        sessionType: params.sessionType,
        label: params.label,
        targetDurationSeconds: params.targetDurationMinutes * 60,
        accumulatedSeconds: 0,
        status: "RUNNING",
        startedAt: params.startedAt,
        lastResumedAt: params.startedAt
      }
    });
    return row.id;
  } catch (err) {
    console.error("Failed to persist study timer session:", err);
    return null;
  }
}

async function finalizeStudyDbSession(params: {
  session?: StudySession;
  userId: string;
  sessionType: StudySession["sessionType"];
  label: string;
  startedAt: Date;
  elapsedSeconds: number;
  targetDurationMinutes: number;
  taskId?: number | null;
  status: "COMPLETED" | "CANCELLED";
}): Promise<void> {
  try {
    let dbId = params.session?.dbSessionId;
    if (!dbId && params.session?.dbCreatePromise) {
      dbId = (await params.session.dbCreatePromise) ?? undefined;
    }

    if (dbId) {
      await prisma.timerSession.update({
        where: { id: dbId },
        data: {
          status: params.status,
          accumulatedSeconds: params.elapsedSeconds,
          endedAt: new Date()
        }
      });
      return;
    }

    const updated = await prisma.timerSession.updateMany({
      where: {
        userId: params.userId,
        sessionType: { not: "TASK_TIMER" },
        status: "RUNNING"
      },
      data: {
        status: params.status,
        accumulatedSeconds: params.elapsedSeconds,
        endedAt: new Date()
      }
    });

    if (updated.count === 0 && params.status === "COMPLETED" && params.elapsedSeconds > 0) {
      const isBreak = params.sessionType === "SHORT_BREAK" || params.sessionType === "LONG_BREAK";
      if (!isBreak) {
        await prisma.timerSession.create({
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
        });
      }
    }
  } catch (err) {
    console.error("Failed to finalize study timer session:", err);
  }
}

export function cancelStudySession(userId: string, recordElapsed: boolean = false): boolean {
  const existing = activeStudySessions.get(userId);
  if (!existing) return false;

  clearTimeout(existing.timeoutHandle);
  if (existing.driftGuard) clearInterval(existing.driftGuard);
  activeStudySessions.delete(userId);

  const isBreak = existing.sessionType === "SHORT_BREAK" || existing.sessionType === "LONG_BREAK";
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - existing.startedAt.getTime()) / 1000));
  const elapsedMinutes = Math.floor(elapsedSeconds / 60);
  const shouldComplete = Boolean(recordElapsed && !isBreak && elapsedSeconds > 0);

  void finalizeStudyDbSession({
    session: existing,
    userId,
    sessionType: existing.sessionType,
    label: existing.label,
    startedAt: existing.startedAt,
    elapsedSeconds,
    targetDurationMinutes: existing.durationMinutes,
    taskId: existing.taskId,
    status: shouldComplete ? "COMPLETED" : "CANCELLED"
  });

  if (recordElapsed) {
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
  if (params.isBreak) {
    const embed = new EmbedBuilder()
      .setColor(0x8B5CF6)
      .setTitle("☕ Break Complete")
      .setDescription(
        `Your **${formatTimerMins(params.durationMinutes)}** break has finished.\n` +
        `Ready to jump back into your next focus block?`
      )
      .setFooter({ text: "Enzo Focus Timer" })
      .setTimestamp();

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`study_pomodoro_25_${params.userId}`)
        .setLabel("25m Pomodoro")
        .setEmoji("🍅")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`study_deep_50_${params.userId}`)
        .setLabel("50m Deep Study")
        .setEmoji("📚")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`study_break_5_${params.userId}`)
        .setLabel("+5m Break")
        .setEmoji("☕")
        .setStyle(ButtonStyle.Secondary)
    );

    return {
      content: "",
      embeds: [embed],
      components: [row],
      files: []
    };
  }

  if (!params.taskId && params.autoBreakEndsAt && params.autoBreakMinutes) {
    const breakUnix = Math.floor(params.autoBreakEndsAt.getTime() / 1000);
    const embed = new EmbedBuilder()
      .setColor(0x8B5CF6)
      .setTitle("🍅 Focus Session Complete!")
      .setDescription(
        `**Session:** ${params.label} (\`${formatTimerMins(params.durationMinutes)}\`)\n` +
        `☕ **Compulsory ${formatTimerMins(params.autoBreakMinutes)} break started** — \`${formatTimerMins(params.autoBreakMinutes)}\` (ends <t:${breakUnix}:t>).`
      )
      .setFooter({ text: `Enzo Focus Timer${params.currentStreak ? ` • 🔥 ${params.currentStreak}d streak` : ""}` })
      .setTimestamp();

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:halt_session:${params.userId}`)
        .setLabel("End Break")
        .setEmoji("⏹️")
        .setStyle(ButtonStyle.Secondary)
    );

    return {
      content: "",
      embeds: [embed],
      components: [row],
      files: []
    };
  }

  const embed = new EmbedBuilder()
    .setColor(THEME.SUCCESS)
    .setTitle("✅ Timer Complete!")
    .setDescription(
      `**Session:** ${params.label}\n` +
      `**Recorded:** \`${formatTimerMins(params.durationMinutes)}\``
    )
    .setFooter({ text: `Enzo Focus Timer${params.currentStreak ? ` • 🔥 ${params.currentStreak}d streak` : ""}` })
    .setTimestamp();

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
    content: "",
    embeds: [embed],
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
  } catch (err) {
    console.warn(`[Timer DM] Failed to DM user ${params.userId}:`, (err as Error).message);
  }
}

export function scheduleStudyCheckpoint(_session: StudySession): void {
  // Timers run continuously without mid-session checkpoint interruptions.
}

function scheduleStudySessionRuntime(params: {
  client: Client;
  userId: string;
  channelId: string;
  sessionType: StudySession["sessionType"];
  label: string;
  durationMinutes: number;
  autoBreakMinutes?: number;
  taskId?: number | null;
  startedAt: Date;
  endsAt: Date;
  dbSessionId?: number;
  dbCreatePromise?: Promise<number | null>;
  ephemeralFollowUp?: (options: any) => Promise<any>;
}): void {
  const remainingMs = Math.max(1000, params.endsAt.getTime() - Date.now());
  let completed = false;

  const fireCompletion = async () => {
    if (completed) return;
    if (activeStudySessions.get(params.userId) !== session) {
      clearTimeout(timeoutHandle);
      clearInterval(driftGuard);
      return;
    }
    completed = true;
    clearTimeout(timeoutHandle);
    clearInterval(driftGuard);
    const current = activeStudySessions.get(params.userId);
    activeStudySessions.delete(params.userId);

    let currentStreak = 1;
    const isBreak = params.sessionType === "SHORT_BREAK" || params.sessionType === "LONG_BREAK";
    await finalizeStudyDbSession({
      session: current ?? session,
      userId: params.userId,
      sessionType: params.sessionType,
      label: params.label,
      startedAt: params.startedAt,
      elapsedSeconds: isBreak ? 0 : params.durationMinutes * 60,
      targetDurationMinutes: params.durationMinutes,
      taskId: params.taskId,
      status: "COMPLETED"
    });

    if (!isBreak && params.durationMinutes > 0) {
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

    void refreshUserPublicTaskBoard(params.client, params.userId);
    if (!isBreak) {
      void syncUserRankAcrossGuilds(params.client, params.userId).catch(console.error);
    }
  };

  const timeoutHandle = setTimeout(() => {
    void fireCompletion();
  }, remainingMs);

  // Guard against setTimeout drift on long timers
  const driftGuard = setInterval(() => {
    if (activeStudySessions.get(params.userId) !== session) {
      clearInterval(driftGuard);
      return;
    }
    if (Date.now() >= params.endsAt.getTime()) {
      void fireCompletion();
    }
  }, 5000);

  const session: StudySession = {
    dbSessionId: params.dbSessionId,
    dbCreatePromise: params.dbCreatePromise,
    userId: params.userId,
    channelId: params.channelId,
    sessionType: params.sessionType,
    label: params.label,
    durationMinutes: params.durationMinutes,
    autoBreakMinutes: params.autoBreakMinutes,
    taskId: params.taskId,
    startedAt: params.startedAt,
    endsAt: params.endsAt,
    timeoutHandle,
    driftGuard,
    ephemeralFollowUp: params.ephemeralFollowUp
  };

  if (params.dbCreatePromise) {
    void params.dbCreatePromise.then(id => {
      if (id) session.dbSessionId = id;
    });
  }

  activeStudySessions.set(params.userId, session);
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
  const startedAt = new Date(now);
  const durationMs = params.durationMinutes * 60 * 1000;
  const endsAt = new Date(now + durationMs);

  const dbCreatePromise = createRunningStudyDbSession({
    userId: params.userId,
    channelId: params.channelId,
    sessionType: params.sessionType,
    label: params.label,
    startedAt,
    targetDurationMinutes: params.durationMinutes,
    taskId: params.taskId
  });

  scheduleStudySessionRuntime({
    client: params.client,
    userId: params.userId,
    channelId: params.channelId,
    sessionType: params.sessionType,
    label: params.label,
    durationMinutes: params.durationMinutes,
    autoBreakMinutes: params.autoBreakMinutes,
    taskId: params.taskId,
    startedAt,
    endsAt,
    dbCreatePromise,
    ephemeralFollowUp: params.ephemeralFollowUp
  });

  return { endsAt };
}

function inferAutoBreakMinutes(sessionType: string, durationMinutes: number): number | undefined {
  if (sessionType === "POMODORO") {
    if (durationMinutes === 25) return 5;
    if (durationMinutes === 15) return 3;
  } else if (sessionType === "DEEP_STUDY") {
    if (durationMinutes === 50) return 10;
    if (durationMinutes === 90) return 30;
  }
  return undefined;
}

/**
 * Restores any RUNNING study/Pomodoro/break timers from the database after a bot restart/deploy.
 */
export async function initStudySessionScheduler(client: Client): Promise<void> {
  const runRecovery = async () => {
    try {
      const running = await prisma.timerSession.findMany({
        where: {
          status: "RUNNING",
          sessionType: { not: "TASK_TIMER" }
        },
        orderBy: { startedAt: "desc" }
      });

      const seenUsers = new Set<string>();
      let restoredCount = 0;

      for (const row of running) {
        if (seenUsers.has(row.userId)) {
          // Clean up any stale duplicate RUNNING rows
          await prisma.timerSession.update({
            where: { id: row.id },
            data: { status: "CANCELLED", endedAt: new Date() }
          }).catch(() => null);
          continue;
        }
        seenUsers.add(row.userId);

        const durationMinutes = Math.max(1, Math.round((row.targetDurationSeconds ?? 1500) / 60));
        const endsAt = new Date(row.startedAt.getTime() + durationMinutes * 60 * 1000);
        const sessionType = row.sessionType as StudySession["sessionType"];
        const autoBreakMinutes = inferAutoBreakMinutes(sessionType, durationMinutes);

        scheduleStudySessionRuntime({
          client,
          userId: row.userId,
          channelId: row.channelId ?? "",
          sessionType,
          label: row.label,
          durationMinutes,
          autoBreakMinutes,
          taskId: row.taskId,
          startedAt: row.startedAt,
          endsAt,
          dbSessionId: row.id
        });
        restoredCount++;
      }

      if (restoredCount > 0) {
        console.log(`🍅 Rescheduled ${restoredCount} running /timer focus/break session(s).`);
      }
    } catch (err) {
      console.error("Failed to recover running /timer sessions:", err);
    }
  };

  if (client.isReady()) {
    await runRecovery();
  } else {
    client.once(Events.ClientReady, () => {
      void runRecovery();
    });
  }
}

