import fs from "fs";
import path from "path";
import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  AttachmentBuilder,
  ContainerBuilder,
  TextDisplayBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  type Message,
  type MessageActionRowComponentBuilder,
  type Client
} from "discord.js";
import { getUserTasks, formatPriority } from "../../modules/tasks/taskService.js";
import type { Task } from "../../generated/prisma/client.js";
import { prisma } from "../../database/prisma.js";
import { getActiveOrPausedUserTimer, calculateTrackedHours, formatDuration } from "../../bots/enzo/modules/taskTimerService.js";
import { activeStudySessions } from "../../modules/study/studyService.js";
import { getUserProfile } from "../../modules/users/userService.js";
import { THEME, renderProgressBar } from "../../utils/theme.js";
import { DEFAULT_TIMEZONE, getLocalDateParts, zonedWallTimeToUtc } from "../../utils/timezone.js";

const COZY_PURPLE = 0x8B5CF6;
const DAY_ROLLOVER_HOUR = 2; // 2:00 AM

export function getProductivityDayInfo(
  now: Date = new Date(),
  tz: string = DEFAULT_TIMEZONE
): {
  dayKey: string;
  dayStartUtc: Date;
  localHour: number;
  localMinute: number;
} {
  const local = getLocalDateParts(now, tz);
  const localHour = local.hour;
  const localMinute = local.minute;

  const dayDate = new Date(Date.UTC(local.year, local.month - 1, local.day));
  if (localHour < DAY_ROLLOVER_HOUR) {
    dayDate.setUTCDate(dayDate.getUTCDate() - 1);
  }

  const y = dayDate.getUTCFullYear();
  const m = dayDate.getUTCMonth() + 1;
  const d = dayDate.getUTCDate();
  const dayStartUtc = zonedWallTimeToUtc(y, m, d, DAY_ROLLOVER_HOUR, 0, tz);

  return {
    dayKey: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
    dayStartUtc,
    localHour,
    localMinute
  };
}

export interface DraftTaskItem {
  existingId?: number;
  title: string;
  estimatedMinutes: number | null;
  deadline: Date | null;
  deadlineLabel: string;
  priority: string;
  priorityManuallySet?: boolean;
}

export interface DraftTaskSession {
  mode?: "add" | "edit";
  defaultPriority: string;
  selectedIndex: number;
  tasks: DraftTaskItem[];
  deletedIds?: number[];
}

export const draftTaskSessions = new Map<string, DraftTaskSession>();

function formatDraftPriority(priority: string): string {
  switch (priority.toLowerCase()) {
    case "high":
      return "🚩 High";
    case "low":
      return "🔵 Low";
    default:
      return "🟡 Medium";
  }
}

export function buildAddTasksDraftCard(
  userId: string,
  username: string
): {
  embed: EmbedBuilder;
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
  files: AttachmentBuilder[];
} {
  const session = draftTaskSessions.get(userId) ?? {
    defaultPriority: "Medium",
    selectedIndex: 0,
    tasks: []
  };
  if (session.selectedIndex >= session.tasks.length) {
    session.selectedIndex = Math.max(0, session.tasks.length - 1);
  }

  const bannerPath = path.join(process.cwd(), "assets", "images", "enzo_daily_banner.png");
  const files: AttachmentBuilder[] = [];
  const hasBanner = fs.existsSync(bannerPath);
  if (hasBanner) {
    files.push(new AttachmentBuilder(bannerPath, { name: "enzo_daily_banner.png" }));
  }

  const taskLines = session.tasks.length > 0
    ? session.tasks.map((t, idx) => {
      const marker = idx === session.selectedIndex ? "👉" : "☐";
      const timeText = t.estimatedMinutes ? `⏱️ \`${t.estimatedMinutes}m\`` : "⏱️ `No timer`";
      const dueText = `📅 \`${t.deadlineLabel}\``;
      const prioText = formatDraftPriority(t.priority);
      return `${marker} **${idx + 1}. ${t.title}**\n> ${timeText}  •  ${dueText}  •  ${prioText}`;
    }).join("\n\n")
    : "*No tasks drafted yet. Click **➕ Add Task** below!*";

  const embed = new EmbedBuilder()
    .setColor(COZY_PURPLE)
    .setAuthor({ name: `Enzo • ${username}` })
    .setTitle(session.mode === "edit" ? "Edit Tasks (All at Once)" : "Add Tasks (All at Once)")
    .setDescription(
      (session.mode === "edit"
        ? `*Update your tasks and click Save Tasks! ✨*\n\n`
        : `*Add your tasks and stay productive! ✨*\n\n`) +
      `${taskLines}\n\n` +
      `⭐ **Default Priority:** ${formatDraftPriority(session.defaultPriority)}`
    )
    .setFooter({ text: "💜 You've got this! 💜" });

  // Keep enzo_daily_banner.png as a message attachment (not embed.setImage) so Discord renders it above the embed

  const components: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];
  const selectedTask = session.tasks[session.selectedIndex];

  if (session.tasks.length > 0 && selectedTask) {
    // Row 1: Select which task row to edit
    const taskMenu = new StringSelectMenuBuilder()
      .setCustomId(`menu:enzo:draft_select_task:${userId}`)
      .setPlaceholder(`Editing Task #${session.selectedIndex + 1}: ${selectedTask.title.slice(0, 60)}`)
      .addOptions(
        session.tasks.slice(0, 25).map((t, idx) =>
          new StringSelectMenuOptionBuilder()
            .setLabel(`Task ${idx + 1}: ${t.title.slice(0, 75)}`)
            .setDescription(`${t.estimatedMinutes ? `${t.estimatedMinutes}m` : "No timer"} • ${t.deadlineLabel} • ${t.priority}`)
            .setValue(idx.toString())
            .setEmoji(idx === session.selectedIndex ? "👉" : "📝")
            .setDefault(idx === session.selectedIndex)
        )
      );
    components.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(taskMenu));

    // Row 2: Timer dropdown for selected task
    const timerMenu = new StringSelectMenuBuilder()
      .setCustomId(`menu:enzo:draft_timer:${userId}`)
      .setPlaceholder(`⏱️ Timer (Task #${session.selectedIndex + 1}): ${selectedTask.estimatedMinutes ? `${selectedTask.estimatedMinutes}m` : "No timer"}`)
      .addOptions(
        new StringSelectMenuOptionBuilder().setLabel("No timer").setValue("none").setEmoji("⏱️"),
        new StringSelectMenuOptionBuilder().setLabel("15 minutes").setValue("15").setEmoji("⏱️"),
        new StringSelectMenuOptionBuilder().setLabel("25 minutes").setValue("25").setEmoji("⏱️"),
        new StringSelectMenuOptionBuilder().setLabel("30 minutes").setValue("30").setEmoji("⏱️"),
        new StringSelectMenuOptionBuilder().setLabel("45 minutes").setValue("45").setEmoji("⏱️"),
        new StringSelectMenuOptionBuilder().setLabel("1 hour").setValue("60").setEmoji("⏱️"),
        new StringSelectMenuOptionBuilder().setLabel("1 hour 30 minutes").setValue("90").setEmoji("⏱️"),
        new StringSelectMenuOptionBuilder().setLabel("Custom...").setValue("custom").setEmoji("⚙️")
      );
    components.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(timerMenu));

    // Row 3: Deadline dropdown for selected task
    const deadlineMenu = new StringSelectMenuBuilder()
      .setCustomId(`menu:enzo:draft_deadline:${userId}`)
      .setPlaceholder(`📅 Deadline (Task #${session.selectedIndex + 1}): ${selectedTask.deadlineLabel}`)
      .addOptions(
        new StringSelectMenuOptionBuilder().setLabel("No deadline").setValue("none").setEmoji("📅"),
        new StringSelectMenuOptionBuilder().setLabel("Today").setValue("today").setEmoji("📅"),
        new StringSelectMenuOptionBuilder().setLabel("Tomorrow").setValue("tomorrow").setEmoji("📅"),
        new StringSelectMenuOptionBuilder().setLabel("In 2 days").setValue("2d").setEmoji("📅"),
        new StringSelectMenuOptionBuilder().setLabel("In 3 days").setValue("3d").setEmoji("📅"),
        new StringSelectMenuOptionBuilder().setLabel("Custom date...").setValue("custom").setEmoji("🗓️")
      );
    components.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(deadlineMenu));

    // Row 4: Priority (for selected task) & Default Priority
    const prioMenu = new StringSelectMenuBuilder()
      .setCustomId(`menu:enzo:draft_priority:${userId}`)
      .setPlaceholder(`🚩 Priority (Task #${session.selectedIndex + 1}): ${selectedTask.priority}`)
      .addOptions(
        new StringSelectMenuOptionBuilder().setLabel(`Task #${session.selectedIndex + 1}: High`).setValue("task:High").setEmoji("🚩"),
        new StringSelectMenuOptionBuilder().setLabel(`Task #${session.selectedIndex + 1}: Medium`).setValue("task:Medium").setEmoji("🟡"),
        new StringSelectMenuOptionBuilder().setLabel(`Task #${session.selectedIndex + 1}: Low`).setValue("task:Low").setEmoji("🔵"),
        new StringSelectMenuOptionBuilder().setLabel("Default Priority: High (new tasks)").setValue("default:High").setEmoji("⭐"),
        new StringSelectMenuOptionBuilder().setLabel("Default Priority: Medium (new tasks)").setValue("default:Medium").setEmoji("⭐"),
        new StringSelectMenuOptionBuilder().setLabel("Default Priority: Low (new tasks)").setValue("default:Low").setEmoji("⭐")
      );
    components.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(prioMenu));
  }

  // Row 5: + Add Task | Remove | Save Tasks | Cancel
  const canRemove = session.mode === "edit" ? session.tasks.length > 0 : session.tasks.length > 1;
  const canSave = session.mode === "edit"
    ? session.tasks.length > 0 || (session.deletedIds?.length ?? 0) > 0
    : session.tasks.length > 0;

  const actionRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:draft_add_more:${userId}`)
      .setLabel("Add Task")
      .setEmoji("➕")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:draft_rename:${userId}`)
      .setLabel("Rename")
      .setEmoji("✏️")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(session.tasks.length === 0),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:draft_remove:${userId}`)
      .setLabel("Remove")
      .setEmoji("🗑️")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!canRemove),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:draft_save:${userId}`)
      .setLabel("Save Tasks")
      .setEmoji("✔️")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(!canSave),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:draft_cancel:${userId}`)
      .setLabel("Cancel")
      .setEmoji("✖️")
      .setStyle(ButtonStyle.Secondary)
  );
  components.push(actionRow);

  return { embed, components, files };
}

function computeTaskElapsedSeconds(session: { status: string; accumulatedSeconds: number; lastResumedAt: Date }): number {
  if (session.status !== "RUNNING") return session.accumulatedSeconds;
  const sinceResume = Math.max(0, Math.floor((Date.now() - session.lastResumedAt.getTime()) / 1000));
  return session.accumulatedSeconds + sinceResume;
}

export async function buildEnzoDashboard(
  userId: string,
  username: string
): Promise<{
  components: ContainerBuilder[];
  files: AttachmentBuilder[];
}> {
  const profile = await getUserProfile(userId);
  const { dayStartUtc } = getProductivityDayInfo(new Date(), profile.timezone || DEFAULT_TIMEZONE);
  const [pendingTasks, completedTasks, activeTimer, completedTodaySessions] = await Promise.all([
    getUserTasks(userId, "PENDING"),
    getUserTasks(userId, "COMPLETED"),
    getActiveOrPausedUserTimer(userId),
    prisma.timerSession.findMany({
      where: {
        userId,
        startedAt: { gte: dayStartUtc },
        status: "COMPLETED"
      },
      select: { sessionType: true, accumulatedSeconds: true }
    })
  ]);

  const bannerPath = path.join(process.cwd(), "assets", "images", "enzo_daily_banner.png");
  const files: AttachmentBuilder[] = [];
  const hasBanner = fs.existsSync(bannerPath);
  if (hasBanner) {
    files.push(new AttachmentBuilder(bannerPath, { name: "enzo_daily_banner.png" }));
  }

  const studySession = activeStudySessions.get(userId);
  const hasAnyTimer = Boolean(activeTimer || studySession);

  const priorityRank = (priority: string): number => {
    switch (priority.toLowerCase()) {
      case "high":
        return 0;
      case "medium":
        return 1;
      case "low":
      default:
        return 2;
    }
  };
  const byPriority = (a: Task, b: Task) => priorityRank(a.priority) - priorityRank(b.priority);

  const now = new Date();
  // Tasks with no deadline or future deadlines stay in Your tasks; only deadline-passed tasks move to Pending tasks
  const todayTasks = pendingTasks
    .filter(t => !t.deadline || t.deadline >= now)
    .sort(byPriority);
  const previousTasks = pendingTasks
    .filter(t => Boolean(t.deadline && t.deadline < now))
    .sort(byPriority);
  const orderedTasks = [...todayTasks, ...previousTasks];
  const completedToday = completedTasks.filter(t => t.completedAt && t.completedAt >= dayStartUtc);

  const accentColor = hasAnyTimer ? THEME.SUCCESS : COZY_PURPLE;
  const footerText =
    profile.currentStreak > 0
      ? `Stay productive! 💜 • 🔥 ${profile.currentStreak}d streak • ✅ ${completedTasks.length} done`
      : "Enzo • Stay productive! 💜";

  const sections: string[] = [];

  const activeTaskElapsedSec = activeTimer ? computeTaskElapsedSeconds(activeTimer) : 0;
  const formatTaskLine = (t: Task) => {
    const extras: string[] = [formatDraftPriority(t.priority)];
    if (t.estimatedMinutes) extras.push(`Est: \`${t.estimatedMinutes}m\``);
    const liveExtraSec = activeTimer && activeTimer.taskId === t.id ? activeTaskElapsedSec : 0;
    const totalRecordedSec = (t.actualDurationSeconds ?? 0) + liveExtraSec;
    extras.push(`Recorded: \`${totalRecordedSec > 0 ? formatDuration(totalRecordedSec) : "0m"}\``);
    if (t.deadline) extras.push(`due <t:${Math.floor(t.deadline.getTime() / 1000)}:R>`);
    return `☐ **${t.title}** — ${extras.join(" • ")}`;
  };

  // Section 1: Your tasks (for today)
  if (todayTasks.length > 0) {
    const lines = todayTasks.slice(0, 10).map(formatTaskLine).join("\n");
    const overflow = todayTasks.length > 10 ? `\n*+${todayTasks.length - 10} more...*` : "";
    sections.push(`**Your tasks :**\n${lines}${overflow}`);
  } else {
    sections.push(`**Your tasks :**\n*No tasks for today yet.*`);
  }

  // Section 2: Pending tasks (deadline passed, if any)
  if (previousTasks.length > 0) {
    const lines = previousTasks.slice(0, 10).map(formatTaskLine).join("\n");
    const overflow = previousTasks.length > 10 ? `\n*+${previousTasks.length - 10} more...*` : "";
    sections.push(`**Pending tasks :**\n${lines}${overflow}`);
  }

  // Section 3: Completed today (preserved with Est & Recorded time)
  if (completedToday.length > 0) {
    const lines = completedToday
      .slice(0, 10)
      .map(t => {
        const extras: string[] = [];
        if (t.estimatedMinutes) extras.push(`Est: \`${t.estimatedMinutes}m\``);
        extras.push(`Recorded: \`${t.actualDurationSeconds > 0 ? formatDuration(t.actualDurationSeconds) : "0m"}\``);
        return `✅ ~~${t.title}~~ — ${extras.join(" • ")}`;
      })
      .join("\n");
    const overflow = completedToday.length > 10 ? `\n*+${completedToday.length - 10} more...*` : "";
    sections.push(`**Completed today :**\n${lines}${overflow}`);
  }

  // Section 4: Other Timer & Total Time Recorded Today
  let completedTaskSecToday = 0;
  let completedOtherSec = 0;
  for (const s of completedTodaySessions) {
    const sec = s.accumulatedSeconds ?? 0;
    if (s.sessionType === "TASK_TIMER") {
      completedTaskSecToday += sec;
    } else if (s.sessionType !== "SHORT_BREAK" && s.sessionType !== "LONG_BREAK") {
      completedOtherSec += sec;
    }
  }
  const isStudyFocus = Boolean(
    studySession &&
    studySession.sessionType !== "SHORT_BREAK" &&
    studySession.sessionType !== "LONG_BREAK"
  );
  const liveStudySec = isStudyFocus && studySession
    ? Math.max(0, Math.floor((Date.now() - studySession.startedAt.getTime()) / 1000))
    : 0;
  const taskRecordedTodaySec = completedTaskSecToday + activeTaskElapsedSec;
  const otherRecordedSec = completedOtherSec + liveStudySec;
  const totalRecordedTodaySec = taskRecordedTodaySec + otherRecordedSec;

  const taskStr = taskRecordedTodaySec > 0 ? formatDuration(taskRecordedTodaySec) : "0m";
  const otherStr = otherRecordedSec > 0 ? formatDuration(otherRecordedSec) : "0m";
  const totalStr = totalRecordedTodaySec > 0 ? formatDuration(totalRecordedTodaySec) : "0m";
  sections.push(`⏱️ **Timer:** Task: \`${taskStr}\` • Other: \`${otherStr}\` • Total: \`${totalStr}\``);

  // Compact Timer UI (shown at bottom when a timer is active)
  if (activeTimer) {
    const estMinutes = activeTimer.task?.estimatedMinutes && activeTimer.task.estimatedMinutes > 0
      ? activeTimer.task.estimatedMinutes
      : 25;
    const targetSeconds = estMinutes * 60;
    const elapsedSeconds = activeTaskElapsedSec;
    const totalRecordedSeconds = (activeTimer.task?.actualDurationSeconds ?? 0) + elapsedSeconds;
    const remainingSeconds = Math.max(0, targetSeconds - totalRecordedSeconds);
    const taskTitle = activeTimer.task ? activeTimer.task.title : activeTimer.label;
    const progressBar = renderProgressBar(totalRecordedSeconds, targetSeconds);
    const isRunning = activeTimer.status === "RUNNING";
    const endsUnix = Math.floor(Date.now() / 1000) + remainingSeconds;

    sections.push(
      `⏱️ **${taskTitle}** • ${isRunning ? "🟢 Running" : "🟡 Paused"}\n` +
      (isRunning
        ? (remainingSeconds > 0
          ? `⏳ \`${formatDuration(remainingSeconds)}\` left (ends <t:${endsUnix}:t>) • Recorded \`${formatDuration(totalRecordedSeconds)}\`\n`
          : `🔥 Overtime • Recorded \`${formatDuration(totalRecordedSeconds)}\` / \`${estMinutes}m\`\n`)
        : `⏸️ Paused • Recorded \`${formatDuration(totalRecordedSeconds)}\` / \`${estMinutes}m\`\n`) +
      `${progressBar}`
    );
  } else if (studySession) {
    const totalSeconds = studySession.durationMinutes * 60;
    const elapsedSeconds = Math.max(0, Math.floor((Date.now() - studySession.startedAt.getTime()) / 1000));
    const endsUnix = Math.floor(studySession.endsAt.getTime() / 1000);
    const remainingSec = Math.max(0, endsUnix - Math.floor(Date.now() / 1000));
    const progressBar = renderProgressBar(elapsedSeconds, totalSeconds);

    sections.push(
      `🍅 **${studySession.label}** • 🟢 Running\n` +
      `⏳ \`${formatDuration(remainingSec)}\` left (ends <t:${endsUnix}:t>)\n` +
      `${progressBar}`
    );
  }

  const container = new ContainerBuilder().setAccentColor(accentColor);
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`<@${userId}> • **Enzo • ${username}**`)
  );

  if (hasBanner) {
    container.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(
        new MediaGalleryItemBuilder().setURL("attachment://enzo_daily_banner.png")
      )
    );
  }

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`${sections.join("\n\n")}\n\n*${footerText}*`)
  );

  const actionRows: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];

  // Component 1 & 2: Clickable Checkbox Buttons (up to 10 tasks across 2 rows of 5)
  if (orderedTasks.length > 0) {
    const checkboxTasks = orderedTasks.slice(0, 10);
    for (let i = 0; i < checkboxTasks.length; i += 5) {
      const chunk = checkboxTasks.slice(i, i + 5);
      const checkboxRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        chunk.map(t =>
          new ButtonBuilder()
            .setCustomId(`btn:enzo:check_${t.id}_${userId}`)
            .setLabel(`☐ ${t.title.slice(0, 75)}`)
            .setStyle(ButtonStyle.Secondary)
        )
      );
      actionRows.push(checkboxRow);
    }

    // Overflow dropdown if there are more than 10 pending tasks
    if (orderedTasks.length > 10) {
      const checklistOptions = orderedTasks.slice(0, 25).map(t =>
        new StringSelectMenuOptionBuilder()
          .setLabel(`#${t.id}: ${t.title.slice(0, 80)}`)
          .setDescription(`Priority: ${t.priority} | Est: ${t.estimatedMinutes ?? 0}m`)
          .setValue(t.id.toString())
          .setEmoji("☑️")
      );

      const checklistMenu = new StringSelectMenuBuilder()
        .setCustomId(`menu:enzo:checklist:${userId}`)
        .setPlaceholder("☑️ Bulk check off tasks (11+ tasks)...")
        .setMinValues(1)
        .setMaxValues(Math.min(orderedTasks.length, 25))
        .addOptions(checklistOptions);

      actionRows.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(checklistMenu));
    }
  }

  // Component 3: Single Clean Control Row
  const row2 = new ActionRowBuilder<MessageActionRowComponentBuilder>();

  row2.addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:task_add:${userId}`)
      .setLabel("➕ Add")
      .setStyle(ButtonStyle.Primary)
  );

  if (pendingTasks.length > 0) {
    row2.addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:task_manage:${userId}`)
        .setLabel("✏️ Edit")
        .setStyle(ButtonStyle.Secondary)
    );
  }

  let hasRefreshButton = false;

  if (activeTimer) {
    row2.addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:timer_pause:${userId}`)
        .setLabel(activeTimer.status === "PAUSED" ? "▶️ Resume" : "⏸️ Pause")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`btn:enzo:timer_stop:${userId}`)
        .setLabel("⏹️ Stop")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`btn:enzo:view_clock:${userId}`)
        .setLabel("⏱️ Timer")
        .setStyle(ButtonStyle.Secondary)
    );
    if (row2.components.length < 5) {
      row2.addComponents(
        new ButtonBuilder()
          .setCustomId(`btn:enzo:board_refresh:${userId}`)
          .setLabel("🔄 Refresh")
          .setStyle(ButtonStyle.Secondary)
      );
      hasRefreshButton = true;
    }
  } else if (studySession) {
    row2.addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:view_clock:${userId}`)
        .setLabel("⏱️ Timer")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`btn:enzo:halt_session:${userId}`)
        .setLabel("⏹️ Stop")
        .setStyle(ButtonStyle.Danger)
    );
    if (row2.components.length < 5) {
      row2.addComponents(
        new ButtonBuilder()
          .setCustomId(`btn:enzo:board_refresh:${userId}`)
          .setLabel("🔄 Refresh")
          .setStyle(ButtonStyle.Secondary)
      );
      hasRefreshButton = true;
    }
  } else {
    if (pendingTasks.length > 0) {
      row2.addComponents(
        new ButtonBuilder()
          .setCustomId(`btn:enzo:task_remove:${userId}`)
          .setLabel("🗑️ Remove")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`btn:enzo:timer_start_picker:${userId}`)
          .setLabel("⏱️ Timer")
          .setStyle(ButtonStyle.Secondary)
      );
    }
    row2.addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:board_refresh:${userId}`)
        .setLabel("🔄 Refresh")
        .setStyle(ButtonStyle.Secondary)
    );
    hasRefreshButton = true;
  }

  actionRows.push(row2);

  // If row2 filled all 5 slots without Refresh, add Refresh on a new row (within Discord's 5-row cap)
  if (!hasRefreshButton && actionRows.length < 5) {
    const refreshRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:board_refresh:${userId}`)
        .setLabel("🔄 Refresh")
        .setStyle(ButtonStyle.Secondary)
    );
    actionRows.push(refreshRow);
  }

  for (const row of actionRows) {
    container.addActionRowComponents(row as any);
  }

  return { components: [container], files };
}

const publicTaskBoardMessages = new Map<string, string>();
const lastTodosPostedDayByGuild = new Map<string, string>();

function collectCustomIds(nodes: any): string[] {
  const ids: string[] = [];
  if (!nodes) return ids;
  for (const node of nodes) {
    if (node && typeof node.customId === "string") {
      ids.push(node.customId);
    }
    if (node && Array.isArray(node.components)) {
      ids.push(...collectCustomIds(node.components));
    }
  }
  return ids;
}

function messageHasUserBoardComponents(msg: Message, userId: string, botUserId?: string): boolean {
  if (botUserId && msg.author.id !== botUserId) return false;
  const ids = collectCustomIds(msg.components);
  return ids.some(
    id =>
      id === `btn:enzo:task_add:${userId}` ||
      id.endsWith(`_${userId}`) ||
      id.endsWith(`:${userId}`)
  );
}

function messageBelongsToUserBoard(
  msg: Message,
  userId: string,
  dayStartUtc: Date,
  botUserId?: string
): boolean {
  if (msg.createdAt < dayStartUtc) return false;
  return messageHasUserBoardComponents(msg, userId, botUserId);
}

/**
 * Finds the user's latest public task board message in #to-dos (or fallback channel)
 * so /findmytask can link directly to it without scrolling.
 */
export async function findUserPublicTaskBoardMessage(params: {
  guild?: { channels: { cache: Map<string, any> } } | null;
  fallbackChannel?: {
    id: string;
    isTextBased?: () => boolean;
    messages?: { fetch: (options: any) => Promise<any> };
  } | null;
  userId: string;
  botUserId?: string;
}): Promise<Message | null> {
  const profile = await getUserProfile(params.userId);
  const { dayKey } = getProductivityDayInfo(new Date(), profile.timezone || DEFAULT_TIMEZONE);
  const candidates: Array<{
    id: string;
    messages?: { fetch: (options: any) => Promise<any> };
  }> = [];

  if (params.guild) {
    const todosCh = Array.from(params.guild.channels.cache.values()).find(
      (c: any) =>
        c.isTextBased?.() &&
        typeof c.name === "string" &&
        (c.name.toLowerCase().includes("to-do") || c.name.toLowerCase().includes("todos"))
    );
    if (todosCh) candidates.push(todosCh);
  }
  if (params.fallbackChannel && !candidates.some(c => c.id === params.fallbackChannel!.id)) {
    candidates.push(params.fallbackChannel);
  }

  for (const ch of candidates) {
    if (!ch.messages) continue;
    const cachedId = publicTaskBoardMessages.get(`${ch.id}:${params.userId}:${dayKey}`);
    if (cachedId) {
      const cached = (await ch.messages.fetch(cachedId).catch(() => null)) as Message | null;
      if (cached) return cached;
    }

    const recent = await ch.messages.fetch({ limit: 100 }).catch(() => null);
    if (recent && typeof recent.values === "function") {
      const matches = Array.from(recent.values() as Iterable<Message>)
        .filter((m: Message) => {
          if (params.botUserId && m.author.id !== params.botUserId) return false;
          const ids = collectCustomIds(m.components);
          return ids.some(
            id =>
              id === `btn:enzo:task_add:${params.userId}` ||
              id === `btn:enzo:board_refresh:${params.userId}`
          );
        })
        .sort((a, b) => b.createdTimestamp - a.createdTimestamp);
      if (matches[0]) return matches[0];
    }
  }

  return null;
}

/**
 * Ensures each user has one public task board message per channel per productivity day (2 AM -> 2 AM),
 * tagging the user and editing today's board in-place while creating a fresh message each new day.
 */
function lockComponentTree(nodes: any[]): { locked: any[]; changed: boolean } {
  let changed = false;
  const locked = nodes.map(node => {
    const copy = { ...node };
    if ((copy.type === 2 || copy.type === 3 || copy.type === 5 || copy.type === 6 || copy.type === 7 || copy.type === 8) && !copy.disabled) {
      copy.disabled = true;
      changed = true;
    }
    if (Array.isArray(copy.components)) {
      const child = lockComponentTree(copy.components);
      copy.components = child.locked;
      if (child.changed) changed = true;
    }
    return copy;
  });
  return { locked, changed };
}

async function lockPreviousUserBoards(
  channel: {
    messages?: { fetch: (options: any) => Promise<any> };
  },
  userId: string,
  activeMessageId: string,
  botUserId?: string
): Promise<void> {
  if (!channel.messages) return;
  const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
  if (!recent || typeof recent.values !== "function") return;

  for (const msg of recent.values() as Iterable<Message>) {
    if (msg.id === activeMessageId) continue;
    if (!messageHasUserBoardComponents(msg, userId, botUserId)) continue;

    const raw = msg.components.map(c => c.toJSON()) as any[];
    const { locked, changed } = lockComponentTree(raw);
    if (!changed) continue;

    for (const top of locked) {
      if (top.type === 17 && Array.isArray(top.components)) {
        const textBlocks = top.components.filter((c: any) => c.type === 10 && typeof c.content === "string");
        const lastText = textBlocks[textBlocks.length - 1];
        if (lastText && !lastText.content.includes("🔒 *Locked")) {
          lastText.content += "\n\n🔒 *Locked — a newer daily board is active.*";
        }
      }
    }

    if (msg.flags.has(MessageFlags.IsComponentsV2)) {
      await msg.edit({ components: locked, flags: MessageFlags.IsComponentsV2 }).catch(() => null);
    } else {
      await msg.edit({ components: locked }).catch(() => null);
    }
  }
}

export async function upsertPublicTaskBoard(
  channel: {
    id: string;
    isSendable: () => boolean;
    messages?: { fetch: (options: any) => Promise<any> };
    send: (options: any) => Promise<Message>;
  },
  userId: string,
  username: string,
  botUserId?: string
): Promise<Message | null> {
  if (!channel.isSendable()) return null;

  const profile = await getUserProfile(userId);
  const { dayKey, dayStartUtc } = getProductivityDayInfo(new Date(), profile.timezone || DEFAULT_TIMEZONE);
  const { components, files } = await buildEnzoDashboard(userId, username);
  const payload = { components, files, flags: MessageFlags.IsComponentsV2 as const };
  const key = `${channel.id}:${userId}:${dayKey}`;

  const cachedMsgId = publicTaskBoardMessages.get(key);
  if (cachedMsgId && channel.messages) {
    const cachedMsg = (await channel.messages.fetch(cachedMsgId).catch(() => null)) as Message | null;
    if (cachedMsg && cachedMsg.createdAt >= dayStartUtc) {
      if (!cachedMsg.flags.has(MessageFlags.IsComponentsV2)) {
        await cachedMsg.delete().catch(() => null);
      } else {
        const edited = await cachedMsg.edit(payload).catch((err: unknown) => {
          console.error("upsertPublicTaskBoard cached edit error:", err);
          return null;
        });
        if (edited) return edited;
      }
    }
  }

  if (channel.messages) {
    const recent = await channel.messages.fetch({ limit: 50 }).catch((err: unknown) => {
      console.error("upsertPublicTaskBoard fetch recent error:", err);
      return null;
    });
    if (recent && typeof recent.find === "function") {
      const existing = recent.find((m: Message) =>
        messageBelongsToUserBoard(m, userId, dayStartUtc, botUserId)
      ) as Message | undefined;
      if (existing) {
        if (!existing.flags.has(MessageFlags.IsComponentsV2)) {
          await existing.delete().catch(() => null);
        } else {
          publicTaskBoardMessages.set(key, existing.id);
          const edited = await existing.edit(payload).catch((err: unknown) => {
            console.error("upsertPublicTaskBoard existing edit error:", err);
            return null;
          });
          if (edited) return edited;
        }
      }
    }
  }

  const sent = await channel.send(payload).catch((err: unknown) => {
    console.error("upsertPublicTaskBoard send error:", err);
    return null;
  });
  if (sent) {
    publicTaskBoardMessages.set(key, sent.id);
    await lockPreviousUserBoards(channel, userId, sent.id, botUserId);
  }
  return sent;
}

/**
 * Refreshes the user's existing today public task board (if one exists in #to-dos or any guild channel)
 * so running/stopped timers from /timer immediately appear on their task template.
 */
export async function refreshUserPublicTaskBoard(
  client: Client,
  userId: string,
  username?: string
): Promise<void> {
  try {
    const resolvedName =
      username ||
      (await client.users.fetch(userId).catch(() => null))?.username ||
      "Member";

    for (const guild of client.guilds.cache.values()) {
      const existing = await findUserPublicTaskBoardMessage({
        guild,
        userId,
        botUserId: client.user?.id
      });
      if (existing && existing.channel.isSendable()) {
        await upsertPublicTaskBoard(existing.channel, userId, resolvedName, client.user?.id);
        return;
      }
    }
  } catch (err) {
    console.error("refreshUserPublicTaskBoard error:", err);
  }
}

/**
 * Daily 2:00 AM IST scheduler: posts a fresh #to-dos board tagging every user
 * who has carried-over PENDING tasks for the new day.
 */
const sentDailyTodosByUser = new Set<string>();

export function initDailyTodosScheduler(client: {
  user: { id: string } | null;
  guilds: { cache: Map<string, any> };
  users: { fetch: (id: string) => Promise<any> };
}): void {
  setInterval(async () => {
    try {
      const now = new Date();
      const pendingUsers = await prisma.task.findMany({
        where: { status: "PENDING" },
        distinct: ["userId"],
        select: { userId: true }
      });
      if (pendingUsers.length === 0) return;

      const profiles = await prisma.userProfile.findMany({
        where: { userId: { in: pendingUsers.map(u => u.userId) } },
        select: { userId: true, timezone: true }
      });
      const tzByUser = new Map(profiles.map(p => [p.userId, p.timezone || DEFAULT_TIMEZONE]));

      for (const guild of client.guilds.cache.values()) {
        const todosChannel = guild.channels.cache.find(
          (c: any) =>
            c.isTextBased() &&
            (c.name.toLowerCase().includes("to-do") || c.name.toLowerCase().includes("todos"))
        );
        if (!todosChannel || !todosChannel.isSendable()) continue;

        for (const pu of pendingUsers) {
          const userTz = tzByUser.get(pu.userId) ?? DEFAULT_TIMEZONE;
          const { dayKey, localHour } = getProductivityDayInfo(now, userTz);
          if (localHour !== DAY_ROLLOVER_HOUR) continue;

          const dedupeKey = `${guild.id}:${pu.userId}:${dayKey}`;
          if (sentDailyTodosByUser.has(dedupeKey)) continue;

          const isMember =
            guild.members.cache.has(pu.userId) ||
            (await guild.members.fetch(pu.userId).then(() => true).catch(() => false));
          if (!isMember) continue;

          sentDailyTodosByUser.add(dedupeKey);
          const user = await client.users.fetch(pu.userId).catch(() => null);
          if (!user || user.bot) continue;

          await upsertPublicTaskBoard(todosChannel, pu.userId, user.username, client.user?.id);
        }
      }
    } catch (err) {
      console.error("Failed during 2:00 AM #to-dos daily rollout:", err);
    }
  }, 30_000);

  console.log("📋 Daily 2:00 AM #to-dos Scheduler initialized (per-user timezone).");
}

export function buildPrioritySelectCard(): {
  content: string;
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
} {
  const menu = new StringSelectMenuBuilder()
    .setCustomId("menu:enzo:select_priority_for_task")
    .setPlaceholder("🎯 Choose Task Priority from Dropdown...")
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel("🔴 High Priority")
        .setDescription("Crucial, time-sensitive or urgent commitment")
        .setValue("High")
        .setEmoji("🔴"),
      new StringSelectMenuOptionBuilder()
        .setLabel("🟡 Medium Priority")
        .setDescription("Standard daily to-do or assignment")
        .setValue("Medium")
        .setEmoji("🟡"),
      new StringSelectMenuOptionBuilder()
        .setLabel("🟢 Low Priority")
        .setDescription("Optional, backlog, or low urgency task")
        .setValue("Low")
        .setEmoji("🟢")
    );

  const row1 = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(menu);

  const row2 = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("btn:enzo:quick_add_medium")
      .setLabel("⚡ Quick Form (Medium Priority)")
      .setStyle(ButtonStyle.Secondary)
  );

  return {
    content: "### ➕ New Task Creation\n**Select the Priority from the dropdown below** to immediately open the task form:",
    components: [row1, row2]
  };
}

export function buildPomodoroStartedCard(
  userId: string,
  username: string,
  label: string,
  durationMinutes: number,
  endsAt: Date,
  breakMinutes?: number
): {
  embed: EmbedBuilder;
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
  files: AttachmentBuilder[];
} {
  const timerBannerPath = path.join(process.cwd(), "assets", "images", "enzo_timer_banner.jpg");
  const files: AttachmentBuilder[] = [];
  if (fs.existsSync(timerBannerPath)) {
    files.push(new AttachmentBuilder(timerBannerPath, { name: "enzo_timer_banner.jpg" }));
  }

  const endsUnix = Math.floor(endsAt.getTime() / 1000);
  const progressBar = renderProgressBar(0, durationMinutes * 60);

  const embed = new EmbedBuilder()
    .setColor(COZY_PURPLE)
    .setAuthor({ name: username })
    .setTitle(`⏱️ ${label}`)
    .setDescription(
      `🟢 **Status:** Running (\`${durationMinutes}m\`${breakMinutes ? ` • \`${breakMinutes}m\` break after` : ""})\n` +
      `⏳ **Ends:** <t:${endsUnix}:R> at <t:${endsUnix}:t>\n\n` +
      `${progressBar}\n\n` +
      `> 🔔 *You'll get an alert ping + popup here when time is up!*`
    )
    .setFooter({ text: "🔒 Stay locked in! 💪" });

  // Keep enzo_timer_banner.jpg as a message attachment so Discord renders it above the embed

  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:clock_refresh:${userId}`)
      .setLabel("Refresh")
      .setEmoji("🔄")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:halt_session:${userId}`)
      .setLabel("Stop Timer")
      .setEmoji("⏹️")
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`btn:jump:enzo:${userId}`)
      .setLabel("Today's Tasks")
      .setEmoji("📅")
      .setStyle(ButtonStyle.Primary)
  );

  return { embed, components: [row], files };
}

export const pendingPomodoroLabels = new Map<string, string>();

export function buildPomodoroPresetMenu(
  userId: string,
  username: string,
  label?: string | null
): {
  embed: EmbedBuilder;
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
  files: AttachmentBuilder[];
} {
  const timerBannerPath = path.join(process.cwd(), "assets", "images", "enzo_timer_banner.jpg");
  const hasTimerBanner = fs.existsSync(timerBannerPath);
  const files: AttachmentBuilder[] = [];
  if (hasTimerBanner) {
    files.push(new AttachmentBuilder(timerBannerPath, { name: "enzo_timer_banner.jpg" }));
  }

  const headerEmbed = new EmbedBuilder()
    .setColor(COZY_PURPLE)
    .setAuthor({ name: username });
  if (hasTimerBanner) {
    headerEmbed.setImage("attachment://enzo_timer_banner.jpg");
  }

  const embed = new EmbedBuilder()
    .setColor(COZY_PURPLE)
    .setTitle("⏱️ Start Timer")
    .setDescription(
      (label ? `🎯 **Label:** **${label}**\n\n` : "") +
      "Pick a preset, custom timer, or one of today's tasks:"
    );

  // Keep enzo_timer_banner.jpg as a message attachment so Discord renders it above the embed

  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:preset_pomo:${userId}`)
      .setLabel("Pomodoro (25m)")
      .setEmoji("🍅")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:preset_deep:${userId}`)
      .setLabel("Deep Study (50m)")
      .setEmoji("📚")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:preset_sprint:${userId}`)
      .setLabel("Quick Sprint (15m)")
      .setEmoji("⚡")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:preset_ultra:${userId}`)
      .setLabel("Ultra Deep (90m)")
      .setEmoji("🧠")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:pomo_custom:${userId}`)
      .setLabel("Custom")
      .setEmoji("⚙️")
      .setStyle(ButtonStyle.Secondary)
  );

  const taskRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:timer_start_picker:${userId}`)
      .setLabel("Today's Task Timer")
      .setEmoji("📋")
      .setStyle(ButtonStyle.Success)
  );

  const embeds = hasTimerBanner ? [headerEmbed, embed] : [embed.setAuthor({ name: username })];
  return { embed, embeds, components: [row, taskRow], files };
}

export async function buildLiveClockCard(
  userId: string,
  username: string
): Promise<{ embed: EmbedBuilder; components: ActionRowBuilder<MessageActionRowComponentBuilder>[] }> {
  const activeTimer = await getActiveOrPausedUserTimer(userId);
  const studySession = activeStudySessions.get(userId);

  if (!activeTimer && !studySession) {
    const embed = new EmbedBuilder()
      .setColor(COZY_PURPLE)
      .setAuthor({ name: `${username}'s Focus Timer` })
      .setTitle("⏱️ No Active Timer")
      .setDescription(
        `⚪ You don't have a timer running right now.\n` +
        `Start a **25m Pomodoro** below or return to your task list.`
      )
      .setFooter({ text: "Enzo Focus Timer" });

    const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:pomo_25_5:${userId}`)
        .setLabel("🍅 Start 25m")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`btn:jump:enzo:${userId}`)
        .setLabel("📅 Today's Tasks")
        .setStyle(ButtonStyle.Secondary)
    );

    return { embed, components: [row] };
  }

  if (studySession && !activeTimer) {
    const totalSeconds = studySession.durationMinutes * 60;
    const elapsedSeconds = Math.max(0, Math.floor((Date.now() - studySession.startedAt.getTime()) / 1000));
    const endsUnix = Math.floor(studySession.endsAt.getTime() / 1000);
    const progressBar = renderProgressBar(elapsedSeconds, totalSeconds);

    const isBreakSession =
      studySession.sessionType === "SHORT_BREAK" || studySession.sessionType === "LONG_BREAK";
    const remainingSec = Math.max(0, endsUnix - Math.floor(Date.now() / 1000));
    const embed = new EmbedBuilder()
      .setColor(isBreakSession ? THEME.PRIMARY : COZY_PURPLE)
      .setAuthor({ name: isBreakSession ? `${username}'s Break Timer` : `${username}'s Focus Timer` })
      .setTitle(isBreakSession ? `☕ ${studySession.label}` : `🍅 ${studySession.label}`)
      .setDescription(
        `${isBreakSession ? "☕ **Status:** On Break" : "🟢 **Status:** Running"} (\`${studySession.durationMinutes}m\`)\n` +
        `⏳ **Remaining:** \`${formatDuration(remainingSec)}\` (ends <t:${endsUnix}:t>)\n` +
        `⏱️ **Elapsed:** \`${formatDuration(elapsedSeconds)}\`\n\n` +
        `${progressBar}`
      )
      .setFooter({ text: "You'll get a DM alert when time's up! 🔔" });

    const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:clock_refresh:${userId}`)
        .setLabel("🔄 Refresh")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`btn:enzo:halt_session:${userId}`)
        .setLabel("⏹️ Stop Timer")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`btn:jump:enzo:${userId}`)
        .setLabel("📅 Today's Tasks")
        .setStyle(ButtonStyle.Primary)
    );

    return { embed, components: [row] };
  }

  const timer = activeTimer!;
  const estMinutes = timer.task?.estimatedMinutes && timer.task.estimatedMinutes > 0
    ? timer.task.estimatedMinutes
    : 25;
  const targetSeconds = estMinutes * 60;
  const elapsedSeconds = computeTaskElapsedSeconds(timer);
  const remainingSeconds = Math.max(0, targetSeconds - elapsedSeconds);
  const taskTitle = timer.task ? timer.task.title : timer.label;
  const progressBar = renderProgressBar(elapsedSeconds, targetSeconds);
  const isRunning = timer.status === "RUNNING";
  const endsUnix = Math.floor(Date.now() / 1000) + remainingSeconds;

  const isOvertime = elapsedSeconds > targetSeconds;
  const statusLine = isRunning
    ? isOvertime
      ? `🔥 **Overtime:** \`+${formatDuration(elapsedSeconds - targetSeconds)}\` *(running until you pause/stop)*\n\n`
      : `⏳ **Remaining:** \`${formatDuration(remainingSeconds)}\` (ends <t:${endsUnix}:t>)\n\n`
    : "\n";

  const priorLoggedSec = timer.task?.actualDurationSeconds ?? 0;
  const priorLine = priorLoggedSec > 0 ? `📊 **Previously Logged:** \`${formatDuration(priorLoggedSec)}\`\n` : "";

  const embed = new EmbedBuilder()
    .setColor(isRunning ? THEME.SUCCESS : THEME.WARNING)
    .setAuthor({ name: `${username}'s Focus Timer` })
    .setTitle(`⏱️ ${taskTitle}`)
    .setDescription(
      `${isRunning ? "🟢 **Running**" : "🟡 **Paused**"}\n` +
      `⏱️ **Elapsed:** \`${formatDuration(elapsedSeconds)}\` / \`${estMinutes}m\`\n` +
      priorLine +
      statusLine +
      `${progressBar}`
    )
    .setFooter({ text: "Click 🔄 Refresh anytime to update elapsed time, or ⏹️ Stop & Save when done." });

  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:timer_pause:${userId}`)
      .setLabel(isRunning ? "⏸️ Pause" : "▶️ Resume")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:timer_stop:${userId}`)
      .setLabel("⏹️ Stop & Save")
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:clock_refresh:${userId}`)
      .setLabel("🔄 Refresh")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:jump:enzo:${userId}`)
      .setLabel("📅 Today's Tasks")
      .setStyle(ButtonStyle.Secondary)
  );

  return { embed, components: [row] };
}

export function buildTaskManageCard(tasks: Task[]): {
  content: string;
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
} {
  const editOptions = tasks.slice(0, 25).map(t =>
    new StringSelectMenuOptionBuilder()
      .setLabel(`#${t.id}: ${t.title.slice(0, 80)}`)
      .setDescription(`Priority: ${t.priority} | Est: ${t.estimatedMinutes ?? 0}m`)
      .setValue(t.id.toString())
      .setEmoji("✏️")
  );

  const editMenu = new StringSelectMenuBuilder()
    .setCustomId("menu:enzo:task_edit_pick")
    .setPlaceholder("✏️ Select a Task to EDIT or Change Priority...")
    .addOptions(editOptions);

  const deleteOptions = tasks.slice(0, 25).map(t =>
    new StringSelectMenuOptionBuilder()
      .setLabel(`Delete #${t.id}: ${t.title.slice(0, 80)}`)
      .setDescription(`Priority: ${t.priority}`)
      .setValue(t.id.toString())
      .setEmoji("🗑️")
  );

  const deleteMenu = new StringSelectMenuBuilder()
    .setCustomId("menu:enzo:task_delete_pick")
    .setPlaceholder("🗑️ Select a Task to DELETE...")
    .addOptions(deleteOptions);

  const backRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("btn:jump:enzo")
      .setLabel("⬅️ Back to Dashboard")
      .setStyle(ButtonStyle.Secondary)
  );

  return {
    content: "### ✏️ Task Management\nChoose an action below to edit or delete any of your active tasks:",
    components: [
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(editMenu),
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(deleteMenu),
      backRow
    ]
  };
}

export function buildTaskEditCard(task: Task): {
  embed: EmbedBuilder;
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
} {
  const deadlineText = task.deadline
    ? `<t:${Math.floor(task.deadline.getTime() / 1000)}:R> (<t:${Math.floor(task.deadline.getTime() / 1000)}:f>)`
    : "`No deadline set`";

  const embed = new EmbedBuilder()
    .setColor(THEME.PRIMARY)
    .setTitle(`✏️ Task #${task.id}: ${task.title}`)
    .setDescription(
      `>>> 🎯 **Current Priority:** ${formatPriority(task.priority)}\n` +
      `⏱️ **Estimated Time:** \`${task.estimatedMinutes ? `${task.estimatedMinutes}m` : "Not set"}\`\n` +
      `📅 **Deadline:** ${deadlineText}\n` +
      `📝 **Notes:** ${task.description || "*None*"}\n\n` +
      `*Change priority instantly with the dropdown below, or click **✏️ Edit Details** to change title, time, or deadline.*`
    )
    .setFooter({ text: "Enzo Task Hub • Instant 1-Click Priority Dropdown" })
    .setTimestamp();

  const priorityMenu = new StringSelectMenuBuilder()
    .setCustomId(`menu:enzo:task_priority_change:${task.id}`)
    .setPlaceholder("🎯 Change Priority from Dropdown...")
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel("🔴 High Priority")
        .setDescription("Crucial, urgent, or time-sensitive commitment")
        .setValue("High")
        .setDefault(task.priority === "High"),
      new StringSelectMenuOptionBuilder()
        .setLabel("🟡 Medium Priority")
        .setDescription("Standard important commitment")
        .setValue("Medium")
        .setDefault(task.priority === "Medium" || !task.priority),
      new StringSelectMenuOptionBuilder()
        .setLabel("🟢 Low Priority")
        .setDescription("Casual or flexible to-do")
        .setValue("Low")
        .setDefault(task.priority === "Low")
    );

  const actionRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:open_task_edit_modal:${task.id}`)
      .setLabel("✏️ Edit Details (Popup)")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:task_delete_confirm:${task.id}`)
      .setLabel("🗑️ Delete Task")
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId("btn:enzo:task_manage")
      .setLabel("⬅️ Task List")
      .setStyle(ButtonStyle.Secondary)
  );

  return {
    embed,
    components: [
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(priorityMenu),
      actionRow
    ]
  };
}
