import {
  type ModalSubmitInteraction,
  EmbedBuilder,
  type TextChannel,
  PermissionFlagsBits,
  MessageFlags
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
import { recordDailyTaskActivity, getUserProfile } from "../modules/users/userService.js";
import { updateGuildSettings, getGuildSettings } from "../services/guildService.js";
import { BIRTHDAY_CHANNEL_ID, setMemberBirthday } from "../bots/ivy/modules/birthdayService.js";
import { parseTimezoneModalInput } from "../utils/timezone.js";
import { publishOrUpdateInstruction } from "../bots/ivy/modules/instructionService.js";
import { activeGuildPlayers } from "../bots/jax/modules/musicService.js";
import { startStudySession } from "../modules/study/studyService.js";
import { stopTaskTimer } from "../bots/enzo/modules/taskTimerService.js";
import { buildEnzoDashboard, upsertPublicTaskBoard, refreshUserPublicTaskBoard, buildPomodoroStartedCard, buildAddTasksDraftCard, draftTaskSessions } from "../ui/dashboards/enzoDashboard.js";
import { buildTimerHubPayload } from "../commands/timer.js";
import { buildRemindHubPayload } from "../commands/remind.js";
import { parseDuration, createReminder } from "../modules/reminders/reminderService.js";
import { buildIvyDashboard } from "../ui/dashboards/ivyDashboard.js";
import { buildJaxDashboard } from "../ui/dashboards/jaxDashboard.js";
import { prisma } from "../database/prisma.js";
import { THEME } from "../utils/theme.js";
import { isModManager, IVY_ACCESS_DENIED_MESSAGE } from "../utils/permissions.js";

export async function handleModalInteraction(interaction: ModalSubmitInteraction): Promise<boolean> {
  const customId = interaction.customId;
  const userId = interaction.user.id;
  const guildId = interaction.guildId;

  // Strict mod-manager check for Ivy modals (except public birthday modal)
  if (customId.startsWith("modal:ivy:") && customId !== "modal:ivy:birthday") {
    if (!isModManager(interaction.member as any)) {
      await interaction.reply({
        content: IVY_ACCESS_DENIED_MESSAGE,
        ephemeral: true
      });
      return true;
    }
  }

  // 1. Enzo: 3-Input Add Task(s) -> Opens Interactive Draft Builder Card
  if (customId.startsWith("modal:enzo:task_add") || customId === "modal_task_add") {
    const parts = customId.split(":");
    const priorityFromId = normalizePriority(parts[3], "Medium");
    const isAppend = parts[4] === "append";

    const titles: string[] = [];
    for (const key of ["task_1", "task_2", "task_3", "task_4", "task_5", "task_title", "modal_task_title"]) {
      if (interaction.fields.fields.has(key)) {
        const val = interaction.fields.getTextInputValue(key).trim();
        if (val) titles.push(val.slice(0, 100));
      }
    }

    if (titles.length === 0) {
      await interaction.reply({
        content: "⚠️ Please enter at least one task name.",
        ephemeral: true
      });
      return true;
    }

    const existing = draftTaskSessions.get(userId);
    const defaultPrio = isAppend && existing ? existing.defaultPriority : priorityFromId;

    const newDraftItems = titles.map(title => ({
      title,
      estimatedMinutes: null,
      deadline: null,
      deadlineLabel: "No deadline",
      priority: defaultPrio,
      priorityManuallySet: false
    }));

    if (isAppend && existing) {
      existing.tasks.push(...newDraftItems);
      existing.selectedIndex = existing.tasks.length - newDraftItems.length;
    } else {
      draftTaskSessions.set(userId, {
        defaultPriority: defaultPrio,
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

  // 1a. Enzo: Custom Timer for Draft Task
  if (customId.startsWith("modal:enzo:draft_custom_timer:")) {
    const index = parseInt(customId.split(":")[3] ?? "", 10);
    const session = draftTaskSessions.get(userId);
    const task = !isNaN(index) ? session?.tasks[index] : undefined;
    if (!session || !task) {
      await interaction.reply({ content: "⚠️ Draft task no longer exists.", ephemeral: true });
      return true;
    }

    const raw = interaction.fields.getTextInputValue("custom_timer").trim();
    const mins = parseDurationInput(raw);
    if (!mins) {
      await interaction.reply({ content: "⚠️ Could not understand that duration. Try `30m`, `1h 15m`, or `45`.", ephemeral: true });
      return true;
    }
    task.estimatedMinutes = mins;

    const { embed, components, files } = buildAddTasksDraftCard(userId, interaction.user.username);
    if (interaction.isFromMessage()) {
      await interaction.deferUpdate();
      await interaction.editReply({ embeds: [embed], components, files });
    } else {
      await interaction.reply({ embeds: [embed], components, files, ephemeral: true });
    }
    return true;
  }

  // 1b. Enzo: Custom Date for Draft Task
  if (customId.startsWith("modal:enzo:draft_custom_date:")) {
    const index = parseInt(customId.split(":")[3] ?? "", 10);
    const session = draftTaskSessions.get(userId);
    const task = !isNaN(index) ? session?.tasks[index] : undefined;
    if (!session || !task) {
      await interaction.reply({ content: "⚠️ Draft task no longer exists.", ephemeral: true });
      return true;
    }

    const raw = interaction.fields.getTextInputValue("custom_date").trim();
    const profile = await getUserProfile(userId);
    const tz = profile.timezone || "Asia/Kolkata";
    const parsedDate = parseDeadlineInput(raw, tz);
    if (!parsedDate) {
      await interaction.reply({ content: "⚠️ Could not parse that date. Try `tomorrow`, `2d`, or `2026-12-28`.", ephemeral: true });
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

  // 1c. Enzo: Rename Draft Task
  if (customId.startsWith("modal:enzo:draft_rename:")) {
    const index = parseInt(customId.split(":")[3] ?? "", 10);
    const session = draftTaskSessions.get(userId);
    const task = !isNaN(index) ? session?.tasks[index] : undefined;
    if (!session || !task) {
      await interaction.reply({ content: "⚠️ Draft task no longer exists.", ephemeral: true });
      return true;
    }

    const newTitle = interaction.fields.getTextInputValue("draft_new_title").trim();
    if (!newTitle) {
      await interaction.reply({ content: "⚠️ Task name cannot be empty.", ephemeral: true });
      return true;
    }
    task.title = newTitle.slice(0, 100);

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
    const trimmedDeadline = deadlineStr.trim();
    if (trimmedDeadline && !["none", "clear", "-"].includes(trimmedDeadline.toLowerCase())) {
      const profile = await getUserProfile(userId);
      const tz = profile.timezone || "Asia/Kolkata";
      const parsed = parseDeadlineInput(trimmedDeadline, tz);
      if (!parsed) {
        await interaction.reply({
          content: `⚠️ Could not understand deadline \`${trimmedDeadline}\`. Try \`today 6pm\`, \`tomorrow\`, \`2d\`, \`2026-12-28\`, or leave blank to clear.`,
          ephemeral: true
        });
        return true;
      }
      deadline = parsed;
    }

    let estimatedMinutes: number | null = null;
    if (durationStr.trim()) {
      estimatedMinutes = parseDurationInput(durationStr);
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

    if (interaction.channel?.isSendable()) {
      await upsertPublicTaskBoard(
        interaction.channel,
        userId,
        interaction.user.username,
        interaction.client.user?.id
      );
    }

    const embed = new EmbedBuilder()
      .setColor(THEME.SUCCESS)
      .setTitle("✅ Task Updated Successfully")
      .setDescription(
        `>>> 📌 **#${updated.id}: ${updated.title}**\n` +
        `Priority: ${formatPriority(updated.priority)} | Est: \`${updated.estimatedMinutes ?? 0}m\` | Due: ${updated.deadline ? `<t:${Math.floor(updated.deadline.getTime() / 1000)}:R>` : "`None`"}`
      )
      .setTimestamp();

    await interaction.reply({
      content: `🎉 Task **#${taskId}** has been updated! Your public task board has been refreshed.`,
      embeds: [embed],
      ephemeral: true
    });
    return true;
  }

  if (customId === "modal:enzo:remind_create") {
    const timeStr = interaction.fields.getTextInputValue("remind_time").trim();
    const message = interaction.fields.getTextInputValue("remind_message").trim();
    const repeatRaw = interaction.fields.getTextInputValue("remind_repeat").trim().toLowerCase();

    const durationMs = parseDuration(timeStr);
    if (!durationMs) {
      await interaction.reply({
        content: "⚠️ **Invalid duration!** Use `10m`, `2h`, `1d`, `30s`, or `1h30m`.",
        ephemeral: true
      });
      return true;
    }

    const validRepeat =
      repeatRaw === "hourly" || repeatRaw === "daily" || repeatRaw === "weekly"
        ? repeatRaw
        : null;

    const remindAt = new Date(Date.now() + durationMs);
    const reminder = await createReminder({
      guildId: interaction.guildId,
      channelId: interaction.channelId ?? "",
      userId,
      message,
      remindAt,
      isRecurring: Boolean(validRepeat),
      repeatInterval: validRepeat
    });

    if (interaction.isFromMessage() && interaction.message?.flags.has(MessageFlags.IsComponentsV2)) {
      await interaction.deferUpdate();
      const payload = await buildRemindHubPayload(userId, interaction.user.username);
      await interaction.editReply({ ...payload, flags: MessageFlags.IsComponentsV2 });
      await interaction.followUp({
        content: `⏰ Reminder **#${reminder.id}** set for <t:${Math.floor(remindAt.getTime() / 1000)}:R>!`,
        ephemeral: true
      });
      return true;
    }

    await interaction.reply({
      content: `⏰ Reminder **#${reminder.id}** set for <t:${Math.floor(remindAt.getTime() / 1000)}:R>!`,
      ephemeral: true
    });
    return true;
  }

  // 2. Enzo: Custom Pomodoro
  if (customId === "modal:enzo:custom_pomodoro") {
    const workStr = interaction.fields.getTextInputValue("pomo_work");
    const breakStr = interaction.fields.getTextInputValue("pomo_break");
    const tag = interaction.fields.getTextInputValue("pomo_tag") || "Custom Focus";

    const parsedWork = parseDurationInput(workStr);
    const workMinutes = Math.max(1, Math.min(480, parsedWork ?? 25));
    const trimmedBreak = breakStr.trim();
    const parsedBreak = trimmedBreak === "0" ? 0 : parseDurationInput(trimmedBreak);
    const breakMinutes = parsedBreak && parsedBreak > 0 ? Math.min(120, parsedBreak) : 0;

    await stopTaskTimer(userId, interaction.client);
    const { endsAt } = startStudySession({
      client: interaction.client,
      userId,
      channelId: interaction.channelId ?? "",
      sessionType: "CUSTOM",
      label: tag,
      durationMinutes: workMinutes,
      autoBreakMinutes: breakMinutes > 0 ? breakMinutes : undefined,
      ephemeralFollowUp: opts => interaction.followUp(opts)
    });
    void refreshUserPublicTaskBoard(interaction.client, userId, interaction.user.username);

    const { embed, components, files } = buildPomodoroStartedCard(
      userId,
      interaction.user.username,
      tag,
      workMinutes,
      endsAt,
      breakMinutes
    );

    if (interaction.isFromMessage()) {
      if (interaction.message?.flags.has(MessageFlags.IsComponentsV2)) {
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
      await interaction.update({ embeds: [embed], components, files });
      return true;
    }

    await interaction.reply({ embeds: [embed], components, files, ephemeral: true });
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
    const mins = Math.max(1, Math.min(480, parseDurationInput(minsStr) ?? 15));

    await stopTaskTimer(userId, interaction.client);
    startStudySession({
      client: interaction.client,
      userId,
      channelId: interaction.channelId ?? "",
      sessionType: "CUSTOM",
      label: `${mins}m Focus Extension`,
      durationMinutes: mins
    });
    void refreshUserPublicTaskBoard(interaction.client, userId, interaction.user.username);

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
      .setFooter({ text: `Announced by ${interaction.user.username} • Bizzies Community` })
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
    const rawTz = interaction.fields.fields.has("bday_timezone")
      ? interaction.fields.getTextInputValue("bday_timezone")
      : "";

    const daysInMonth = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    const maxDay = month >= 1 && month <= 12 ? (daysInMonth[month - 1] ?? 31) : 31;

    if (isNaN(month) || month < 1 || month > 12 || isNaN(day) || day < 1 || day > maxDay) {
      await interaction.reply({
        content: "⚠️ Invalid date. Please enter a valid month (1-12) and day for that month.",
        flags: MessageFlags.Ephemeral
      });
      return true;
    }

    const storedTz = rawTz.trim() ? parseTimezoneModalInput(rawTz) : null;
    if (rawTz.trim() && !storedTz) {
      await interaction.reply({
        content: "⚠️ Invalid timezone! Enter a UTC offset between `UTC-12` and `UTC+14` (e.g. `UTC+5:30`, `UTC+0`, `UTC-5`).",
        flags: MessageFlags.Ephemeral
      });
      return true;
    }

    if (storedTz) {
      await prisma.userProfile.upsert({
        where: { userId },
        create: { userId, timezone: storedTz },
        update: { timezone: storedTz }
      });
    }

    await setMemberBirthday({
      userId,
      birthMonth: month,
      birthDay: day,
      isPublic: true
    });

    const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const tzText = storedTz ? ` (**${storedTz}**)` : "";
    await interaction.reply({
      content: `🎂 Birthday set to **${monthNames[month - 1]} ${day}**${tzText}! Ivy will wish you in <#${BIRTHDAY_CHANNEL_ID}> on your special day. 🎉`,
      flags: MessageFlags.Ephemeral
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
