import fs from "fs";
import path from "path";
import {
  EmbedBuilder,
  AttachmentBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  TextDisplayBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  type User
} from "discord.js";
import { prisma } from "../../database/prisma.js";
import { getUserProfile } from "../users/userService.js";
import { THEME, renderPercentBar } from "../../utils/theme.js";
import { type DashboardRenderData } from "./dashboardCanvas.js";
import { getProductivityDayInfo } from "../../ui/dashboards/enzoDashboard.js";
import { getActiveOrPausedUserTimer } from "../../bots/enzo/modules/taskTimerService.js";
import { activeStudySessions } from "../study/studyService.js";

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
        value: `${completionBar}\nCompleted: \`${stats.completed} / ${stats.total}\` • Remaining: \`${stats.pending}\``,
        inline: false
      },
      {
        name: "⏱️ On-Time Reliability",
        value: `${onTimeBar}\nCompleted On Time: \`${stats.completedOnTime}\` • Rate: \`${stats.onTimeRate}%\``,
        inline: false
      },
      {
        name: "🔥 Consistency & Streaks",
        value: `Active: \`${stats.currentStreak}d\` 🔥 • Best: \`${stats.longestStreak}d\` 🏆 • Tier: \`${streakBadge}\``,
        inline: false
      },
      {
        name: "📈 Recent Output",
        value: `7 Days: \`${stats.weeklyCompleted} tasks\` • 30 Days: \`${stats.monthlyCompleted} tasks\``,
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

function getLocalDayKeyForDashboard(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(date);
  }
}

export async function getDashboardRenderData(user: User): Promise<DashboardRenderData> {
  const userId = user.id;
  const { dayStartUtc } = getProductivityDayInfo();
  const now = new Date();

  const [profile, allTasks, allSessions, activeTimer] = await Promise.all([
    getUserProfile(userId),
    prisma.task.findMany({ where: { userId } }),
    prisma.timerSession.findMany({
      where: { userId, status: { in: ["COMPLETED", "RUNNING", "PAUSED"] } }
    }),
    getActiveOrPausedUserTimer(userId)
  ]);

  const tz = profile.timezone || "Asia/Kolkata";

  // Live active focus seconds (not yet finalized in COMPLETED TimerSessions)
  let liveSec = 0;
  if (activeTimer) {
    liveSec +=
      activeTimer.status === "RUNNING"
        ? activeTimer.accumulatedSeconds +
          Math.max(0, Math.floor((Date.now() - activeTimer.lastResumedAt.getTime()) / 1000))
        : activeTimer.accumulatedSeconds;
  }
  const studySession = activeStudySessions.get(userId);
  if (
    studySession &&
    studySession.sessionType !== "SHORT_BREAK" &&
    studySession.sessionType !== "LONG_BREAK"
  ) {
    liveSec += Math.max(0, Math.floor((Date.now() - studySession.startedAt.getTime()) / 1000));
  }

  // Completed TimerSessions only (avoids double-counting with Task.actualDurationSeconds)
  const completedSessions = allSessions.filter(s => s.status === "COMPLETED");
  const todaySessionSec = completedSessions
    .filter(s => s.startedAt >= dayStartUtc)
    .reduce((sum, s) => sum + (s.accumulatedSeconds ?? 0), 0);

  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 3600 * 1000);
  const weekSessionSec = completedSessions
    .filter(s => s.startedAt >= sevenDaysAgo)
    .reduce((sum, s) => sum + (s.accumulatedSeconds ?? 0), 0);
  const allSessionSec = completedSessions.reduce(
    (sum, s) => sum + (s.accumulatedSeconds ?? 0),
    0
  );

  const todayFocusSeconds = todaySessionSec + liveSec;
  const weekFocusSeconds = Math.max(weekSessionSec, (profile.weeklyFocusMinutes ?? 0) * 60) + liveSec;
  const allTimeFocusSeconds = Math.max(allSessionSec, (profile.totalFocusMinutes ?? 0) * 60) + liveSec;

  const nonZeroSessions = completedSessions.filter(s => s.accumulatedSeconds > 0);
  const avgSessionMinutes =
    nonZeroSessions.length > 0
      ? Math.max(
          1,
          Math.round(
            nonZeroSessions.reduce((sum, s) => sum + s.accumulatedSeconds, 0) /
              nonZeroSessions.length /
              60
          )
        )
      : 0;

  // Today's task snapshot
  const completedToday = allTasks.filter(
    t => t.status === "COMPLETED" && t.completedAt && t.completedAt >= dayStartUtc
  ).length;
  const remainingToday = allTasks.filter(t => t.status === "PENDING").length;
  const totalToday = completedToday + remainingToday;
  const dailyProgressPct = totalToday > 0 ? Math.round((completedToday / totalToday) * 100) : 0;

  // Weekly 7-day activity strip (oldest -> today)
  const activeDayKeys = new Set<string>();
  for (const t of allTasks) {
    if (t.status === "COMPLETED" && t.completedAt) {
      activeDayKeys.add(getLocalDayKeyForDashboard(t.completedAt, tz));
    }
  }
  for (const s of completedSessions) {
    if (s.accumulatedSeconds > 0) {
      activeDayKeys.add(getLocalDayKeyForDashboard(s.startedAt, tz));
    }
  }
  if (liveSec > 0) {
    activeDayKeys.add(getLocalDayKeyForDashboard(now, tz));
  }

  const weeklyDays: DashboardRenderData["weeklyDays"] = [];
  const todayKey = getLocalDayKeyForDashboard(now, tz);
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(now.getTime() - offset * 24 * 60 * 60 * 1000);
    const key = getLocalDayKeyForDashboard(d, tz);
    let label = "D";
    try {
      label = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "narrow" }).format(d);
    } catch {
      label = ["S", "M", "T", "W", "T", "F", "S"][d.getDay()]!;
    }
    const isActive = activeDayKeys.has(key);
    if (key === todayKey) {
      weeklyDays.push({ label, status: isActive ? "today_done" : "today" });
    } else {
      weeklyDays.push({ label, status: isActive ? "done" : "empty" });
    }
  }

  return {
    username: user.username,
    todayFocusSeconds,
    weekFocusSeconds,
    allTimeFocusSeconds,
    avgSessionMinutes,
    completedToday,
    totalToday,
    remainingToday,
    dailyProgressPct,
    weeklyDays,
    currentStreak: profile.currentStreak,
    bestStreak: profile.longestStreak,
    dailyGoal: profile.dailyGoal,
    weeklyGoal: profile.weeklyGoal
  };
}

function formatDashboardDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  if (mins <= 0) return "0m";
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs > 0 && remMins > 0) return `${hrs}h ${remMins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${remMins}m`;
}

export async function buildDashboardImagePayload(user: User): Promise<{
  components: ContainerBuilder[];
  files: AttachmentBuilder[];
}> {
  const data = await getDashboardRenderData(user);
  const bannerPath = path.join(process.cwd(), "assets", "images", "enzo_dashboard_banner.jpg");
  const files: AttachmentBuilder[] = [];
  const hasBanner = fs.existsSync(bannerPath);
  if (hasBanner) {
    files.push(new AttachmentBuilder(bannerPath, { name: "enzo_dashboard_banner.jpg" }));
  }

  const dayIcons = data.weeklyDays
    .map(d => {
      const icon =
        d.status === "done" || d.status === "today_done"
          ? "✅"
          : d.status === "today"
          ? "⭐"
          : "➖";
      return `**${d.label}** ${icon}`;
    })
    .join("  ");

  const remainingText =
    data.remainingToday === 0
      ? "All tasks completed! ✨"
      : `${data.remainingToday} remaining`;

  const body = [
    `**📅 Today's Snapshot**`,
    `⏱️ Focus: \`${formatDashboardDuration(data.todayFocusSeconds)}\`  •  ✅ Tasks: \`${data.completedToday} / ${data.totalToday}\` (${remainingText})`,
    `${renderPercentBar(data.dailyProgressPct)}`,
    ``,
    `**⏱️ Focus Time**`,
    `Today: \`${formatDashboardDuration(data.todayFocusSeconds)}\`  •  This Week: \`${formatDashboardDuration(data.weekFocusSeconds)}\``,
    `All-Time: \`${formatDashboardDuration(data.allTimeFocusSeconds)}\`  •  Avg Session: \`${data.avgSessionMinutes} min\``,
    ``,
    `**📊 Weekly Activity**`,
    `${dayIcons}`,
    `🔥 Current Streak: \`${data.currentStreak} ${data.currentStreak === 1 ? "Day" : "Days"}\`  •  🏆 Best Streak: \`${data.bestStreak} ${data.bestStreak === 1 ? "Day" : "Days"}\``,
    ``,
    `*Small daily wins compound. 🌱*`
  ].join("\n");

  const container = new ContainerBuilder()
    .setAccentColor(0x8B5CF6)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`### 📊 ${user.username}'s Productivity Dashboard`)
    );

  if (hasBanner) {
    container.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(
        new MediaGalleryItemBuilder().setURL("attachment://enzo_dashboard_banner.jpg")
      )
    );
  }

  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(body));

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:dash_refresh:${user.id}`)
      .setLabel("Refresh")
      .setEmoji("🔄")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:dash_goals:${user.id}`)
      .setLabel("Goals")
      .setEmoji("🎯")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:dash_stats:${user.id}`)
      .setLabel("Stats")
      .setEmoji("📊")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:dash_7days:${user.id}`)
      .setLabel("Last 7 Days")
      .setEmoji("📅")
      .setStyle(ButtonStyle.Secondary)
  );

  container.addActionRowComponents(row);

  return { components: [container], files };
}

