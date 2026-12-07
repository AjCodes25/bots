import {
  type ModalSubmitInteraction,
  EmbedBuilder,
  type TextChannel,
  PermissionFlagsBits
} from "discord.js";
import {
  createTask,
  editTask,
  parseDeadlineInput,
  parseDurationInput,
  normalizePriority,
  parseBulkTaskLines,
  formatCategory,
  formatPriority
} from "../modules/tasks/taskService.js";
import { saveNightCheckin } from "../modules/checkins/checkinService.js";
import { recordDailyTaskActivity } from "../modules/users/userService.js";
import { updateGuildSettings, getGuildSettings } from "../services/guildService.js";
import { setMemberBirthday } from "../bots/ivy/modules/birthdayService.js";
import { publishOrUpdateInstruction } from "../bots/ivy/modules/instructionService.js";
import { activeGuildPlayers } from "../bots/jax/modules/musicService.js";
import { startStudySession } from "../modules/study/studyService.js";
import { buildEnzoDashboard, buildPomodoroStartedCard, buildAddTasksDraftCard, draftTaskSessions } from "../ui/dashboards/enzoDashboard.js";
import { buildIvyDashboard } from "../ui/dashboards/ivyDashboard.js";
import { buildJaxDashboard } from "../ui/dashboards/jaxDashboard.js";
import { prisma } from "../database/prisma.js";
import { THEME } from "../utils/theme.js";
import { isModManager, IVY_ACCESS_DENIED_MESSAGE } from "../utils/permissions.js";

export async function handleModalInteraction(interaction: ModalSubmitInteraction): Promise<boolean> {
  const customId = interaction.customId;
  const userId = interaction.user.id;
  const guildId = interaction.guildId;

  // Strict mod-manager check for Ivy modals
  if (customId.startsWith("modal:ivy:")) {
    if (!isModManager(interaction.member as any)) {
      await interaction.reply({
        content: IVY_ACCESS_DENIED_MESSAGE,
        ephemeral: true
      });
      return true;
    }
  }

  // 1. Enzo: Add Task(s) (Supports single or multi-line bulk add)
  if (customId.startsWith("modal:enzo:task_add") || customId === "modal_task_add") {
    const rawTasks = interaction.fields.fields.has("task_title")
      ? interaction.fields.getTextInputValue("task_title")
      : interaction.fields.getTextInputValue("modal_task_title");
    const deadlineStr = interaction.fields.fields.has("task_deadline")
      ? interaction.fields.getTextInputValue("task_deadline")
      : (interaction.fields.fields.has("modal_task_deadline") ? interaction.fields.getTextInputValue("modal_task_deadline") : "");
    const priorityFromId = customId.split(":")[3];
    const rawPriority = interaction.fields.fields.has("task_priority")
      ? interaction.fields.getTextInputValue("task_priority")
      : (interaction.fields.fields.has("modal_task_priority") ? interaction.fields.getTextInputValue("modal_task_priority") : priorityFromId);
    const priority = normalizePriority(rawPriority, priorityFromId || "Medium");
    const notes = interaction.fields.fields.has("task_notes")
      ? interaction.fields.getTextInputValue("task_notes").trim() || undefined
      : (interaction.fields.fields.has("modal_task_notes") ? interaction.fields.getTextInputValue("modal_task_notes").trim() || undefined : undefined);
    const durationStr = interaction.fields.fields.has("task_duration")
      ? interaction.fields.getTextInputValue("task_duration")
      : "";

    const defaultDeadline = deadlineStr.trim() ? parseDeadlineInput(deadlineStr) : null;
    const defaultMinutes = durationStr.trim() ? parseDurationInput(durationStr) : null;

    const parsedTasks = parseBulkTaskLines(rawTasks, {
      priority,
      estimatedMinutes: defaultMinutes,
      deadline: defaultDeadline
    });

    if (parsedTasks.length === 0) {
      await interaction.reply({
        content: "⚠️ Please enter at least one valid task.",
        ephemeral: true
      });
      return true;
    }

    const isAppend = customId.split(":")[4] === "append";
    const deadlineLabel = deadlineStr.trim() ? deadlineStr.trim() : "No deadline";

    const newDraftItems = parsedTasks.map(item => ({
      title: item.title,
      estimatedMinutes: item.estimatedMinutes,
      timerLabel: item.estimatedMinutes ? `${item.estimatedMinutes}m` : "No timer",
      deadline: item.deadline,
      deadlineLabel,
      priority: item.priority,
      priorityExplicit: false
    }));

    const existing = draftTaskSessions.get(userId);
    if (isAppend && existing) {
      existing.tasks.push(...newDraftItems);
    } else {
      draftTaskSessions.set(userId, {
        defaultPriority: priority,
        selectedIndex: 0,
        tasks: newDraftItems
      });
    }

    const { embed, components, files } = buildAddTasksDraftCard(userId, interaction.user.username);

    if (isAppend && interaction.isFromMessage()) {
      await interaction.deferUpdate();
      await interaction.editReply({ embeds: [embed], components, files });
      return true;
    }

    await interaction.reply({
      embeds: [embed],
      components,
      files,
      ephemeral: true
    });
    return true;
  }

  // 1a. Enzo: Draft Task Name / Custom Timer / Custom Deadline
  if (customId.startsWith("modal:enzo:draft_name:")) {
    const index = parseInt(customId.split(":")[3] ?? "", 10);
    const session = draftTaskSessions.get(userId);
    const task = !isNaN(index) ? session?.tasks[index] : undefined;
    if (!session || !task) {
      await interaction.reply({ content: "⚠️ Draft task no longer exists.", ephemeral: true });
      return true;
    }

    const title = interaction.fields.getTextInputValue("draft_title").trim();
    if (!title) {
      await interaction.reply({ content: "⚠️ Task name cannot be empty.", ephemeral: true });
      return true;
    }

    task.title = title;
    const { embed, components, files } = buildAddTasksDraftCard(userId, interaction.user.username);
    if (interaction.isFromMessage()) {
      await interaction.deferUpdate();
      await interaction.editReply({ embeds: [embed], components, files });
    } else {
      await interaction.reply({ embeds: [embed], components, files, ephemeral: true });
    }
    return true;
  }

  if (customId.startsWith("modal:enzo:draft_custom_timer:")) {
    const index = parseInt(customId.split(":")[3] ?? "", 10);
    const session = draftTaskSessions.get(userId);
    const task = !isNaN(index) ? session?.tasks[index] : undefined;
    if (!session || !task) {
      await interaction.reply({ content: "⚠️ Draft task no longer exists.", ephemeral: true });
      return true;
    }

    const raw = interaction.fields.getTextInputValue("draft_timer").trim();
    const mins = parseDurationInput(raw);
    if (!mins) {
      await interaction.reply({ content: "⚠️ Could not understand that duration. Try `20m` or `1h 15m`.", ephemeral: true });
      return true;
    }

    task.estimatedMinutes = mins;
    task.timerLabel = mins >= 60 && mins % 60 === 0 ? `${mins / 60}h` : `${mins}m`;
    const { embed, components, files } = buildAddTasksDraftCard(userId, interaction.user.username);
    if (interaction.isFromMessage()) {
      await interaction.deferUpdate();
      await interaction.editReply({ embeds: [embed], components, files });
    } else {
      await interaction.reply({ embeds: [embed], components, files, ephemeral: true });
    }
    return true;
  }

  if (customId.startsWith("modal:enzo:draft_custom_deadline:")) {
    const index = parseInt(customId.split(":")[3] ?? "", 10);
    const session = draftTaskSessions.get(userId);
    const task = !isNaN(index) ? session?.tasks[index] : undefined;
    if (!session || !task) {
      await interaction.reply({ content: "⚠️ Draft task no longer exists.", ephemeral: true });
      return true;
    }

    const raw = interaction.fields.getTextInputValue("draft_deadline").trim();
    const parsedDate = parseDeadlineInput(raw);
    if (!parsedDate) {
      await interaction.reply({ content: "⚠️ Could not parse that date. Try `2026-12-10` or `5d`.", ephemeral: true });
      return true;
    }

    task.deadline = parsedDate;
    task.deadlineLabel = raw;
    const { embed, components, files } = buildAddTasksDraftCard(userId, interaction.user.username);
    if (interaction.isFromMessage()) {
      await interaction.deferUpdate();
      await interaction.editReply({ embeds: [embed], components, files });
    } else {
      await interaction.reply({ embeds: [embed], components, files, ephemeral: true });
    }
    return true;
  }

  // 1b. Enzo: Edit Task Submission
  if (customId.startsWith("modal:enzo:task_edit:")) {
    const taskId = parseInt(customId.split(":")[3]!, 10);
    const title = interaction.fields.getTextInputValue("edit_task_title");
    const durationStr = interaction.fields.fields.has("edit_task_duration")
      ? interaction.fields.getTextInputValue("edit_task_duration")
      : "";
    const priority = interaction.fields.fields.has("edit_task_priority")
      ? interaction.fields.getTextInputValue("edit_task_priority")
      : undefined;
    const deadlineStr = interaction.fields.fields.has("edit_task_deadline")
      ? interaction.fields.getTextInputValue("edit_task_deadline")
      : "";
    const notes = interaction.fields.fields.has("edit_task_notes")
      ? interaction.fields.getTextInputValue("edit_task_notes")
      : undefined;

    let deadline: Date | null = null;
    if (deadlineStr && deadlineStr.trim()) {
      const parsed = parseDeadlineInput(deadlineStr);
      if (parsed) deadline = parsed;
    }

    let estimatedMinutes: number | null = null;
    if (durationStr) {
      const match = durationStr.match(/(\d+)\s*(m|h)?/i);
      if (match) {
        const val = parseInt(match[1]!, 10);
        const unit = match[2]?.toLowerCase();
        estimatedMinutes = unit === "h" ? val * 60 : val;
      }
    }

    const updated = await editTask(taskId, userId, {
      title,
      priority,
      estimatedMinutes,
      deadline,
      description: notes
    });

    if (!updated) {
      await interaction.reply({
        content: `⚠️ Could not update Task #${taskId}. Task not found.`,
        ephemeral: true
      });
      return true;
    }

    const { embed: dashEmbed, components: dashComponents } = await buildEnzoDashboard(userId, interaction.user.username);

    const embed = new EmbedBuilder()
      .setColor(THEME.SUCCESS)
      .setTitle("✅ Task Updated Successfully")
      .setDescription(
        `>>> 📌 **#${updated.id}: ${updated.title}**\n` +
        `Priority: ${formatPriority(updated.priority)} | Est: \`${updated.estimatedMinutes ?? 0}m\` | Due: ${updated.deadline ? `<t:${Math.floor(updated.deadline.getTime() / 1000)}:R>` : "`None`"}`
      )
      .setTimestamp();

    await interaction.reply({
      content: `🎉 Task **#${taskId}** has been updated! Here is your fresh dashboard:`,
      embeds: [embed, dashEmbed],
      components: dashComponents,
      ephemeral: true
    });
    return true;
  }

  // 2. Enzo: Custom Pomodoro
  if (customId === "modal:enzo:custom_pomodoro") {
    const workStr = interaction.fields.getTextInputValue("pomo_work");
    const breakStr = interaction.fields.getTextInputValue("pomo_break");
    const tag = interaction.fields.getTextInputValue("pomo_tag") || "Custom Focus";

    const workMinutes = Math.max(1, Math.min(180, parseInt(workStr, 10) || 25));
    const breakMinutes = Math.max(1, Math.min(60, parseInt(breakStr, 10) || 5));

    const { endsAt } = startStudySession({
      client: interaction.client,
      userId,
      channelId: interaction.channelId ?? "",
      sessionType: "CUSTOM",
      label: tag,
      durationMinutes: workMinutes
    });

    const { embed, components } = buildPomodoroStartedCard(
      userId,
      interaction.user.username,
      tag,
      workMinutes,
      endsAt,
      breakMinutes
    );

    await interaction.reply({ embeds: [embed], components, ephemeral: true });
    return true;
  }

  // 3. Enzo: Night Check-In
  if (customId === "modal:enzo:night_checkin" || customId === "modal_night_checkin") {
    const wins = interaction.fields.getTextInputValue(customId === "modal:enzo:night_checkin" ? "night_wins" : "checkin_accomplished");
    const friction = interaction.fields.getTextInputValue(customId === "modal:enzo:night_checkin" ? "night_friction" : "checkin_incomplete") || "";
    const tomorrow = interaction.fields.getTextInputValue(customId === "modal:enzo:night_checkin" ? "night_tomorrow" : "checkin_takeaways") || "";

    await saveNightCheckin({
      userId,
      completedSummary: wins,
      incompleteReasons: friction,
      notes: tomorrow
    });

    const streakInfo = await recordDailyTaskActivity(userId);

    const embed = new EmbedBuilder()
      .setColor(THEME.SUCCESS)
      .setAuthor({
        name: `Night Reflection Logged • ${interaction.user.username}`,
        iconURL: interaction.user.displayAvatarURL()
      })
      .setTitle("🌙 Night Check-In Completed!")
      .setDescription(">>> Outstanding accountability! Taking time to reflect builds long-term consistency.")
      .addFields(
        { name: "🏆 Accomplishments & Wins", value: `>>> ${wins.slice(0, 1000)}` },
        { name: "📌 Tomorrow's #1 Focus", value: `>>> ${tomorrow.slice(0, 500) || "None specified"}` },
        { name: "🔥 Current Streak", value: `\`${streakInfo.currentStreak}\` active days`, inline: true }
      )
      .setFooter({ text: "Enzo Productivity Profile • Rest well and recharge!" })
      .setTimestamp();

    await interaction.reply({ embeds: [embed], ephemeral: true });
    return true;
  }

  // 3b. Enzo: Timer Completion Reflection Pop-up
  if (customId === "modal:enzo:session_reflection") {
    const wins = interaction.fields.getTextInputValue("reflection_accomplished");
    const nextSteps = interaction.fields.fields.has("reflection_next")
      ? interaction.fields.getTextInputValue("reflection_next")
      : "";

    await saveNightCheckin({
      userId,
      completedSummary: wins,
      incompleteReasons: null,
      notes: nextSteps
    });

    const streakInfo = await recordDailyTaskActivity(userId);

    const embed = new EmbedBuilder()
      .setColor(THEME.SUCCESS)
      .setTitle("🏆 Focus Reflection Recorded!")
      .setDescription(
        `>>> 🌟 **Great job documenting your focus progress!**\n\n` +
        `📝 **Accomplishments:**\n>>> ${wins.slice(0, 1000)}\n\n` +
        (nextSteps ? `📌 **Next Step:** \`${nextSteps}\`\n\n` : "") +
        `🔥 **Current Streak:** \`${streakInfo.currentStreak}\` active days!`
      )
      .setFooter({ text: "Enzo Productivity Engine • Consistency builds success" })
      .setTimestamp();

    await interaction.reply({ embeds: [embed], ephemeral: true });
    return true;
  }

  // 3c. Enzo: Timer Extension Modal
  if (customId === "modal:enzo:timer_extend") {
    const minsStr = interaction.fields.getTextInputValue("extend_minutes");
    const mins = Math.max(1, Math.min(180, parseInt(minsStr, 10) || 15));

    startStudySession({
      client: interaction.client,
      userId,
      channelId: interaction.channelId ?? "",
      sessionType: "CUSTOM",
      label: `${mins}m Focus Extension`,
      durationMinutes: mins
    });

    const finishTimestamp = Math.floor(Date.now() / 1000) + mins * 60;

    const embed = new EmbedBuilder()
      .setColor(THEME.SUCCESS)
      .setTitle("⏱️ Focus Time Extended!")
      .setDescription(
        `>>> ➕ Added **${mins} minutes** of focus time!\n` +
        `🏁 **Target Finish:** <t:${finishTimestamp}:t> (<t:${finishTimestamp}:R>)\n\n` +
        `*Enzo will ring the completion bell when your extension is finished.*`
      )
      .setFooter({ text: "Enzo Focus Engine • Keep crushing it!" })
      .setTimestamp();

    await interaction.reply({ embeds: [embed], ephemeral: true });
    return true;
  }

  // 4. Ivy: Welcome Message Setup
  if (customId === "modal:ivy:welcome_message") {
    if (!guildId) return false;
    const desc = interaction.fields.getTextInputValue("welcome_desc");
    const color = interaction.fields.getTextInputValue("welcome_color") || "#5865F2";

    await updateGuildSettings(guildId, {
      welcomeMessage: desc,
      welcomeEmbedColor: color
    });

    const embed = new EmbedBuilder()
      .setColor(THEME.SUCCESS)
      .setTitle("✅ Welcome Greeting Updated")
      .setDescription(`>>> Ivy will now use your custom greeting text whenever new members join!`)
      .addFields(
        { name: "Preview Template", value: `>>> ${desc.slice(0, 1000)}` },
        { name: "Accent Color", value: `\`${color}\``, inline: true }
      )
      .setTimestamp();

    await interaction.reply({ embeds: [embed], ephemeral: true });
    return true;
  }

  // 5. Ivy: Announcement
  if (customId === "modal:ivy:announcement") {
    if (!guildId || !interaction.guild) return false;
    const title = interaction.fields.getTextInputValue("announce_title");
    const body = interaction.fields.getTextInputValue("announce_body");
    const pingType = (interaction.fields.getTextInputValue("announce_ping") || "none").toLowerCase().trim();

    const settings = await getGuildSettings(guildId);
    const targetChannelId: string = settings.logChannelId ?? interaction.channelId ?? "";
    const channel = await interaction.guild.channels.fetch(targetChannelId).catch(() => null) as TextChannel | null;

    if (!channel || !channel.isSendable()) {
      await interaction.reply({
        content: "⚠️ Announcement channel could not be reached. Check bot permissions.",
        ephemeral: true
      });
      return true;
    }

    let pingContent = "";
    if (pingType === "everyone") pingContent = "@everyone";
    else if (pingType === "here") pingContent = "@here";

    const embed = new EmbedBuilder()
      .setColor(THEME.PRIMARY)
      .setTitle(`📢 ${title}`)
      .setDescription(body)
      .setFooter({ text: `Announced by ${interaction.user.username} • Outliers Community` })
      .setTimestamp();

    await channel.send({
      content: pingContent || undefined,
      embeds: [embed]
    });

    await interaction.reply({
      content: `✅ Announcement published in <#${channel.id}>!`,
      ephemeral: true
    });
    return true;
  }

  // 6. Ivy: Birthday Registration
  if (customId === "modal:ivy:birthday") {
    const month = parseInt(interaction.fields.getTextInputValue("bday_month"), 10);
    const day = parseInt(interaction.fields.getTextInputValue("bday_day"), 10);

    if (isNaN(month) || month < 1 || month > 12 || isNaN(day) || day < 1 || day > 31) {
      await interaction.reply({
        content: "⚠️ Invalid date. Please enter a valid month (1-12) and day (1-31).",
        ephemeral: true
      });
      return true;
    }

    await setMemberBirthday({
      userId,
      birthMonth: month,
      birthDay: day,
      isPublic: true
    });

    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    await interaction.reply({
      content: `🎂 Birthday registered: **${monthNames[month - 1]} ${day}**! Ivy will celebrate with the community on your special day.`,
      ephemeral: true
    });
    return true;
  }

  // 7. Ivy: Moderation Action Modal
  if (customId.startsWith("modal:ivy:mod_action:")) {
    const parts = customId.split(":");
    const action = parts[3];
    const targetUserId = parts[4];
    const reason = interaction.fields.getTextInputValue("mod_reason");

    if (!guildId || !targetUserId || !interaction.guild) return false;

    const targetMember = await interaction.guild.members.fetch(targetUserId).catch(() => null);
    if (!targetMember) {
      await interaction.reply({ content: "⚠️ Target member not found in this server.", ephemeral: true });
      return true;
    }

    try {
      if (action === "warn") {
        await prisma.warning.create({
          data: {
            guildId,
            userId: targetUserId,
            reason,
            actionTaken: "WARN",
            source: userId
          }
        });

        await prisma.modLog.create({
          data: {
            guildId,
            targetUserId,
            moderatorId: userId,
            action: "WARN",
            reason
          }
        });

        await interaction.reply({
          content: `⚠️ <@${targetUserId}> has been issued an official warning.\n**Reason:** ${reason}`,
          ephemeral: true
        });
        return true;
      }

      if (action === "timeout") {
        const durationStr = interaction.fields.getTextInputValue("mod_duration") || "10m";
        let minutes = 10;
        const match = durationStr.match(/(\d+)\s*(m|h|d)?/i);
        if (match) {
          const val = parseInt(match[1]!, 10);
          const unit = match[2]?.toLowerCase();
          if (unit === "h") minutes = val * 60;
          else if (unit === "d") minutes = val * 1440;
          else minutes = val;
        }

        await targetMember.timeout(minutes * 60 * 1000, reason);

        await prisma.modLog.create({
          data: {
            guildId,
            targetUserId,
            moderatorId: userId,
            action: "TIMEOUT",
            reason
          }
        });

        await interaction.reply({
          content: `⏳ <@${targetUserId}> has been timed out for **${minutes} minutes**.\n**Reason:** ${reason}`,
          ephemeral: true
        });
        return true;
      }

      if (action === "kick") {
        await targetMember.kick(reason);

        await prisma.modLog.create({
          data: {
            guildId,
            targetUserId,
            moderatorId: userId,
            action: "KICK",
            reason
          }
        });

        await interaction.reply({
          content: `👢 **${targetMember.user.tag}** has been kicked from the server.\n**Reason:** ${reason}`,
          ephemeral: true
        });
        return true;
      }

      if (action === "ban") {
        await targetMember.ban({ reason });

        await prisma.modLog.create({
          data: {
            guildId,
            targetUserId,
            moderatorId: userId,
            action: "BAN",
            reason
          }
        });

        await interaction.reply({
          content: `🔨 **${targetMember.user.tag}** has been banned from the server.\n**Reason:** ${reason}`,
          ephemeral: true
        });
        return true;
      }
    } catch (err: any) {
      await interaction.reply({
        content: `❌ Failed to execute moderation action: ${err.message}`,
        ephemeral: true
      });
      return true;
    }
  }

  // 8. Ivy: Custom Instruction Edit
  if (customId.startsWith("modal:ivy:instruction_custom:")) {
    const parts = customId.split(":");
    const channelId = parts[3];
    const templateKey = parts[4] as any;
    const body = interaction.fields.getTextInputValue("instruction_body");

    if (!guildId || !channelId) return false;

    const res = await publishOrUpdateInstruction({
      client: interaction.client,
      guildId,
      channelId,
      templateType: templateKey || "CUSTOM",
      customText: body
    });

    if (res.success) {
      await interaction.reply({
        content: `📌 Instructions successfully published and pinned in <#${channelId}>!`,
        ephemeral: true
      });
    } else {
      await interaction.reply({
        content: `❌ Could not publish instructions: ${res.error}`,
        ephemeral: true
      });
    }
    return true;
  }

  // 9. Jax: Custom Volume
  if (customId === "modal:jax:volume") {
    if (!guildId) return false;
    const volStr = interaction.fields.getTextInputValue("music_volume");
    const vol = Math.max(1, Math.min(100, parseInt(volStr, 10) || 70));

    const player = activeGuildPlayers.get(guildId);
    if (!player) {
      await interaction.reply({
        content: "⚠️ Jax is not currently active in a voice channel. Select a genre first!",
        ephemeral: true
      });
      return true;
    }

    player.volume = vol;
    await updateGuildSettings(guildId, { musicDefaultVolume: vol });

    const { embed, components } = buildJaxDashboard(guildId);
    await interaction.reply({
      content: `🔊 Playback volume adjusted to **${vol}%**!`,
      embeds: [embed],
      components,
      ephemeral: true
    });
    return true;
  }

  return false;
}
