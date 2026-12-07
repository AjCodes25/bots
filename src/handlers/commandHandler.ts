import {
  Client,
  Events,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type ModalActionRowComponentBuilder
} from "discord.js";
import { commandMap } from "../commands/index.js";
import { handleModalInteraction } from "./modalHandler.js";
import { handleSelectMenuInteraction } from "./selectMenuHandler.js";
import { handleButtonInteraction } from "./buttonHandler.js";
import {
  completeTask,
  getUserTasks,
  buildTaskListEmbed,
  createTask,
  parseDeadlineInput,
  formatCategory,
  formatPriority
} from "../modules/tasks/taskService.js";
import {
  calculateUserStats,
  buildDashboardEmbed
} from "../modules/productivity/productivityService.js";
import {
  saveMorningCheckin,
  saveNightCheckin,
  setDailyGoal,
  setWeeklyGoal
} from "../modules/checkins/checkinService.js";
import {
  getCommunityLeaderboard,
  getActiveChallenges
} from "../modules/community/communityService.js";
import {
  startStudySession,
  activeStudySessions
} from "../modules/study/studyService.js";
import { getUserProfile } from "../modules/users/userService.js";
import { cancelUserTimer } from "../commands/timer.js";
import { THEME } from "../utils/theme.js";
import { buildPrioritySelectCard } from "../ui/dashboards/enzoDashboard.js";
import { isModManager, IVY_COMMAND_NAMES, IVY_ACCESS_DENIED_MESSAGE } from "../utils/permissions.js";
import {
  pauseTaskTimer,
  resumeTaskTimer,
  stopTaskTimer,
  calculateTrackedHours
} from "../bots/enzo/modules/taskTimerService.js";

export function registerCommandHandler(client: Client) {
  client.on(Events.InteractionCreate, async interaction => {
    // 0. Outliers Modular UI Handlers (Modals, Dropdowns, Buttons)
    try {
      if (interaction.isModalSubmit()) {
        const handled = await handleModalInteraction(interaction);
        if (handled) return;
      }

      if (interaction.isAnySelectMenu()) {
        const handled = await handleSelectMenuInteraction(interaction);
        if (handled) return;
      }

      if (interaction.isButton()) {
        const handled = await handleButtonInteraction(interaction);
        if (handled) return;
      }
    } catch (err) {
      console.error("Error in modular UI interaction handler:", err);
      if (interaction.isRepliable()) {
        try {
          if (interaction.deferred || interaction.replied) {
            await interaction.followUp({ content: "⚠️ Something went wrong handling that action.", ephemeral: true });
          } else {
            await interaction.reply({ content: "⚠️ Something went wrong handling that action.", ephemeral: true });
          }
        } catch {
          // Ignore follow-up errors if interaction already expired
        }
      }
      return;
    }
    // 1. Handle Multi-Select Checkbox Dropdowns
    if (interaction.isStringSelectMenu()) {
      if (interaction.customId.startsWith("task_checkbox_select")) {
        const ownerId = interaction.customId.replace("task_checkbox_select_", "");

        if (ownerId && ownerId !== interaction.customId && interaction.user.id !== ownerId) {
          await interaction.reply({
            content: "⚠️ You cannot interact with another member's checklist! Run `/task list` to manage your own tasks.",
            ephemeral: true
          });
          return;
        }

        const completedIds: number[] = [];

        for (const idStr of interaction.values) {
          const taskId = parseInt(idStr, 10);
          if (!isNaN(taskId)) {
            const res = await completeTask(taskId, interaction.user.id);
            if (res) completedIds.push(taskId);
          }
        }

        // Fetch fresh task list and re-render the checklist in real-time
        const updatedTasks = await getUserTasks(interaction.user.id, "PENDING");
        const { embed, components } = buildTaskListEmbed(
          updatedTasks,
          "📋 Your Updated Task Checklist",
          interaction.user.username,
          interaction.user.id
        );

        await interaction.update({
          embeds: [embed],
          components: components
        });

        // Send a follow-up congratulatory notice
        if (completedIds.length > 0) {
          await interaction.followUp({
            content: `🎉 <@${interaction.user.id}> checked off **${completedIds.length}** task(s): ${completedIds.map(id => `\`#${id}\``).join(", ")}! Streak updated 🔥`
          });
        }
        return;
      }
      return;
    }

    // 2. Handle Interactive Buttons
    if (interaction.isButton()) {
      const customId = interaction.customId;

      // Timer cancel button
      if (customId.startsWith("timer_cancel_")) {
        const ownerId = customId.replace("timer_cancel_", "");
        if (interaction.user.id !== ownerId) {
          await interaction.reply({
            content: "⚠️ You cannot cancel someone else's timer!",
            ephemeral: true
          });
          return;
        }

        cancelUserTimer(interaction.user.id);
        await interaction.update({
          content: "⏹️ Focus timer stopped and cancelled.",
          embeds: [],
          components: []
        });
        return;
      }

      // Task Timer Buttons
      if (customId.startsWith("tasktimer_pause_")) {
        const ownerId = customId.replace("tasktimer_pause_", "");
        if (interaction.user.id !== ownerId) {
          await interaction.reply({
            content: "⚠️ You cannot manage someone else's task timer!",
            ephemeral: true
          });
          return;
        }

        const res = await pauseTaskTimer(interaction.user.id);
        if (!res) {
          await interaction.reply({ content: "⚠️ No active task timer found to pause.", ephemeral: true });
          return;
        }

        const embed = new EmbedBuilder()
          .setColor(THEME.WARNING)
          .setTitle("⏸️ Task Timer Paused")
          .setDescription(
            `>>> Paused tracking on **${res.session.label}**.\nAccumulated so far: \`${Math.round(res.session.accumulatedSeconds / 60)} minutes\`.\nClick below to resume whenever you're ready!`
          )
          .setTimestamp();

        const row = new ActionRowBuilder<any>().addComponents(
          new ButtonBuilder()
            .setCustomId(`tasktimer_resume_${interaction.user.id}`)
            .setLabel("▶️ Resume Timer")
            .setStyle(ButtonStyle.Primary),
          new ButtonBuilder()
            .setCustomId(`tasktimer_stop_${interaction.user.id}`)
            .setLabel("⏹️ Stop & Finalize")
            .setStyle(ButtonStyle.Danger)
        );

        await interaction.update({ embeds: [embed], components: [row] });
        return;
      }

      if (customId.startsWith("tasktimer_resume_")) {
        const ownerId = customId.replace("tasktimer_resume_", "");
        if (interaction.user.id !== ownerId) {
          await interaction.reply({
            content: "⚠️ You cannot manage someone else's task timer!",
            ephemeral: true
          });
          return;
        }

        const res = await resumeTaskTimer(interaction.user.id);
        if (!res) {
          await interaction.reply({ content: "⚠️ No paused task timer found.", ephemeral: true });
          return;
        }

        const embed = new EmbedBuilder()
          .setColor(THEME.SUCCESS)
          .setTitle("⏱️ Task Timer Resumed")
          .setDescription(
            `>>> 🎯 **Now Tracking:** ${res.session.label}\nTimer is recording actual working duration.`
          )
          .setTimestamp();

        const row = new ActionRowBuilder<any>().addComponents(
          new ButtonBuilder()
            .setCustomId(`tasktimer_pause_${interaction.user.id}`)
            .setLabel("⏸️ Pause Timer")
            .setStyle(ButtonStyle.Secondary),
          new ButtonBuilder()
            .setCustomId(`tasktimer_stop_${interaction.user.id}`)
            .setLabel("⏹️ Stop & Record")
            .setStyle(ButtonStyle.Danger)
        );

        await interaction.update({ embeds: [embed], components: [row] });
        return;
      }

      if (customId.startsWith("tasktimer_stop_")) {
        const ownerId = customId.replace("tasktimer_stop_", "");
        if (interaction.user.id !== ownerId) {
          await interaction.reply({
            content: "⚠️ You cannot manage someone else's task timer!",
            ephemeral: true
          });
          return;
        }

        const res = await stopTaskTimer(interaction.user.id, interaction.client);
        if (!res) {
          await interaction.reply({ content: "⚠️ No active or paused task timer to stop.", ephemeral: true });
          return;
        }

        const totals = await calculateTrackedHours(interaction.user.id);

        const embed = new EmbedBuilder()
          .setColor(THEME.PRIMARY)
          .setTitle("⏹️ Task Timer Completed & Logged")
          .setDescription(
            `>>> ⏱️ **Tracked Session Finalized for Task #${res.task.id}: ${res.task.title}**`
          )
          .addFields(
            {
              name: "⏱️ Actual Tracked Time",
              value: `\`${res.formattedActual}\``,
              inline: true
            },
            {
              name: "🎯 Estimated Target",
              value: `\`${res.formattedEstimated}\``,
              inline: true
            },
            {
              name: "📊 Estimation Accuracy",
              value: res.accuracyPercent !== undefined ? `\`${res.accuracyPercent}%\`` : "`N/A`",
              inline: true
            },
            {
              name: "📅 Daily & Weekly Totals",
              value: `• **Today:** \`${totals.todayFormatted}\`\n• **Past 7 Days:** \`${totals.weekFormatted}\`\n• **All-Time:** \`${totals.totalFormatted}\``,
              inline: false
            }
          )
          .setFooter({ text: "Time logged to your Enzo Productivity Profile & Streaks!" })
          .setTimestamp();

        await interaction.update({ embeds: [embed], components: [] });
        return;
      }

      // Checkbox button for single task complete
      if (customId.startsWith("task_complete_")) {
        const parts = customId.split("_");
        const taskId = parseInt(parts[2], 10);
        const ownerId = parts[3];

        if (ownerId && interaction.user.id !== ownerId) {
          await interaction.reply({
            content: "⚠️ You cannot check off another member's task! Run `/task list` to manage your own tasks.",
            ephemeral: true
          });
          return;
        }

        if (isNaN(taskId)) return;

        const result = await completeTask(taskId, interaction.user.id);
        if (!result) {
          await interaction.reply({
            content: `⚠️ Could not complete task #${taskId}. It may already be done or belongs to another member.`,
            ephemeral: true
          });
          return;
        }

        try {
          const updatedTasks = await getUserTasks(interaction.user.id, "PENDING");
          const { embed, components } = buildTaskListEmbed(
            updatedTasks,
            "📋 Your Updated Task Checklist",
            interaction.user.username,
            interaction.user.id
          );

          await interaction.update({
            embeds: [embed],
            components: components
          });

          await interaction.followUp({
            content: `✅ <@${interaction.user.id}> checked off task **#${result.task.id}: ${result.task.title}**! Active streak: **${result.streakInfo.currentStreak} Days** 🔥`
          });
        } catch {
          const embed = new EmbedBuilder()
            .setColor(THEME.SUCCESS)
            .setTitle("🎉 Task Checked Off!")
            .setDescription(`>>> 🎯 **#${result.task.id}: ${result.task.title}** has been marked as finished.`)
            .addFields(
              {
                name: "🔥 Active Streak",
                value: `\`${result.streakInfo.currentStreak} Days\``,
                inline: true
              },
              {
                name: "⏱️ Timeliness",
                value: result.task.completedOnTime ? "🟢 On Time" : "🟡 Finished Past Deadline",
                inline: true
              }
            )
            .setTimestamp();

          await interaction.reply({ embeds: [embed], ephemeral: true });
        }
        return;
      }

      // Task Control Panel Buttons
      if (customId === "panel_task_add") {
        const { content, components } = buildPrioritySelectCard();
        await interaction.reply({
          content,
          components,
          ephemeral: true
        });
        return;
      }

      if (customId === "panel_task_list") {
        const tasks = await getUserTasks(interaction.user.id);
        const { embed, components } = buildTaskListEmbed(
          tasks,
          "📋 Your Personal Task Checklist",
          interaction.user.username,
          interaction.user.id
        );
        await interaction.reply({ embeds: [embed], components, ephemeral: true });
        return;
      }

      if (customId === "panel_task_pending") {
        const tasks = await getUserTasks(interaction.user.id, "PENDING");
        const { embed, components } = buildTaskListEmbed(
          tasks,
          "⏳ Your Pending Commitments",
          interaction.user.username,
          interaction.user.id
        );
        await interaction.reply({ embeds: [embed], components, ephemeral: true });
        return;
      }

      if (customId === "panel_task_overdue") {
        const tasks = await getUserTasks(interaction.user.id, "OVERDUE");
        const { embed, components } = buildTaskListEmbed(
          tasks,
          "🚨 Overdue Tasks Action Required",
          interaction.user.username,
          interaction.user.id
        );
        embed.setColor(THEME.DANGER);
        await interaction.reply({ embeds: [embed], components, ephemeral: true });
        return;
      }

      if (customId === "panel_task_dashboard") {
        const stats = await calculateUserStats(interaction.user.id);
        const embed = buildDashboardEmbed(interaction.user, stats);
        await interaction.reply({ embeds: [embed], ephemeral: true });
        return;
      }

      // Check-In & Goals Buttons
      if (customId === "checkin_morning_btn") {
        const modal = new ModalBuilder()
          .setCustomId("modal_morning_checkin")
          .setTitle("🌅 Morning Accountability Check-In");

        const prioritiesInput = new TextInputBuilder()
          .setCustomId("checkin_priorities")
          .setLabel("Top 3 Priorities For Today")
          .setStyle(TextInputStyle.Paragraph)
          .setPlaceholder("1. Complete design mockup\n2. Run 5km\n3. Study 2 Pomodoro blocks")
          .setRequired(true);

        const notesInput = new TextInputBuilder()
          .setCustomId("checkin_notes")
          .setLabel("Mindset & Obstacles (Optional)")
          .setStyle(TextInputStyle.Paragraph)
          .setPlaceholder("Any blockers, energy levels, or notes for today...")
          .setRequired(false);

        modal.addComponents(
          new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(prioritiesInput),
          new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(notesInput)
        );

        await interaction.showModal(modal);
        return;
      }

      if (customId === "checkin_night_btn") {
        const modal = new ModalBuilder()
          .setCustomId("modal_night_checkin")
          .setTitle("🌙 Night Reflection Check-In");

        const accomplishedInput = new TextInputBuilder()
          .setCustomId("checkin_accomplished")
          .setLabel("What Did You Accomplish Today?")
          .setStyle(TextInputStyle.Paragraph)
          .setPlaceholder("Summarize your wins and tasks completed today...")
          .setRequired(true);

        const incompleteInput = new TextInputBuilder()
          .setCustomId("checkin_incomplete")
          .setLabel("Unfinished Tasks & Reasons (Optional)")
          .setStyle(TextInputStyle.Paragraph)
          .setPlaceholder("If anything wasn't completed, what was the reason?")
          .setRequired(false);

        const takeawaysInput = new TextInputBuilder()
          .setCustomId("checkin_takeaways")
          .setLabel("Takeaways For Tomorrow (Optional)")
          .setStyle(TextInputStyle.Paragraph)
          .setPlaceholder("Key lesson or plan for tomorrow...")
          .setRequired(false);

        modal.addComponents(
          new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(accomplishedInput),
          new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(incompleteInput),
          new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(takeawaysInput)
        );

        await interaction.showModal(modal);
        return;
      }

      if (customId === "goals_daily_btn") {
        const modal = new ModalBuilder()
          .setCustomId("modal_goals_daily")
          .setTitle("🎯 Today's Focus Goal");

        const goalInput = new TextInputBuilder()
          .setCustomId("goal_daily_text")
          .setLabel("Your North Star Goal For Today")
          .setStyle(TextInputStyle.Paragraph)
          .setPlaceholder("The single most impactful objective you must achieve today...")
          .setRequired(true);

        modal.addComponents(
          new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(goalInput)
        );

        await interaction.showModal(modal);
        return;
      }

      if (customId === "goals_weekly_btn") {
        const modal = new ModalBuilder()
          .setCustomId("modal_goals_weekly")
          .setTitle("📅 Set Weekly Objective");

        const goalInput = new TextInputBuilder()
          .setCustomId("goal_weekly_text")
          .setLabel("High-Level Weekly Objective")
          .setStyle(TextInputStyle.Paragraph)
          .setPlaceholder("The primary weekly target for this 7-day cycle...")
          .setRequired(true);

        modal.addComponents(
          new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(goalInput)
        );

        await interaction.showModal(modal);
        return;
      }

      // Community Panel Buttons
      if (customId === "community_leaderboard_btn") {
        const leaders = await getCommunityLeaderboard(10);
        const embed = new EmbedBuilder()
          .setColor(THEME.WARNING)
          .setTitle("🏆 Outliers Community Consistency Leaderboard")
          .setDescription(">>> Honoring members who show up every single day. Ranked by streak and points.")
          .setTimestamp();

        if (leaders.length === 0) {
          embed.setDescription(">>> *No members on the leaderboard yet. Start completing tasks to climb!*");
        } else {
          const medals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];
          embed.addFields(
            leaders.map((leader, i) => ({
              name: `${medals[i] || "🔹"} <@${leader.userId}>`,
              value: `> 🔥 **${leader.currentStreak} Day Streak** • ⭐ \`${leader.totalPoints} pts\` • 🎖️ Record: \`${leader.longestStreak}d\``,
              inline: false
            }))
          );
        }

        embed.setFooter({ text: "Outliers Community • Daily discipline compounds" });
        await interaction.reply({ embeds: [embed] });
        return;
      }

      if (customId === "community_challenges_btn") {
        const challenges = await getActiveChallenges(interaction.guildId ?? "default");
        const embed = new EmbedBuilder()
          .setColor(THEME.PRIMARY)
          .setTitle("🎯 Active Outliers Community Challenges")
          .setDescription(">>> Join community pushes to build deep focus, finish backlogs, or hit new milestones together.")
          .setTimestamp();

        if (challenges.length === 0) {
          embed.setDescription(">>> *No active challenges at the moment. Administrators can launch one with `/challenge create`!*");
        } else {
          challenges.forEach(ch => {
            embed.addFields({
              name: `🏆 #${ch.id}: ${ch.title}`,
              value: `>>> **Goal:** Complete **${ch.targetCount}** tasks ${ch.category ? `in \`${ch.category}\`` : ""}\n**Ends:** <t:${Math.floor(ch.endDate.getTime() / 1000)}:R>\n*Participants: ${ch.participants.length} members*\n${ch.description}`
            });
          });
        }

        await interaction.reply({ embeds: [embed] });
        return;
      }

      if (customId === "community_partner_btn") {
        const profile = await getUserProfile(interaction.user.id);
        const embed = new EmbedBuilder()
          .setColor(THEME.PRIMARY)
          .setTitle("🤝 Your Accountability Partner")
          .setDescription(
            profile.accountabilityPartnerId
              ? `>>> You are currently paired with <@${profile.accountabilityPartnerId}>!\nCheck in on their goals and keep each other accountable.`
              : ">>> You have not linked an accountability partner yet! Find an ally and run `/community partner user:@partner`."
          )
          .setTimestamp();

        await interaction.reply({ embeds: [embed], ephemeral: true });
        return;
      }

      // Study / Pomodoro Station & Completion Follow-up Buttons
      if (customId.startsWith("study_continue_10")) {
        const parts = customId.split("_");
        const ownerId = parts[3];
        if (ownerId && interaction.user.id !== ownerId) {
          await interaction.reply({
            content: "⚠️ This session menu belongs to another member. Run `/study` or `/timer` to start your own focus block!",
            ephemeral: true
          });
          return;
        }

        const res = startStudySession({
          client,
          userId: interaction.user.id,
          channelId: interaction.channelId!,
          sessionType: "CUSTOM",
          label: "Extended Focus Sprint",
          durationMinutes: 10
        });

        const embed = new EmbedBuilder()
          .setColor(THEME.PRIMARY)
          .setTitle("🔥 Focus Extended +10 Minutes!")
          .setDescription(
            `>>> ⏳ **Momentum mode active for <@${interaction.user.id}>!**\nContinuing focus for **10 more minutes**.\nFinishing: <t:${Math.floor(res.endsAt.getTime() / 1000)}:R> (<t:${Math.floor(res.endsAt.getTime() / 1000)}:t>)\n\n*Keep riding the flow state! You will be alerted with your next options when finished.*`
          )
          .setFooter({ text: "Outliers Study Suite • Ride the flow state" })
          .setTimestamp();

        await interaction.reply({ embeds: [embed] });
        return;
      }

      if (customId.startsWith("study_continue_25") || customId.startsWith("study_pomodoro_25")) {
        const parts = customId.split("_");
        const ownerId = parts[3];
        if (ownerId && interaction.user.id !== ownerId) {
          await interaction.reply({
            content: "⚠️ This session menu belongs to another member. Run `/study` or `/timer` to start your own focus block!",
            ephemeral: true
          });
          return;
        }

        const res = startStudySession({
          client,
          userId: interaction.user.id,
          channelId: interaction.channelId!,
          sessionType: "POMODORO",
          label: "Pomodoro Focus Sprint",
          durationMinutes: 25
        });

        const embed = new EmbedBuilder()
          .setColor(THEME.DANGER)
          .setTitle("🍅 25m Pomodoro Sprint Activated")
          .setDescription(
            `>>> ⏳ **Focus session started for <@${interaction.user.id}>!**\nDuration: **25 minutes**\nFinish time: <t:${Math.floor(res.endsAt.getTime() / 1000)}:R> (<t:${Math.floor(res.endsAt.getTime() / 1000)}:t>)\n\n*Put away all distractions and enter flow state. You will be alerted when complete!*`
          )
          .setFooter({ text: "Outliers Study Suite • Deep Work Protocol" })
          .setTimestamp();

        await interaction.reply({ embeds: [embed] });
        return;
      }

      if (customId.startsWith("study_deep_50")) {
        const parts = customId.split("_");
        const ownerId = parts[3];
        if (ownerId && interaction.user.id !== ownerId) {
          await interaction.reply({
            content: "⚠️ This session menu belongs to another member. Run `/study` or `/timer` to start your own focus block!",
            ephemeral: true
          });
          return;
        }

        const res = startStudySession({
          client,
          userId: interaction.user.id,
          channelId: interaction.channelId!,
          sessionType: "DEEP_STUDY",
          label: "Deep Study Block",
          durationMinutes: 50
        });

        const embed = new EmbedBuilder()
          .setColor(THEME.PRIMARY)
          .setTitle("📚 50m Deep Study Block Activated")
          .setDescription(
            `>>> ⏳ **Deep work session started for <@${interaction.user.id}>!**\nDuration: **50 minutes**\nFinish time: <t:${Math.floor(res.endsAt.getTime() / 1000)}:R> (<t:${Math.floor(res.endsAt.getTime() / 1000)}:t>)\n\n*Lock in on complex problem solving or writing. You will be alerted when complete!*`
          )
          .setFooter({ text: "Outliers Study Suite • Deep Work Protocol" })
          .setTimestamp();

        await interaction.reply({ embeds: [embed] });
        return;
      }

      if (customId.startsWith("study_break_5")) {
        const parts = customId.split("_");
        const ownerId = parts[3];
        if (ownerId && interaction.user.id !== ownerId) {
          await interaction.reply({
            content: "⚠️ This session menu belongs to another member. Run `/study` or `/timer` to start your own focus block!",
            ephemeral: true
          });
          return;
        }

        const res = startStudySession({
          client,
          userId: interaction.user.id,
          channelId: interaction.channelId!,
          sessionType: "SHORT_BREAK",
          label: "Short Break",
          durationMinutes: 5
        });

        const embed = new EmbedBuilder()
          .setColor(THEME.SUCCESS)
          .setTitle("☕ 5m Short Break Started")
          .setDescription(
            `>>> ☕ **Recharge time for <@${interaction.user.id}>!**\nDuration: **5 minutes**\nEnding: <t:${Math.floor(res.endsAt.getTime() / 1000)}:R>\n\n*Hydrate, stretch, and rest your eyes before your next sprint!*`
          )
          .setTimestamp();

        await interaction.reply({ embeds: [embed] });
        return;
      }

      if (customId.startsWith("study_break_15")) {
        const parts = customId.split("_");
        const ownerId = parts[3];
        if (ownerId && interaction.user.id !== ownerId) {
          await interaction.reply({
            content: "⚠️ This session menu belongs to another member. Run `/study` or `/timer` to start your own focus block!",
            ephemeral: true
          });
          return;
        }

        const res = startStudySession({
          client,
          userId: interaction.user.id,
          channelId: interaction.channelId!,
          sessionType: "LONG_BREAK",
          label: "Long Rest & Walk",
          durationMinutes: 15
        });

        const embed = new EmbedBuilder()
          .setColor(THEME.PURPLE)
          .setTitle("🌿 15m Long Break Started")
          .setDescription(
            `>>> 🌿 **Rest well, <@${interaction.user.id}>!**\nDuration: **15 minutes**\nEnding: <t:${Math.floor(res.endsAt.getTime() / 1000)}:R>\n\n*Step away from screens and refresh your mind!*`
          )
          .setTimestamp();

        await interaction.reply({ embeds: [embed] });
        return;
      }

      if (customId.startsWith("study_session_done")) {
        const parts = customId.split("_");
        const ownerId = parts[3];
        if (ownerId && interaction.user.id !== ownerId) {
          await interaction.reply({
            content: "⚠️ This session menu belongs to another member.",
            ephemeral: true
          });
          return;
        }

        const embed = new EmbedBuilder()
          .setColor(THEME.SUCCESS)
          .setTitle("🌟 Outstanding Work Today!")
          .setDescription(
            `>>> 🎯 **Focus block wrapped up for <@${interaction.user.id}>!**\nEvery focused minute compounds toward elite discipline and momentum.\n\n• Check off finished tasks with \`/task list\`\n• Review your consistency streak with \`/dashboard\``
          )
          .setFooter({ text: "Outliers Community • Rest well and recover" })
          .setTimestamp();

        await interaction.reply({ embeds: [embed] });
        return;
      }

      if (customId.startsWith("study_custom_open")) {
        const modal = new ModalBuilder()
          .setCustomId("modal_custom_timer")
          .setTitle("⚙️ Set Custom Study Timer");

        const minutesInput = new TextInputBuilder()
          .setCustomId("modal_timer_minutes")
          .setLabel("Duration in Minutes (e.g. 35, 45, 90)")
          .setStyle(TextInputStyle.Short)
          .setPlaceholder("e.g. 45")
          .setRequired(true);

        const topicInput = new TextInputBuilder()
          .setCustomId("modal_timer_topic")
          .setLabel("Subject / Focus Topic (Optional)")
          .setStyle(TextInputStyle.Short)
          .setPlaceholder("e.g. Math homework, Coding, Reading")
          .setRequired(false);

        modal.addComponents(
          new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(minutesInput),
          new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(topicInput)
        );

        await interaction.showModal(modal);
        return;
      }

      if (customId === "study_status_check") {
        const session = activeStudySessions.get(interaction.user.id);
        if (!session) {
          await interaction.reply({
            content: "ℹ️ You don't have an active study block running right now. Click any button in `/study` to start one!",
            ephemeral: true
          });
          return;
        }

        const embed = new EmbedBuilder()
          .setColor(THEME.INFO)
          .setTitle("⏱️ Active Study Session")
          .setDescription(
            `>>> 🎯 **Topic:** ${session.label}\n⏳ **Remaining:** Ends <t:${Math.floor(session.endsAt.getTime() / 1000)}:R> (<t:${Math.floor(session.endsAt.getTime() / 1000)}:t>)\n🏁 **Total Duration:** ${session.durationMinutes} minutes`
          )
          .setFooter({ text: "Stay focused! You got this." })
          .setTimestamp();

        await interaction.reply({ embeds: [embed], ephemeral: true });
        return;
      }
      return;
    }

    // 3. Handle Modal Submissions
    if (interaction.isModalSubmit()) {
      const customId = interaction.customId;

      if (customId === "modal_task_add") {
        const title = interaction.fields.getTextInputValue("modal_task_title");
        const deadlineStr = interaction.fields.getTextInputValue("modal_task_deadline");
        const priority = interaction.fields.getTextInputValue("modal_task_priority") || "Medium";
        const category = interaction.fields.getTextInputValue("modal_task_category") || "Work";
        const notes = interaction.fields.getTextInputValue("modal_task_notes") || undefined;

        let deadline: Date | null = null;
        if (deadlineStr && deadlineStr.trim()) {
          deadline = parseDeadlineInput(deadlineStr);
        }

        const task = await createTask({
          userId: interaction.user.id,
          guildId: interaction.guildId,
          title,
          priority,
          category,
          deadline,
          description: notes
        });

        const embed = new EmbedBuilder()
          .setColor(THEME.SUCCESS)
          .setTitle("✅ Task Created Successfully")
          .setDescription(`>>> 📌 **#${task.id}: ${task.title}**`)
          .addFields(
            { name: "Category", value: formatCategory(task.category), inline: true },
            { name: "Priority", value: formatPriority(task.priority), inline: true },
            {
              name: "Deadline",
              value: task.deadline
                ? `<t:${Math.floor(task.deadline.getTime() / 1000)}:R> (<t:${Math.floor(task.deadline.getTime() / 1000)}:f>)`
                : "`No deadline set`",
              inline: true
            }
          )
          .setFooter({ text: `Task #${task.id} created! Check your list anytime with /task list.` })
          .setTimestamp();

        await interaction.reply({ embeds: [embed], ephemeral: true });
        return;
      }

      if (customId === "modal_morning_checkin") {
        const priorities = interaction.fields.getTextInputValue("checkin_priorities");
        const notes = interaction.fields.getTextInputValue("checkin_notes") || undefined;

        await saveMorningCheckin({
          userId: interaction.user.id,
          topPriorities: priorities,
          notes
        });

        const embed = new EmbedBuilder()
          .setColor(THEME.SUCCESS)
          .setAuthor({
            name: `Morning Commitment • ${interaction.user.username}`,
            iconURL: interaction.user.displayAvatarURL()
          })
          .setTitle("🌅 Morning Check-In Logged!")
          .setDescription(">>> Great start! Setting clear intentions is how Outliers stay focused.")
          .addFields({
            name: "🎯 Top Priorities Today",
            value: `>>> ${priorities}`,
            inline: false
          })
          .setFooter({ text: "Use /task add to break these down into tracked tasks!" })
          .setTimestamp();

        if (notes) {
          embed.addFields({ name: "📝 Context & Notes", value: notes });
        }

        await interaction.reply({ embeds: [embed] });
        return;
      }

      if (customId === "modal_night_checkin") {
        const accomplished = interaction.fields.getTextInputValue("checkin_accomplished");
        const incomplete = interaction.fields.getTextInputValue("checkin_incomplete") || undefined;
        const notes = interaction.fields.getTextInputValue("checkin_takeaways") || undefined;

        await saveNightCheckin({
          userId: interaction.user.id,
          completedSummary: accomplished,
          incompleteReasons: incomplete,
          notes
        });

        const embed = new EmbedBuilder()
          .setColor(THEME.PRIMARY)
          .setAuthor({
            name: `Evening Accountability • ${interaction.user.username}`,
            iconURL: interaction.user.displayAvatarURL()
          })
          .setTitle("🌙 Night Check-In Recorded!")
          .setDescription(">>> Day concluded! Honest reflection is how we continuously optimize our habits.")
          .addFields({
            name: "✅ Accomplishments",
            value: `>>> ${accomplished}`,
            inline: false
          })
          .setTimestamp();

        if (incomplete) {
          embed.addFields({
            name: "⚠️ Unfinished Tasks & Obstacles",
            value: `>>> ${incomplete}`,
            inline: false
          });
        }

        if (notes) {
          embed.addFields({
            name: "💭 Takeaways for Tomorrow",
            value: `>>> ${notes}`,
            inline: false
          });
        }

        await interaction.reply({ embeds: [embed] });
        return;
      }

      if (customId === "modal_goals_daily") {
        const goal = interaction.fields.getTextInputValue("goal_daily_text");
        await setDailyGoal(interaction.user.id, goal);

        const embed = new EmbedBuilder()
          .setColor(THEME.SUCCESS)
          .setTitle("🎯 Daily Focus Goal Locked In")
          .setDescription(`>>> **Today's North Star:**\n${goal}`)
          .setFooter({ text: "Outliers Focus • Review with /goals daily" })
          .setTimestamp();

        await interaction.reply({ embeds: [embed] });
        return;
      }

      if (customId === "modal_goals_weekly") {
        const goal = interaction.fields.getTextInputValue("goal_weekly_text");
        await setWeeklyGoal(interaction.user.id, goal);

        const embed = new EmbedBuilder()
          .setColor(THEME.PURPLE)
          .setTitle("📅 Weekly Objective Locked In")
          .setDescription(`>>> **This Week's Big Target:**\n${goal}`)
          .setFooter({ text: "Outliers Planning • Review with /goals weekly" })
          .setTimestamp();

        await interaction.reply({ embeds: [embed] });
        return;
      }

      if (customId === "modal_custom_timer") {
        const minStr = interaction.fields.getTextInputValue("modal_timer_minutes");
        const topic = interaction.fields.getTextInputValue("modal_timer_topic") || "Custom Focus Session";

        const mins = parseInt(minStr, 10);
        if (isNaN(mins) || mins <= 0 || mins > 300) {
          await interaction.reply({
            content: "⚠️ Please enter a valid number of minutes between 1 and 300!",
            ephemeral: true
          });
          return;
        }

        const res = startStudySession({
          client,
          userId: interaction.user.id,
          channelId: interaction.channelId!,
          sessionType: "CUSTOM",
          label: topic,
          durationMinutes: mins
        });

        const embed = new EmbedBuilder()
          .setColor(THEME.PRIMARY)
          .setTitle(`⏱️ ${mins}-Minute Focus Timer Started`)
          .setDescription(
            `>>> 🎯 **Topic:** ${topic}\n⏳ **Duration:** ${mins} minutes\n🏁 **Finishing:** <t:${Math.floor(res.endsAt.getTime() / 1000)}:R> (<t:${Math.floor(res.endsAt.getTime() / 1000)}:t>)\n\n*Notification alert will ping you when time is up!*`
          )
          .setTimestamp();

        await interaction.reply({ embeds: [embed] });
        return;
      }

      return;
    }

    // 4. Handle Slash Commands
    if (!interaction.isChatInputCommand()) return;

    // Strict mod-manager authorization for Ivy Bot
    if (IVY_COMMAND_NAMES.has(interaction.commandName)) {
      if (!isModManager(interaction.member as any)) {
        await interaction.reply({
          content: IVY_ACCESS_DENIED_MESSAGE,
          ephemeral: true
        });
        return;
      }
    }

    const command = commandMap.get(interaction.commandName);
    if (!command) return;

    try {
      await command.execute(interaction);
    } catch (error) {
      console.error(`Command error: ${interaction.commandName}`, error);

      const errorEmbed = new EmbedBuilder()
        .setColor(THEME.DANGER)
        .setTitle("❌ Command Execution Error")
        .setDescription(
          `>>> An unexpected error occurred while executing \`/${interaction.commandName}\`. The incident has been recorded to internal logs.`
        )
        .setFooter({ text: "If this continues, check bot permissions or console logs." })
        .setTimestamp();

      const responsePayload = {
        embeds: [errorEmbed],
        ephemeral: true
      };

      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(responsePayload).catch(console.error);
      } else {
        await interaction.reply(responsePayload).catch(console.error);
      }
    }
  });
}
