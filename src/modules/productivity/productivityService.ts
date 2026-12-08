import fs from "fs";
import path from "path";
import { EmbedBuilder, AttachmentBuilder, type User } from "discord.js";
import { prisma } from "../../database/prisma.js";
import { getUserProfile } from "../users/userService.js";
import { THEME, renderPercentBar, renderProgressBar } from "../../utils/theme.js";

export interface ProductivityStats {
  total: number;
  completed: number;
  pending: number;
  overdue: number;
  completedOnTime: number;
  completedLate: number;
  completionRate: number; // percentage
  onTimeRate: number;     // percentage
  currentStreak: number;
  longestStreak: number;
  totalPoints: number;
  weeklyCompleted: number;
  monthlyCompleted: number;
}

export async function calculateUserStats(userId: string): Promise<ProductivityStats> {
  const profile = await getUserProfile(userId);
  const now = new Date();

  // One week ago & One month ago
  const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 3600 * 1000);
  const oneMonthAgo = new Date(now.getTime() - 30 * 24 * 3600 * 1000);

  const allTasks = await prisma.task.findMany({
    where: { userId }
  });

  const total = allTasks.length;
  const completedTasks = allTasks.filter(t => t.status === "COMPLETED");
  const completed = completedTasks.length;
  const pendingTasks = allTasks.filter(t => t.status === "PENDING");
  const pending = pendingTasks.length;

  const overdue = pendingTasks.filter(t => t.deadline && t.deadline < now).length;
  const completedOnTime = completedTasks.filter(t => t.completedOnTime === true).length;
  const completedLate = completedTasks.filter(t => t.completedOnTime === false).length;

  const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;
  const onTimeRate = completed > 0 ? Math.round((completedOnTime / completed) * 100) : 100;

  const weeklyCompleted = completedTasks.filter(t => t.completedAt && t.completedAt >= oneWeekAgo).length;
  const monthlyCompleted = completedTasks.filter(t => t.completedAt && t.completedAt >= oneMonthAgo).length;

  return {
    total,
    completed,
    pending,
    overdue,
    completedOnTime,
    completedLate,
    completionRate,
    onTimeRate,
    currentStreak: profile.currentStreak,
    longestStreak: profile.longestStreak,
    totalPoints: profile.totalPoints,
    weeklyCompleted,
    monthlyCompleted
  };
}

export function buildDashboardEmbed(user: User, stats: ProductivityStats): EmbedBuilder {
  const streakBadge =
    stats.currentStreak >= 30
      ? "💎 Titan"
      : stats.currentStreak >= 14
      ? "🔥 Dedicated"
      : stats.currentStreak >= 7
      ? "⚡ Consistent"
      : stats.currentStreak >= 3
      ? "🌱 Heating Up"
      : "🚀 In Motion";

  const completionBar = renderPercentBar(stats.completionRate);
  const onTimeBar = renderPercentBar(stats.onTimeRate);

  const catPath = path.join(process.cwd(), "assets", "images", "enzo_timer_cat.png");
  const hasCat = fs.existsSync(catPath);

  const embed = new EmbedBuilder()
    .setColor(0x8B5CF6)
    .setAuthor({
      name: `${user.username}'s Executive Command Center`,
      iconURL: user.displayAvatarURL()
    })
    .setTitle("📊 Bizzies Personal Productivity Dashboard")
    .setDescription(
      `>>> Welcome to your productivity headquarters! Tracking your consistency streaks, completion reliability, and daily output velocity.`
    )
    .addFields(
      {
        name: "🎯 Task Completion Rate",
        value: `> ${completionBar}\n> • **Completed:** \`${stats.completed}\` / \`${stats.total}\` tasks\n> • **Pending:** \`${stats.pending}\` active`,
        inline: true
      },
      {
        name: "⏱️ On-Time Reliability",
        value: `> ${onTimeBar}\n> • **On-Time:** \`${stats.completedOnTime}\` tasks\n> • **Overdue:** \`${stats.overdue}\` ${stats.overdue > 0 ? "⚠️" : "✨"}`,
        inline: true
      },
      {
        name: "🔥 Consistency & Streaks",
        value: `> • **Active Streak:** \`${stats.currentStreak} Days\` 🔥\n> • **Longest Streak:** \`${stats.longestStreak} Days\` 🏆\n> • **Tier:** \`${streakBadge}\``,
        inline: true
      },
      {
        name: "📈 Output Velocity (Volume)",
        value: `> • **Past 7 Days:** \`${stats.weeklyCompleted}\` tasks checked off\n> • **Past 30 Days:** \`${stats.monthlyCompleted}\` tasks checked off\n> • **Bizzies Points:** ⭐ \`${stats.totalPoints} pts\``,
        inline: false
      }
    )
    .setFooter({ text: "Bizzies • Consistency over intensity. Small daily wins compound." })
    .setTimestamp();

  if (hasCat) {
    embed.setThumbnail("attachment://enzo_timer_cat.png");
  }

  return embed;
}

export function getDashboardFiles(): AttachmentBuilder[] {
  const catPath = path.join(process.cwd(), "assets", "images", "enzo_timer_cat.png");
  return fs.existsSync(catPath)
    ? [new AttachmentBuilder(catPath, { name: "enzo_timer_cat.png" })]
    : [];
}

export function buildWeeklyReportEmbed(user: User, stats: ProductivityStats): EmbedBuilder {
  const onTimeBar = renderPercentBar(stats.onTimeRate);

  return new EmbedBuilder()
    .setColor(THEME.SUCCESS)
    .setAuthor({
      name: `Weekly Briefing • ${user.username}`,
      iconURL: user.displayAvatarURL()
    })
    .setTitle("📅 Bizzies Weekly Productivity Report")
    .setDescription(
      `>>> Here is a breakdown of your performance, output velocity, and commitment over the last 7 days.`
    )
    .addFields(
      {
        name: "✅ Tasks Accomplished",
        value: `> \`${stats.weeklyCompleted} tasks\` completed this week.`,
        inline: true
      },
      {
        name: "🎯 On-Time Reliability",
        value: `> ${onTimeBar}`,
        inline: true
      },
      {
        name: "🔥 Active Consistency",
        value: `> \`${stats.currentStreak} day streak\` maintained! 🔥`,
        inline: true
      },
      {
        name: "⚠️ Current Backlog & Pending",
        value: `> You currently have \`${stats.pending}\` pending task(s) and \`${stats.overdue}\` overdue.`,
        inline: false
      }
    )
    .setFooter({ text: "Review your tasks with /task list or plan ahead with /task add!" })
    .setTimestamp();
}

export function buildMonthlyReportEmbed(user: User, stats: ProductivityStats): EmbedBuilder {
  const completionBar = renderPercentBar(stats.completionRate);

  return new EmbedBuilder()
    .setColor(THEME.PURPLE)
    .setAuthor({
      name: `Monthly Retrospective • ${user.username}`,
      iconURL: user.displayAvatarURL()
    })
    .setTitle("🏆 Bizzies 30-Day Productivity Review")
    .setDescription(
      `>>> A high-level view of your discipline, output volume, and momentum over the past month.`
    )
    .addFields(
      {
        name: "📦 30-Day Volume",
        value: `> \`${stats.monthlyCompleted}\` total tasks delivered.`,
        inline: true
      },
      {
        name: "📈 Lifetime Completion",
        value: `> ${completionBar}`,
        inline: true
      },
      {
        name: "🌟 Longest Streak Record",
        value: `> \`${stats.longestStreak} consecutive days\` 🏆`,
        inline: true
      }
    )
    .setFooter({ text: "Bizzies Community • Progress compounding every single day." })
    .setTimestamp();
}

