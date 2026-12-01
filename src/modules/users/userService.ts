import { prisma } from "../../database/prisma.js";
import type { UserProfile } from "../../generated/prisma/client.js";

export async function getUserProfile(userId: string): Promise<UserProfile> {
  const existing = await prisma.userProfile.findUnique({
    where: { userId }
  });

  if (existing) {
    return existing;
  }

  return await prisma.userProfile.create({
    data: {
      userId,
      timezone: "Asia/Kolkata",
      dmReminders: true,
      shareOnLeaderboard: true,
      currentStreak: 0,
      longestStreak: 0,
      totalPoints: 0
    }
  });
}

export async function updateUserProfile(
  userId: string,
  data: Partial<Omit<UserProfile, "id" | "userId" | "createdAt" | "updatedAt">>
): Promise<UserProfile> {
  return await prisma.userProfile.upsert({
    where: { userId },
    update: data,
    create: {
      userId,
      ...data
    }
  });
}

/**
 * Updates streak when a user completes a task.
 * If user already completed a task today, streak is maintained.
 * If user completed a task yesterday, streak increments by 1.
 * If gap is > 1 day, streak resets to 1.
 */
export async function recordDailyTaskActivity(userId: string): Promise<{
  currentStreak: number;
  streakIncremented: boolean;
}> {
  const profile = await getUserProfile(userId);
  const today = new Date().toISOString().slice(0, 10); // "YYYY-MM-DD"

  if (profile.lastActiveDate === today) {
    // Already active today
    return { currentStreak: profile.currentStreak, streakIncremented: false };
  }

  let newStreak = 1;

  if (profile.lastActiveDate) {
    const lastDate = new Date(profile.lastActiveDate);
    const currentDate = new Date(today);
    const diffTime = currentDate.getTime() - lastDate.getTime();
    const diffDays = Math.round(diffTime / (1000 * 3600 * 24));

    if (diffDays === 1) {
      newStreak = profile.currentStreak + 1;
    } else {
      newStreak = 1;
    }
  }

  const longestStreak = Math.max(newStreak, profile.longestStreak);

  await prisma.userProfile.update({
    where: { userId },
    data: {
      currentStreak: newStreak,
      longestStreak,
      lastActiveDate: today,
      totalPoints: { increment: 10 }
    }
  });

  return { currentStreak: newStreak, streakIncremented: true };
}

