import {
  SlashCommandBuilder,
  EmbedBuilder,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import {
  getUserTasks,
  rescheduleTask,
  parseDeadlineInput,
  buildTaskListEmbed
} from "../modules/tasks/taskService.js";
import { getUserProfile, updateUserProfile } from "../modules/users/userService.js";
import { THEME } from "../utils/theme.js";

export const deadlineCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("deadline")
    .setDescription("Track deadlines and configure automated alert preferences")
    .addSubcommand(sub =>
      sub
        .setName("upcoming")
        .setDescription("View all tasks with deadlines coming up in the next 7 days")
    )
    .addSubcommand(sub =>
      sub
        .setName("today")
        .setDescription("View all tasks that must be completed today")
    )
    .addSubcommand(sub =>
      sub
        .setName("reschedule")
        .setDescription("Reschedule a task deadline to a new time")
        .addIntegerOption(opt =>
          opt.setName("id").setDescription("Task ID to reschedule").setRequired(true)
        )
        .addStringOption(opt =>
          opt
            .setName("new_time")
            .setDescription("New deadline (e.g. 2h, 1d, 3d or 2026-11-25 18:00)")
            .setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("settings")
        .setDescription("Configure your personal reminder preferences and timezone")
        .addBooleanOption(opt =>
          opt
            .setName("dm_reminders")
            .setDescription("Receive deadline alerts in private DMs (24h, 3h, 30m, Overdue)")
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt
            .setName("timezone")
            .setDescription("Your timezone (e.g. Asia/Kolkata, UTC, America/New_York, Europe/London)")
            .setRequired(false)
        )
        .addBooleanOption(opt =>
          opt
            .setName("leaderboard")
            .setDescription("Show your streak on community leaderboards")
            .setRequired(false)
        )
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const subcommand = interaction.options.getSubcommand();
    const userId = interaction.user.id;

    if (subcommand === "upcoming") {
      const allTasks = await getUserTasks(userId, "PENDING");
      const sevenDaysFromNow = new Date(Date.now() + 7 * 24 * 3600 * 1000);

      const upcoming = allTasks.filter(
        t => t.deadline && t.deadline <= sevenDaysFromNow
      );

      const { embed, components } = buildTaskListEmbed(
        upcoming,
        "🗓️ Upcoming Deadlines (Next 7 Days)",
        interaction.user.username,
        userId
      );

      await interaction.reply({ embeds: [embed], components, ephemeral: true });
      return;
    }

    if (subcommand === "today") {
      const allTasks = await getUserTasks(userId, "PENDING");
      const endOfToday = new Date();
      endOfToday.setHours(23, 59, 59, 999);

      const todayTasks = allTasks.filter(
        t => t.deadline && t.deadline <= endOfToday
      );

      const { embed, components } = buildTaskListEmbed(
        todayTasks,
        "🎯 Tasks Due Today",
        interaction.user.username,
        userId
      );

      await interaction.reply({ embeds: [embed], components, ephemeral: true });
      return;
    }

    if (subcommand === "reschedule") {
      const taskId = interaction.options.getInteger("id", true);
      const newTimeStr = interaction.options.getString("new_time", true);

      const newDeadline = parseDeadlineInput(newTimeStr);
      if (!newDeadline) {
        await interaction.reply({
          content: "⚠️ Invalid time format! Use relative units like `2h`, `1d`, `3d` or `YYYY-MM-DD HH:MM`.",
          ephemeral: true
        });
        return;
      }

      const updated = await rescheduleTask(taskId, userId, newDeadline);
      if (!updated) {
        await interaction.reply({
          content: `⚠️ Could not find task **#${taskId}** to reschedule.`,
          ephemeral: true
        });
        return;
      }

      const embed = new EmbedBuilder()
        .setColor(THEME.WARNING)
        .setTitle(`🗓️ Task #${taskId} Rescheduled`)
        .setDescription(`>>> 📌 **${updated.title}**`)
        .addFields(
          {
            name: "🕒 New Deadline",
            value: `<t:${Math.floor(newDeadline.getTime() / 1000)}:F> (<t:${Math.floor(newDeadline.getTime() / 1000)}:R>)`,
            inline: false
          },
          {
            name: "🔁 Times Rescheduled",
            value: `\`${updated.rescheduledCount}\``,
            inline: true
          }
        )
        .setFooter({ text: "All automated 24h, 3h, and 30m reminders have been re-armed." })
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (subcommand === "settings") {
      const dmReminders = interaction.options.getBoolean("dm_reminders");
      const timezone = interaction.options.getString("timezone");
      const leaderboard = interaction.options.getBoolean("leaderboard");

      const updateData: {
        dmReminders?: boolean;
        timezone?: string;
        shareOnLeaderboard?: boolean;
      } = {};

      if (dmReminders !== null) updateData.dmReminders = dmReminders;
      if (timezone) updateData.timezone = timezone;
      if (leaderboard !== null) updateData.shareOnLeaderboard = leaderboard;

      let profile;
      if (Object.keys(updateData).length > 0) {
        profile = await updateUserProfile(userId, updateData);
      } else {
        profile = await getUserProfile(userId);
      }

      const embed = new EmbedBuilder()
        .setColor(THEME.PRIMARY)
        .setTitle("⚙️ Outliers Member Productivity Preferences")
        .setDescription(">>> Your personal notification rules and timezone configuration:")
        .addFields(
          {
            name: "📩 DM Reminders (24h, 3h, 30m, Overdue)",
            value: profile.dmReminders ? "🟢 `Enabled`" : "🔴 `Disabled`",
            inline: true
          },
          {
            name: "🌍 Timezone",
            value: `\`${profile.timezone}\``,
            inline: true
          },
          {
            name: "🏆 Community Leaderboard Visibility",
            value: profile.shareOnLeaderboard ? "🟢 `Publicly Shared`" : "🔒 `Private / Hidden`",
            inline: true
          }
        )
        .setFooter({ text: "Use /deadline settings to update preferences anytime." })
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return;
    }
  }
};

export const reminderSettingsCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("reminder")
    .setDescription("Configure personal reminder preferences and timezone")
    .addSubcommand(sub =>
      sub
        .setName("settings")
        .setDescription("Configure your personal reminder preferences and timezone")
        .addBooleanOption(opt =>
          opt
            .setName("dm_reminders")
            .setDescription("Receive deadline alerts in private DMs (24h, 3h, 30m, Overdue)")
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt
            .setName("timezone")
            .setDescription("Your timezone (e.g. Asia/Kolkata, UTC, America/New_York, Europe/London)")
            .setRequired(false)
        )
        .addBooleanOption(opt =>
          opt
            .setName("leaderboard")
            .setDescription("Show your streak on community leaderboards")
            .setRequired(false)
        )
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const userId = interaction.user.id;
    const dmReminders = interaction.options.getBoolean("dm_reminders");
    const timezone = interaction.options.getString("timezone");
    const leaderboard = interaction.options.getBoolean("leaderboard");

    const updateData: {
      dmReminders?: boolean;
      timezone?: string;
      shareOnLeaderboard?: boolean;
    } = {};

    if (dmReminders !== null) updateData.dmReminders = dmReminders;
    if (timezone) updateData.timezone = timezone;
    if (leaderboard !== null) updateData.shareOnLeaderboard = leaderboard;

    let profile;
    if (Object.keys(updateData).length > 0) {
      profile = await updateUserProfile(userId, updateData);
    } else {
      profile = await getUserProfile(userId);
    }

    const embed = new EmbedBuilder()
      .setColor(THEME.PRIMARY)
      .setTitle("⚙️ Outliers Member Productivity Preferences")
      .setDescription(">>> Your personal notification rules and timezone configuration:")
      .addFields(
        {
          name: "📩 DM Reminders (24h, 3h, 30m, Overdue)",
          value: profile.dmReminders ? "🟢 `Enabled`" : "🔴 `Disabled`",
          inline: true
        },
        {
          name: "🌍 Timezone",
          value: `\`${profile.timezone}\``,
          inline: true
        },
        {
          name: "🏆 Community Leaderboard Visibility",
          value: profile.shareOnLeaderboard ? "🟢 `Publicly Shared`" : "🔒 `Private / Hidden`",
          inline: true
        }
      )
      .setFooter({ text: "Use /reminder settings to update preferences anytime." })
      .setTimestamp();

    await interaction.reply({ embeds: [embed] });
  }
};
