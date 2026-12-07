import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type MessageActionRowComponentBuilder
} from "discord.js";
import { getUserTasks, formatPriority } from "../../modules/tasks/taskService.js";
import type { Task } from "../../generated/prisma/client.js";
import { getActiveUserTimer, calculateTrackedHours, formatDuration } from "../../bots/enzo/modules/taskTimerService.js";
import { getUserProfile } from "../../modules/users/userService.js";
import { THEME, renderProgressBar } from "../../utils/theme.js";

export async function buildEnzoDashboard(
  userId: string,
  username: string
): Promise<{ embed: EmbedBuilder; components: ActionRowBuilder<MessageActionRowComponentBuilder>[] }> {
  const [pendingTasks, completedTasks, activeTimer, trackedHours, profile] = await Promise.all([
    getUserTasks(userId, "PENDING"),
    getUserTasks(userId, "COMPLETED"),
    getActiveUserTimer(userId),
    calculateTrackedHours(userId),
    getUserProfile(userId)
  ]);

  const embed = new EmbedBuilder()
    .setColor(activeTimer ? THEME.SUCCESS : THEME.PRIMARY)
    .setAuthor({
      name: `Enzo Productivity Hub • ${username}`,
      iconURL: undefined
    })
    .setTitle("⚡ Personal Productivity & Focus Dashboard")
    .setFooter({ text: "Enzo • Personal Productivity, Focus Timers & Quiet Rooms" })
    .setTimestamp();

  // Active Timer Status Banner
  if (activeTimer) {
    const startedTimestamp = Math.floor(activeTimer.startedAt.getTime() / 1000);
    const estMinutes = activeTimer.task?.estimatedMinutes ?? 25;
    const targetTimestamp = startedTimestamp + estMinutes * 60;
    const elapsedSeconds = Math.max(0, Math.floor((Date.now() - activeTimer.startedAt.getTime()) / 1000));
    const taskTitle = activeTimer.task ? activeTimer.task.title : activeTimer.label;
    const progressBar = renderProgressBar(elapsedSeconds, estMinutes * 60);

    embed.setDescription(
      `>>> 🟢 **ACTIVE TIMER RUNNING • LIVE CLOCK**\n` +
      `🎯 **Task:** **${taskTitle}**\n` +
      `🕒 **Started At:** <t:${startedTimestamp}:t> (<t:${startedTimestamp}:T>)\n` +
      `⏳ **Live Elapsed Clock:** <t:${startedTimestamp}:R>\n` +
      `🏁 **Target Finish:** <t:${targetTimestamp}:t> (<t:${targetTimestamp}:R>)\n` +
      `📊 **Session Progress:** ${progressBar}\n\n` +
      `*Live countdown & countup update in real time in your Discord app!*`
    );
  } else {
    embed.setDescription(
      `>>> 👋 Welcome to your private productivity hub! Check off tasks, track time against goals, or start a Pomodoro session.`
    );
  }

  // Stats Grid
  embed.addFields(
    {
      name: "📋 Pending Tasks",
      value: `\`${pendingTasks.length}\` tasks`,
      inline: true
    },
    {
      name: "✅ Completed Today",
      value: `\`${completedTasks.length}\` tasks`,
      inline: true
    },
    {
      name: "🔥 Current Streak",
      value: `\`${profile.currentStreak}\` days (Best: \`${profile.longestStreak}\`d)`,
      inline: true
    },
    {
      name: "⏱️ Tracked Today",
      value: `\`${trackedHours.todayFormatted}\` (\`${trackedHours.weekFormatted}\` this week)`,
      inline: true
    },
    {
      name: "🎯 Focus Level",
      value: activeTimer ? "🟢 `Deep Work Active`" : "⚪ `Idle / Ready`",
      inline: true
    },
    {
      name: "🌙 Daily Check-In",
      value: profile.lastActiveDate ? "🟢 `Logged`" : "🟡 `Pending Tonight`",
      inline: true
    }
  );

  // List preview (top 10 pending tasks with checkboxes)
  if (pendingTasks.length > 0) {
    const previewList = pendingTasks.slice(0, 10).map(t => {
      const deadlineText = t.deadline ? `<t:${Math.floor(t.deadline.getTime() / 1000)}:R>` : "`No deadline`";
      const estText = t.estimatedMinutes ? `\`${t.estimatedMinutes}m\`` : "";
      return `☐ **#${t.id}: ${t.title}** — ${formatPriority(t.priority)}${estText ? ` ${estText}` : ""} (due ${deadlineText})`;
    }).join("\n");

    embed.addFields({
      name: `📝 Active To-Do List (${Math.min(10, pendingTasks.length)} of ${pendingTasks.length})`,
      value: previewList + (pendingTasks.length > 10 ? `\n*+${pendingTasks.length - 10} more tasks...*` : ""),
      inline: false
    });
  } else {
    embed.addFields({
      name: "📝 Active To-Do List",
      value: "🎉 *All caught up! No pending tasks. Click **➕ Add Tasks** below to schedule something new.*",
      inline: false
    });
  }

  const components: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];

  // Component 1 & 2: Clickable Checkbox Buttons (up to 10 tasks across 2 rows of 5)
  if (pendingTasks.length > 0) {
    const checkboxTasks = pendingTasks.slice(0, 10);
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

    // Overflow dropdown if there are more than 10 pending tasks (stays within Discord's 5-row limit)
    if (pendingTasks.length > 10) {
      const checklistOptions = pendingTasks.slice(0, 25).map(t =>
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
        .setMaxValues(Math.min(pendingTasks.length, 25))
        .addOptions(checklistOptions);

      components.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(checklistMenu));
    }
  }

  // Component 3: Primary Task & Timer Action Buttons
  const row2 = new ActionRowBuilder<MessageActionRowComponentBuilder>();

  row2.addComponents(
    new ButtonBuilder()
      .setCustomId("btn:enzo:task_add")
      .setLabel("➕ Add Tasks")
      .setStyle(ButtonStyle.Success)
  );

  if (activeTimer) {
    row2.addComponents(
      new ButtonBuilder()
        .setCustomId("btn:enzo:timer_pause")
        .setLabel(activeTimer.status === "PAUSED" ? "▶️ Resume Timer" : "⏸️ Pause Timer")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId("btn:enzo:timer_stop")
        .setLabel("⏹️ Stop Timer")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId("btn:enzo:view_clock")
        .setLabel("⏰ Live Clock")
        .setStyle(ButtonStyle.Secondary)
    );
  } else if (pendingTasks.length > 0) {
    row2.addComponents(
      new ButtonBuilder()
        .setCustomId("btn:enzo:timer_start_picker")
        .setLabel("▶️ Start Task Timer")
        .setStyle(ButtonStyle.Primary)
    );
  }

  if (pendingTasks.length > 0) {
    row2.addComponents(
      new ButtonBuilder()
        .setCustomId("btn:enzo:task_manage")
        .setLabel("✏️ Edit / Delete")
        .setStyle(ButtonStyle.Secondary)
    );
  }

  components.push(row2);

  // Component 3: Pomodoro & Check-In Action Row
  const row3 = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("btn:enzo:pomo_25_5")
      .setLabel("🍅 25m Pomodoro")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("btn:enzo:pomo_50_10")
      .setLabel("⚡ 50m Focus Block")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("btn:enzo:pomo_custom")
      .setLabel("⚙️ Custom Timer")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("btn:enzo:night_checkin")
      .setLabel("🌙 Night Check-In")
      .setStyle(ButtonStyle.Primary)
  );

  components.push(row3);

  return { embed, components };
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

export async function buildLiveClockCard(
  userId: string,
  username: string
): Promise<{ embed: EmbedBuilder; components: ActionRowBuilder<MessageActionRowComponentBuilder>[] }> {
  const activeTimer = await getActiveUserTimer(userId);

  if (!activeTimer) {
    const embed = new EmbedBuilder()
      .setColor(THEME.WARNING)
      .setTitle("⏰ Outliers Live Focus Clock")
      .setDescription(
        `>>> ⚪ **No active timer is currently running.**\n` +
        `Start a task timer with **▶️ Start Task Timer** or click a Pomodoro block below to watch the live clock tick!`
      )
      .setFooter({ text: "Enzo • Live Focus Clock Engine" })
      .setTimestamp();

    const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("btn:enzo:pomo_25_5")
        .setLabel("🍅 Start 25m Pomodoro")
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId("btn:jump:enzo")
        .setLabel("📋 Return to Dashboard")
        .setStyle(ButtonStyle.Secondary)
    );

    return { embed, components: [row] };
  }

  const startedTimestamp = Math.floor(activeTimer.startedAt.getTime() / 1000);
  const estMinutes = activeTimer.task?.estimatedMinutes ?? 25;
  const targetTimestamp = startedTimestamp + estMinutes * 60;
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - activeTimer.startedAt.getTime()) / 1000));
  const taskTitle = activeTimer.task ? activeTimer.task.title : activeTimer.label;
  const progressBar = renderProgressBar(elapsedSeconds, estMinutes * 60);

  const embed = new EmbedBuilder()
    .setColor(THEME.SUCCESS)
    .setAuthor({ name: `Live Focus Clock • ${username}` })
    .setTitle("⏰ ACTIVE FOCUS SESSION RUNNING")
    .setDescription(
      `>>> 🎯 **Current Focus:** **${taskTitle}**\n` +
      `⏱️ **Session Status:** 🟢 \`${activeTimer.status}\`\n\n` +
      `🕒 **Clock Started:** <t:${startedTimestamp}:t> (<t:${startedTimestamp}:T>)\n` +
      `⏳ **Live Elapsed Time:** <t:${startedTimestamp}:R> *(Live client-side ticker)*\n` +
      `🏁 **Target Completion:** <t:${targetTimestamp}:t> (<t:${targetTimestamp}:T>)\n` +
      `⏳ **Time Remaining:** <t:${targetTimestamp}:R> *(Live countdown)*\n\n` +
      `📊 **Progress Toward Goal:**\n${progressBar}`
    )
    .setFooter({ text: "Enzo Focus Clock • Updates in real-time in Discord!" })
    .setTimestamp();

  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("btn:enzo:timer_pause")
      .setLabel(activeTimer.status === "PAUSED" ? "▶️ Resume Clock" : "⏸️ Pause Clock")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("btn:enzo:timer_stop")
      .setLabel("⏹️ Stop & Record")
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId("btn:enzo:clock_refresh")
      .setLabel("🔄 Refresh Clock")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("btn:jump:enzo")
      .setLabel("📋 Dashboard")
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
