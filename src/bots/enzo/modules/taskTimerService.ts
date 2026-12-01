import { prisma } from "../../../database/prisma.js";
import type { Task, TimerSession } from "../../../generated/prisma/client.js";
import { checkAndAwardMilestones } from "./milestoneService.js";
import type { Client } from "discord.js";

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
 * Check if a user currently has any active timer running.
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
 * Start a timer against an individual task.
 * Enforces rule: Prevents conflicting or overlapping active task timers for the same member.
 */
export async function startTaskTimer(params: {
  userId: string;
  taskId: number;
  guildId?: string | null;
  channelId?: string | null;
}): Promise<{ success: boolean; session?: TimerSession; task?: Task; error?: string }> {
  // 1. Check for existing active timer
  const existing = await getActiveUserTimer(params.userId);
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

  // 3. Create or resume session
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

  return { success: true, session, task };
}

/**
 * Pause an active task timer.
 */
export async function pauseTaskTimer(userId: string): Promise<{ session: TimerSession; task: Task | null } | null> {
  const session = await getActiveUserTimer(userId);
  if (!session) return null;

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
export async function resumeTaskTimer(userId: string): Promise<{ session: TimerSession; task: Task | null } | null> {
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
