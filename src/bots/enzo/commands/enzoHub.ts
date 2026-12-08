import { SlashCommandBuilder, EmbedBuilder, type ChatInputCommandInteraction } from "discord.js";
import type { BotCommand } from "../../../types/command.js";
import { THEME } from "../../../utils/theme.js";

export const enzoHubCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("enzo")
    .setDescription("View the complete Bizzies productivity & accountability command directory"),

  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ ephemeral: true });
    const client = interaction.client;

    const fetched = interaction.guild
      ? await interaction.guild.commands.fetch().catch(() => null)
      : await client.application?.commands.fetch().catch(() => null);

    const idByName = new Map<string, string>();
    if (fetched) {
      for (const c of fetched.values()) {
        idByName.set(c.name, c.id);
      }
    }

    const cmd = (fullCommand: string): string => {
      const root = fullCommand.split(" ")[0]!;
      const id = idByName.get(root);
      return id ? `</${fullCommand}:${id}>` : `\`/${fullCommand}\``;
    };

    const embed = new EmbedBuilder()
      .setColor(THEME.PRIMARY)
      .setAuthor({
        name: `${client.user.username} • Bizzies Productivity Hub`,
        iconURL: client.user.displayAvatarURL()
      })
      .setTitle("🚀 Bizzies Productivity & Accountability System")
      .setDescription(
        ">>> Welcome to **Bizzies**! Click any command below to auto-fill it in your message bar."
      )
      .addFields(
        {
          name: "🎮 1-Click Interactive Hubs (Non-Techie Friendly!)",
          value: [
            `${cmd("add task")} • Open the Add Tasks popup directly`,
            `${cmd("task menu")} • Interactive Task Hub (Buttons + Popup Modal Forms)`,
            `${cmd("timer 25m")} / ${cmd("timer 50m")} • Instant Pomodoro & Deep Study sprints`,
            `${cmd("checkin menu")} • Daily Accountability Hub (Morning, Night & Goals)`,
            `${cmd("community menu")} • Bizzies Community Hub (Leaderboard & Challenges)`
          ].join("\n"),
          inline: false
        },
        {
          name: "📋 Task Management",
          value: [
            `${cmd("add task")} • Add tasks all at once via popup`,
            `${cmd("task menu")} • Open the 1-click button control hub`,
            `${cmd("task add")} • Create tasks (leave title blank for popup!)`,
            `${cmd("task list")} • Browse personal checklist with interactive checkboxes`,
            `${cmd("task pending")} • Quick list of your active commitments`,
            `${cmd("task overdue")} • View all tasks needing immediate attention`,
            `${cmd("task complete")} • Mark tasks finished (with streak bonus)`,
            `${cmd("task edit")} • Update task title, deadline, priority, or notes`,
            `${cmd("task delete")} • Remove a task`
          ].join("\n"),
          inline: false
        },
        {
          name: "⏱️ Study & Focus Timer",
          value: [
            `${cmd("timer pomodoro")} • Pick 25m, 50m, 15m, or Break presets`,
            `${cmd("timer 25m")} • Instant 25-minute Pomodoro sprint (5m break)`,
            `${cmd("timer 50m")} • Instant 50-minute Deep Study block (10m break)`,
            `${cmd("timer custom")} • Custom timer with work & break sections`,
            `${cmd("timer start")} • Start custom focus countdown with unit & label`,
            `${cmd("timer status")} • View remaining time on active timer`,
            `${cmd("timer cancel")} • Stop and cancel running focus timer`,
            `${cmd("timer checkin")} • Quick morning or night check-in`
          ].join("\n"),
          inline: false
        },
        {
          name: "🎯 Deadline & Reminder Tracking",
          value: [
            `${cmd("deadline upcoming")} • View deadlines coming up in the next 7 days`,
            `${cmd("deadline today")} • View tasks that must be finished today`,
            `${cmd("deadline reschedule")} • Adjust a deadline to a new time`,
            `${cmd("deadline settings")} or ${cmd("reminder settings")} • Toggle DM alerts (24h, 3h, 30m, Overdue) & set timezone`
          ].join("\n"),
          inline: false
        },
        {
          name: "📊 Productivity Analytics",
          value: [
            `${cmd("dashboard")} • Open your complete personal productivity dashboard`,
            `${cmd("productivity streak")} • Check your consecutive day consistency streak`,
            `${cmd("productivity weekly")} • Generate your 7-day productivity review`,
            `${cmd("productivity monthly")} • Generate your 30-day productivity retrospective`
          ].join("\n"),
          inline: false
        },
        {
          name: "🌙 Daily Accountability Check-Ins",
          value: [
            `${cmd("checkin night")} • Reflect on accomplishments and unfinished tasks`,
            `${cmd("goals daily")} • Set or view today's primary focus goal`,
            `${cmd("goals weekly")} • Set or view your main weekly objective`
          ].join("\n"),
          inline: false
        },
        {
          name: "🏆 Community & Accountability Partners",
          value: [
            `${cmd("leaderboard")} • Community rankings by consistency streak & points`,
            `${cmd("community partner")} • Pair with an accountability partner for mutual growth`,
            `${cmd("community challenges")} • View and join active community pushes`
          ].join("\n"),
          inline: false
        },
        {
          name: "🛡️ Server Tools & Utilities",
          value: [
            `${cmd("welcome")} • Server greeting and auto-role onboarding`,
            `${cmd("antispam")} • Automated anti-flood, duplicate, and invite security`,
            `${cmd("remind")} • Quick custom reminders with recurrence`,
            `${cmd("ping")} • System latency, uptime & health diagnostics`
          ].join("\n"),
          inline: false
        }
      )
      .setFooter({
        text: "Bizzies Community • Consistency over intensity. Build daily!",
        iconURL: interaction.guild?.iconURL() ?? client.user.displayAvatarURL()
      })
      .setTimestamp();

    await interaction.editReply({ embeds: [embed] });
  }
};
