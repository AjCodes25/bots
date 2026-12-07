import { SlashCommandBuilder, EmbedBuilder, type ChatInputCommandInteraction } from "discord.js";
import type { BotCommand } from "../../../types/command.js";
import { THEME } from "../../../utils/theme.js";

export const enzoHubCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("enzo")
    .setDescription("View the complete Enzo productivity & accountability command directory"),

  async execute(interaction: ChatInputCommandInteraction) {
    const client = interaction.client;

    const embed = new EmbedBuilder()
      .setColor(THEME.PRIMARY)
      .setAuthor({
        name: `${client.user.username} • Bizzies Productivity Hub`,
        iconURL: client.user.displayAvatarURL()
      })
      .setTitle("🚀 Bizzies Productivity & Accountability System")
      .setDescription(
        ">>> Welcome to **Bizzies**! Your personal productivity assistant and community accountability system. Below is your complete guide to all commands."
      )
      .addFields(
        {
          name: "🎮 1-Click Interactive Hubs (Non-Techie Friendly!)",
          value: [
            "`/add` • Open the Add Tasks popup directly",
            "`/task menu` • Interactive Task Hub (Buttons + Popup Modal Forms)",
            "`/study` • 1-Click Pomodoro & Study Station (25m/50m/Break timers)",
            "`/checkin menu` • Daily Accountability Hub (Morning, Night & Goals)",
            "`/community menu` • Bizzies Community Hub (Leaderboard & Challenges)"
          ].join("\n"),
          inline: false
        },
        {
          name: "📋 Task Management",
          value: [
            "`/add` • Add tasks all at once via popup",
            "`/task menu` • Open the 1-click button control hub",
            "`/task add` • Create tasks (leave title blank for popup!)",
            "`/task list` • Browse personal checklist with interactive checkboxes",
            "`/task pending` • Quick list of your active commitments",
            "`/task overdue` • View all tasks needing immediate attention",
            "`/task complete` • Mark tasks finished (with streak bonus)",
            "`/task edit` • Update task title, deadline, priority, or notes",
            "`/task delete` • Remove a task"
          ].join("\n"),
          inline: false
        },
        {
          name: "⏱️ Study & Focus Station",
          value: [
            "`/study` • Instant Pomodoro & deep study station with cycle alert buttons",
            "`/timer start` • Start custom focus countdown with label",
            "`/timer pomodoro` • Instant 1-click 25-minute Pomodoro sprint",
            "`/timer status` • View remaining time on active timer",
            "`/timer cancel` • Stop and cancel running focus timer"
          ].join("\n"),
          inline: false
        },
        {
          name: "🎯 Deadline & Reminder Tracking",
          value: [
            "`/deadline upcoming` • View deadlines coming up in the next 7 days",
            "`/deadline today` • View tasks that must be finished today",
            "`/deadline reschedule` • Adjust a deadline to a new time",
            "`/deadline settings` or `/reminder settings` • Toggle DM alerts (24h, 3h, 30m, Overdue) & set timezone"
          ].join("\n"),
          inline: false
        },
        {
          name: "📊 Productivity Analytics",
          value: [
            "`/dashboard` • Open your complete personal productivity dashboard",
            "`/productivity streak` • Check your consecutive day consistency streak",
            "`/productivity weekly` • Generate your 7-day productivity review",
            "`/productivity monthly` • Generate your 30-day productivity retrospective"
          ].join("\n"),
          inline: false
        },
        {
          name: "🌅 Daily Accountability Check-Ins",
          value: [
            "`/checkin morning` • Commit to your top 3 priorities for today",
            "`/checkin night` • Reflect on accomplishments and unfinished tasks",
            "`/goals daily` • Set or view today's primary focus goal",
            "`/goals weekly` • Set or view your main weekly objective"
          ].join("\n"),
          inline: false
        },
        {
          name: "🏆 Community & Accountability Partners",
          value: [
            "`/leaderboard` • Community rankings by consistency streak & points",
            "`/community partner` • Pair with an accountability partner for mutual growth",
            "`/community challenges` • View and join active community pushes"
          ].join("\n"),
          inline: false
        },
        {
          name: "🛡️ Server Tools & Utilities",
          value: [
            "`/welcome` • Server greeting and auto-role onboarding",
            "`/antispam` • Automated anti-flood, duplicate, and invite security",
            "`/remind` • Quick custom reminders with recurrence",
            "`/ping` • System latency, uptime & health diagnostics"
          ].join("\n"),
          inline: false
        }
      )
      .setFooter({
        text: "Bizzies Community • Consistency over intensity. Build daily!",
        iconURL: interaction.guild?.iconURL() ?? client.user.displayAvatarURL()
      })
      .setTimestamp();

    await interaction.reply({ embeds: [embed], ephemeral: true });
  }
};
