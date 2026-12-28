import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type MessageActionRowComponentBuilder
} from "discord.js";
import { prisma } from "../../database/prisma.js";
import type { Task } from "../../generated/prisma/client.js";
import { recordDailyTaskActivity } from "../users/userService.js";
import { getActiveOrPausedUserTimer, stopTaskTimer } from "../../bots/enzo/modules/taskTimerService.js";
import { THEME, renderProgressBar } from "../../utils/theme.js";

export function formatPriority(priority: string): string {
  switch (priority.toLowerCase()) {
    case "high":
      return "🔴 `High`";
    case "low":
      return "🟢 `Low`";
    case "medium":
    default:
      return "🟡 `Medium`";
  }
}

export function formatCategory(category: string): string {
  switch (category.toLowerCase()) {
    case "work":
      return "💼 Work";
    case "study":
      return "📚 Study";
    case "business":
      return "🚀 Business";
    case "fitness":
      return "🏋️ Fitness";
    case "personal":
      return "👤 Personal";
    default:
      return `📌 ${category}`;
  }
}

/**
 * Parses user input for dates/deadlines.
 * Supports:
 * - relative offsets: "30m", "2h", "1d", "3d", "1w"
 * - ISO/date formats: "2026-12-01 18:00"
 */
function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = parseInt(p.value, 10);
  }
  const asUtc = Date.UTC(map.year!, map.month! - 1, map.day!, map.hour!, map.minute!, map.second!);
  return asUtc - date.getTime();
}

export function zonedWallTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone = "Asia/Kolkata"
): Date {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const offset1 = getTimeZoneOffsetMs(new Date(utcGuess), timeZone);
  const adjusted = utcGuess - offset1;
  const offset2 = getTimeZoneOffsetMs(new Date(adjusted), timeZone);
  return new Date(utcGuess - offset2);
}

function getLocalDateParts(date: Date, timeZone = "Asia/Kolkata"): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number;
} {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = parseInt(p.value, 10);
  }
  const weekday = new Date(Date.UTC(map.year!, map.month! - 1, map.day!)).getUTCDay();
  return {
    year: map.year!,
    month: map.month!,
    day: map.day!,
    hour: map.hour!,
    minute: map.minute!,
    weekday
  };
}

export function formatDeadlineForInput(date: Date, timeZone = "Asia/Kolkata"): string {
  const p = getLocalDateParts(date, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}`;
}

function addLocalDays(
  base: { year: number; month: number; day: number },
  days: number
): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(base.year, base.month - 1, base.day + days));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/**
 * Parses a deadline string like "today 6pm", "tomorrow", "2d", "Friday", "2026-12-28", or "28/12/2026"
 * in the user's local timezone (defaults to 23:59 when no time is specified).
 */
export function parseDeadlineInput(input: string, timeZone = "Asia/Kolkata"): Date | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();

  // Check simple relative units like 2h, 30m, 1d, 2w or "in 2 days"
  const relativeMatch = lower.match(/^(?:in\s+)?(\d+)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks)$/i);
  if (relativeMatch) {
    const val = parseInt(relativeMatch[1]!, 10);
    const unit = relativeMatch[2]![0]!.toLowerCase();
    if (unit === "m") return new Date(Date.now() + val * 60 * 1000);
    if (unit === "h") return new Date(Date.now() + val * 60 * 60 * 1000);
    const days = unit === "w" ? val * 7 : val;
    const nowLocal = getLocalDateParts(new Date(), timeZone);
    const target = addLocalDays(nowLocal, days);
    return zonedWallTimeToUtc(target.year, target.month, target.day, 23, 59, timeZone);
  }

  // Extract optional trailing/embedded time like "6pm", "6:30 pm", "18:00"
  let hour = 23;
  let minute = 59;
  let hasExplicitTime = false;
  let datePart = lower;

  const time12Match = datePart.match(/(?:\s+|^)(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  const time24Match = !time12Match ? datePart.match(/(?:\s+|t)(\d{1,2}):(\d{2})(?::\d{2})?\b/) : null;

  if (time12Match) {
    let h = parseInt(time12Match[1]!, 10);
    const m = time12Match[2] ? parseInt(time12Match[2], 10) : 0;
    const mer = time12Match[3]!;
    if (h >= 1 && h <= 12 && m >= 0 && m <= 59) {
      if (mer === "pm" && h !== 12) h += 12;
      if (mer === "am" && h === 12) h = 0;
      hour = h;
      minute = m;
      hasExplicitTime = true;
      datePart = (datePart.slice(0, time12Match.index!) + " " + datePart.slice(time12Match.index! + time12Match[0].length)).trim();
    }
  } else if (time24Match) {
    const h = parseInt(time24Match[1]!, 10);
    const m = parseInt(time24Match[2]!, 10);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      hour = h;
      minute = m;
      hasExplicitTime = true;
      datePart = (datePart.slice(0, time24Match.index!) + " " + datePart.slice(time24Match.index! + time24Match[0].length)).trim();
    }
  }

  const nowLocal = getLocalDateParts(new Date(), timeZone);

  if (datePart === "today" || datePart === "tonight") {
    return zonedWallTimeToUtc(nowLocal.year, nowLocal.month, nowLocal.day, hour, minute, timeZone);
  }
  if (datePart === "tomorrow" || datePart === "tmrw" || datePart === "tmr") {
    const target = addLocalDays(nowLocal, 1);
    return zonedWallTimeToUtc(target.year, target.month, target.day, hour, minute, timeZone);
  }
  if (datePart === "day after tomorrow") {
    const target = addLocalDays(nowLocal, 2);
    return zonedWallTimeToUtc(target.year, target.month, target.day, hour, minute, timeZone);
  }

  // Weekday names: "monday", "mon", ..., "sunday", "sun"
  const weekdays: Record<string, number> = {
    sun: 0, sunday: 0,
    mon: 1, monday: 1,
    tue: 2, tues: 2, tuesday: 2,
    wed: 3, wednesday: 3,
    thu: 4, thur: 4, thurs: 4, thursday: 4,
    fri: 5, friday: 5,
    sat: 6, saturday: 6
  };
  if (datePart in weekdays) {
    const targetDay = weekdays[datePart]!;
    let diff = (targetDay - nowLocal.weekday + 7) % 7;
    if (diff === 0) diff = 7;
    const target = addLocalDays(nowLocal, diff);
    return zonedWallTimeToUtc(target.year, target.month, target.day, hour, minute, timeZone);
  }

  // YYYY-MM-DD
  const isoMatch = datePart.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1]!, 10);
    const m = parseInt(isoMatch[2]!, 10);
    const d = parseInt(isoMatch[3]!, 10);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return zonedWallTimeToUtc(y, m, d, hour, minute, timeZone);
    }
  }

  // DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = datePart.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    const d = parseInt(dmyMatch[1]!, 10);
    const m = parseInt(dmyMatch[2]!, 10);
    const y = parseInt(dmyMatch[3]!, 10);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return zonedWallTimeToUtc(y, m, d, hour, minute, timeZone);
    }
  }

  // Fallback for strings like "Dec 28" or "Dec 28, 2026"
  const parsed = new Date(trimmed);
  if (!isNaN(parsed.getTime())) {
    if (!hasExplicitTime) {
      return zonedWallTimeToUtc(parsed.getFullYear(), parsed.getMonth() + 1, parsed.getDate(), 23, 59, timeZone);
    }
    return parsed;
  }

  return null;
}

/**
 * Parses a duration string like "45m", "1h", "1h 30m", or "90" into minutes.
 */
export function parseDurationInput(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const hoursMatch = trimmed.match(/(\d+(?:\.\d+)?)\s*h(?:r|rs|our|ours)?/i);
  const minsMatch = trimmed.match(/(\d+)\s*m(?:in|ins|inute|inutes)?/i);
  if (hoursMatch || minsMatch) {
    const hours = hoursMatch ? parseFloat(hoursMatch[1]!) : 0;
    const mins = minsMatch ? parseInt(minsMatch[1]!, 10) : 0;
    const total = Math.round(hours * 60) + mins;
    return total > 0 ? total : null;
  }

  const plainNum = trimmed.match(/^(\d+)$/);
  if (plainNum) {
    const val = parseInt(plainNum[1]!, 10);
    return val > 0 ? val : null;
  }

  return null;
}

export function normalizePriority(input?: string | null, fallback: string = "Medium"): string {
  const val = input?.trim().toLowerCase();
  if (val === "high" || val === "h") return "High";
  if (val === "low" || val === "l") return "Low";
  if (val === "medium" || val === "med" || val === "m") return "Medium";
  return fallback;
}

export interface ParsedTaskLine {
  title: string;
  priority: string;
  estimatedMinutes: number | null;
  deadline: Date | null;
}

/**
 * Parses multi-line task input into individual tasks.
 * Supports optional pipe-separated metadata per line: "Title | 45m | High | today 6pm"
 */
export function parseBulkTaskLines(
  rawInput: string,
  defaults: { priority: string; estimatedMinutes: number | null; deadline: Date | null }
): ParsedTaskLine[] {
  const lines = rawInput
    .split(/\r?\n/)
    .map(line =>
      line
        .trim()
        .replace(/^(?:[-*•]\s+|\[\s*[xX ]?\s*\]\s+|\d+[.)]\s+)/, "")
        .trim()
    )
    .filter(Boolean);

  return lines.map(line => {
    if (!line.includes("|")) {
      return {
        title: line.slice(0, 100),
        priority: defaults.priority,
        estimatedMinutes: defaults.estimatedMinutes,
        deadline: defaults.deadline
      };
    }

    const parts = line.split("|").map(p => p.trim()).filter(Boolean);
    const title = (parts[0] ?? line).slice(0, 100);
    let priority = defaults.priority;
    let estimatedMinutes = defaults.estimatedMinutes;
    let deadline = defaults.deadline;

    for (const seg of parts.slice(1)) {
      const lower = seg.toLowerCase();
      if (["high", "medium", "med", "low"].includes(lower)) {
        priority = normalizePriority(seg, priority);
        continue;
      }
      if (/^\d+\s*(?:m|min|mins|h|hr|hrs)?(?:\s*\d+\s*(?:m|min|mins))?$/i.test(seg)) {
        const parsedDur = parseDurationInput(seg);
        if (parsedDur !== null) {
          estimatedMinutes = parsedDur;
          continue;
        }
      }
      const parsedDate = parseDeadlineInput(seg);
      if (parsedDate) {
        deadline = parsedDate;
      }
    }

    return { title, priority, estimatedMinutes, deadline };
  });
}

export async function createTask(params: {
  userId: string;
  guildId?: string | null;
  title: string;
  description?: string | null;
  priority?: string;
  category?: string;
  estimatedMinutes?: number | null;
  deadline?: Date | null;
}): Promise<Task> {
  return await prisma.task.create({
    data: {
      userId: params.userId,
      guildId: params.guildId,
      title: params.title,
      description: params.description,
      priority: params.priority ?? "Medium",
      category: params.category ?? "General",
      estimatedMinutes: params.estimatedMinutes,
      deadline: params.deadline,
      status: "PENDING"
    }
  });
}

export async function editTask(
  taskId: number,
  userId: string,
  data: Partial<Pick<Task, "title" | "description" | "priority" | "category" | "estimatedMinutes" | "deadline">>
): Promise<Task | null> {
  const task = await prisma.task.findFirst({
    where: { id: taskId, userId }
  });

  if (!task) return null;

  return await prisma.task.update({
    where: { id: taskId },
    data
  });
}

export async function deleteTask(taskId: number, userId: string): Promise<Task | null> {
  const task = await prisma.task.findFirst({
    where: { id: taskId, userId }
  });

  if (!task) return null;

  // Stop any active/paused timer on this task and cancel its alert before deleting
  const activeTimer = await getActiveOrPausedUserTimer(userId);
  if (activeTimer && activeTimer.taskId === taskId) {
    await stopTaskTimer(userId);
  }

  return await prisma.task.delete({
    where: { id: taskId }
  });
}

export async function completeTask(
  taskId: number,
  userId: string
): Promise<{ task: Task; streakInfo: { currentStreak: number; streakIncremented: boolean } } | null> {
  const task = await prisma.task.findFirst({
    where: { id: taskId, userId }
  });

  if (!task) return null;

  // Stop & record any active/paused timer on this task and cancel its scheduled alert
  const activeTimer = await getActiveOrPausedUserTimer(userId);
  if (activeTimer && activeTimer.taskId === taskId) {
    await stopTaskTimer(userId);
  }

  const now = new Date();
  const completedOnTime = task.deadline ? now <= task.deadline : true;

  const updatedTask = await prisma.task.update({
    where: { id: taskId },
    data: {
      status: "COMPLETED",
      completedAt: now,
      completedOnTime
    }
  });

  const streakInfo = await recordDailyTaskActivity(userId);

  return { task: updatedTask, streakInfo };
}

export async function rescheduleTask(
  taskId: number,
  userId: string,
  newDeadline: Date
): Promise<Task | null> {
  const task = await prisma.task.findFirst({
    where: { id: taskId, userId }
  });

  if (!task) return null;

  return await prisma.task.update({
    where: { id: taskId },
    data: {
      deadline: newDeadline,
      rescheduledCount: { increment: 1 },
      reminded24h: false,
      reminded3h: false,
      reminded30m: false,
      remindedOverdue: false
    }
  });
}

export async function getUserTasks(
  userId: string,
  filter?: "PENDING" | "COMPLETED" | "OVERDUE" | "ALL",
  category?: string
): Promise<Task[]> {
  const now = new Date();
  const whereClause: Record<string, unknown> = { userId };

  if (category) {
    whereClause.category = { equals: category };
  }

  if (filter === "PENDING") {
    whereClause.status = "PENDING";
  } else if (filter === "COMPLETED") {
    whereClause.status = "COMPLETED";
  } else if (filter === "OVERDUE") {
    whereClause.status = "PENDING";
    whereClause.deadline = { lt: now };
  }

  return await prisma.task.findMany({
    where: whereClause,
    orderBy: [
      { status: "asc" },
      { deadline: "asc" },
      { createdAt: "desc" }
    ]
  });
}

export function buildTaskListEmbed(
  tasks: Task[],
  title: string,
  username: string,
  userId: string
): { embed: EmbedBuilder; components: ActionRowBuilder<MessageActionRowComponentBuilder>[] } {
  const now = Date.now();
  const pendingTasks = tasks.filter(t => t.status === "PENDING");
  const completedCount = tasks.filter(t => t.status === "COMPLETED").length;
  const overdueCount = pendingTasks.filter(t => t.deadline && t.deadline.getTime() < now).length;
  const total = tasks.length;

  const progressBar = renderProgressBar(completedCount, total);

  const embed = new EmbedBuilder()
    .setColor(overdueCount > 0 ? THEME.DANGER : completedCount === total && total > 0 ? THEME.SUCCESS : THEME.PRIMARY)
    .setTitle(title)
    .setDescription(
      total === 0
        ? ">>> ✨ **Your checklist is clear!**\nNo tasks found in this view. Click below or run `/task add` to set your next goal!"
        : `>>> 📋 **Progress Bar:** ${progressBar}\n**Pending:** \`${pendingTasks.length}\` • **Completed:** \`${completedCount}\` • **Overdue:** \`${overdueCount}\`\n*Check off items using the checkbox menu or quick buttons below.*`
    )
    .setTimestamp();

  const rows: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];

  tasks.slice(0, 10).forEach(task => {
    let checkboxEmoji = "⬜";
    let titleFormatted = `**#${task.id}: ${task.title}**`;
    const isOverdue = task.status === "PENDING" && task.deadline && task.deadline.getTime() < now;

    if (task.status === "COMPLETED") {
      checkboxEmoji = "✅";
      titleFormatted = `~~#${task.id}: ${task.title}~~ *(Completed)*`;
    } else if (isOverdue) {
      checkboxEmoji = "🚨 ⬜";
      titleFormatted = `**#${task.id}: ${task.title}** *(OVERDUE)*`;
    }

    const deadlineText = task.deadline
      ? `<t:${Math.floor(task.deadline.getTime() / 1000)}:R> (<t:${Math.floor(task.deadline.getTime() / 1000)}:f>)`
      : "`No deadline set`";

    const estText = task.estimatedMinutes ? `• ⏱️ \`${task.estimatedMinutes}m\` est.` : "";
    const noteText = task.description ? `\n> 💭 *Notes:* ${task.description}` : "";

    embed.addFields({
      name: `${checkboxEmoji} ${titleFormatted}`,
      value: `> ${formatCategory(task.category)} • ${formatPriority(task.priority)} ${estText}\n> ⏳ **Deadline:** ${deadlineText}${noteText}`,
      inline: false
    });
  });

  if (tasks.length > 10) {
    embed.setFooter({
      text: `Showing 10 of ${tasks.length} tasks • Filter with /task pending or /task overdue`
    });
  } else {
    embed.setFooter({
      text: "Bizzies Task Suite • Check off tasks to maintain your streak 🔥"
    });
  }

  // 1. Add Multi-Select Checkbox Dropdown
  if (pendingTasks.length > 0) {
    const selectOptions = pendingTasks.slice(0, 10).map(t =>
      new StringSelectMenuOptionBuilder()
        .setLabel(`#${t.id}: ${t.title.slice(0, 70)}`)
        .setDescription(`Priority: ${t.priority} • Category: ${t.category}`)
        .setValue(t.id.toString())
        .setEmoji("⬜")
    );

    const selectMenu = new StringSelectMenuBuilder()
      .setCustomId(`task_checkbox_select_${userId}`)
      .setPlaceholder("☑️ Select tasks to check off (Multi-Select Checkboxes)...")
      .setMinValues(1)
      .setMaxValues(selectOptions.length)
      .addOptions(selectOptions);

    rows.push(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(selectMenu)
    );
  }

  // 2. Add Quick Checkbox Buttons (Row 2, up to 5 pending tasks)
  if (pendingTasks.length > 0) {
    const buttons = pendingTasks.slice(0, 5).map(task =>
      new ButtonBuilder()
        .setCustomId(`task_complete_${task.id}_${userId}`)
        .setLabel(`⬜ Check #${task.id}`)
        .setStyle(ButtonStyle.Secondary)
    );

    rows.push(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(buttons)
    );
  }

  return { embed, components: rows };
}
