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

export async function setDailyGoal(userId: string, goal: string) {
  return await updateUserProfile(userId, { dailyGoal: goal });
}

export async function setWeeklyGoal(userId: string, goal: string) {
  return await updateUserProfile(userId, { weeklyGoal: goal });
}

