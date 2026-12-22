import { prisma } from "../../../database/prisma.js";
import type { Task, TimerSession } from "../../../generated/prisma/client.js";
import { checkAndAwardMilestones } from "./milestoneService.js";
import { buildTimerCompletionPayload, buildTimerCheckpointPayload, deliverTimerAlert } from "../../../modules/study/studyService.js";
import { Events, type Client } from "discord.js";

const TASK_SEGMENT_MS = 14 * 60 * 1000;

interface ActiveTaskAlert {
  handle: NodeJS.Timeout;
  guard: NodeJS.Timeout;
  checkpointHandle?: NodeJS.Timeout;
  endsAtMs: number;
  label: string;
  durationMinutes: number;
  ephemeralFollowUp?: (options: any) => Promise<any>;
}

const activeTaskTimerAlerts = new Map<string, ActiveTaskAlert>();

export function cancelTaskTimerAlert(userId: string): void {
  const alert = activeTaskTimerAlerts.get(userId);
  if (alert) {
    clearTimeout(alert.handle);
    clearInterval(alert.guard);
    if (alert.checkpointHandle) clearTimeout(alert.checkpointHandle);
    activeTaskTimerAlerts.delete(userId);
  }
}

function scheduleTaskCheckpoint(userId: string, alert: ActiveTaskAlert): void {
  if (alert.checkpointHandle) {
    clearTimeout(alert.checkpointHandle);
    alert.checkpointHandle = undefined;
  }
  const remainingMs = alert.endsAtMs - Date.now();
  if (remainingMs <= TASK_SEGMENT_MS || !alert.ephemeralFollowUp) return;

  alert.checkpointHandle = setTimeout(async () => {
    const current = activeTaskTimerAlerts.get(userId);
    if (!current || !current.ephemeralFollowUp) return;
    const remMs = Math.max(0, current.endsAtMs - Date.now());
    const remainingMinutes = Math.max(1, Math.ceil(remMs / 60_000));
    const elapsedMinutes = Math.max(1, current.durationMinutes - remainingMinutes);
    const checkpointPayload = buildTimerCheckpointPayload({
      userId,
      label: current.label,
      elapsedMinutes,
      remainingMinutes,
      endsAtUnix: Math.floor(current.endsAtMs / 1000)
    });
    await current.ephemeralFollowUp({ ...checkpointPayload, ephemeral: true }).catch(() => null);
  }, TASK_SEGMENT_MS);
}

export function updateTaskTimerFollowUp(
  userId: string,
  ephemeralFollowUp: (options: any) => Promise<any>
): boolean {
  const alert = activeTaskTimerAlerts.get(userId);
  if (!alert) return false;
  alert.ephemeralFollowUp = ephemeralFollowUp;
  scheduleTaskCheckpoint(userId, alert);
  return true;
}

export function scheduleTaskTimerAlert(params: {
  client?: Client;
  userId: string;
  channelId?: string | null;
  taskId: number;
  label: string;
  durationMinutes: number;
  remainingMs: number;
  ephemeralFollowUp?: (options: any) => Promise<any>;
}): void {
  cancelTaskTimerAlert(params.userId);
  if (!params.client || params.remainingMs <= 0) return;

  const client = params.client;
  const endsAtMs = Date.now() + params.remainingMs;
  let fired = false;

  const fireAlert = async () => {
    if (fired) return;
    fired = true;
    const current = activeTaskTimerAlerts.get(params.userId);
    const followUp = current?.ephemeralFollowUp ?? params.ephemeralFollowUp;
    cancelTaskTimerAlert(params.userId);

    const profile = await prisma.userProfile.findUnique({
      where: { userId: params.userId },
      select: { currentStreak: true }
    }).catch(() => null);

    const payload = buildTimerCompletionPayload({
      userId: params.userId,
      label: params.label,
      durationMinutes: params.durationMinutes,
      isBreak: false,
      taskId: params.taskId,
      currentStreak: profile?.currentStreak ?? 1
    });

    await deliverTimerAlert({
      client,
      userId: params.userId,
      channelId: params.channelId,
      payload,
      ephemeralFollowUp: followUp
    });
  };

  const handle = setTimeout(() => {
    void fireAlert();
  }, params.remainingMs);

  const guard = setInterval(() => {
    if (!activeTaskTimerAlerts.has(params.userId)) {
      clearInterval(guard);
      return;
    }
    if (Date.now() >= endsAtMs) {
      void fireAlert();
    }
  }, 5000);

  const alert: ActiveTaskAlert = {
    handle,
    guard,
    endsAtMs,
    label: params.label,
    durationMinutes: params.durationMinutes,
    ephemeralFollowUp: params.ephemeralFollowUp
  };
  activeTaskTimerAlerts.set(params.userId, alert);
  scheduleTaskCheckpoint(params.userId, alert);
}

/**
 * Reschedules any RUNNING task timers from the database after a bot restart/deploy.
 */
export async function initTaskTimerScheduler(client: Client): Promise<void> {
  const runRecovery = async () => {
    try {
      const runningSessions = await prisma.timerSession.findMany({
        where: { status: "RUNNING" },
        include: { task: true }
      });

      for (const session of runningSessions) {
        if (!session.taskId) continue;
        const targetMinutes = session.task?.estimatedMinutes && session.task.estimatedMinutes > 0
          ? session.task.estimatedMinutes
          : 25;
        const elapsedMs =
          session.accumulatedSeconds * 1000 +
          Math.max(0, Date.now() - session.lastResumedAt.getTime());
        const remainingMs = Math.max(1000, targetMinutes * 60 * 1000 - elapsedMs);

        scheduleTaskTimerAlert({
          client,
          userId: session.userId,
          channelId: session.channelId,
          taskId: session.taskId,
          label: session.task?.title ?? session.label,
          durationMinutes: targetMinutes,
          remainingMs
        });
      }

      if (runningSessions.length > 0) {
        console.log(`⏱️ Rescheduled ${runningSessions.length} running task timer alert(s).`);
      }
    } catch (err) {
      console.error("Failed to reschedule running task timers:", err);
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

export interface TaskTimerResult {
  session: TimerSession;
  task: Task;
  formattedActual: string;
  formattedEstimated: string;
  accuracyPercent?: number;
}

/**
 * Format seconds into a human-readable string: e.g. "45m 20s" or "2h 15m"
 */
export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;

  const parts: string[] = [];
  if (h > 0) parts.push(`${h}h`);
  if (m > 0 || h > 0) parts.push(`${m}m`);
  parts.push(`${s}s`);
  return parts.join(" ");
}

/**
 * Check if a user currently has any active (running) timer.
 */
export async function getActiveUserTimer(userId: string): Promise<(TimerSession & { task: Task | null }) | null> {
  return await prisma.timerSession.findFirst({
    where: {
      userId,
      status: "RUNNING"
    },
    include: {
      task: true
    }
  });
}

/**
 * Check if a user has a running or paused timer.
 */
export async function getActiveOrPausedUserTimer(userId: string): Promise<(TimerSession & { task: Task | null }) | null> {
  return await prisma.timerSession.findFirst({
    where: {
      userId,
      status: { in: ["RUNNING", "PAUSED"] }
    },
    include: {
      task: true
    },
    orderBy: { updatedAt: "desc" }
  });
}

/**
 * Start a timer against an individual task.
 * Enforces rule: Prevents conflicting or overlapping active task timers for the same member.
 */
export async function startTaskTimer(params: {
  userId: string;
  taskId: number;
  guildId?: string | null;
  channelId?: string | null;
  client?: Client;
  ephemeralFollowUp?: (options: any) => Promise<any>;
}): Promise<{ success: boolean; session?: TimerSession; task?: Task; error?: string }> {
  // 1. Check for existing active timer
  const existing = await getActiveOrPausedUserTimer(params.userId);
  if (existing) {
    const taskName = existing.task ? `Task #${existing.task.id} ("${existing.task.title}")` : existing.label;
    return {
      success: false,
      error: `⚠️ You already have an active timer running on **${taskName}**! Please pause or stop it before starting another task timer.`
    };
  }

  // 2. Fetch the target task
  const task = await prisma.task.findFirst({
    where: { id: params.taskId, userId: params.userId }
  });

  if (!task) {
    return {
      success: false,
      error: `⚠️ Task #${params.taskId} was not found on your account.`
    };
  }

  // 3. Ensure UserProfile and GuildSettings exist (TimerSession has FKs)
  await prisma.userProfile.upsert({
    where: { userId: params.userId },
    create: { userId: params.userId },
    update: {}
  });

  if (params.guildId) {
    await prisma.guildSettings.upsert({
      where: { guildId: params.guildId },
      create: { guildId: params.guildId },
      update: {}
    });
  }

  // 4. Create or resume session
  const session = await prisma.timerSession.create({
    data: {
      userId: params.userId,
      guildId: params.guildId,
      channelId: params.channelId,
      taskId: task.id,
      sessionType: "TASK_TIMER",
      label: `Task #${task.id}: ${task.title}`,
      accumulatedSeconds: 0,
      status: "RUNNING",
      startedAt: new Date(),
      lastResumedAt: new Date()
    }
  });

  const targetMinutes = task.estimatedMinutes && task.estimatedMinutes > 0 ? task.estimatedMinutes : 25;
  scheduleTaskTimerAlert({
    client: params.client,
    userId: params.userId,
    channelId: params.channelId,
    taskId: task.id,
    label: task.title,
    durationMinutes: targetMinutes,
    remainingMs: targetMinutes * 60 * 1000,
    ephemeralFollowUp: params.ephemeralFollowUp
  });

  return { success: true, session, task };
}

/**
 * Pause an active task timer.
 */
export async function pauseTaskTimer(userId: string): Promise<{ session: TimerSession; task: Task | null } | null> {
  const session = await getActiveUserTimer(userId);
  if (!session) return null;

  cancelTaskTimerAlert(userId);

  const now = Date.now();
  const elapsedSinceResume = Math.floor((now - session.lastResumedAt.getTime()) / 1000);
  const totalAccumulated = session.accumulatedSeconds + Math.max(0, elapsedSinceResume);

  const updatedSession = await prisma.timerSession.update({
    where: { id: session.id },
    data: {
      status: "PAUSED",
      accumulatedSeconds: totalAccumulated
    },
    include: { task: true }
  });

  return { session: updatedSession, task: updatedSession.task };
}

/**
 * Resume a paused task timer.
 */
export async function resumeTaskTimer(userId: string, client?: Client): Promise<{ session: TimerSession; task: Task | null } | null> {
  const session = await prisma.timerSession.findFirst({
    where: { userId, status: "PAUSED" },
    include: { task: true },
    orderBy: { updatedAt: "desc" }
  });

  if (!session) return null;

  const updatedSession = await prisma.timerSession.update({
    where: { id: session.id },
    data: {
      status: "RUNNING",
      lastResumedAt: new Date()
    },
    include: { task: true }
  });

  const targetMinutes = updatedSession.task?.estimatedMinutes && updatedSession.task.estimatedMinutes > 0
    ? updatedSession.task.estimatedMinutes
    : 25;
  const remainingMs = Math.max(0, targetMinutes * 60 * 1000 - updatedSession.accumulatedSeconds * 1000);
  if (remainingMs > 0 && updatedSession.taskId) {
    scheduleTaskTimerAlert({
      client,
      userId,
      channelId: updatedSession.channelId,
      taskId: updatedSession.taskId,
      label: updatedSession.task?.title ?? updatedSession.label,
      durationMinutes: targetMinutes,
      remainingMs
    });
  }

  return { session: updatedSession, task: updatedSession.task };
}

/**
 * Stop an active or paused task timer, record actual time spent,
 * compare with estimated duration, and check for milestones.
 */
export async function stopTaskTimer(userId: string, client?: Client): Promise<TaskTimerResult | null> {
  const session = await prisma.timerSession.findFirst({
    where: {
      userId,
      status: { in: ["RUNNING", "PAUSED"] }
    },
    include: { task: true },
    orderBy: { updatedAt: "desc" }
  });

  if (!session) return null;

  cancelTaskTimerAlert(userId);
  const now = new Date();
  let totalSeconds = session.accumulatedSeconds;

  if (session.status === "RUNNING") {
    const elapsedSinceResume = Math.floor((now.getTime() - session.lastResumedAt.getTime()) / 1000);
    totalSeconds += Math.max(0, elapsedSinceResume);
  }

  // Finalize session
  const updatedSession = await prisma.timerSession.update({
    where: { id: session.id },
    data: {
      status: "COMPLETED",
      accumulatedSeconds: totalSeconds,
      endedAt: now
    }
  });

  // If tied to a task, update task's actualDurationSeconds
  let updatedTask = session.task;
  if (session.taskId && session.task) {
    updatedTask = await prisma.task.update({
      where: { id: session.taskId },
      data: {
        actualDurationSeconds: {
          increment: totalSeconds
        }
      }
    });
  }

  // Update user profile total focus minutes
  const minutesTracked = Math.round(totalSeconds / 60);
  if (minutesTracked > 0) {
    await prisma.userProfile.upsert({
      where: { userId },
      create: {
        userId,
        totalFocusMinutes: minutesTracked,
        dailyFocusMinutes: minutesTracked,
        weeklyFocusMinutes: minutesTracked
      },
      update: {
        totalFocusMinutes: { increment: minutesTracked },
        dailyFocusMinutes: { increment: minutesTracked },
        weeklyFocusMinutes: { increment: minutesTracked }
      }
    });
  }

  // Check milestones if client is available
  if (client) {
    await checkAndAwardMilestones({
      userId,
      guildId: session.guildId ?? undefined,
      client
    }).catch(console.error);
  }

  const formattedActual = formatDuration(totalSeconds);
  const estimatedSeconds = (updatedTask?.estimatedMinutes ?? 0) * 60;
  const formattedEstimated = estimatedSeconds > 0 ? formatDuration(estimatedSeconds) : "None specified";

  let accuracyPercent: number | undefined = undefined;
  if (estimatedSeconds > 0) {
    accuracyPercent = Math.min(200, Math.round((totalSeconds / estimatedSeconds) * 100));
  }

  return {
    session: updatedSession,
    task: updatedTask!,
    formattedActual,
    formattedEstimated,
    accuracyPercent
  };
}

/**
 * Calculates total tracked working time per day and per week for a member.
 */
export async function calculateTrackedHours(userId: string): Promise<{
  todaySeconds: number;
  weekSeconds: number;
  totalSeconds: number;
  todayFormatted: string;
  weekFormatted: string;
  totalFormatted: string;
}> {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 3600 * 1000);

  const sessions = await prisma.timerSession.findMany({
    where: {
      userId,
      status: "COMPLETED"
    }
  });

  let todaySeconds = 0;
  let weekSeconds = 0;
  let totalSeconds = 0;

  for (const s of sessions) {
    totalSeconds += s.accumulatedSeconds;
    if (s.endedAt && s.endedAt >= startOfToday) {
      todaySeconds += s.accumulatedSeconds;
    }
    if (s.endedAt && s.endedAt >= oneWeekAgo) {
      weekSeconds += s.accumulatedSeconds;
    }
  }

  return {
    todaySeconds,
    weekSeconds,
    totalSeconds,
    todayFormatted: formatDuration(todaySeconds),
    weekFormatted: formatDuration(weekSeconds),
    totalFormatted: formatDuration(totalSeconds)
  };
}
