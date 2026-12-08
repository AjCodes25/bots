import { prisma } from "../../database/prisma.js";
import { updateUserProfile } from "../users/userService.js";

export async function saveMorningCheckin(params: {
  userId: string;
  topPriorities: string;
  notes?: string | null;
}) {
  const today = new Date().toISOString().slice(0, 10);

  return await prisma.dailyCheckin.create({
    data: {
      userId: params.userId,
      date: today,
      type: "MORNING",
      topPriorities: params.topPriorities,
      notes: params.notes
    }
  });
}

export async function saveNightCheckin(params: {
  userId: string;
  completedSummary: string;
  incompleteReasons?: string | null;
  notes?: string | null;
}) {
  const today = new Date().toISOString().slice(0, 10);

  const existing = await prisma.dailyCheckin.findFirst({
    where: { userId: params.userId, date: today, type: "NIGHT" }
  });

  if (existing) {
    return await prisma.dailyCheckin.update({
      where: { id: existing.id },
      data: {
        completedSummary: params.completedSummary,
        incompleteReasons: params.incompleteReasons,
        notes: params.notes
      }
    });
  }

  return await prisma.dailyCheckin.create({
    data: {
      userId: params.userId,
      date: today,
      type: "NIGHT",
      completedSummary: params.completedSummary,
      incompleteReasons: params.incompleteReasons,
      notes: params.notes
    }
  });
}

export async function getTodayNightCheckinTasks(userId: string) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  return await prisma.task.findMany({
    where: {
      userId,
      OR: [
        { createdAt: { gte: startOfToday } },
        { completedAt: { gte: startOfToday } },
        { status: "PENDING" }
      ]
    },
    orderBy: [{ status: "desc" }, { createdAt: "asc" }]
  });
}

export async function toggleCheckinTaskStatus(taskId: number, userId: string) {
  const task = await prisma.task.findFirst({ where: { id: taskId, userId } });
  if (!task) return null;

  const isCompleting = task.status !== "COMPLETED";
  return await prisma.task.update({
    where: { id: taskId },
    data: {
      status: isCompleting ? "COMPLETED" : "PENDING",
      completedAt: isCompleting ? new Date() : null
    }
  });
}

export async function setDailyGoal(userId: string, goal: string) {
  return await updateUserProfile(userId, { dailyGoal: goal });
}

export async function setWeeklyGoal(userId: string, goal: string) {
  return await updateUserProfile(userId, { weeklyGoal: goal });
}

