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
import { getUserProfile } from "../modules/users/userService.js";
import { THEME } from "../utils/theme.js";

export const deadlineCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("deadline")
    .setDescription("Track deadlines — pick an option above or press Enter for today's deadlines")
    .addBooleanOption(opt =>
      opt
        .setName("upcoming")
        .setDescription("View deadlines coming up in the next 7 days")
        .setRequired(false)
    )
    .addBooleanOption(opt =>
      opt
        .setName("today")
        .setDescription("View tasks that must be finished today")
        .setRequired(false)
    )
    .addStringOption(opt =>
      opt
        .setName("reschedule")
        .setDescription("Reschedule a task: '<id> <new_time>' (e.g. '1 2h' or '3 1d')")
        .setRequired(false)
    )
    .addBooleanOption(opt =>
      opt
        .setName("settings")
        .setDescription("View your deadline & DM alert settings")
        .setRequired(false)
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const userId = interaction.user.id;
    const wantUpcoming = interaction.options.getBoolean("upcoming");
    const wantReschedule = interaction.options.getString("reschedule")?.trim();
    const wantSettings = interaction.options.getBoolean("settings");

    if (wantReschedule) {
      const parts = wantReschedule.split(/\s+/);
      const taskId = parseInt(parts[0] ?? "", 10);
      const newTimeStr = parts.slice(1).join(" ");
      const newDeadline = newTimeStr ? parseDeadlineInput(newTimeStr) : null;

      if (isNaN(taskId) || !newDeadline) {
        await interaction.reply({
          content: "⚠️ Format: `<task_id> <new_time>` — e.g. `1 2h` or `3 1d`.",
          ephemeral: true
        });
        return;
      }

      const updated = await rescheduleTask(taskId, userId, newDeadline);
      if (!updated) {
        await interaction.reply({ content: `⚠️ Task #${taskId} not found.`, ephemeral: true });
        return;
      }

      await interaction.reply({
        content: `🔄 Rescheduled **#${updated.id}: ${updated.title}** to <t:${Math.floor(newDeadline.getTime() / 1000)}:R>.`,
        ephemeral: true
      });
      return;
    }

    if (wantSettings) {
      const profile = await getUserProfile(userId);
      const embed = new EmbedBuilder()
        .setColor(0x8B5CF6)
        .setTitle("⚙️ Deadline & Reminder Settings")
        .setDescription(
          `• **DM Reminders:** ${profile.dmReminders ? "🟢 On" : "⚪ Off"}\n` +
          `• **Leaderboard:** ${profile.shareOnLeaderboard ? "🟢 Visible" : "⚪ Hidden"}\n` +
          `• **Timezone:** \`${profile.timezone}\``
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (wantUpcoming) {
      const now = new Date();
      const in7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
      const pending = await getUserTasks(userId, "PENDING");
      const upcoming = pending.filter(t => t.deadline && t.deadline >= now && t.deadline <= in7Days);
      const { embed, components } = buildTaskListEmbed(upcoming, "🗓️ Upcoming Deadlines (Next 7 Days)", interaction.user.username, userId);
      await interaction.reply({ embeds: [embed], components, ephemeral: true });
      return;
    }

    // Default / today
    const now = new Date();
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
    const pending = await getUserTasks(userId, "PENDING");
    const todayTasks = pending.filter(t => t.deadline && t.deadline <= endOfToday);
    const { embed, components } = buildTaskListEmbed(todayTasks, "📅 Deadlines Due Today", interaction.user.username, userId);
    await interaction.reply({ embeds: [embed], components, ephemeral: true });
  }
};
