import { EmbedBuilder, type Client } from "discord.js";
import { prisma } from "../../../database/prisma.js";
import { THEME } from "../../../utils/theme.js";

export interface MilestoneDef {
  key: string;
  category: "STREAK" | "FOCUS_HOURS" | "TASKS_DONE";
  title: string;
  description: string;
  icon: string;
  check: (stats: { currentStreak: number; totalFocusMinutes: number; completedTasks: number }) => boolean;
}

export const MILESTONES: MilestoneDef[] = [
  // Streak Milestones
  {
    key: "STREAK_3",
    category: "STREAK",
    title: "🌱 Momentum Spark",
    description: "Maintained a 3-day consecutive productivity streak!",
    icon: "⚡",
    check: s => s.currentStreak >= 3
  },
  {
    key: "STREAK_7",
    category: "STREAK",
    title: "🔥 7-Day Consistency Master",
    description: "Completed 7 consecutive days of focused action!",
    icon: "🔥",
    check: s => s.currentStreak >= 7
  },
  {
    key: "STREAK_14",
    category: "STREAK",
    title: "⚡ 2-Week Unstoppable Habit",
    description: "Hit a 14-day unbroken consistency streak!",
    icon: "🌟",
    check: s => s.currentStreak >= 14
  },
  {
    key: "STREAK_30",
    category: "STREAK",
    title: "💎 30-Day Outliers Titan",
    description: "Achieved an elite 30-day consistency streak! True masterclass in discipline.",
    icon: "💎",
    check: s => s.currentStreak >= 30
  },

  // Focus Hours Milestones
  {
    key: "HOURS_5",
    category: "FOCUS_HOURS",
    title: "🎯 5 Hours of Deep Work",
    description: "Logged 5 cumulative hours of tracked focus time!",
    icon: "⏱️",
    check: s => s.totalFocusMinutes >= 300
  },
  {
    key: "HOURS_10",
    category: "FOCUS_HOURS",
    title: "🚀 10 Hours of Deep Focus",
    description: "Surpassed 10 hours of deliberate focus work!",
    icon: "🚀",
    check: s => s.totalFocusMinutes >= 600
  },
  {
    key: "HOURS_25",
    category: "FOCUS_HOURS",
    title: "🏛️ 25 Hours of Focused Mastery",
    description: "Recorded 25 hours of locked-in productive output!",
    icon: "🏛️",
    check: s => s.totalFocusMinutes >= 1500
  },
  {
    key: "HOURS_50",
    category: "FOCUS_HOURS",
    title: "👑 50 Hours of High-Output Flow",
    description: "Delivered 50 hours of tracked deep work!",
    icon: "👑",
    check: s => s.totalFocusMinutes >= 3000
  },
  {
    key: "HOURS_100",
    category: "FOCUS_HOURS",
    title: "🏆 100 Hours of Elite Productivity",
    description: "Achieved the legendary 100-Hour Focus Target!",
    icon: "🏆",
    check: s => s.totalFocusMinutes >= 6000
  },

  // Task Completion Milestones
  {
    key: "TASKS_10",
    category: "TASKS_DONE",
    title: "📝 First 10 Tasks Conquered",
    description: "Checked off 10 planned tasks on their personal list!",
    icon: "✅",
    check: s => s.completedTasks >= 10
  },
  {
    key: "TASKS_25",
    category: "TASKS_DONE",
    title: "📋 25 Commitments Crushed",
    description: "Marked 25 planned tasks as completed!",
    icon: "🎖️",
    check: s => s.completedTasks >= 25
  },
  {
    key: "TASKS_50",
    category: "TASKS_DONE",
    title: "🎯 50 Tasks Accomplished",
    description: "Delivered on 50 planned community commitments!",
    icon: "🌟",
    check: s => s.completedTasks >= 50
  },
  {
    key: "TASKS_100",
    category: "TASKS_DONE",
    title: "💯 Century Club: 100 Tasks Done",
    description: "Reached the major milestone of 100 completed tasks!",
    icon: "💯",
    check: s => s.completedTasks >= 100
  }
];

/**
 * Evaluates a member's stats against milestone criteria.
 * If new milestones are met, records them in DB and publishes to celebration channel.
 * Guarantees zero duplicate announcements.
 */
export async function checkAndAwardMilestones(params: {
  userId: string;
  guildId?: string;
  client: Client;
}): Promise<MilestoneDef[]> {
  const profile = await prisma.userProfile.findUnique({
    where: { userId: params.userId },
    include: { milestones: true }
  });

  if (!profile) return [];

  const completedTasks = await prisma.task.count({
    where: { userId: params.userId, status: "COMPLETED" }
  });

  const existingKeys = new Set(profile.milestones.map(m => m.milestoneKey));
  const newlyAwarded: MilestoneDef[] = [];

  const stats = {
    currentStreak: profile.currentStreak,
    totalFocusMinutes: profile.totalFocusMinutes,
    completedTasks
  };

  for (const m of MILESTONES) {
    if (!existingKeys.has(m.key) && m.check(stats)) {
      // Record milestone in database to guarantee single announcement
      await prisma.milestoneRecord.create({
        data: {
          userId: params.userId,
          milestoneKey: m.key,
          title: m.title,
          category: m.category
        }
      });

      newlyAwarded.push(m);
    }
  }

  // Publish to celebration channel if any were awarded
  if (newlyAwarded.length > 0 && params.guildId) {
    const settings = await prisma.guildSettings.findUnique({
      where: { guildId: params.guildId }
    });

    const targetChannelId = settings?.celebrationChannelId || settings?.productivityChannelId;

    if (targetChannelId) {
      const channel = await params.client.channels.fetch(targetChannelId).catch(() => null);
      if (channel && channel.isSendable()) {
        for (const milestone of newlyAwarded) {
          const embed = new EmbedBuilder()
            .setColor(THEME.WARNING)
            .setTitle(`🎉 Community Milestone Unlocked! ${milestone.icon}`)
            .setDescription(
              `>>> 🏆 **Huge Congratulations, <@${params.userId}>!**\nYou just achieved **${milestone.title}**!\n\n*${milestone.description}*\n\nConsistency compounds into extraordinary results. The Outliers community honors your dedication!`
            )
            .setFooter({ text: "Outliers Milestones • Honoring daily discipline" })
            .setTimestamp();

          await channel.send({
            content: `🎊 <@${params.userId}> unlocked **${milestone.title}**!`,
            embeds: [embed]
          });
        }
      }
    }
  }

  return newlyAwarded;
}
