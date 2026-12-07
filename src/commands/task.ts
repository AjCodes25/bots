import {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import {
  createTask,
  editTask,
  deleteTask,
  completeTask,
  getUserTasks,
  parseDeadlineInput,
  buildTaskListEmbed,
  formatCategory,
  formatPriority
} from "../modules/tasks/taskService.js";
import { THEME } from "../utils/theme.js";
import {
  startTaskTimer,
  pauseTaskTimer,
  resumeTaskTimer,
  stopTaskTimer,
  getActiveUserTimer,
  calculateTrackedHours
} from "../bots/enzo/modules/taskTimerService.js";
import { buildEnzoDashboard } from "../ui/dashboards/enzoDashboard.js";
import { createTaskAddModal } from "../ui/modals/allModals.js";

export function buildTaskPanel(username: string): {
  embed: EmbedBuilder;
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const embed = new EmbedBuilder()
    .setColor(THEME.PRIMARY)
    .setTitle("📋 Bizzies Task Command Hub")
    .setDescription(
      `>>> Welcome **${username}**! Manage your tasks easily using the 1-click buttons below. No complicated command syntax needed!`
    )
    .addFields(
      {
        name: "➕ Quick Add Task",
        value: "Opens an easy popup form to create a new task with title and deadline.",
        inline: true
      },
      {
        name: "☑️ Interactive Checklist",
        value: "View your personal to-do list with interactive checkboxes to check off tasks.",
        inline: true
      },
      {
        name: "⏳ Pending & Overdue",
        value: "Filter only active commitments or tasks needing urgent attention.",
        inline: true
      }
    )
    .setFooter({ text: "Bizzies Task System • 1-Click Control Panel" })
    .setTimestamp();

  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("panel_task_add")
      .setLabel("➕ Add Task (Popup Form)")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId("panel_task_list")
      .setLabel("☑️ My Checklist")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("panel_task_pending")
      .setLabel("⏳ Pending")
      .setStyle(ButtonStyle.Secondary)
  );

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("panel_task_overdue")
      .setLabel("🚨 Overdue")
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId("panel_task_dashboard")
      .setLabel("📊 My Dashboard")
      .setStyle(ButtonStyle.Secondary)
  );

  return { embed, components: [row1, row2] };
}

export const taskCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("task")
    .setDescription("Bizzies Personal Task Management System")
    .addSubcommand(sub =>
      sub
        .setName("menu")
        .setDescription("Open the interactive Task Control Hub (Buttons & Popup Forms for easy use)")
    )
    .addSubcommand(sub =>
      sub
        .setName("add")
        .setDescription("Create a new personal task")
        .addStringOption(opt =>
          opt.setName("title").setDescription("Task title (leave blank to open Add Tasks popup)").setRequired(false)
        )
        .addIntegerOption(opt =>
          opt
            .setName("deadline_value")
            .setDescription("Deadline number (e.g. 2, 30, 5)")
            .setMinValue(1)
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt
            .setName("deadline_unit")
            .setDescription("Unit of time for deadline (default: Hours)")
            .addChoices(
              { name: "Minutes", value: "minutes" },
              { name: "Hours", value: "hours" },
              { name: "Days", value: "days" },
              { name: "Weeks", value: "weeks" }
            )
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt
            .setName("priority")
            .setDescription("Priority (default: Medium)")
            .addChoices(
              { name: "🔴 High", value: "High" },
              { name: "🟡 Medium", value: "Medium" },
              { name: "🟢 Low", value: "Low" }
            )
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt
            .setName("category")
            .setDescription("Category (default: Work)")
            .addChoices(
              { name: "💼 Work", value: "Work" },
              { name: "📚 Study", value: "Study" },
              { name: "🚀 Business", value: "Business" },
              { name: "🏋️ Fitness", value: "Fitness" },
              { name: "👤 Personal", value: "Personal" }
            )
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt.setName("notes").setDescription("Optional extra notes").setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("list")
        .setDescription("View your personal task list")
        .addStringOption(opt =>
          opt
            .setName("filter")
            .setDescription("Filter tasks by status")
            .addChoices(
              { name: "Pending", value: "PENDING" },
              { name: "Completed", value: "COMPLETED" },
              { name: "Overdue", value: "OVERDUE" },
              { name: "All", value: "ALL" }
            )
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt
            .setName("category")
            .setDescription("Filter by category")
            .addChoices(
              { name: "Work", value: "Work" },
              { name: "Study", value: "Study" },
              { name: "Business", value: "Business" },
              { name: "Fitness", value: "Fitness" },
              { name: "Personal", value: "Personal" }
            )
            .setRequired(false)
        )
        .addBooleanOption(opt =>
          opt
            .setName("share")
            .setDescription("Share task list publicly in the channel (default: false, private to you)")
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("complete")
        .setDescription("Mark a task as finished")
        .addIntegerOption(opt =>
          opt.setName("id").setDescription("Task ID number").setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("delete")
        .setDescription("Delete a task")
        .addIntegerOption(opt =>
          opt.setName("id").setDescription("Task ID to remove").setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("edit")
        .setDescription("Modify an existing task")
        .addIntegerOption(opt =>
          opt.setName("id").setDescription("Task ID to edit").setRequired(true)
        )
        .addStringOption(opt =>
          opt.setName("title").setDescription("New title").setRequired(false)
        )
        .addStringOption(opt =>
          opt
            .setName("priority")
            .setDescription("New priority")
            .addChoices(
              { name: "High", value: "High" },
              { name: "Medium", value: "Medium" },
              { name: "Low", value: "Low" }
            )
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt
            .setName("category")
            .setDescription("New category")
            .addChoices(
              { name: "Work", value: "Work" },
              { name: "Study", value: "Study" },
              { name: "Business", value: "Business" },
              { name: "Fitness", value: "Fitness" },
              { name: "Personal", value: "Personal" }
            )
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt.setName("deadline").setDescription("New deadline (e.g. 2h, 1d)").setRequired(false)
        )
        .addStringOption(opt =>
          opt.setName("notes").setDescription("New notes").setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub.setName("pending").setDescription("Quick view of all your pending tasks")
    )
    .addSubcommand(sub =>
      sub.setName("overdue").setDescription("Quick view of your overdue tasks")
    )
    .addSubcommandGroup(group =>
      group
        .setName("timer")
        .setDescription("Task-based time tracking (Start, pause, resume & stop against a task)")
        .addSubcommand(sub =>
          sub
            .setName("start")
            .setDescription("Start a live timer against an individual task")
            .addIntegerOption(opt =>
              opt.setName("id").setDescription("Task ID to track time against").setRequired(true)
            )
        )
        .addSubcommand(sub =>
          sub.setName("pause").setDescription("Pause your currently running task timer")
        )
        .addSubcommand(sub =>
          sub.setName("resume").setDescription("Resume your paused task timer")
        )
        .addSubcommand(sub =>
          sub
            .setName("stop")
            .setDescription("Stop timer, record actual time spent, and compare with estimate")
        )
        .addSubcommand(sub =>
          sub.setName("status").setDescription("Check your active task timer status and tracked time")
        )
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const subcommandGroup = interaction.options.getSubcommandGroup(false);
    const subcommand = interaction.options.getSubcommand();
    const userId = interaction.user.id;
    const guildId = interaction.guildId;

    // Handle /task timer <subcommand>
    if (subcommandGroup === "timer") {
      if (subcommand === "start") {
        const taskId = interaction.options.getInteger("id", true);
        const res = await startTaskTimer({
          userId,
          taskId,
          guildId,
          channelId: interaction.channelId
        });

        if (!res.success) {
          await interaction.reply({
            content: res.error,
            ephemeral: true
          });
          return;
        }

        const embed = new EmbedBuilder()
          .setColor(THEME.SUCCESS)
          .setTitle("⏱️ Task Timer Started")
          .setDescription(
            `>>> 🎯 **Now Tracking:** Task #${res.task!.id}: **${res.task!.title}**\nTimer is live and recording actual working duration.\n\n*Estimated duration: ${res.task!.estimatedMinutes ? `\`${res.task!.estimatedMinutes}m\`` : "`None specified`"}*`
          )
          .setFooter({ text: "Use /task timer pause, stop, or status to manage your time." })
          .setTimestamp();

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(`tasktimer_pause_${userId}`)
            .setLabel("⏸️ Pause Timer")
            .setStyle(ButtonStyle.Secondary),
          new ButtonBuilder()
            .setCustomId(`tasktimer_stop_${userId}`)
            .setLabel("⏹️ Stop & Record")
            .setStyle(ButtonStyle.Danger),
          new ButtonBuilder()
            .setCustomId(`task_complete_${res.task!.id}_${userId}`)
            .setLabel("✅ Mark Task Done")
            .setStyle(ButtonStyle.Success)
        );

        await interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
        return;
      }

      if (subcommand === "pause") {
        const res = await pauseTaskTimer(userId);
        if (!res) {
          await interaction.reply({
            content: "⚠️ You do not have an active task timer running right now.",
            ephemeral: true
          });
          return;
        }

        const embed = new EmbedBuilder()
          .setColor(THEME.WARNING)
          .setTitle("⏸️ Task Timer Paused")
          .setDescription(
            `>>> Paused tracking for **${res.session.label}**.\nAccumulated so far: \`${Math.round(res.session.accumulatedSeconds / 60)} minutes\`.\nClick below or run \`/task timer resume\` when ready to continue!`
          )
          .setTimestamp();

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(`tasktimer_resume_${userId}`)
            .setLabel("▶️ Resume Timer")
            .setStyle(ButtonStyle.Primary),
          new ButtonBuilder()
            .setCustomId(`tasktimer_stop_${userId}`)
            .setLabel("⏹️ Stop & Finalize")
            .setStyle(ButtonStyle.Danger)
        );

        await interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
        return;
      }

      if (subcommand === "resume") {
        const res = await resumeTaskTimer(userId);
        if (!res) {
          await interaction.reply({
            content: "⚠️ No paused task timer found. Start one with `/task timer start id:<id>`.",
            ephemeral: true
          });
          return;
        }

        const embed = new EmbedBuilder()
          .setColor(THEME.SUCCESS)
          .setTitle("▶️ Task Timer Resumed")
          .setDescription(`>>> Resumed tracking on **${res.session.label}**! Stay focused.`)
          .setTimestamp();

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(`tasktimer_pause_${userId}`)
            .setLabel("⏸️ Pause Timer")
            .setStyle(ButtonStyle.Secondary),
          new ButtonBuilder()
            .setCustomId(`tasktimer_stop_${userId}`)
            .setLabel("⏹️ Stop & Record")
            .setStyle(ButtonStyle.Danger)
        );

        await interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
        return;
      }

      if (subcommand === "stop") {
        const res = await stopTaskTimer(userId, interaction.client);
        if (!res) {
          await interaction.reply({
            content: "⚠️ You don't have an active or paused task timer to stop.",
            ephemeral: true
          });
          return;
        }

        const totals = await calculateTrackedHours(userId);

        const embed = new EmbedBuilder()
          .setColor(THEME.PRIMARY)
          .setTitle("⏹️ Task Timer Stopped & Logged")
          .setDescription(
            `>>> ⏱️ **Tracked Session Logged for Task #${res.task.id}: ${res.task.title}**`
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

        await interaction.reply({ embeds: [embed], ephemeral: true });
        return;
      }

      if (subcommand === "status") {
        const active = await getActiveUserTimer(userId);
        if (!active) {
          await interaction.reply({
            content: "ℹ️ No task timer is actively running. Start one with `/task timer start id:<id>`.",
            ephemeral: true
          });
          return;
        }

        const elapsedSeconds =
          active.accumulatedSeconds +
          Math.floor((Date.now() - active.lastResumedAt.getTime()) / 1000);

        const embed = new EmbedBuilder()
          .setColor(THEME.INFO)
          .setTitle("⏱️ Live Task Timer Status")
          .setDescription(
            `>>> 🎯 **Active Task:** ${active.label}\n⏳ **Elapsed Time:** \`${Math.floor(elapsedSeconds / 60)}m ${elapsedSeconds % 60}s\`\nStatus: 🟢 \`RUNNING\``
          )
          .setTimestamp();

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(`tasktimer_pause_${userId}`)
            .setLabel("⏸️ Pause")
            .setStyle(ButtonStyle.Secondary),
          new ButtonBuilder()
            .setCustomId(`tasktimer_stop_${userId}`)
            .setLabel("⏹️ Stop & Record")
            .setStyle(ButtonStyle.Danger)
        );

        await interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
        return;
      }
    }

    if (subcommand === "menu") {
      const { embed, components, files } = await buildEnzoDashboard(interaction.user.id, interaction.user.username);
      await interaction.reply({ embeds: [embed], components, files, ephemeral: true });
      return;
    }

    if (subcommand === "add") {
      const title = interaction.options.getString("title")?.trim();
      if (!title) {
        await interaction.showModal(createTaskAddModal("Medium"));
        return;
      }
      const deadlineValue = interaction.options.getInteger("deadline_value");
      const deadlineUnit = interaction.options.getString("deadline_unit") ?? "hours";
      const priority = interaction.options.getString("priority") ?? "Medium";
      const category = interaction.options.getString("category") ?? "Work";
      const notes = interaction.options.getString("notes");

      let deadline: Date | null = null;
      if (deadlineValue) {
        let multiplier = 60 * 60 * 1000; // hours
        if (deadlineUnit === "minutes") multiplier = 60 * 1000;
        if (deadlineUnit === "days") multiplier = 24 * 60 * 60 * 1000;
        if (deadlineUnit === "weeks") multiplier = 7 * 24 * 60 * 60 * 1000;
        deadline = new Date(Date.now() + deadlineValue * multiplier);
      }

      const task = await createTask({
        userId,
        guildId,
        title,
        priority,
        category,
        deadline,
        estimatedMinutes: deadlineValue && deadlineUnit === "minutes" ? deadlineValue : null,
        description: notes
      });

      const embed = new EmbedBuilder()
        .setColor(THEME.SUCCESS)
        .setTitle("✅ Task Created Successfully")
        .setDescription(`>>> 📌 **#${task.id}: ${task.title}**`)
        .addFields(
          {
            name: "Category",
            value: formatCategory(task.category),
            inline: true
          },
          {
            name: "Priority",
            value: formatPriority(task.priority),
            inline: true
          },
          {
            name: "Deadline",
            value: task.deadline
              ? `<t:${Math.floor(task.deadline.getTime() / 1000)}:R> (<t:${Math.floor(task.deadline.getTime() / 1000)}:f>)`
              : "`No deadline set`",
            inline: true
          }
        )
        .setFooter({ text: `Task ID #${task.id} • Use /task complete id:${task.id} when finished!` })
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (subcommand === "list") {
      const filter = (interaction.options.getString("filter") as "PENDING" | "COMPLETED" | "OVERDUE" | "ALL") ?? "PENDING";
      const category = interaction.options.getString("category") ?? undefined;
      const share = interaction.options.getBoolean("share") ?? false;

      const tasks = await getUserTasks(userId, filter, category);
      const title = `📋 Task List • ${filter} ${category ? `(${category})` : ""}`;
      const { embed, components } = buildTaskListEmbed(tasks, title, interaction.user.username, userId);

      await interaction.reply({
        embeds: [embed],
        components,
        ephemeral: !share
      });
      return;
    }

    if (subcommand === "pending") {
      const tasks = await getUserTasks(userId, "PENDING");
      const { embed, components } = buildTaskListEmbed(tasks, "⏳ Your Pending Commitments", interaction.user.username, userId);

      await interaction.reply({
        embeds: [embed],
        components,
        ephemeral: true
      });
      return;
    }

    if (subcommand === "overdue") {
      const tasks = await getUserTasks(userId, "OVERDUE");
      const { embed, components } = buildTaskListEmbed(tasks, "🚨 Overdue Tasks Action Required", interaction.user.username, userId);
      embed.setColor(THEME.DANGER);

      await interaction.reply({
        embeds: [embed],
        components,
        ephemeral: true
      });
      return;
    }

    if (subcommand === "complete") {
      const taskId = interaction.options.getInteger("id", true);
      const result = await completeTask(taskId, userId);

      if (!result) {
        await interaction.reply({
          content: `⚠️ Could not find task **#${taskId}** on your account.`,
          ephemeral: true
        });
        return;
      }

      const { task, streakInfo } = result;

      const embed = new EmbedBuilder()
        .setColor(THEME.SUCCESS)
        .setTitle("🎉 Task Completed!")
        .setDescription(`>>> 🎯 **#${task.id}: ${task.title}** is marked as done.`)
        .addFields(
          {
            name: "🔥 Consistency Streak",
            value: `\`${streakInfo.currentStreak} Days\``,
            inline: true
          },
          {
            name: "⏱️ Timeliness",
            value: task.completedOnTime ? "🟢 On Time" : "🟡 Finished Past Deadline",
            inline: true
          }
        )
        .setFooter({ text: "Progress logged to your Bizzies Productivity Profile!" })
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (subcommand === "delete") {
      const taskId = interaction.options.getInteger("id", true);
      const deleted = await deleteTask(taskId, userId);

      if (!deleted) {
        await interaction.reply({
          content: `⚠️ Could not find task **#${taskId}** to delete.`,
          ephemeral: true
        });
        return;
      }

      await interaction.reply({
        content: `🗑️ Successfully deleted task **#${taskId}**: "${deleted.title}".`,
        ephemeral: true
      });
      return;
    }

    if (subcommand === "edit") {
      const taskId = interaction.options.getInteger("id", true);
      const title = interaction.options.getString("title") ?? undefined;
      const priority = interaction.options.getString("priority") ?? undefined;
      const category = interaction.options.getString("category") ?? undefined;
      const notes = interaction.options.getString("notes") ?? undefined;
      const deadlineStr = interaction.options.getString("deadline");

      let deadline: Date | undefined = undefined;
      if (deadlineStr) {
        const parsed = parseDeadlineInput(deadlineStr);
        if (parsed) deadline = parsed;
      }

      const updated = await editTask(taskId, userId, {
        title,
        priority,
        category,
        description: notes,
        deadline
      });

      if (!updated) {
        await interaction.reply({
          content: `⚠️ Could not find task **#${taskId}** to update.`,
          ephemeral: true
        });
        return;
      }

      const embed = new EmbedBuilder()
        .setColor(THEME.SUCCESS)
        .setTitle(`✏️ Task #${taskId} Updated`)
        .setDescription(`>>> 📌 **${updated.title}**`)
        .addFields(
          { name: "Priority", value: formatPriority(updated.priority), inline: true },
          { name: "Category", value: formatCategory(updated.category), inline: true },
          {
            name: "Deadline",
            value: updated.deadline
              ? `<t:${Math.floor(updated.deadline.getTime() / 1000)}:R>`
              : "`None`",
            inline: true
          }
        )
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }
  }
};
