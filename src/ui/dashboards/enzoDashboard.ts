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
  SectionBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  ThumbnailBuilder,
  MessageFlags,
  type Message,
  type MessageActionRowComponentBuilder
} from "discord.js";
import { getUserTasks, formatPriority } from "../../modules/tasks/taskService.js";
import type { Task } from "../../generated/prisma/client.js";
import { prisma } from "../../database/prisma.js";
import { getActiveOrPausedUserTimer, calculateTrackedHours, formatDuration } from "../../bots/enzo/modules/taskTimerService.js";
import { activeStudySessions } from "../../modules/study/studyService.js";
import { getUserProfile } from "../../modules/users/userService.js";
import { THEME, renderProgressBar } from "../../utils/theme.js";

const COZY_PURPLE = 0x8B5CF6;
const DAY_ROLLOVER_HOUR = 2; // 2:00 AM

export function getProductivityDayInfo(
  now: Date = new Date(),
  tz: string = process.env.BOT_TIMEZONE ?? "Asia/Kolkata"
): {
  dayKey: string;
  dayStartUtc: Date;
  localHour: number;
  localMinute: number;
} {
  let local: Date;
  try {
    local = new Date(now.toLocaleString("en-US", { timeZone: tz }));
  } catch {
    local = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  }
  const offsetMs = now.getTime() - local.getTime();
  const localHour = local.getHours();
  const localMinute = local.getMinutes();

  const dayStartLocal = new Date(
    local.getFullYear(),
    local.getMonth(),
    local.getDate(),
    DAY_ROLLOVER_HOUR,
    0,
    0,
    0
  );
  if (localHour < DAY_ROLLOVER_HOUR) {
    dayStartLocal.setDate(dayStartLocal.getDate() - 1);
  }

  const y = dayStartLocal.getFullYear();
  const m = String(dayStartLocal.getMonth() + 1).padStart(2, "0");
  const d = String(dayStartLocal.getDate()).padStart(2, "0");
  const dayStartUtc = new Date(dayStartLocal.getTime() + offsetMs);

  return { dayKey: `${y}-${m}-${d}`, dayStartUtc, localHour, localMinute };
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

  const mascotPath = path.join(process.cwd(), "assets", "images", "enzo_mascot.png");
  const files: AttachmentBuilder[] = [];
  const hasMascot = fs.existsSync(mascotPath);
  if (hasMascot) {
    files.push(new AttachmentBuilder(mascotPath, { name: "enzo_mascot.png" }));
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

  if (hasMascot) {
    embed.setThumbnail("attachment://enzo_mascot.png");
  }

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
  flags: MessageFlags.IsComponentsV2;
  components: ContainerBuilder[];
  files: AttachmentBuilder[];
}> {
  const [pendingTasks, completedTasks, activeTimer, profile] = await Promise.all([
    getUserTasks(userId, "PENDING"),
    getUserTasks(userId, "COMPLETED"),
    getActiveOrPausedUserTimer(userId),
    getUserProfile(userId)
  ]);

  const mascotPath = path.join(process.cwd(), "assets", "images", "enzo_mascot.png");
  const files: AttachmentBuilder[] = [];
  const hasMascot = fs.existsSync(mascotPath);
  if (hasMascot) {
    files.push(new AttachmentBuilder(mascotPath, { name: "enzo_mascot.png" }));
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

  const { dayStartUtc } = getProductivityDayInfo();
  const now = new Date();
  const todayTasks = pendingTasks
    .filter(t => !t.deadline || t.deadline >= now)
    .sort(byPriority);
  const previousTasks = pendingTasks
    .filter(t => Boolean(t.deadline && t.deadline < now))
    .sort(byPriority);
  const orderedTasks = [...todayTasks, ...previousTasks];
  const completedToday = completedTasks.filter(t => t.completedAt && t.completedAt >= dayStartUtc);

  const container = new ContainerBuilder().setAccentColor(
    hasAnyTimer ? THEME.SUCCESS : COZY_PURPLE
  );

  // 1. Header (Section with mascot thumbnail)
  const subtitle =
    profile.currentStreak > 0
      ? `<@${userId}> • 🔥 ${profile.currentStreak}d streak • Stay focused 💜`
      : `<@${userId}> • Stay focused, one step at a time 💜`;

  if (hasMascot) {
    const headerSection = new SectionBuilder()
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent("## 📋 Your Daily Tasks"),
        new TextDisplayBuilder().setContent(subtitle)
      )
      .setThumbnailAccessory(new ThumbnailBuilder().setURL("attachment://enzo_mascot.png"));
    container.addSectionComponents(headerSection);
  } else {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent("## 📋 Your Daily Tasks"),
      new TextDisplayBuilder().setContent(subtitle)
    );
  }

  // 2. Active Timer Section (shown only when a timer is running/paused)
  const activeTaskElapsedSec = activeTimer ? computeTaskElapsedSeconds(activeTimer) : 0;
  if (activeTimer) {
    const estMinutes = activeTimer.task?.estimatedMinutes && activeTimer.task.estimatedMinutes > 0
      ? activeTimer.task.estimatedMinutes
      : 25;
    const targetSeconds = estMinutes * 60;
    const totalRecordedSeconds = (activeTimer.task?.actualDurationSeconds ?? 0) + activeTaskElapsedSec;
    const remainingSeconds = Math.max(0, targetSeconds - totalRecordedSeconds);
    const taskTitle = activeTimer.task ? activeTimer.task.title : activeTimer.label;
    const progressBar = renderProgressBar(totalRecordedSeconds, targetSeconds);
    const isRunning = activeTimer.status === "RUNNING";
    const endsUnix = Math.floor(Date.now() / 1000) + remainingSeconds;

    container.addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)
    );
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `### ⏱ Currently Focusing\n` +
        `**${taskTitle}**\n` +
        `${isRunning ? "🟢 Running" : "🟡 Paused"}\n\n` +
        `Elapsed: \`${formatDuration(totalRecordedSeconds)}\`\n` +
        `Estimated: \`${estMinutes}m\`\n` +
        (isRunning && remainingSeconds > 0 ? `Ends: <t:${endsUnix}:R>\n` : "") +
        `\n${progressBar}`
      )
    );
  } else if (studySession) {
    const totalSeconds = studySession.durationMinutes * 60;
    const elapsedSeconds = Math.max(0, Math.floor((Date.now() - studySession.startedAt.getTime()) / 1000));
    const endsUnix = Math.floor(studySession.endsAt.getTime() / 1000);
    const progressBar = renderProgressBar(elapsedSeconds, totalSeconds);

    container.addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)
    );
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `### ⏱ Currently Focusing\n` +
        `**${studySession.label}**\n` +
        `🟢 Running • Ends <t:${endsUnix}:R>\n\n` +
        `${progressBar}`
      )
    );
  }

  // Helper to format each task as a clean multi-line mobile-friendly block
  const formatTaskBlock = (t: Task): string => {
    const liveExtraSec = activeTimer && activeTimer.taskId === t.id ? activeTaskElapsedSec : 0;
    const totalRecordedSec = (t.actualDurationSeconds ?? 0) + liveExtraSec;
    const lines = [
      `**◻ ${t.title}**`,
      `${formatDraftPriority(t.priority)} Priority`,
      `⏱ Estimated: ${t.estimatedMinutes ? `${t.estimatedMinutes}m` : "Not set"}`,
      `🕒 Recorded: ${totalRecordedSec > 0 ? formatDuration(totalRecordedSec) : "0m"}`
    ];
    if (t.deadline) {
      lines.push(`📅 Due <t:${Math.floor(t.deadline.getTime() / 1000)}:R>`);
    }
    return lines.join("\n");
  };

  // 3. Active Tasks
  container.addSeparatorComponents(
    new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)
  );

  if (todayTasks.length > 0) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`### 📌 Active Tasks (${todayTasks.length})`)
    );
    const visibleActive = todayTasks.slice(0, 6);
    visibleActive.forEach((t, idx) => {
      if (idx > 0) {
        container.addSeparatorComponents(
          new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Small)
        );
      }
      container.addTextDisplayComponents(
        new TextDisplayBuilder().setContent(formatTaskBlock(t))
      );
    });
    if (todayTasks.length > 6) {
      container.addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `*+${todayTasks.length - 6} more active task(s) — use \`/incomplete\` to view all*`
        )
      );
    }
  } else {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `### 📌 Active Tasks\n*No active tasks yet — tap **➕ Add** below!*`
      )
    );
  }

  // 4. Pending Tasks (deadline passed)
  if (previousTasks.length > 0) {
    container.addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)
    );
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`### ⚠️ Pending Tasks (${previousTasks.length})`)
    );
    const visiblePending = previousTasks.slice(0, 4);
    visiblePending.forEach((t, idx) => {
      if (idx > 0) {
        container.addSeparatorComponents(
          new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Small)
        );
      }
      container.addTextDisplayComponents(
        new TextDisplayBuilder().setContent(formatTaskBlock(t))
      );
    });
    if (previousTasks.length > 4) {
      container.addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `*+${previousTasks.length - 4} more pending task(s) — use \`/incomplete\` to view all*`
        )
      );
    }
  }

  // 5. Completed Today (collapsible / compact)
  if (completedToday.length > 0) {
    container.addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)
    );
    const completedLines = completedToday
      .slice(0, 5)
      .map(t => {
        const recStr = t.actualDurationSeconds > 0 ? formatDuration(t.actualDurationSeconds) : "0m";
        return `✅ ~~${t.title}~~ — 🕒 ${recStr}`;
      })
      .join("\n");
    const overflow =
      completedToday.length > 5
        ? `\n*+${completedToday.length - 5} more — use \`/completed\` to view all*`
        : "";
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `### ✅ Completed Today (${completedToday.length})\n${completedLines}${overflow}`
      )
    );
  }

  // 6. Task Controls (1 Dropdown to complete tasks + 1 clean button row)
  container.addSeparatorComponents(
    new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)
  );

  if (orderedTasks.length > 0) {
    const checklistOptions = orderedTasks.slice(0, 25).map(t =>
      new StringSelectMenuOptionBuilder()
        .setLabel(t.title.slice(0, 80))
        .setDescription(
          `${t.priority} • Est: ${t.estimatedMinutes ?? 0}m • Rec: ${t.actualDurationSeconds > 0 ? formatDuration(t.actualDurationSeconds) : "0m"}`
        )
        .setValue(t.id.toString())
        .setEmoji("☑️")
    );

    const checklistMenu = new StringSelectMenuBuilder()
      .setCustomId(`menu:enzo:checklist:${userId}`)
      .setPlaceholder("☑️ Select task(s) to mark completed...")
      .setMinValues(1)
      .setMaxValues(Math.min(orderedTasks.length, 25))
      .addOptions(checklistOptions);

    container.addActionRowComponents(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(checklistMenu)
    );
  }

  const controlRow = new ActionRowBuilder<MessageActionRowComponentBuilder>();
  if (activeTimer) {
    controlRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:timer_pause:${userId}`)
        .setLabel(activeTimer.status === "PAUSED" ? "▶️ Resume" : "⏸️ Pause")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`btn:enzo:timer_stop:${userId}`)
        .setLabel("⏹️ Stop")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`btn:enzo:task_add:${userId}`)
        .setLabel("➕ Add")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`btn:enzo:task_manage:${userId}`)
        .setLabel("✏️ Edit")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`btn:enzo:board_refresh:${userId}`)
        .setLabel("🔄 Refresh")
        .setStyle(ButtonStyle.Secondary)
    );
  } else if (studySession) {
    controlRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:halt_session:${userId}`)
        .setLabel("⏹️ Stop")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`btn:enzo:task_add:${userId}`)
        .setLabel("➕ Add")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`btn:enzo:task_manage:${userId}`)
        .setLabel("✏️ Edit")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`btn:enzo:board_refresh:${userId}`)
        .setLabel("🔄 Refresh")
        .setStyle(ButtonStyle.Secondary)
    );
  } else {
    controlRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:task_add:${userId}`)
        .setLabel("➕ Add")
        .setStyle(ButtonStyle.Primary)
    );
    if (pendingTasks.length > 0) {
      controlRow.addComponents(
        new ButtonBuilder()
          .setCustomId(`btn:enzo:task_manage:${userId}`)
          .setLabel("✏️ Edit")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`btn:enzo:timer_start_picker:${userId}`)
          .setLabel("⏱️ Start")
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`btn:enzo:task_remove:${userId}`)
          .setLabel("🗑️ Remove")
          .setStyle(ButtonStyle.Secondary)
      );
    }
    controlRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:board_refresh:${userId}`)
        .setLabel("🔄 Refresh")
        .setStyle(ButtonStyle.Secondary)
    );
  }

  container.addActionRowComponents(controlRow);

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    files
  };
}

const publicTaskBoardMessages = new Map<string, string>();
const lastTodosPostedDayByGuild = new Map<string, string>();

function collectCustomIds(nodes: any[]): string[] {
  const ids: string[] = [];
  for (const node of nodes ?? []) {
    if (!node) continue;
    if (typeof node.customId === "string") ids.push(node.customId);
    if (Array.isArray(node.components)) {
      ids.push(...collectCustomIds(node.components));
    }
  }
  return ids;
}

function messageHasUserBoardComponents(msg: Message, userId: string, botUserId?: string): boolean {
  if (botUserId && msg.author.id !== botUserId) return false;
  const ids = collectCustomIds(msg.components as any[]);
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
  const { dayKey } = getProductivityDayInfo();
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
          const ids = collectCustomIds(m.components as any[]);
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

  const { dayKey, dayStartUtc } = getProductivityDayInfo();
  const board = await buildEnzoDashboard(userId, username);
  const key = `${channel.id}:${userId}:${dayKey}`;

  const cachedMsgId = publicTaskBoardMessages.get(key);
  if (cachedMsgId && channel.messages) {
    const cachedMsg = (await channel.messages.fetch(cachedMsgId).catch(() => null)) as Message | null;
    if (
      cachedMsg &&
      cachedMsg.createdAt >= dayStartUtc &&
      cachedMsg.flags?.has(MessageFlags.IsComponentsV2)
    ) {
      const edited = await cachedMsg.edit({ ...board }).catch((err: unknown) => {
        console.error("upsertPublicTaskBoard cached edit error:", err);
        return null;
      });
      if (edited) return edited;
    }
  }

  if (channel.messages) {
    const recent = await channel.messages.fetch({ limit: 50 }).catch((err: unknown) => {
      console.error("upsertPublicTaskBoard fetch recent error:", err);
      return null;
    });
    if (recent && typeof recent.find === "function") {
      const existing = recent.find(
        (m: Message) =>
          messageBelongsToUserBoard(m, userId, dayStartUtc, botUserId) &&
          m.flags?.has(MessageFlags.IsComponentsV2)
      ) as Message | undefined;
      if (existing) {
        publicTaskBoardMessages.set(key, existing.id);
        const edited = await existing.edit({ ...board }).catch((err: unknown) => {
          console.error("upsertPublicTaskBoard existing edit error:", err);
          return null;
        });
        if (edited) return edited;
      }
    }
  }

  const sent = await channel.send({ ...board }).catch((err: unknown) => {
    console.error("upsertPublicTaskBoard send error:", err);
    return null;
  });
  if (sent) {
    publicTaskBoardMessages.set(key, sent.id);
  }
  return sent;
}

/**
 * Daily 2:00 AM IST scheduler: posts a fresh #to-dos board tagging every user
 * who has carried-over PENDING tasks for the new day.
 */
export function initDailyTodosScheduler(client: {
  user: { id: string } | null;
  guilds: { cache: Map<string, any> };
  users: { fetch: (id: string) => Promise<any> };
}): void {
  setInterval(async () => {
    try {
      const { dayKey, localHour } = getProductivityDayInfo();
      if (localHour !== DAY_ROLLOVER_HOUR) return;

      const pendingUsers = await prisma.task.findMany({
        where: { status: "PENDING" },
        distinct: ["userId"],
        select: { userId: true }
      });
      if (pendingUsers.length === 0) return;

      for (const guild of client.guilds.cache.values()) {
        if (lastTodosPostedDayByGuild.get(guild.id) === dayKey) continue;

        const todosChannel = guild.channels.cache.find(
          (c: any) =>
            c.isTextBased() &&
            (c.name.toLowerCase().includes("to-do") || c.name.toLowerCase().includes("todos"))
        );
        if (!todosChannel || !todosChannel.isSendable()) continue;

        lastTodosPostedDayByGuild.set(guild.id, dayKey);

        for (const pu of pendingUsers) {
          const isMember =
            guild.members.cache.has(pu.userId) ||
            (await guild.members.fetch(pu.userId).then(() => true).catch(() => false));
          if (!isMember) continue;

          const user = await client.users.fetch(pu.userId).catch(() => null);
          if (!user || user.bot) continue;

          await upsertPublicTaskBoard(todosChannel, pu.userId, user.username, client.user?.id);
        }
      }
    } catch (err) {
      console.error("Failed during 2:00 AM #to-dos daily rollout:", err);
    }
  }, 30_000);

  console.log("📋 Daily 2:00 AM #to-dos Scheduler initialized.");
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
  const timerCatPath = path.join(process.cwd(), "assets", "images", "enzo_timer_cat.png");
  const files: AttachmentBuilder[] = [];
  const hasTimerCat = fs.existsSync(timerCatPath);
  if (hasTimerCat) {
    files.push(new AttachmentBuilder(timerCatPath, { name: "enzo_timer_cat.png" }));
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

  if (hasTimerCat) {
    embed.setThumbnail("attachment://enzo_timer_cat.png");
  }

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
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
  files: AttachmentBuilder[];
} {
  const timerCatPath = path.join(process.cwd(), "assets", "images", "enzo_timer_cat.png");
  const files: AttachmentBuilder[] = [];
  const hasTimerCat = fs.existsSync(timerCatPath);
  if (hasTimerCat) {
    files.push(new AttachmentBuilder(timerCatPath, { name: "enzo_timer_cat.png" }));
  }

  const embed = new EmbedBuilder()
    .setColor(COZY_PURPLE)
    .setAuthor({ name: username })
    .setTitle("⏱️ Start Focus Session")
    .setDescription(
      (label ? `🎯 **Label:** **${label}**\n\n` : "") +
      "Pick a preset, custom timer, or one of today's tasks:"
    );

  if (hasTimerCat) {
    embed.setThumbnail("attachment://enzo_timer_cat.png");
  }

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

  return { embed, components: [row, taskRow], files };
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

    const embed = new EmbedBuilder()
      .setColor(COZY_PURPLE)
      .setAuthor({ name: `${username}'s Focus Timer` })
      .setTitle(`🍅 ${studySession.label}`)
      .setDescription(
        `🟢 **Status:** Running (\`${studySession.durationMinutes}m\`)\n` +
        `⏳ **Remaining:** <t:${endsUnix}:R> (ends <t:${endsUnix}:t>)\n` +
        `⏱️ **Elapsed:** \`${formatDuration(elapsedSeconds)}\`\n\n` +
        `${progressBar}`
      )
      .setFooter({ text: "You'll get a ping alert when time's up! 🔔" });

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
      : `⏳ **Ends:** <t:${endsUnix}:R> at <t:${endsUnix}:t>\n\n`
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
