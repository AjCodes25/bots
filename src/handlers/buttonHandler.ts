import {
  type ButtonInteraction,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  UserSelectMenuBuilder,
  MessageFlags,
  type MessageActionRowComponentBuilder
} from "discord.js";
import {
  createTaskAddModal,
  createTaskEditModal,
  createDraftRenameModal,
  createTimerReflectionModal,
  createTimerExtendModal,
  createCustomPomodoroModal,
  createNightCheckinModal,
  createWelcomeMessageModal,
  createAnnouncementModal,
  createBirthdayModal,
  createMusicVolumeModal,
  createModActionModal
} from "../ui/modals/allModals.js";
import { buildEnzoDashboard, upsertPublicTaskBoard, refreshUserPublicTaskBoard, buildPrioritySelectCard, buildLiveClockCard, buildTaskManageCard, buildPomodoroStartedCard, buildPomodoroPresetMenu, buildAddTasksDraftCard, draftTaskSessions, pendingPomodoroLabels } from "../ui/dashboards/enzoDashboard.js";
import { buildTimerHubPayload } from "../commands/timer.js";
import { buildRemindHubPayload, createReminderModal } from "../commands/remind.js";
import { getUserReminders } from "../modules/reminders/reminderService.js";
import { calculateUserStats, buildDashboardEmbed, buildDashboardImagePayload, buildWeeklyReportEmbed } from "../modules/productivity/productivityService.js";
import { buildPersonalNightCheckinCard, buildNightCheckinSummaryCard, upsertPublicNightCheckinSummary } from "../modules/checkins/nightCheckinScheduler.js";
import { getTodayNightCheckinTasks, saveNightCheckin } from "../modules/checkins/checkinService.js";
import { recordDailyTaskActivity, getUserProfile } from "../modules/users/userService.js";
import { buildIvyDashboard } from "../ui/dashboards/ivyDashboard.js";
import { buildJaxDashboard } from "../ui/dashboards/jaxDashboard.js";
import {
  getActiveOrPausedUserTimer,
  pauseTaskTimer,
  resumeTaskTimer,
  stopTaskTimer,
  updateTaskTimerFollowUp
} from "../bots/enzo/modules/taskTimerService.js";
import { getUserTasks, completeTask, deleteTask, createTask, editTask } from "../modules/tasks/taskService.js";
import {
  startStudySession,
  cancelStudySession,
  activeStudySessions,
  pendingTimerCompletions,
  scheduleStudyCheckpoint,
  buildTimerCompletionPayload
} from "../modules/study/studyService.js";
import { getGuildSettings, updateGuildSettings } from "../services/guildService.js";
import { buildWelcomeEmbed, getWelcomeFiles } from "../modules/welcome/welcomeService.js";
import { activeGuildPlayers, playNextTrack, stopMusic } from "../bots/jax/modules/musicService.js";
import { prisma } from "../database/prisma.js";
import { THEME } from "../utils/theme.js";
import { isModManager, IVY_ACCESS_DENIED_MESSAGE } from "../utils/permissions.js";

const nightSummaryMessageIds = new Map<string, { channelId: string; messageId: string }>();
const welcomeWaveUsers = new Map<string, Set<string>>();

export async function handleButtonInteraction(interaction: ButtonInteraction): Promise<boolean> {
  const rawCustomId = interaction.customId;
  const userId = interaction.user.id;
  const guildId = interaction.guildId!;

  // Owner-only lock for Enzo public dashboard buttons (e.g. btn:enzo:action:ownerId or btn:jump:enzo:ownerId)
  let customId = rawCustomId;
  if (rawCustomId.startsWith("btn:jump:enzo:")) {
    const ownerId = rawCustomId.split(":")[3];
    if (ownerId && userId !== ownerId) {
      await interaction.reply({
        content: `🔒 **View-only!** Only <@${ownerId}> can control this board. Run \`/enzo\` to open your own tasks.`,
        ephemeral: true
      });
      return true;
    }
    customId = "btn:jump:enzo";
  } else if (rawCustomId.startsWith("btn:enzo:") && !rawCustomId.startsWith("btn:enzo:check_")) {
    const parts = rawCustomId.split(":");
    // Patterns with ownerId at index 3: btn:enzo:<action>:<ownerId>
    // Note: btn:enzo:open_task_edit_modal:<taskId>, btn:enzo:task_delete_confirm:<taskId>, btn:enzo:task_done_<taskId>
    const action = parts[2] ?? "";
    const maybeOwnerId = parts[3];
    if (
      maybeOwnerId &&
      action !== "open_task_edit_modal" &&
      action !== "task_delete_confirm" &&
      userId !== maybeOwnerId
    ) {
      await interaction.reply({
        content: `🔒 **View-only!** Only <@${maybeOwnerId}> can edit, check off, or control these tasks. Run \`/enzo\` to open your own list.`,
        ephemeral: true
      });
      return true;
    }
    if (
      maybeOwnerId &&
      action !== "open_task_edit_modal" &&
      action !== "task_delete_confirm"
    ) {
      customId = `btn:enzo:${action}`;
    }
  }

  // Strict mod-manager check for Ivy Bot buttons & dashboards
  if (customId.startsWith("btn:ivy:") || customId === "btn:jump:ivy") {
    if (!isModManager(interaction.member as any)) {
      await interaction.reply({
        content: IVY_ACCESS_DENIED_MESSAGE,
        ephemeral: true
      });
      return true;
    }
  }

  // 1. Navigation Jumps
  if (customId === "btn:jump:enzo" || customId === "btn:enzo:quick_check") {
    await interaction.deferUpdate();
    const { components, files } = await buildEnzoDashboard(userId, interaction.user.username);
    await interaction.editReply({ content: null, embeds: [], components, files, flags: MessageFlags.IsComponentsV2 });
    return true;
  }

  if (customId === "btn:enzo:start_new_session") {
    const { embed, components, files } = buildPomodoroPresetMenu(userId, interaction.user.username);
    await interaction.reply({ embeds: [embed], components, files, ephemeral: true });
    return true;
  }

  if (customId === "btn:enzo:view_stats") {
    await interaction.deferReply({ ephemeral: true });
    const stats = await calculateUserStats(userId);
    const embed = buildDashboardEmbed(interaction.user, stats);
    await interaction.editReply({ embeds: [embed] });
    return true;
  }

  if (customId === "btn:enzo:dash_refresh") {
    await interaction.deferUpdate();
    const payload = await buildDashboardImagePayload(interaction.user);
    await interaction.editReply({ content: null, embeds: [], attachments: [], ...payload, flags: MessageFlags.IsComponentsV2 });
    return true;
  }

  if (customId === "btn:enzo:dash_goals") {
    const profile = await getUserProfile(userId);
    const goalsEmbed = new EmbedBuilder()
      .setColor(0x8B5CF6)
      .setTitle("🎯 Your Current Goals")
      .addFields(
        {
          name: "🌅 Daily Goal",
          value: profile.dailyGoal ? `>>> ${profile.dailyGoal}` : "*Not set yet.*",
          inline: false
        },
        {
          name: "📅 Weekly Objective",
          value: profile.weeklyGoal ? `>>> ${profile.weeklyGoal}` : "*Not set yet.*",
          inline: false
        }
      );
    const goalsRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("goals_daily_btn").setLabel("🌅 Set Daily Goal").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId("goals_weekly_btn").setLabel("📅 Set Weekly Objective").setStyle(ButtonStyle.Secondary)
    );
    await interaction.reply({ embeds: [goalsEmbed], components: [goalsRow], ephemeral: true });
    return true;
  }

  if (customId === "btn:enzo:dash_stats") {
    await interaction.deferReply({ ephemeral: true });
    const stats = await calculateUserStats(userId);
    const embed = buildDashboardEmbed(interaction.user, stats);
    await interaction.editReply({ embeds: [embed] });
    return true;
  }

  if (customId === "btn:enzo:dash_7days") {
    await interaction.deferReply({ ephemeral: true });
    const stats = await calculateUserStats(userId);
    const embed = buildWeeklyReportEmbed(interaction.user, stats);
    await interaction.editReply({ embeds: [embed] });
    return true;
  }

  if (customId === "btn:enzo:board_refresh") {
    await interaction.deferUpdate();
    updateTaskTimerFollowUp(userId, opts => interaction.followUp(opts));
    const { components, files } = await buildEnzoDashboard(userId, interaction.user.username);
    await interaction.editReply({ content: null, embeds: [], components, files, flags: MessageFlags.IsComponentsV2 });
    return true;
  }

  if (customId === "btn:jump:ivy") {
    const { embed, components } = await buildIvyDashboard(guildId, interaction.guild?.name ?? "Server");
    await interaction.update({ embeds: [embed], components });
    return true;
  }

  if (customId === "btn:jump:jax") {
    const { embed, components } = buildJaxDashboard(guildId);
    await interaction.update({ embeds: [embed], components });
    return true;
  }

  // 2. Enzo: Open 3-Input Add Tasks Modal directly
  if (customId === "btn:enzo:task_add" || customId === "panel_task_add") {
    await interaction.showModal(createTaskAddModal("Medium"));
    return true;
  }

  // 2a. Enzo: Draft Builder Actions (Add More / Remove / Save Tasks / Cancel)
  if (customId === "btn:enzo:draft_add_more") {
    const session = draftTaskSessions.get(userId);
    await interaction.showModal(createTaskAddModal(session?.defaultPriority ?? "Medium", true));
    return true;
  }

  if (customId === "btn:enzo:draft_rename") {
    const session = draftTaskSessions.get(userId);
    const task = session?.tasks[session.selectedIndex];
    if (!session || !task) {
      await interaction.reply({ content: "⚠️ Select a task first.", ephemeral: true });
      return true;
    }
    await interaction.showModal(createDraftRenameModal(session.selectedIndex, task.title));
    return true;
  }

  if (customId === "btn:enzo:draft_remove") {
    const session = draftTaskSessions.get(userId);
    const minRemaining = session?.mode === "edit" ? 0 : 1;
    if (!session || session.tasks.length <= minRemaining) {
      await interaction.reply({ content: "⚠️ You must keep at least 1 task row.", ephemeral: true });
      return true;
    }
    const [removed] = session.tasks.splice(session.selectedIndex, 1);
    if (removed?.existingId) {
      session.deletedIds = session.deletedIds ?? [];
      session.deletedIds.push(removed.existingId);
    }
    session.selectedIndex = Math.max(0, Math.min(session.selectedIndex, session.tasks.length - 1));
    const { embed, components, files } = buildAddTasksDraftCard(userId, interaction.user.username);
    await interaction.update({ embeds: [embed], components, files });
    return true;
  }

  if (customId === "btn:enzo:draft_cancel") {
    draftTaskSessions.delete(userId);
    await interaction.update({
      content: "✖️ Cancelled.",
      embeds: [],
      components: [],
      files: []
    });
    return true;
  }

  if (customId === "btn:enzo:draft_save") {
    const session = draftTaskSessions.get(userId);
    const validTasks = (session?.tasks ?? []).filter(t => t.title.trim().length > 0);
    const deletedIds = session?.deletedIds ?? [];
    if (validTasks.length === 0 && deletedIds.length === 0) {
      await interaction.reply({ content: "⚠️ Please enter at least one non-empty task name.", ephemeral: true });
      return true;
    }

    await interaction.deferUpdate();

    for (const delId of deletedIds) {
      await deleteTask(delId, userId);
    }

    for (const item of validTasks) {
      if (item.existingId) {
        await editTask(item.existingId, userId, {
          title: item.title.trim(),
          priority: item.priority,
          deadline: item.deadline,
          estimatedMinutes: item.estimatedMinutes
        });
      } else {
        await createTask({
          userId,
          guildId,
          title: item.title.trim(),
          priority: item.priority,
          category: "Personal",
          deadline: item.deadline,
          estimatedMinutes: item.estimatedMinutes
        });
      }
    }
    draftTaskSessions.delete(userId);

    const summaryParts: string[] = [];
    if (validTasks.length > 0) summaryParts.push(`Saved **${validTasks.length}** task(s)`);
    if (deletedIds.length > 0) summaryParts.push(`Deleted **${deletedIds.length}** task(s)`);

    await interaction.editReply({
      content: `✅ ${summaryParts.join(" & ")}! Your public task board has been updated.`,
      embeds: [],
      components: [],
      files: []
    });

    let posted = null;
    if (interaction.channel?.isSendable()) {
      posted = await upsertPublicTaskBoard(
        interaction.channel,
        userId,
        interaction.user.username,
        interaction.client.user?.id
      );
    }
    if (!posted) {
      const { components, files } = await buildEnzoDashboard(userId, interaction.user.username);
      await interaction.followUp({
        components,
        files,
        flags: MessageFlags.IsComponentsV2
      });
    }
    return true;
  }

  // 2b. Enzo: Clickable Task Checkbox Toggle
  if (customId.startsWith("btn:enzo:check_")) {
    const parts = customId.split("_");
    const taskId = parseInt(parts[1] ?? "", 10);
    const ownerId = parts[2];

    if (ownerId && userId !== ownerId) {
      await interaction.reply({
        content: `🔒 **View-only!** Only <@${ownerId}> can check off these tasks. Run \`/enzo\` to open your own list.`,
        ephemeral: true
      });
      return true;
    }

    if (isNaN(taskId)) {
      await interaction.reply({ content: "⚠️ Invalid task ID.", ephemeral: true });
      return true;
    }

    await interaction.deferUpdate();

    const result = await completeTask(taskId, userId);
    if (!result) {
      const { components, files } = await buildEnzoDashboard(userId, interaction.user.username);
      await interaction.editReply({ content: null, embeds: [], components, files, flags: MessageFlags.IsComponentsV2 });
      await interaction.followUp({
        content: `⚠️ Task #${taskId} is no longer in the database (already completed, deleted, or cleared by a server restart). Refreshed your board!`,
        ephemeral: true
      });
      return true;
    }

    const { components, files } = await buildEnzoDashboard(userId, interaction.user.username);
    await interaction.editReply({ content: null, embeds: [], components, files, flags: MessageFlags.IsComponentsV2 });
    await interaction.followUp({
      content: `✅ Checked off **#${taskId}: ${result.task.title}**! Streak: \`${result.streakInfo.currentStreak}d\` 🔥`,
      ephemeral: true
    });
    return true;
  }

  if (customId === "btn:enzo:quick_add_medium") {
    await interaction.showModal(createTaskAddModal("Medium"));
    return true;
  }

  // Live Clock buttons
  if (customId === "btn:enzo:view_clock") {
    updateTaskTimerFollowUp(userId, opts => interaction.followUp(opts));
    const { embed, components } = await buildLiveClockCard(userId, interaction.user.username);
    await interaction.reply({ embeds: [embed], components, ephemeral: true });
    return true;
  }

  if (customId === "btn:enzo:continue_timer") {
    const followUpFn = (opts: any) => interaction.followUp(opts);
    const studySession = activeStudySessions.get(userId);
    if (studySession) {
      if (Date.now() >= studySession.endsAt.getTime()) {
        const profile = await prisma.userProfile.findUnique({ where: { userId }, select: { currentStreak: true } }).catch(() => null);
        const payload = buildTimerCompletionPayload({
          userId,
          label: studySession.label,
          durationMinutes: studySession.durationMinutes,
          isBreak: studySession.sessionType === "SHORT_BREAK" || studySession.sessionType === "LONG_BREAK",
          taskId: studySession.taskId,
          currentStreak: profile?.currentStreak ?? 1
        });
        await interaction.update({ ...payload, files: payload.files ?? [] });
        return true;
      }
      studySession.ephemeralFollowUp = followUpFn;
      scheduleStudyCheckpoint(studySession);
      const remMins = Math.max(1, Math.ceil((studySession.endsAt.getTime() - Date.now()) / 60_000));
      await interaction.update({
        content: `✅ **Next segment active!** **${remMins}m** remaining on **${studySession.label}** — you'll get your dismissible alert right here when it finishes.`,
        embeds: [],
        components: []
      });
      return true;
    }

    const updatedTask = updateTaskTimerFollowUp(userId, followUpFn);
    if (updatedTask) {
      await interaction.update({
        content: "✅ **Next segment active!** Your task timer is continuing — you'll get your dismissible alert right here when it finishes.",
        embeds: [],
        components: []
      });
      return true;
    }

    await interaction.update({
      content: "⏱️ Your timer has already finished! Click **🔄 Refresh** on your board to view your status.",
      embeds: [],
      components: []
    });
    return true;
  }

  if (customId === "btn:enzo:clock_refresh") {
    updateTaskTimerFollowUp(userId, opts => interaction.followUp(opts));
    const { embed, components } = await buildLiveClockCard(userId, interaction.user.username);
    await interaction.update({ embeds: [embed], components });
    return true;
  }

  if (customId === "btn:enzo:timer_hub_refresh") {
    await interaction.deferUpdate();
    const { components, files } = await buildTimerHubPayload(userId, interaction.user.username);
    await interaction.editReply({ content: null, embeds: [], components, files, flags: MessageFlags.IsComponentsV2 });
    return true;
  }

  if (customId === "btn:enzo:remind_open_modal") {
    await interaction.showModal(createReminderModal());
    return true;
  }

  if (customId === "btn:enzo:remind_refresh") {
    await interaction.deferUpdate();
    const payload = await buildRemindHubPayload(userId, interaction.user.username);
    await interaction.editReply({ ...payload, flags: MessageFlags.IsComponentsV2 });
    return true;
  }

  if (customId === "btn:enzo:remind_cancel_picker") {
    const reminders = await getUserReminders(userId);
    if (reminders.length === 0) {
      await interaction.reply({ content: "⚪ You have no active reminders to cancel.", ephemeral: true });
      return true;
    }
    const menu = new StringSelectMenuBuilder()
      .setCustomId("menu:enzo:remind_cancel_select")
      .setPlaceholder("🗑️ Select a reminder to cancel...")
      .addOptions(
        reminders.slice(0, 25).map(r =>
          new StringSelectMenuOptionBuilder()
            .setLabel(`#${r.id}: ${r.message.slice(0, 80)}`)
            .setDescription(r.isRecurring && r.repeatInterval ? `Recurring: ${r.repeatInterval}` : "One-time reminder")
            .setValue(r.id.toString())
            .setEmoji("🔔")
        )
      );
    await interaction.reply({
      content: "🗑️ Choose a reminder to cancel:",
      components: [new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(menu)],
      ephemeral: true
    });
    return true;
  }

  // Reflection Pop-up
  if (customId === "btn:enzo:open_reflection") {
    await interaction.showModal(createTimerReflectionModal());
    return true;
  }

  // 3. Enzo: Start Timer Picker
  if (customId === "btn:enzo:timer_start_picker") {
    const pendingTasks = await getUserTasks(userId, "PENDING");
    if (pendingTasks.length === 0) {
      await interaction.reply({
        content: "⚠️ You have no pending tasks. Click **➕ Add Task** above to create one first!",
        ephemeral: true
      });
      return true;
    }

    const selectOptions = pendingTasks.slice(0, 25).map(t =>
      new StringSelectMenuOptionBuilder()
        .setLabel(`#${t.id}: ${t.title.slice(0, 80)}`)
        .setDescription(`Priority: ${t.priority} | Est: ${t.estimatedMinutes ?? 0}m`)
        .setValue(t.id.toString())
        .setEmoji("⏱️")
    );

    const menu = new StringSelectMenuBuilder()
      .setCustomId("menu:enzo:timer_select_task")
      .setPlaceholder("🎯 Choose which task to start timing...")
      .addOptions(selectOptions);

    await interaction.reply({
      content: "### ⏱️ Select a Task to Track:\nChoose a task from the list below to begin recording focus time:",
      components: [new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(menu)],
      ephemeral: true
    });
    return true;
  }

  // 3b. Enzo: Manage Tasks (Edit / Remove) -> Opens the cute Draft Card UI directly!
  if (customId === "btn:enzo:task_manage" || customId === "btn:enzo:task_remove") {
    await interaction.deferReply({ ephemeral: true });
    const pendingTasks = await getUserTasks(userId, "PENDING");
    if (pendingTasks.length === 0) {
      await interaction.editReply({
        content: "⚠️ No active tasks found to edit or delete. Add one with `/add task` or **➕ Add Tasks**!"
      });
      return true;
    }

    draftTaskSessions.set(userId, {
      mode: "edit",
      defaultPriority: "Medium",
      selectedIndex: 0,
      deletedIds: [],
      tasks: pendingTasks.slice(0, 25).map(t => ({
        existingId: t.id,
        title: t.title,
        estimatedMinutes: t.estimatedMinutes ?? null,
        deadline: t.deadline ?? null,
        deadlineLabel: t.deadline ? t.deadline.toISOString().slice(0, 10) : "No deadline",
        priority: t.priority,
        priorityManuallySet: true
      }))
    });

    const { embed, components, files } = buildAddTasksDraftCard(userId, interaction.user.username);
    await interaction.editReply({
      embeds: [embed],
      components,
      files
    });
    return true;
  }

  // 3c. Enzo: Open Edit Task Modal from Task Edit Card
  if (customId.startsWith("btn:enzo:open_task_edit_modal:")) {
    const taskId = parseInt(customId.replace("btn:enzo:open_task_edit_modal:", ""), 10);
    const task = await prisma.task.findFirst({ where: { id: taskId, userId } });
    if (!task) {
      await interaction.reply({ content: `⚠️ Task #${taskId} was not found.`, ephemeral: true });
      return true;
    }
    const profile = await getUserProfile(userId);
    const tz = profile.timezone || "Asia/Kolkata";
    await interaction.showModal(createTaskEditModal(task, tz));
    return true;
  }

  // 3d. Enzo: Confirm Delete Task from Task Edit Card
  if (customId.startsWith("btn:enzo:task_delete_confirm:")) {
    const taskId = parseInt(customId.replace("btn:enzo:task_delete_confirm:", ""), 10);
    const deleted = await deleteTask(taskId, userId);
    if (!deleted) {
      await interaction.reply({ content: `⚠️ Task #${taskId} could not be deleted.`, ephemeral: true });
      return true;
    }
    if (interaction.channel?.isSendable()) {
      await upsertPublicTaskBoard(
        interaction.channel,
        userId,
        interaction.user.username,
        interaction.client.user?.id
      );
    }
    await interaction.update({
      content: `🗑️ Task **#${taskId}: ${deleted.title}** has been deleted!`,
      embeds: [],
      components: [],
      files: []
    });
    return true;
  }

  // 3d-bis. Open dismissible timer completion message in #to-dos (>15m prompt button)
  if (customId === "btn:enzo:open_timer_result") {
    const pending = pendingTimerCompletions.get(userId);
    pendingTimerCompletions.delete(userId);
    await interaction.message.delete().catch(() => null);

    const fallbackPayload = pending ?? buildTimerCompletionPayload({
      userId,
      label: "Focus Session",
      durationMinutes: 25,
      isBreak: false
    });

    await interaction.reply({
      ...fallbackPayload,
      ephemeral: true
    });
    return true;
  }

  // 3e. Enzo: Timer 100% Complete - "Did the work complete?" Actions
  if (customId.startsWith("btn:enzo:task_done_")) {
    // Stop any running/paused task timer so all elapsed time is recorded before completing
    await stopTaskTimer(userId, interaction.client);

    if (customId === "btn:enzo:task_done_picker") {
      const pending = await getUserTasks(userId, "PENDING");
      if (pending.length === 0) {
        await interaction.reply({ content: "🎉 You have no pending tasks to mark complete!", ephemeral: true });
        return true;
      }
      const options = pending.slice(0, 25).map(t =>
        new StringSelectMenuOptionBuilder()
          .setLabel(`#${t.id}: ${t.title.slice(0, 80)}`)
          .setDescription(`Priority: ${t.priority}`)
          .setValue(t.id.toString())
          .setEmoji("✅")
      );
      const menu = new StringSelectMenuBuilder()
        .setCustomId("menu:enzo:complete_task_select")
        .setPlaceholder("✅ Choose the task you completed...")
        .addOptions(options);

      await interaction.reply({
        content: "### 🏆 Mark Task as Done:\nSelect the task you finished below:",
        components: [new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(menu)],
        ephemeral: true
      });
      return true;
    }

    const taskId = parseInt(customId.replace("btn:enzo:task_done_", ""), 10);
    const completed = await completeTask(taskId, userId);
    if (completed) {
      await interaction.reply({
        content: `🎉 **Outstanding! Task #${taskId}: ${completed.task.title}** marked as **COMPLETED**! 🏆 Streak & focus stats recorded.`,
        ephemeral: true
      });
    } else {
      await interaction.reply({ content: `⚠️ Task #${taskId} could not be marked complete.`, ephemeral: true });
    }
    return true;
  }

  if (customId === "btn:enzo:task_in_progress" || customId.startsWith("btn:enzo:task_in_progress_")) {
    await stopTaskTimer(userId, interaction.client);
    await interaction.reply({
      content: `⏳ **Marked Incomplete (Kept In Progress)!** All your recorded focus time has been saved.`,
      ephemeral: true
    });
    return true;
  }

  if (customId === "btn:enzo:add_time_more") {
    const addRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder().setCustomId("btn:enzo:add_time_5").setLabel("+5m").setEmoji("➕").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("btn:enzo:add_time_10").setLabel("+10m").setEmoji("➕").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("btn:enzo:add_time_25").setLabel("+25m").setEmoji("➕").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId("btn:enzo:add_time_custom").setLabel("Custom").setEmoji("⚙️").setStyle(ButtonStyle.Secondary)
    );
    await interaction.reply({
      content: "➕ **Add More Time** — choose how long to extend:",
      components: [addRow],
      ephemeral: true
    });
    return true;
  }

  // 3f. Enzo: Timer 100% Complete - "Add time?" Actions
  if (customId === "btn:enzo:add_time_5") {
    startStudySession({
      client: interaction.client,
      userId,
      channelId: interaction.channelId,
      sessionType: "CUSTOM",
      label: "5m Flow Extension",
      durationMinutes: 5,
      ephemeralFollowUp: opts => interaction.followUp(opts)
    });
    await interaction.reply({
      content: `➕ **Added 5 minutes!** Timer finishing <t:${Math.floor(Date.now() / 1000) + 300}:R>. Ride the momentum!`,
      ephemeral: true
    });
    return true;
  }

  if (customId === "btn:enzo:add_time_10") {
    startStudySession({
      client: interaction.client,
      userId,
      channelId: interaction.channelId,
      sessionType: "CUSTOM",
      label: "10m Flow Extension",
      durationMinutes: 10,
      ephemeralFollowUp: opts => interaction.followUp(opts)
    });
    await interaction.reply({
      content: `➕ **Added 10 minutes!** Timer finishing <t:${Math.floor(Date.now() / 1000) + 600}:R>. Stay locked in!`,
      ephemeral: true
    });
    return true;
  }

  if (customId === "btn:enzo:add_time_25") {
    startStudySession({
      client: interaction.client,
      userId,
      channelId: interaction.channelId,
      sessionType: "POMODORO",
      label: "25m Sprint Extension",
      durationMinutes: 25,
      ephemeralFollowUp: opts => interaction.followUp(opts)
    });
    await interaction.reply({
      content: `🍅 **Added 25m Pomodoro Sprint!** Timer finishing <t:${Math.floor(Date.now() / 1000) + 1500}:R>. Keep flowing!`,
      ephemeral: true
    });
    return true;
  }

  if (customId === "btn:enzo:add_time_custom") {
    await interaction.showModal(createTimerExtendModal());
    return true;
  }

  // 3g. Enzo: Timer 100% Complete - "Halt options" Actions
  if (customId === "btn:enzo:halt_session") {
    cancelStudySession(userId, true);
    await stopTaskTimer(userId, interaction.client);
    const compJson = JSON.stringify(interaction.message.components);
    const isDailyBoard = compJson.includes("btn:enzo:board_refresh");
    if (isDailyBoard) {
      await interaction.deferUpdate();
      const { components, files } = await buildEnzoDashboard(
        userId,
        interaction.user.username
      );
      await interaction.editReply({
        content: null,
        embeds: [],
        components,
        files,
        flags: MessageFlags.IsComponentsV2
      });
      await interaction.followUp({
        content: `⏹️ **Session Halted & Logged.** Great work today!`,
        ephemeral: true
      });
      return true;
    }
    if (interaction.message.flags.has(MessageFlags.IsComponentsV2)) {
      await interaction.deferUpdate();
      const { components: v2Components, files: v2Files } = await buildTimerHubPayload(
        userId,
        interaction.user.username
      );
      await interaction.editReply({
        components: v2Components,
        files: v2Files,
        flags: MessageFlags.IsComponentsV2
      });
      await interaction.followUp({
        content: `⏹️ **Session Halted & Logged.** Great work today!`,
        ephemeral: true
      });
      void refreshUserPublicTaskBoard(interaction.client, userId, interaction.user.username);
      return true;
    }
    void refreshUserPublicTaskBoard(interaction.client, userId, interaction.user.username);
    await interaction.reply({
      content: `⏹️ **Session Halted & Logged.** Great work today! Rest, hydrate, and check your stats anytime with \`/enzo\`.`,
      ephemeral: true
    });
    return true;
  }

  // 4. Enzo: Pause / Resume Timer
  if (customId === "btn:enzo:timer_pause") {
    const active = await getActiveOrPausedUserTimer(userId);
    if (!active) {
      await interaction.reply({ content: "⚠️ No active timer found.", ephemeral: true });
      return true;
    }

    await interaction.deferUpdate();
    if (active.status === "PAUSED") {
      await resumeTaskTimer(userId, interaction.client);
    } else {
      await pauseTaskTimer(userId);
    }
    updateTaskTimerFollowUp(userId, opts => interaction.followUp(opts));

    const isTimerHub = JSON.stringify(interaction.message.components).includes("timer_hub_refresh");
    if (isTimerHub) {
      const { components: v2Components, files: v2Files } = await buildTimerHubPayload(
        userId,
        interaction.user.username
      );
      await interaction.editReply({
        components: v2Components,
        files: v2Files,
        flags: MessageFlags.IsComponentsV2
      });
      return true;
    }

    const { components, files } = await buildEnzoDashboard(userId, interaction.user.username);
    await interaction.editReply({ content: null, embeds: [], components, files, flags: MessageFlags.IsComponentsV2 });
    return true;
  }

  // 5. Enzo: Stop Timer
  if (customId === "btn:enzo:timer_stop") {
    await interaction.deferUpdate();
    const res = await stopTaskTimer(userId, interaction.client);
    if (!res) {
      await interaction.followUp({ content: "⚠️ No active timer found to stop.", ephemeral: true });
      return true;
    }

    const isTimerHub = JSON.stringify(interaction.message.components).includes("timer_hub_refresh");
    if (isTimerHub) {
      const { components: v2Components, files: v2Files } = await buildTimerHubPayload(
        userId,
        interaction.user.username
      );
      await interaction.editReply({
        components: v2Components,
        files: v2Files,
        flags: MessageFlags.IsComponentsV2
      });
    } else {
      const { components, files } = await buildEnzoDashboard(userId, interaction.user.username);
      await interaction.editReply({ content: null, embeds: [], components, files, flags: MessageFlags.IsComponentsV2 });
    }

    await interaction.followUp({
      content: `🛑 Timer recorded for **${res.session.label}**!\nActual: \`${res.formattedActual}\` | Target: \`${res.formattedEstimated}\``,
      ephemeral: true
    });
    return true;
  }

  // 6a. Enzo: Interactive Pomodoro Preset Selection Buttons
  if (
    customId === "btn:enzo:preset_pomo" ||
    customId === "btn:enzo:preset_deep" ||
    customId === "btn:enzo:preset_sprint" ||
    customId === "btn:enzo:preset_ultra"
  ) {
    const customLabel = pendingPomodoroLabels.get(userId);
    pendingPomodoroLabels.delete(userId);

    const presetMap = {
      "btn:enzo:preset_pomo": { work: 25, break: 5, type: "POMODORO" as const, defaultLabel: "Pomodoro (25m)" },
      "btn:enzo:preset_deep": { work: 50, break: 10, type: "DEEP_STUDY" as const, defaultLabel: "Deep Study (50m)" },
      "btn:enzo:preset_sprint": { work: 15, break: 3, type: "POMODORO" as const, defaultLabel: "Quick Sprint (15m)" },
      "btn:enzo:preset_ultra": { work: 90, break: 30, type: "DEEP_STUDY" as const, defaultLabel: "Ultra Deep (90m)" }
    };
    const cfg = presetMap[customId];
    const label = customLabel || cfg.defaultLabel;

    await stopTaskTimer(userId, interaction.client);
    const { endsAt } = startStudySession({
      client: interaction.client,
      userId,
      channelId: interaction.channelId,
      sessionType: cfg.type,
      label,
      durationMinutes: cfg.work,
      autoBreakMinutes: cfg.break,
      ephemeralFollowUp: opts => interaction.followUp(opts)
    });
    void refreshUserPublicTaskBoard(interaction.client, userId, interaction.user.username);

    if (interaction.message.flags.has(MessageFlags.IsComponentsV2)) {
      await interaction.deferUpdate();
      const { components: v2Components, files: v2Files } = await buildTimerHubPayload(
        userId,
        interaction.user.username
      );
      await interaction.editReply({
        components: v2Components,
        files: v2Files,
        flags: MessageFlags.IsComponentsV2
      });
      return true;
    }

    const { embed, components, files } = buildPomodoroStartedCard(
      userId,
      interaction.user.username,
      label,
      cfg.work,
      endsAt,
      cfg.break
    );

    await interaction.update({ embeds: [embed], components, files });
    return true;
  }

  // 6. Enzo: 25/5 Pomodoro
  if (customId === "btn:enzo:pomo_25_5") {
    await stopTaskTimer(userId, interaction.client);
    const { endsAt } = startStudySession({
      client: interaction.client,
      userId,
      channelId: interaction.channelId,
      sessionType: "POMODORO",
      label: "25m Pomodoro Sprint",
      durationMinutes: 25,
      ephemeralFollowUp: opts => interaction.followUp(opts)
    });
    void refreshUserPublicTaskBoard(interaction.client, userId, interaction.user.username);

    const { embed, components } = buildPomodoroStartedCard(
      userId,
      interaction.user.username,
      "25m Pomodoro Sprint",
      25,
      endsAt,
      5
    );

    await interaction.reply({ embeds: [embed], components, ephemeral: true });
    return true;
  }

  // 7. Enzo: 50/10 Focus Block
  if (customId === "btn:enzo:pomo_50_10") {
    await stopTaskTimer(userId, interaction.client);
    const { endsAt } = startStudySession({
      client: interaction.client,
      userId,
      channelId: interaction.channelId,
      sessionType: "DEEP_STUDY",
      label: "50m Deep Study Block",
      durationMinutes: 50,
      ephemeralFollowUp: opts => interaction.followUp(opts)
    });
    void refreshUserPublicTaskBoard(interaction.client, userId, interaction.user.username);

    const { embed, components } = buildPomodoroStartedCard(
      userId,
      interaction.user.username,
      "50m Deep Study Block",
      50,
      endsAt,
      10
    );

    await interaction.reply({ embeds: [embed], components, ephemeral: true });
    return true;
  }

  // 8. Enzo: Custom Pomodoro Modal
  if (customId === "btn:enzo:pomo_custom") {
    await interaction.showModal(createCustomPomodoroModal());
    return true;
  }

  // 9. Enzo: Night Check-In Modal
  if (customId === "btn:enzo:night_checkin" || customId === "checkin_night_btn") {
    await interaction.showModal(createNightCheckinModal());
    return true;
  }

  // 9a. Enzo: Personal Night Check-In (Ephemeral/Dismissible in #night-check-in) & Public Summary
  if (customId === "btn:enzo:night_checkin_start") {
    await interaction.deferReply({ ephemeral: true });
    const tasks = await getTodayNightCheckinTasks(userId);
    if (tasks.length === 0) {
      await interaction.editReply({
        content: "📋 You haven't added any tasks for today yet! Use `/add` to add tasks first."
      });
      return true;
    }
    const { embed, components } = await buildNightCheckinSummaryCard(userId, interaction.user.username);
    await interaction.editReply({ content: `<@${userId}>`, embeds: [embed], components });
    return true;
  }

  if (customId === "btn:enzo:night_update") {
    await interaction.deferReply({ ephemeral: true });
    const { embed, components, files } = await buildPersonalNightCheckinCard(userId, interaction.user.username);
    await interaction.editReply({ embeds: [embed], components, files });
    return true;
  }

  if (customId === "btn:enzo:night_all_done") {
    await interaction.deferUpdate();
    const tasks = await getTodayNightCheckinTasks(userId);
    for (const t of tasks) {
      if (t.status !== "COMPLETED") {
        await completeTask(t.id, userId);
      }
    }
    const { embed, components, files } = await buildPersonalNightCheckinCard(userId, interaction.user.username);
    await interaction.editReply({ embeds: [embed], components, files });
    return true;
  }

  if (customId === "btn:enzo:night_submit") {
    await interaction.deferUpdate();
    const tasks = await getTodayNightCheckinTasks(userId);
    const completed = tasks.filter(t => t.status === "COMPLETED").map(t => t.title);
    const incomplete = tasks.filter(t => t.status !== "COMPLETED").map(t => t.title);

    await saveNightCheckin({
      userId,
      completedSummary: completed.join(", ") || "None",
      incompleteReasons: incomplete.join(", ") || "None"
    });
    await recordDailyTaskActivity(userId);

    await interaction.editReply({
      content: "✅ Night Check-In updated!",
      embeds: [],
      components: [],
      files: []
    });

    let targetChannel =
      interaction.channel?.isSendable() && !interaction.channel.isDMBased()
        ? interaction.channel
        : null;

    if (
      !targetChannel ||
      !("name" in targetChannel) ||
      typeof targetChannel.name !== "string" ||
      !targetChannel.name.toLowerCase().includes("night-check-in")
    ) {
      for (const guild of interaction.client.guilds.cache.values()) {
        const isMember =
          guild.members.cache.has(userId) ||
          (await guild.members.fetch(userId).then(() => true).catch(() => false));
        if (!isMember) continue;
        const ch = guild.channels.cache.find(
          c => c.isTextBased() && c.name.toLowerCase().includes("night-check-in")
        );
        if (ch && ch.isSendable()) {
          targetChannel = ch;
          break;
        }
      }
    }

    if (targetChannel?.isSendable()) {
      await upsertPublicNightCheckinSummary(
        targetChannel,
        userId,
        interaction.user.username,
        interaction.client.user?.id
      );
    }
    return true;
  }

  if (customId === "btn:enzo:night_skip") {
    await interaction.update({
      content: "⏭️ Night Check-In skipped. Have a good night! 🌙",
      embeds: [],
      components: [],
      files: []
    });
    return true;
  }

  // 10. Ivy: Report Action Buttons (Mod-only)
  if (customId === "btn:ivy:report_dismiss") {
    await interaction.update({
      content: `✅ Marked reviewed by <@${userId}>.`,
      components: []
    });
    return true;
  }

  if (customId.startsWith("btn:ivy:report_timeout:")) {
    const targetId = customId.replace("btn:ivy:report_timeout:", "");
    const member = await interaction.guild?.members.fetch(targetId).catch(() => null);
    if (!member) {
      await interaction.reply({ content: "⚠️ Member not found in server.", ephemeral: true });
      return true;
    }
    await member.timeout(10 * 60 * 1000, `Timed out via Ivy report by ${interaction.user.tag}`).catch(() => null);
    await interaction.update({
      content: `🔇 <@${targetId}> timed out for 10 minutes by <@${userId}>.`,
      components: []
    });
    return true;
  }

  if (customId.startsWith("btn:ivy:report_warn:")) {
    const targetId = customId.replace("btn:ivy:report_warn:", "");
    const targetUser = await interaction.client.users.fetch(targetId).catch(() => null);
    if (targetUser) {
      await targetUser.send(
        `⚠️ **Official Warning** from **${interaction.guild?.name ?? "Server"}**: Please follow server rules regarding promotions, spam, and respectful behavior.`
      ).catch(() => null);
    }
    await interaction.update({
      content: `⚠️ Warning sent to <@${targetId}> by <@${userId}>.`,
      components: []
    });
    return true;
  }

  if (customId.startsWith("btn:ivy:report_kick:")) {
    const targetId = customId.replace("btn:ivy:report_kick:", "");
    const member = await interaction.guild?.members.fetch(targetId).catch(() => null);
    if (!member) {
      await interaction.reply({ content: "⚠️ Member not found in server.", ephemeral: true });
      return true;
    }
    if (!member.kickable) {
      await interaction.reply({ content: "⚠️ Cannot kick this member (missing permissions or role hierarchy).", ephemeral: true });
      return true;
    }
    await member.kick(`Kicked via Ivy report by ${interaction.user.tag}`).catch(() => null);
    await interaction.update({
      content: `👢 <@${targetId}> was kicked by <@${userId}>.`,
      components: []
    });
    return true;
  }

  if (customId.startsWith("btn:ivy:report_ban:")) {
    const targetId = customId.replace("btn:ivy:report_ban:", "");
    const member = await interaction.guild?.members.fetch(targetId).catch(() => null);
    if (!member) {
      await interaction.reply({ content: "⚠️ Member not found in server.", ephemeral: true });
      return true;
    }
    await member.ban({ reason: `Banned via Ivy report by ${interaction.user.tag}` }).catch(() => null);
    await interaction.update({
      content: `🔨 <@${targetId}> was banned by <@${userId}>.`,
      components: []
    });
    return true;
  }

  // 10. Ivy: Welcome Wave Sticker Button
  if (customId === "wave_welcome") {
    const welcomeMsgId = interaction.message.id;
    const usedBy = welcomeWaveUsers.get(welcomeMsgId);
    if (usedBy?.has(userId)) {
      await interaction.reply({
        content: "👋 You already waved hello to this new member!",
        ephemeral: true
      });
      return true;
    }

    const stickerId = process.env.WELCOME_STICKER_ID?.trim();
    if (!stickerId || stickerId === "YOUR_CUSTOM_STICKER_ID") {
      await interaction.reply({
        content: "⚠️ Welcome sticker is not configured (`WELCOME_STICKER_ID` is missing).",
        ephemeral: true
      });
      return true;
    }

    const channel = interaction.channel;
    if (!channel || channel.isDMBased() || !channel.isSendable()) {
      await interaction.reply({
        content: "⚠️ Unable to send the welcome sticker in this channel.",
        ephemeral: true
      });
      return true;
    }

    const me = interaction.guild?.members.me ?? (await interaction.guild?.members.fetchMe().catch(() => null));
    if (me && !me.permissionsIn(channel).has("SendMessages")) {
      await interaction.reply({
        content: "⚠️ I don't have permission to send messages in this channel.",
        ephemeral: true
      });
      return true;
    }

    try {
      await channel.send({ stickers: [stickerId] });
    } catch (err: any) {
      const code = err?.code;
      if (code === 10060 || code === 50081) {
        await interaction.reply({
          content: "⚠️ The configured welcome sticker is invalid or inaccessible in this server.",
          ephemeral: true
        });
      } else if (code === 50013) {
        await interaction.reply({
          content: "⚠️ I lack permission to send stickers in this channel.",
          ephemeral: true
        });
      } else {
        console.error("Failed to send welcome sticker:", err);
        await interaction.reply({
          content: "⚠️ Could not send the welcome sticker right now.",
          ephemeral: true
        });
      }
      return true;
    }

    const set = usedBy ?? new Set<string>();
    set.add(userId);
    welcomeWaveUsers.set(welcomeMsgId, set);

    await interaction.deferUpdate().catch(() => null);
    return true;
  }

  // 10. Ivy: Welcome Modal
  if (customId === "btn:ivy:welcome_modal") {
    const settings = await getGuildSettings(guildId);
    await interaction.showModal(createWelcomeMessageModal(settings.welcomeMessage ?? undefined, settings.welcomeEmbedColor));
    return true;
  }

  // 11. Ivy: Welcome Test
  if (customId === "btn:ivy:welcome_test") {
    if (!interaction.member) return false;
    const settings = await getGuildSettings(guildId);
    const embed = buildWelcomeEmbed(interaction.member as any, settings);

    await interaction.reply({
      content: "🧪 **Live Welcome Embed Preview:**",
      embeds: [embed],
      files: getWelcomeFiles(),
      ephemeral: true
    });
    return true;
  }

  // 12. Ivy: Toggle Welcome Status
  if (customId === "btn:ivy:welcome_toggle") {
    const settings = await getGuildSettings(guildId);
    await updateGuildSettings(guildId, { welcomeEnabled: !settings.welcomeEnabled });

    const { embed, components } = await buildIvyDashboard(guildId, interaction.guild?.name ?? "Server");
    await interaction.update({ embeds: [embed], components });
    return true;
  }

  // 13. Ivy: Announcement Modal
  if (customId === "btn:ivy:announcement_modal") {
    await interaction.showModal(createAnnouncementModal());
    return true;
  }

  // 14. Ivy: Birthday Modal
  if (customId === "btn:ivy:birthday_modal") {
    await interaction.showModal(createBirthdayModal());
    return true;
  }

  // 14b. Ivy: Moderation Action Buttons (Warn, Timeout, Kick, Ban)
  if (customId.startsWith("btn:ivy:action_")) {
    const parts = customId.split(":");
    const action = parts[3]!;
    const targetUserId = parts[4]!;

    const targetMember = await interaction.guild?.members.fetch(targetUserId).catch(() => null);
    const username = targetMember?.user?.username ?? "Member";

    await interaction.showModal(createModActionModal(action, targetUserId, username));
    return true;
  }

  // 14c. Ivy: Toggle Anti-Spam Button
  if (customId === "btn:ivy:toggle_antispam") {
    const settings = await getGuildSettings(guildId);
    const updated = await updateGuildSettings(guildId, { antiSpamEnabled: !settings.antiSpamEnabled });

    const modEmbed = new EmbedBuilder()
      .setColor(THEME.PRIMARY)
      .setTitle("🛡️ Ivy Staff Moderation & Anti-Spam Hub")
      .setDescription(
        `>>> **Active Server Protection Settings:**\n` +
        `• **Anti-Spam Filter:** ${updated.antiSpamEnabled ? "🟢 `Active`" : "🔴 `Disabled`"}\n` +
        `• **Max Duplicate Messages:** \`${updated.maxDuplicates}\` messages\n` +
        `• **Action on Violation:** \`${updated.spamAction.toUpperCase()}\` (${updated.timeoutDurationMinutes}m)\n` +
        `• **Block Unauthorized Discord Invites:** ${updated.blockInvites ? "🟢 `Yes`" : "🔴 `No`"}\n\n` +
        `*Choose a member from the dropdown below to immediately issue a **Warning**, **Timeout**, **Kick**, or **Ban** with pop-up confirmation forms.*`
      )
      .setFooter({ text: "Ivy Moderation Suite • Safe & focused community standards" })
      .setTimestamp();

    const userPicker = new UserSelectMenuBuilder()
      .setCustomId("menu:ivy:mod_user_pick")
      .setPlaceholder("🎯 Choose a Member to Moderate (Warn, Timeout, Kick, Ban)...");

    const actionRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("btn:ivy:toggle_antispam")
        .setLabel(updated.antiSpamEnabled ? "🛡️ Anti-Spam: Active" : "🛡️ Anti-Spam: Disabled")
        .setStyle(updated.antiSpamEnabled ? ButtonStyle.Success : ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId("btn:jump:ivy")
        .setLabel("⬅️ Back to Ivy Hub")
        .setStyle(ButtonStyle.Secondary)
    );

    await interaction.update({
      embeds: [modEmbed],
      components: [
        new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(userPicker),
        actionRow
      ]
    });
    return true;
  }

  // 14d. Ivy: Return to Moderation Overview
  if (customId === "btn:ivy:nav_moderation") {
    const settings = await getGuildSettings(guildId);
    const modEmbed = new EmbedBuilder()
      .setColor(THEME.PRIMARY)
      .setTitle("🛡️ Ivy Staff Moderation & Anti-Spam Hub")
      .setDescription(
        `>>> **Active Server Protection Settings:**\n` +
        `• **Anti-Spam Filter:** ${settings.antiSpamEnabled ? "🟢 `Active`" : "🔴 `Disabled`"}\n` +
        `• **Max Duplicate Messages:** \`${settings.maxDuplicates}\` messages\n` +
        `• **Action on Violation:** \`${settings.spamAction.toUpperCase()}\` (${settings.timeoutDurationMinutes}m)\n` +
        `• **Block Unauthorized Discord Invites:** ${settings.blockInvites ? "🟢 `Yes`" : "🔴 `No`"}\n\n` +
        `*Choose a member from the dropdown below to immediately issue a **Warning**, **Timeout**, **Kick**, or **Ban** with pop-up confirmation forms.*`
      )
      .setFooter({ text: "Ivy Moderation Suite • Safe & focused community standards" })
      .setTimestamp();

    const userPicker = new UserSelectMenuBuilder()
      .setCustomId("menu:ivy:mod_user_pick")
      .setPlaceholder("🎯 Choose a Member to Moderate (Warn, Timeout, Kick, Ban)...");

    const actionRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("btn:ivy:toggle_antispam")
        .setLabel(settings.antiSpamEnabled ? "🛡️ Anti-Spam: Active" : "🛡️ Anti-Spam: Disabled")
        .setStyle(settings.antiSpamEnabled ? ButtonStyle.Success : ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId("btn:jump:ivy")
        .setLabel("⬅️ Back to Ivy Hub")
        .setStyle(ButtonStyle.Secondary)
    );

    await interaction.update({
      embeds: [modEmbed],
      components: [
        new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(userPicker),
        actionRow
      ]
    });
    return true;
  }

  // 15. Jax: Play / Pause
  if (customId === "btn:jax:pause_resume") {
    const player = activeGuildPlayers.get(guildId);
    if (!player) {
      await interaction.reply({
        content: "⚠️ Jax is not currently active in a voice channel. Pick a focus genre from the dropdown!",
        ephemeral: true
      });
      return true;
    }

    try {
      player.player.unpause();
    } catch {
      player.player.pause();
    }

    const { embed, components } = buildJaxDashboard(guildId);
    await interaction.update({ embeds: [embed], components });
    return true;
  }

  // 16. Jax: Skip
  if (customId === "btn:jax:skip") {
    const player = activeGuildPlayers.get(guildId);
    if (!player) {
      await interaction.reply({ content: "⚠️ No audio currently playing.", ephemeral: true });
      return true;
    }

    playNextTrack(guildId);
    const { embed, components } = buildJaxDashboard(guildId);
    await interaction.update({ embeds: [embed], components });
    return true;
  }

  // 17. Jax: Loop Toggle
  if (customId === "btn:jax:loop") {
    const player = activeGuildPlayers.get(guildId);
    if (!player) {
      await interaction.reply({ content: "⚠️ No audio currently playing.", ephemeral: true });
      return true;
    }

    player.isLooping = !player.isLooping;
    const { embed, components } = buildJaxDashboard(guildId);
    await interaction.update({ embeds: [embed], components });
    return true;
  }

  // 18. Jax: Stop & Disconnect
  if (customId === "btn:jax:stop") {
    stopMusic(guildId);
    const { embed, components } = buildJaxDashboard(guildId);
    await interaction.update({ embeds: [embed], components });

    await interaction.followUp({ content: "⏹️ Jax stopped playback and disconnected.", ephemeral: true });
    return true;
  }

  // 19. Jax: Volume Presets
  if (customId.startsWith("btn:jax:vol_") && customId !== "btn:jax:vol_custom") {
    const vol = parseInt(customId.replace("btn:jax:vol_", ""), 10);
    const player = activeGuildPlayers.get(guildId);
    if (player) {
      player.volume = vol;
    }
    await updateGuildSettings(guildId, { musicDefaultVolume: vol });

    const { embed, components } = buildJaxDashboard(guildId);
    await interaction.update({ embeds: [embed], components });
    return true;
  }

  // 20. Jax: Custom Volume Modal
  if (customId === "btn:jax:vol_custom") {
    const player = activeGuildPlayers.get(guildId);
    await interaction.showModal(createMusicVolumeModal(player?.volume ?? 70));
    return true;
  }

  return false;
}
