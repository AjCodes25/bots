import { prisma } from "../../database/prisma.js";
import { getUserProfile, updateUserProfile } from "../users/userService.js";

export async function getCommunityLeaderboard(limit = 10) {
  return await prisma.userProfile.findMany({
    where: {
      shareOnLeaderboard: true
    },
    orderBy: [
      { currentStreak: "desc" },
      { totalPoints: "desc" }
    ],
    take: limit
  });
}

export async function setAccountabilityPartner(userId: string, partnerId: string) {
  await updateUserProfile(userId, { accountabilityPartnerId: partnerId });
  return partnerId;
}

export async function removeAccountabilityPartner(userId: string) {
  await updateUserProfile(userId, { accountabilityPartnerId: null });
}

export async function createCommunityChallenge(params: {
  guildId: string;
  title: string;
  description: string;
  targetCount: number;
  category?: string | null;
  durationDays: number;
}) {
  const endDate = new Date(Date.now() + params.durationDays * 24 * 3600 * 1000);

  return await prisma.communityChallenge.create({
    data: {
      guildId: params.guildId,
      title: params.title,
      description: params.description,
      targetCount: params.targetCount,
      category: params.category,
      endDate
    }
  });
}

export async function getActiveChallenges(guildId: string) {
  return await prisma.communityChallenge.findMany({
    where: {
      guildId,
      active: true,
      endDate: { gte: new Date() }
    },
    include: {
      participants: true
    }
  });
}

export async function joinChallenge(challengeId: number, userId: string) {
  return await prisma.challengeParticipant.upsert({
    where: {
      challengeId_userId: {
        challengeId,
        userId
      }
    },
    update: {},
    create: {
      challengeId,
      userId,
      progress: 0
    }
  });
}

