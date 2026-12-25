import {
  type AnySelectMenuInteraction,
  type GuildMember,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  ChannelSelectMenuBuilder,
  ChannelType,
  UserSelectMenuBuilder,
  MessageFlags,
  type MessageActionRowComponentBuilder
} from "discord.js";
import { completeTask, getUserTasks, deleteTask, editTask } from "../modules/tasks/taskService.js";
import { cancelReminder } from "../modules/reminders/reminderService.js";
import { getUserProfile } from "../modules/users/userService.js";
import { startTaskTimer } from "../bots/enzo/modules/taskTimerService.js";
import { updateGuildSettings, getGuildSettings } from "../services/guildService.js";
import { createTaskAddModal, createTaskEditModal, createDraftCustomTimerModal, createDraftCustomDateModal, createAnnouncementModal, createBirthdayModal } from "../ui/modals/allModals.js";
import { prisma } from "../database/prisma.js";
import { buildEnzoDashboard, upsertPublicTaskBoard, buildTaskEditCard, buildAddTasksDraftCard, draftTaskSessions } from "../ui/dashboards/enzoDashboard.js";
import { buildPersonalNightCheckinCard } from "../modules/checkins/nightCheckinScheduler.js";
import { toggleCheckinTaskStatus } from "../modules/checkins/checkinService.js";
import { buildIvyDashboard } from "../ui/dashboards/ivyDashboard.js";
import { buildJaxDashboard } from "../ui/dashboards/jaxDashboard.js";
import { getOrCreatePlayer, playNextTrack, FOCUS_PRESETS, resolveVoiceChannelForMember } from "../bots/jax/modules/musicService.js";
import { TEMPLATES } from "../bots/ivy/modules/instructionTemplates.js";
import { publishOrUpdateInstruction } from "../bots/ivy/modules/instructionService.js";
import { THEME } from "../utils/theme.js";
import { isModManager, IVY_ACCESS_DENIED_MESSAGE } from "../utils/permissions.js";

export async function handleSelectMenuInteraction(interaction: AnySelectMenuInteraction): Promise<boolean> {
  const customId = interaction.customId;
  const userId = interaction.user.id;
  const guildId = interaction.guildId!;

  // Strict mod-manager check for Ivy select menus
  if (customId.startsWith("menu:ivy:")) {
    if (!isModManager(interaction.member as any)) {
      await interaction.reply({
        content: IVY_ACCESS_DENIED_MESSAGE,
        ephemeral: true
      });
      return true;
    }
  }

  // 1. Master Menu Navigation
  if (customId === "menu:master:bot_select" && interaction.isStringSelectMenu()) {
    const selected = interaction.values[0];

    if (selected === "open_enzo") {
      await interaction.deferUpdate();
      const { components, files } = await buildEnzoDashboard(userId, interaction.user.username);
      await interaction.editReply({ components, files });
      return true;
    }

    if (selected === "open_ivy") {
      if (!isModManager(interaction.member as any)) {
        await interaction.reply({
          content: IVY_ACCESS_DENIED_MESSAGE,
          ephemeral: true
        });
        return true;
      }
      const { embed, components } = await buildIvyDashboard(guildId, interaction.guild?.name ?? "Server");
      await interaction.update({ embeds: [embed], components });
      return true;
    }

    if (selected === "open_jax") {
      const { embed, components } = buildJaxDashboard(guildId);
      await interaction.update({ embeds: [embed], components });
      return true;
    }
    return true;
  }

  // Enzo: Select Priority from Dropdown -> Immediately Shows Pop-up Modal!
  if (customId === "menu:enzo:select_priority_for_task" && interaction.isStringSelectMenu()) {
    const selectedPriority = interaction.values[0] || "Medium";
    await interaction.showModal(createTaskAddModal(selectedPriority));
    return true;
  }

  // Enzo: Draft Select Task Row
  if (customId.startsWith("menu:enzo:draft_select_task:") && interaction.isStringSelectMenu()) {
    const ownerId = customId.split(":")[3];
    if (ownerId && userId !== ownerId) {
      await interaction.reply({ content: "🔒 Only the task owner can modify this draft.", ephemeral: true });
      return true;
    }
    const idx = parseInt(interaction.values[0] ?? "0", 10);
    const session = draftTaskSessions.get(userId);
    if (session && !isNaN(idx) && session.tasks[idx]) {
      session.selectedIndex = idx;
    }
    const { embed, components, files } = buildAddTasksDraftCard(userId, interaction.user.username);
    await interaction.update({ embeds: [embed], components, files });
    return true;
  }

  // Enzo: Draft Task Timer Dropdown
  if (customId.startsWith("menu:enzo:draft_timer:") && interaction.isStringSelectMenu()) {
    const ownerId = customId.split(":")[3];
    if (ownerId && userId !== ownerId) {
      await interaction.reply({ content: "🔒 Only the task owner can modify this draft.", ephemeral: true });
      return true;
    }
    const session = draftTaskSessions.get(userId);
    const task = session?.tasks[session.selectedIndex];
    if (!session || !task) {
      await interaction.reply({ content: "⚠️ Draft task not found.", ephemeral: true });
      return true;
    }
    const val = interaction.values[0] ?? "none";
    if (val === "custom") {
      await interaction.showModal(createDraftCustomTimerModal(session.selectedIndex));
      return true;
    }
    task.estimatedMinutes = val === "none" ? null : parseInt(val, 10);
    const { embed, components, files } = buildAddTasksDraftCard(userId, interaction.user.username);
    await interaction.update({ embeds: [embed], components, files });
    return true;
  }

  // Enzo: Draft Task Deadline Dropdown
  if (customId.startsWith("menu:enzo:draft_deadline:") && interaction.isStringSelectMenu()) {
    const ownerId = customId.split(":")[3];
    if (ownerId && userId !== ownerId) {
      await interaction.reply({ content: "🔒 Only the task owner can modify this draft.", ephemeral: true });
      return true;
    }
    const session = draftTaskSessions.get(userId);
    const task = session?.tasks[session.selectedIndex];
    if (!session || !task) {
      await interaction.reply({ content: "⚠️ Draft task not found.", ephemeral: true });
      return true;
    }
    const val = interaction.values[0] ?? "none";
    if (val === "custom") {
      await interaction.showModal(createDraftCustomDateModal(session.selectedIndex));
      return true;
    }
    const profile = await getUserProfile(userId);
    const tz = profile.timezone || "Asia/Kolkata";
    const endOfLocalDay = (offsetDays: number): Date => {
      const ref = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
      const ymd = new Intl.DateTimeFormat("en-CA", {
        timeZone: tz,
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).format(ref);
      const [y, m, d] = ymd.split("-").map(Number);
      const tzOffsetMs =
        new Date(ref.toLocaleString("en-US", { timeZone: tz })).getTime() -
        new Date(ref.toLocaleString("en-US", { timeZone: "UTC" })).getTime();
      return new Date(Date.UTC(y!, m! - 1, d!, 23, 59, 0) - tzOffsetMs);
    };

    if (val === "none") {
      task.deadline = null;
      task.deadlineLabel = "No deadline";
    } else if (val === "today") {
      task.deadline = endOfLocalDay(0);
      task.deadlineLabel = "Today";
    } else if (val === "tomorrow") {
      task.deadline = endOfLocalDay(1);
      task.deadlineLabel = "Tomorrow";
    } else if (val === "2d") {
      task.deadline = endOfLocalDay(2);
      task.deadlineLabel = "In 2 days";
    } else if (val === "3d") {
      task.deadline = endOfLocalDay(3);
      task.deadlineLabel = "In 3 days";
    }
    const { embed, components, files } = buildAddTasksDraftCard(userId, interaction.user.username);
    await interaction.update({ embeds: [embed], components, files });
    return true;
  }

  // Enzo: Draft Task Priority & Default Priority Dropdown
  if (customId.startsWith("menu:enzo:draft_priority:") && interaction.isStringSelectMenu()) {
    const ownerId = customId.split(":")[3];
    if (ownerId && userId !== ownerId) {
      await interaction.reply({ content: "🔒 Only the task owner can modify this draft.", ephemeral: true });
      return true;
    }
    const session = draftTaskSessions.get(userId);
    if (!session) {
      await interaction.reply({ content: "⚠️ Draft session expired.", ephemeral: true });
      return true;
    }
    const val = interaction.values[0] ?? "task:Medium";
    if (val.startsWith("default:")) {
      const newDefault = val.replace("default:", "");
      session.defaultPriority = newDefault;
      for (const t of session.tasks) {
        if (!t.priorityManuallySet) {
          t.priority = newDefault;
        }
      }
    } else if (val.startsWith("task:")) {
      const task = session.tasks[session.selectedIndex];
      if (task) {
        task.priority = val.replace("task:", "");
        task.priorityManuallySet = true;
      }
    }
    const { embed, components, files } = buildAddTasksDraftCard(userId, interaction.user.username);
    await interaction.update({ embeds: [embed], components, files });
    return true;
  }

  // 2a. Enzo: Personal Night Check-In Task Toggle
  if (customId.startsWith("menu:enzo:night_toggle:") && interaction.isStringSelectMenu()) {
    const ownerId = customId.split(":")[3];
    if (ownerId && userId !== ownerId) {
      await interaction.reply({ content: "🔒 Only the check-in owner can update these tasks.", ephemeral: true });
      return true;
    }
    await interaction.deferUpdate();
    for (const val of interaction.values) {
      const taskId = parseInt(val, 10);
      if (!isNaN(taskId)) {
        await toggleCheckinTaskStatus(taskId, userId);
      }
    }
    const { embed, components, files } = await buildPersonalNightCheckinCard(userId, interaction.user.username);
    await interaction.editReply({ embeds: [embed], components, files });
    return true;
  }

  // 2. Enzo: Task Checklist Toggles
  if (customId.startsWith("menu:enzo:checklist:") && interaction.isStringSelectMenu()) {
    const ownerId = customId.replace("menu:enzo:checklist:", "");
    if (ownerId && interaction.user.id !== ownerId) {
      await interaction.reply({
        content: "⚠️ You cannot interact with another member's checklist! Run `/enzo` to manage your own tasks.",
        ephemeral: true
      });
      return true;
    }

    await interaction.deferUpdate();

    const completedIds: number[] = [];
    for (const val of interaction.values) {
      const taskId = parseInt(val, 10);
      if (!isNaN(taskId)) {
        const res = await completeTask(taskId, userId);
        if (res) completedIds.push(taskId);
      }
    }

    // Refresh and re-render the dashboard
    const { components, files } = await buildEnzoDashboard(userId, interaction.user.username);
    await interaction.editReply({ content: null, embeds: [], components, files, flags: MessageFlags.IsComponentsV2 });

    if (completedIds.length > 0) {
      await interaction.followUp({
        content: `🎉 Checked off **${completedIds.length}** task(s): ${completedIds.map(id => `\`#${id}\``).join(", ")}! Streak recorded 🔥`,
        ephemeral: true
      });
    }
    return true;
  }

  // Enzo: Cancel Reminder from /remind picker
  if (customId === "menu:enzo:remind_cancel_select" && interaction.isStringSelectMenu()) {
    const id = parseInt(interaction.values[0] ?? "", 10);
    const deleted = !isNaN(id) ? await cancelReminder(id, userId) : null;
    await interaction.update({
      content: deleted
        ? `🗑️ Cancelled reminder **#${deleted.id}: ${deleted.message}**. Click **🔄 Refresh** on your Reminders window to update the list.`
        : `⚠️ Reminder #${id} was not found.`,
      components: []
    });
    return true;
  }

  // 3. Enzo: Select Task to Start Timer
  if (customId === "menu:enzo:timer_select_task" && interaction.isStringSelectMenu()) {
    await interaction.deferUpdate();
    const taskId = parseInt(interaction.values[0]!, 10);
    const res = await startTaskTimer({
      userId,
      taskId,
      guildId,
      channelId: interaction.channelId,
      client: interaction.client,
      ephemeralFollowUp: opts => interaction.followUp(opts)
    });

    if (!res.success) {
      await interaction.followUp({
        content: `⚠️ ${res.error}`,
        ephemeral: true
      });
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

    await interaction.editReply({
      content: `⏱️ Timer started for task **#${taskId}: ${res.task?.title}**! Estimated target: \`${res.task?.estimatedMinutes ?? 0}m\`.`,
      components: []
    });
    return true;
  }

  // Enzo: Pick Task to Edit -> Displays Task Edit Card with 1-Click Priority Dropdown!
  if (customId === "menu:enzo:task_edit_pick" && interaction.isStringSelectMenu()) {
    const taskId = parseInt(interaction.values[0]!, 10);
    const task = await prisma.task.findFirst({
      where: { id: taskId, userId }
    });

    if (!task) {
      await interaction.reply({
        content: `⚠️ Task #${taskId} was not found on your account.`,
        ephemeral: true
      });
      return true;
    }

    const { embed, components } = buildTaskEditCard(task);
    await interaction.update({ embeds: [embed], components });
    return true;
  }

  // Enzo: 1-Click Priority Dropdown on Task Edit Card
  if (customId.startsWith("menu:enzo:task_priority_change:") && interaction.isStringSelectMenu()) {
    const taskId = parseInt(customId.replace("menu:enzo:task_priority_change:", ""), 10);
    const newPriority = interaction.values[0] || "Medium";

    await editTask(taskId, userId, { priority: newPriority });
    const updated = await prisma.task.findFirst({
      where: { id: taskId, userId }
    });

    if (updated) {
      const { embed, components } = buildTaskEditCard(updated);
      await interaction.update({ embeds: [embed], components });
      await interaction.followUp({
        content: `🎯 Priority for Task **#${taskId}** changed to **${newPriority}**!`,
        ephemeral: true
      });
    }
    return true;
  }

  // Enzo: Complete Task from 100% Timer Finished Picker
  if (customId === "menu:enzo:complete_task_select" && interaction.isStringSelectMenu()) {
    const taskId = parseInt(interaction.values[0]!, 10);
    const completed = await completeTask(taskId, userId);

    if (completed) {
      await interaction.update({
        content: `🎉 **Task #${taskId}: ${completed.task.title}** marked as **COMPLETED**! 🏆 Streak updated.`,
        components: []
      });
    } else {
      await interaction.reply({
        content: `⚠️ Task #${taskId} could not be marked complete.`,
        ephemeral: true
      });
    }
    return true;
  }

  // Enzo: Pick Task to Delete -> Deletes and refreshes dashboard!
  if (customId === "menu:enzo:task_delete_pick" && interaction.isStringSelectMenu()) {
    const taskId = parseInt(interaction.values[0]!, 10);
    const deleted = await deleteTask(taskId, userId);

    if (!deleted) {
      await interaction.reply({
        content: `⚠️ Task #${taskId} could not be deleted or was not found.`,
        ephemeral: true
      });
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

  // 4. Ivy: Channel Picker for Welcome
  if (customId === "menu:ivy:welcome_channel_pick" && interaction.isChannelSelectMenu()) {
    const channelId = interaction.values[0]!;
    await updateGuildSettings(guildId, {
      welcomeChannel: channelId,
      welcomeEnabled: true
    });

    const { embed, components } = await buildIvyDashboard(guildId, interaction.guild?.name ?? "Server");
    await interaction.update({ embeds: [embed], components });

    await interaction.followUp({
      content: `✅ Welcome channel successfully set to <#${channelId}> and enabled!`,
      ephemeral: true
    });
    return true;
  }

  // 5. Ivy: Role Picker for Auto-Role
  if (customId === "menu:ivy:welcome_role_pick" && interaction.isRoleSelectMenu()) {
    const roleId = interaction.values[0]!;

    if (roleId === guildId) {
      await interaction.reply({
        content: "⚠️ The `@everyone` role cannot be assigned as an auto-role. Please select a created member role (e.g. `@Member`).",
        ephemeral: true
      });
      return true;
    }

    await updateGuildSettings(guildId, {
      welcomeRoleId: roleId
    });

    const { embed, components } = await buildIvyDashboard(guildId, interaction.guild?.name ?? "Server");
    await interaction.update({ embeds: [embed], components });

    await interaction.followUp({
      content: `🎭 Auto-role for new members set to <@&${roleId}>!`,
      ephemeral: true
    });
    return true;
  }

  // 6. Ivy: Section Selector
  if (customId === "menu:ivy:section_select" && interaction.isStringSelectMenu()) {
    const section = interaction.values[0];

    if (section === "section_instructions") {
      const templateMenu = new StringSelectMenuBuilder()
        .setCustomId("menu:ivy:instruction_template_pick")
        .setPlaceholder("📜 Choose an Bizzies Instruction Template to Post...")
        .addOptions(
          new StringSelectMenuOptionBuilder().setLabel("Rules Guidelines (#rules)").setValue("RULES").setEmoji("📜"),
          new StringSelectMenuOptionBuilder().setLabel("Welcome Roadmap (#welcome)").setValue("WELCOME").setEmoji("👋"),
          new StringSelectMenuOptionBuilder().setLabel("Introductions Format (#introductions)").setValue("INTRODUCTIONS").setEmoji("🤝"),
          new StringSelectMenuOptionBuilder().setLabel("Weekly Goals Framework (#weekly-goals)").setValue("WEEKLY_GOALS").setEmoji("🎯"),
          new StringSelectMenuOptionBuilder().setLabel("12-Week Year Goals (#12-week-year-goals)").setValue("TWELVE_WEEK_YEAR").setEmoji("📅")
        );

      const backRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new ButtonBuilder().setCustomId("btn:jump:ivy").setLabel("⬅️ Back to Ivy Hub").setStyle(ButtonStyle.Secondary)
      );

      await interaction.update({
        content: "### 📜 Channel Instructions & Official Bizzies Templates\nSelect a template below to publish or pin:",
        embeds: [],
        components: [
          new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(templateMenu),
          backRow
        ]
      });
      return true;
    }

    if (section === "section_announcements") {
      await interaction.showModal(createAnnouncementModal());
      return true;
    }

    if (section === "section_birthday") {
      await interaction.showModal(createBirthdayModal());
      return true;
    }

    if (section === "section_moderation") {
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

    if (section === "section_welcome") {
      const { embed, components } = await buildIvyDashboard(guildId, interaction.guild?.name ?? "Server");
      await interaction.update({ embeds: [embed], components });
      return true;
    }

    return true;
  }

  // 6b. Ivy: Pick Destination Channel for Instruction Template
  if (customId === "menu:ivy:instruction_template_pick" && interaction.isStringSelectMenu()) {
    const templateType = interaction.values[0]!;

    const channelPicker = new ChannelSelectMenuBuilder()
      .setCustomId(`menu:ivy:instruction_channel_pick:${templateType}`)
      .setPlaceholder(`📍 Select Target Channel to post ${templateType}...`)
      .addChannelTypes(ChannelType.GuildText);

    const backRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder().setCustomId("btn:jump:ivy").setLabel("⬅️ Back to Ivy Hub").setStyle(ButtonStyle.Secondary)
    );

    await interaction.update({
      content: `### 📌 Post Template: \`${templateType}\`\nSelect which text channel you want Ivy to publish and pin this instruction to:`,
      components: [
        new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(channelPicker),
        backRow
      ]
    });
    return true;
  }

  // 6c. Ivy: Publish and Pin Instruction in Target Channel
  if (customId.startsWith("menu:ivy:instruction_channel_pick:") && interaction.isChannelSelectMenu()) {
    const templateType = customId.split(":")[3] as any;
    const channelId = interaction.values[0]!;

    const res = await publishOrUpdateInstruction({
      client: interaction.client,
      guildId,
      channelId,
      templateType
    });

    if (res.success) {
      await interaction.update({
        content: `✅ **Success!** Ivy has published and pinned the **${templateType}** template into <#${channelId}>! 📌`,
        components: [
          new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
            new ButtonBuilder().setCustomId("btn:jump:ivy").setLabel("⬅️ Back to Ivy Hub").setStyle(ButtonStyle.Secondary)
          )
        ]
      });
    } else {
      await interaction.reply({
        content: `⚠️ Failed to post instruction: ${res.error}`,
        ephemeral: true
      });
    }
    return true;
  }

  // 6d. Ivy: Pick Member for Moderation Action Panel
  if (customId === "menu:ivy:mod_user_pick" && interaction.isUserSelectMenu()) {
    const targetUserId = interaction.values[0]!;
    const targetMember = await interaction.guild?.members.fetch(targetUserId).catch(() => null);

    if (!targetMember) {
      await interaction.reply({ content: "⚠️ Selected member could not be found in this server.", ephemeral: true });
      return true;
    }

    const warningCount = await prisma.warning.count({
      where: { guildId, userId: targetUserId }
    });

    const isTimedOut = targetMember.isCommunicationDisabled();

    const targetEmbed = new EmbedBuilder()
      .setColor(THEME.WARNING)
      .setTitle(`🛡️ Staff Action Panel • ${targetMember.user.tag}`)
      .setThumbnail(targetMember.user.displayAvatarURL())
      .setDescription(
        `>>> 👤 **Member:** <@${targetUserId}> (\`${targetUserId}\`)\n` +
        `🗓️ **Joined Server:** <t:${Math.floor((targetMember.joinedTimestamp ?? Date.now()) / 1000)}:R>\n` +
        `⚠️ **Recorded Warnings:** \`${warningCount}\` warnings\n` +
        `⏳ **Current Status:** ${isTimedOut ? "🔴 `Timed Out`" : "🟢 `Normal`"}\n\n` +
        `*Click an action button below to open a pop-up confirmation modal:*`
      )
      .setFooter({ text: "Ivy Moderation System • All actions logged in SQLite" })
      .setTimestamp();

    const actionRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:ivy:action_warn:${targetUserId}`)
        .setLabel("⚠️ Issue Warning")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`btn:ivy:action_timeout:${targetUserId}`)
        .setLabel("⏳ Timeout")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`btn:ivy:action_kick:${targetUserId}`)
        .setLabel("👢 Kick")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`btn:ivy:action_ban:${targetUserId}`)
        .setLabel("🔨 Ban")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId("btn:ivy:nav_moderation")
        .setLabel("⬅️ Back")
        .setStyle(ButtonStyle.Secondary)
    );

    await interaction.update({ embeds: [targetEmbed], components: [actionRow] });
    return true;
  }

  // 7. Jax: Genre Selection (Play Focus Beats)
  if (customId === "menu:jax:select_genre" && interaction.isStringSelectMenu()) {
    const member = interaction.member as GuildMember;
    const voiceChannel = await resolveVoiceChannelForMember(interaction.guild!, member);

    if (!voiceChannel) {
      await interaction.reply({
        content: "⚠️ No voice channel found on this server! Please create or join a voice channel (e.g. `#focus-with-music`) for Jax to join.",
        ephemeral: true
      });
      return true;
    }

    const genre = interaction.values[0]!;
    const preset = FOCUS_PRESETS[genre];

    if (!preset) {
      await interaction.reply({ content: "⚠️ Selected focus category is not available.", ephemeral: true });
      return true;
    }

    const player = getOrCreatePlayer(voiceChannel, interaction.channel ?? undefined);

    // Clear and enqueue new preset tracks
    player.queue = [];
    for (const track of preset.tracks) {
      player.queue.push({ ...track, addedBy: member.id });
    }

    playNextTrack(guildId);

    const { embed, components } = buildJaxDashboard(guildId);
    await interaction.update({ embeds: [embed], components });

    const isAutoJoined = !member?.voice?.channel;
    const note = isAutoJoined
      ? `🎶 Jax joined **<#${voiceChannel.id}>** and started **${preset.icon} ${preset.name}**!\n👉 **Click <#${voiceChannel.id}> to hop into the voice channel and listen along!**`
      : `🎶 Jax joined **<#${voiceChannel.id}>** and started **${preset.icon} ${preset.name}**!`;

    await interaction.followUp({
      content: note,
      ephemeral: true
    });
    return true;
  }

  return false;
}
