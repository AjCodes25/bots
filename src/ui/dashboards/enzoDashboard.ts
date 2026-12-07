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
  type MessageActionRowComponentBuilder
} from "discord.js";
import { getUserTasks, formatPriority } from "../../modules/tasks/taskService.js";
import type { Task } from "../../generated/prisma/client.js";
import { getActiveOrPausedUserTimer, calculateTrackedHours, formatDuration } from "../../bots/enzo/modules/taskTimerService.js";
import { activeStudySessions } from "../../modules/study/studyService.js";
import { getUserProfile } from "../../modules/users/userService.js";
import { THEME, renderProgressBar } from "../../utils/theme.js";

const COZY_PURPLE = 0x8B5CF6;

export interface DraftTaskItem {
  title: string;
  estimatedMinutes: number | null;
  timerLabel: string;
  deadline: Date | null;
  deadlineLabel: string;
  priority: string;
  priorityExplicit: boolean;
}

export interface DraftTaskSession {
  defaultPriority: string;
  selectedIndex: number;
  tasks: DraftTaskItem[];
}

export const draftTaskSessions = new Map<string, DraftTaskSession>();

export function createEmptyDraftTask(priority: string = "Medium"): DraftTaskItem {
  return {
    title: "",
    estimatedMinutes: null,
    timerLabel: "No timer",
    deadline: null,
    deadlineLabel: "No deadline",
    priority,
    priorityExplicit: false
  };
}

export function createDefaultDraftSession(): DraftTaskSession {
  return {
    defaultPriority: "Medium",
    selectedIndex: 0,
    tasks: [
      createEmptyDraftTask("Medium"),
      createEmptyDraftTask("Medium"),
      createEmptyDraftTask("Medium")
    ]
  };
}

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
  let session = draftTaskSessions.get(userId);
  if (!session || session.tasks.length === 0) {
    session = createDefaultDraftSession();
    draftTaskSessions.set(userId, session);
  }
  if (session.selectedIndex >= session.tasks.length) {
    session.selectedIndex = Math.max(0, session.tasks.length - 1);
  }

  const mascotPath = path.join(process.cwd(), "assets", "images", "enzo_mascot.png");
  const files: AttachmentBuilder[] = [];
  const hasMascot = fs.existsSync(mascotPath);
  if (hasMascot) {
    files.push(new AttachmentBuilder(mascotPath, { name: "enzo_mascot.png" }));
  }

  const selectedIdx = session.selectedIndex;
  const selectedTask = session.tasks[selectedIdx]!;

  const taskLines = session.tasks.map((t, idx) => {
    const pointer = idx === selectedIdx ? "👉 " : "";
    const nameText = t.title ? `**${t.title}**` : "*(Empty — click ✏️ Edit Name)*";
    return `${pointer}**${idx + 1}.** ☐ ${nameText}\n> ⏱️ \`${t.timerLabel}\`  •  📅 \`${t.deadlineLabel}\`  •  ${formatDraftPriority(t.priority)}`;
  }).join("\n\n");

  const embed = new EmbedBuilder()
    .setColor(COZY_PURPLE)
    .setAuthor({ name: `Enzo • ${username}` })
    .setTitle("Add Tasks (All at Once)")
    .setDescription(
      `*Pick a row below to set its name, timer, deadline, and priority ✨*\n\n` +
      `${taskLines}\n\n` +
      `⭐ **Default Priority for New Rows:** ${formatDraftPriority(session.defaultPriority)}`
    )
    .setFooter({ text: "💜 You've got this! 💜" });

  if (hasMascot) {
    embed.setThumbnail("attachment://enzo_mascot.png");
  }

  // Row 1: Select Task Row
  const taskSelectMenu = new StringSelectMenuBuilder()
    .setCustomId(`menu:enzo:draft_select_task:${userId}`)
    .setPlaceholder(`Editing Task #${selectedIdx + 1}...`)
    .addOptions(
      session.tasks.slice(0, 25).map((t, idx) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(`Task ${idx + 1}: ${t.title ? t.title.slice(0, 65) : "(Empty)"}`)
          .setDescription(`${t.timerLabel} • ${t.deadlineLabel} • ${t.priority}`)
          .setValue(idx.toString())
          .setEmoji(idx === selectedIdx ? "👉" : "📝")
          .setDefault(idx === selectedIdx)
      )
    );

  // Row 2: Timer Dropdown for selected task
  const timerMenu = new StringSelectMenuBuilder()
    .setCustomId(`menu:enzo:draft_timer:${userId}`)
    .setPlaceholder(`⏱️ Task #${selectedIdx + 1} Timer: ${selectedTask.timerLabel}`)
    .addOptions(
      new StringSelectMenuOptionBuilder().setLabel("No timer").setValue("none").setEmoji("⏱️"),
      new StringSelectMenuOptionBuilder().setLabel("15 minutes").setValue("15").setEmoji("⏱️"),
      new StringSelectMenuOptionBuilder().setLabel("25 minutes").setValue("25").setEmoji("🍅"),
      new StringSelectMenuOptionBuilder().setLabel("30 minutes").setValue("30").setEmoji("⏱️"),
      new StringSelectMenuOptionBuilder().setLabel("45 minutes").setValue("45").setEmoji("⏱️"),
      new StringSelectMenuOptionBuilder().setLabel("1 hour").setValue("60").setEmoji("⏱️"),
      new StringSelectMenuOptionBuilder().setLabel("1 hour 30 minutes").setValue("90").setEmoji("⏱️"),
      new StringSelectMenuOptionBuilder().setLabel("Custom").setValue("custom").setEmoji("⚙️")
    );

  // Row 3: Deadline Dropdown for selected task
  const deadlineMenu = new StringSelectMenuBuilder()
    .setCustomId(`menu:enzo:draft_deadline:${userId}`)
    .setPlaceholder(`📅 Task #${selectedIdx + 1} Deadline: ${selectedTask.deadlineLabel}`)
    .addOptions(
      new StringSelectMenuOptionBuilder().setLabel("No deadline").setValue("none").setEmoji("📅"),
      new StringSelectMenuOptionBuilder().setLabel("Today").setValue("today").setEmoji("📅"),
      new StringSelectMenuOptionBuilder().setLabel("Tomorrow").setValue("tomorrow").setEmoji("📅"),
      new StringSelectMenuOptionBuilder().setLabel("In 2 days").setValue("2d").setEmoji("📅"),
      new StringSelectMenuOptionBuilder().setLabel("In 3 days").setValue("3d").setEmoji("📅"),
      new StringSelectMenuOptionBuilder().setLabel("Custom date").setValue("custom").setEmoji("📆")
    );

  // Row 4: Priority Dropdown (selected task + default priority)
  const priorityMenu = new StringSelectMenuBuilder()
    .setCustomId(`menu:enzo:draft_priority:${userId}`)
    .setPlaceholder(`🚩 Task #${selectedIdx + 1} Priority: ${selectedTask.priority} (Default: ${session.defaultPriority})`)
    .addOptions(
      new StringSelectMenuOptionBuilder().setLabel(`Task #${selectedIdx + 1}: High`).setValue("High").setEmoji("🚩"),
      new StringSelectMenuOptionBuilder().setLabel(`Task #${selectedIdx + 1}: Medium`).setValue("Medium").setEmoji("🟡"),
      new StringSelectMenuOptionBuilder().setLabel(`Task #${selectedIdx + 1}: Low`).setValue("Low").setEmoji("🔵"),
      new StringSelectMenuOptionBuilder().setLabel("Default Priority: High").setValue("default:High").setEmoji("⭐"),
      new StringSelectMenuOptionBuilder().setLabel("Default Priority: Medium").setValue("default:Medium").setEmoji("⭐"),
      new StringSelectMenuOptionBuilder().setLabel("Default Priority: Low").setValue("default:Low").setEmoji("⭐")
    );

  // Row 5: Action Buttons
  const actionRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:draft_edit_name:${userId}`)
      .setLabel(`Edit Name (#${selectedIdx + 1})`)
      .setEmoji("✏️")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:draft_add_row:${userId}`)
      .setLabel("Add Task")
      .setEmoji("➕")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(session.tasks.length >= 25),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:draft_remove_row:${userId}`)
      .setLabel("Remove")
      .setEmoji("🗑️")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(session.tasks.length <= 1),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:draft_save:${userId}`)
      .setLabel("Save Tasks")
      .setEmoji("✔️")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:draft_cancel:${userId}`)
      .setLabel("Cancel")
      .setEmoji("✖️")
      .setStyle(ButtonStyle.Secondary)
  );

  return {
    embed,
    components: [
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(taskSelectMenu),
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(timerMenu),
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(deadlineMenu),
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(priorityMenu),
      actionRow
    ],
    files
  };
}

export function buildEnzoWelcomeCard(
  userId: string,
  username: string
): {
  embed: EmbedBuilder;
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
  files: AttachmentBuilder[];
} {
  const mascotPath = path.join(process.cwd(), "assets", "images", "enzo_mascot.png");
  const files: AttachmentBuilder[] = [];
  const hasMascot = fs.existsSync(mascotPath);

  if (hasMascot) {
    files.push(new AttachmentBuilder(mascotPath, { name: "enzo_mascot.png" }));
  }

  const embed = new EmbedBuilder()
    .setColor(COZY_PURPLE)
    .setAuthor({ name: `Enzo • ${username}` })
    .setTitle("⚡ Welcome to Enzo!")
    .setDescription("Your simple productivity companion ✨\n\nHere are some commands:")
    .addFields(
      { name: "☑️  Add Tasks", value: "Add tasks all at once", inline: true },
      { name: "📅  Today's Tasks", value: "View today's tasks", inline: true },
      { name: "\u200b", value: "\u200b", inline: true },
      { name: "✔️  Check Off", value: "Mark a task complete", inline: true },
      { name: "⏱️  Focus", value: "Start a Pomodoro session", inline: true }
    )
    .setFooter({ text: "Enzo • Stay productive! 💜" });

  if (hasMascot) {
    embed.setThumbnail("attachment://enzo_mascot.png");
  }

  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:task_add:${userId}`)
      .setLabel("Add Tasks")
      .setEmoji("☑️")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:jump:enzo:${userId}`)
      .setLabel("Today's Tasks")
      .setEmoji("📅")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:quick_check:${userId}`)
      .setLabel("Check Off")
      .setEmoji("✔️")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:view_clock:${userId}`)
      .setLabel("Focus")
      .setEmoji("⏱️")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:pomo_25_5:${userId}`)
      .setLabel("Let's Focus!")
      .setEmoji("✨")
      .setStyle(ButtonStyle.Primary)
  );

  return { embed, components: [row], files };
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
  embed: EmbedBuilder;
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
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

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayTasks = pendingTasks.filter(t => t.createdAt >= startOfToday);
  const previousTasks = pendingTasks.filter(t => t.createdAt < startOfToday);
  const orderedTasks = [...todayTasks, ...previousTasks];

  const embed = new EmbedBuilder()
    .setColor(hasAnyTimer ? THEME.SUCCESS : COZY_PURPLE)
    .setAuthor({ name: `Enzo • ${username}` })
    .setFooter({
      text: profile.currentStreak > 0
        ? `Stay productive! 💜 • 🔥 ${profile.currentStreak}d streak • ✅ ${completedTasks.length} done`
        : "Enzo • Stay productive! 💜"
    });

  if (hasMascot) {
    embed.setThumbnail("attachment://enzo_mascot.png");
  }

  const sections: string[] = [];

  // Compact Timer UI (only shown when a timer is active)
  if (activeTimer) {
    const estMinutes = activeTimer.task?.estimatedMinutes && activeTimer.task.estimatedMinutes > 0
      ? activeTimer.task.estimatedMinutes
      : 25;
    const targetSeconds = estMinutes * 60;
    const elapsedSeconds = computeTaskElapsedSeconds(activeTimer);
    const remainingSeconds = Math.max(0, targetSeconds - elapsedSeconds);
    const taskTitle = activeTimer.task ? activeTimer.task.title : activeTimer.label;
    const progressBar = renderProgressBar(elapsedSeconds, targetSeconds);
    const isRunning = activeTimer.status === "RUNNING";
    const endsUnix = Math.floor(Date.now() / 1000) + remainingSeconds;

    sections.push(
      `⏱️ **${taskTitle}** • ${isRunning ? "🟢 Running" : "🟡 Paused"}\n` +
      (isRunning
        ? `⏳ Ends <t:${endsUnix}:R> (<t:${endsUnix}:t>) • Elapsed \`${formatDuration(elapsedSeconds)}\`\n`
        : `⏸️ Paused at \`${formatDuration(elapsedSeconds)}\` / \`${estMinutes}m\`\n`) +
      `${progressBar}`
    );
  } else if (studySession) {
    const totalSeconds = studySession.durationMinutes * 60;
    const elapsedSeconds = Math.max(0, Math.floor((Date.now() - studySession.startedAt.getTime()) / 1000));
    const endsUnix = Math.floor(studySession.endsAt.getTime() / 1000);
    const progressBar = renderProgressBar(elapsedSeconds, totalSeconds);

    sections.push(
      `🍅 **${studySession.label}** • 🟢 Running\n` +
      `⏳ Ends <t:${endsUnix}:R> (<t:${endsUnix}:t>)\n` +
      `${progressBar}`
    );
  }

  const formatTaskLine = (t: Task) => {
    const extras: string[] = [];
    if (t.estimatedMinutes) extras.push(`\`${t.estimatedMinutes}m\``);
    if (t.deadline) extras.push(`due <t:${Math.floor(t.deadline.getTime() / 1000)}:R>`);
    const suffix = extras.length > 0 ? ` — ${extras.join(" • ")}` : "";
    return `☐ **${t.title}**${suffix}`;
  };

  // Section 1: Your tasks (for today)
  if (todayTasks.length > 0) {
    const lines = todayTasks.slice(0, 10).map(formatTaskLine).join("\n");
    const overflow = todayTasks.length > 10 ? `\n*+${todayTasks.length - 10} more...*` : "";
    sections.push(`**Your tasks :**\n${lines}${overflow}`);
  } else {
    sections.push(`**Your tasks :**\n*No tasks for today yet.*`);
  }

  // Section 2: Pending tasks (from previous days, if any)
  if (previousTasks.length > 0) {
    const lines = previousTasks.slice(0, 10).map(formatTaskLine).join("\n");
    const overflow = previousTasks.length > 10 ? `\n*+${previousTasks.length - 10} more...*` : "";
    sections.push(`**Pending tasks :**\n${lines}${overflow}`);
  }

  embed.setDescription(sections.join("\n\n"));

  const components: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];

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
      components.push(checkboxRow);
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

      components.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(checklistMenu));
    }
  }

  // Component 3: Primary Task & Timer Action Buttons
  const row2 = new ActionRowBuilder<MessageActionRowComponentBuilder>();

  row2.addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:task_add:${userId}`)
      .setLabel("➕ Add Tasks")
      .setStyle(ButtonStyle.Primary)
  );

  if (activeTimer) {
    row2.addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:timer_pause:${userId}`)
        .setLabel(activeTimer.status === "PAUSED" ? "▶️ Resume" : "⏸️ Pause")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`btn:enzo:timer_stop:${userId}`)
        .setLabel("⏹️ Stop")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`btn:enzo:view_clock:${userId}`)
        .setLabel("⏱️ Timer View")
        .setStyle(ButtonStyle.Secondary)
    );
  } else if (studySession) {
    row2.addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:view_clock:${userId}`)
        .setLabel("⏱️ Timer View")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`btn:enzo:halt_session:${userId}`)
        .setLabel("⏹️ Stop Timer")
        .setStyle(ButtonStyle.Danger)
    );
  } else if (pendingTasks.length > 0) {
    row2.addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:timer_start_picker:${userId}`)
        .setLabel("⏱️ Start Timer")
        .setStyle(ButtonStyle.Secondary)
    );
  }

  if (pendingTasks.length > 0) {
    row2.addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:task_manage:${userId}`)
        .setLabel("✏️ Edit / Delete")
        .setStyle(ButtonStyle.Secondary)
    );
  }

  components.push(row2);

  // Component 4: Pomodoro & Check-In Action Row
  const row3 = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:pomo_25_5:${userId}`)
      .setLabel("🍅 25m")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:pomo_50_10:${userId}`)
      .setLabel("⚡ 50m")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:pomo_custom:${userId}`)
      .setLabel("⚙️ Custom")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:night_checkin:${userId}`)
      .setLabel("🌙 Check-In")
      .setStyle(ButtonStyle.Secondary)
  );

  components.push(row3);

  return { embed, components, files };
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
): { embed: EmbedBuilder; components: ActionRowBuilder<MessageActionRowComponentBuilder>[] } {
  const endsUnix = Math.floor(endsAt.getTime() / 1000);
  const progressBar = renderProgressBar(0, durationMinutes * 60);

  const embed = new EmbedBuilder()
    .setColor(COZY_PURPLE)
    .setAuthor({ name: `${username}'s Focus Timer` })
    .setTitle(`⏱️ ${label}`)
    .setDescription(
      `🟢 **Status:** Running (\`${durationMinutes}m\`${breakMinutes ? ` • \`${breakMinutes}m\` break after` : ""})\n` +
      `⏳ **Ends:** <t:${endsUnix}:R> at <t:${endsUnix}:t>\n\n` +
      `${progressBar}\n\n` +
      `🔔 *You'll get an alert ping + popup here when time is up!*`
    )
    .setFooter({ text: "Stay locked in! 💪" });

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

  const embed = new EmbedBuilder()
    .setColor(isRunning ? THEME.SUCCESS : THEME.WARNING)
    .setAuthor({ name: `${username}'s Focus Timer` })
    .setTitle(`⏱️ ${taskTitle}`)
    .setDescription(
      `${isRunning ? "🟢 **Running**" : "🟡 **Paused**"}\n` +
      `⏱️ **Elapsed:** \`${formatDuration(elapsedSeconds)}\` / \`${estMinutes}m\`\n` +
      (isRunning ? `⏳ **Ends:** <t:${endsUnix}:R> at <t:${endsUnix}:t>\n\n` : "\n") +
      `${progressBar}`
    )
    .setFooter({ text: "You'll get a ping alert when the timer completes! 🔔" });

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
