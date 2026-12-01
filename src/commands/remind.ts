import {
  SlashCommandBuilder,
  EmbedBuilder,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import {
  parseDuration,
  createReminder,
  getUserReminders,
  cancelReminder
} from "../modules/reminders/reminderService.js";
import { THEME } from "../utils/theme.js";

export const remindCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("remind")
    .setDescription("Set and manage persistent reminders")
    .addSubcommand(subcommand =>
      subcommand
        .setName("set")
        .setDescription("Schedule a reminder")
        .addStringOption(option =>
          option
            .setName("time")
            .setDescription("Duration, e.g. 10m, 2h, 1d, 30s, 1w")
            .setRequired(true)
        )
        .addStringOption(option =>
          option
            .setName("message")
            .setDescription("What should NexusBot remind you about?")
            .setRequired(true)
        )
        .addStringOption(option =>
          option
            .setName("repeat")
            .setDescription("Set recurring schedule")
            .addChoices(
              { name: "Hourly", value: "hourly" },
              { name: "Daily", value: "daily" },
              { name: "Weekly", value: "weekly" }
            )
            .setRequired(false)
        )
    )
    .addSubcommand(subcommand =>
      subcommand
        .setName("list")
        .setDescription("List all your upcoming reminders")
    )
    .addSubcommand(subcommand =>
      subcommand
        .setName("cancel")
        .setDescription("Cancel an active reminder")
        .addIntegerOption(option =>
          option
            .setName("id")
            .setDescription("The ID of the reminder to cancel (find with /remind list)")
            .setRequired(true)
        )
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const subcommand = interaction.options.getSubcommand();
    const userId = interaction.user.id;
    const channelId = interaction.channelId;
    const guildId = interaction.guildId;

    if (subcommand === "set") {
      const timeStr = interaction.options.getString("time", true);
      const message = interaction.options.getString("message", true);
      const repeat = interaction.options.getString("repeat");

      const durationMs = parseDuration(timeStr);
      if (!durationMs) {
        await interaction.reply({
          content:
            "⚠️ **Invalid duration format!** Please use units like `s` (seconds), `m` (minutes), `h` (hours), `d` (days), or `w` (weeks).\n*Examples: `10m`, `2h`, `1d`, `30s`, `1h30m`*",
          ephemeral: true
        });
        return;
      }

      const remindAt = new Date(Date.now() + durationMs);
      const isRecurring = Boolean(repeat);

      const reminder = await createReminder({
        guildId,
        channelId,
        userId,
        message,
        remindAt,
        isRecurring,
        repeatInterval: repeat
      });

      const embed = new EmbedBuilder()
        .setColor(THEME.SUCCESS)
        .setAuthor({
          name: "Reminder Scheduled",
          iconURL: interaction.user.displayAvatarURL()
        })
        .setTitle("⏰ Persistent Reminder Created")
        .setDescription(`>>> 📌 **Note:**\n${message}`)
        .addFields(
          {
            name: "🗓️ Trigger Countdown",
            value: `<t:${Math.floor(remindAt.getTime() / 1000)}:R>`,
            inline: true
          },
          {
            name: "🕒 Exact Time",
            value: `<t:${Math.floor(remindAt.getTime() / 1000)}:F>`,
            inline: true
          },
          {
            name: "🔁 Recurrence",
            value: repeat ? `Every **${repeat}**` : "`One-time`",
            inline: true
          },
          {
            name: "🆔 Reminder ID",
            value: `\`#${reminder.id}\``,
            inline: true
          },
          {
            name: "📢 Destination",
            value: `<#${channelId}>`,
            inline: true
          }
        )
        .setFooter({ text: `Cancel anytime with /remind cancel id:${reminder.id}` })
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (subcommand === "list") {
      const reminders = await getUserReminders(userId);

      if (reminders.length === 0) {
        const emptyEmbed = new EmbedBuilder()
          .setColor(THEME.INFO)
          .setTitle("⏰ Your Reminder Schedule")
          .setDescription(">>> You have no pending reminders! Schedule a new one with `/remind set`.")
          .setTimestamp();

        await interaction.reply({ embeds: [emptyEmbed], ephemeral: true });
        return;
      }

      const embed = new EmbedBuilder()
        .setColor(THEME.PRIMARY)
        .setAuthor({
          name: `${interaction.user.username}'s Reminders`,
          iconURL: interaction.user.displayAvatarURL()
        })
        .setTitle(`⏰ Active Reminders Agenda (${reminders.length})`)
        .setDescription(">>> List of your upcoming scheduled alerts stored in SQLite:")
        .addFields(
          reminders.map(r => ({
            name: `🆔 #${r.id} • Fires <t:${Math.floor(r.remindAt.getTime() / 1000)}:R> ${r.isRecurring ? `(🔁 ${r.repeatInterval})` : ""}`,
            value: `>>> 📌 ${r.message.length > 150 ? r.message.slice(0, 147) + "..." : r.message}\n*Channel: <#${r.channelId}>*`
          }))
        )
        .setFooter({ text: "To cancel: /remind cancel id:<number>" })
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (subcommand === "cancel") {
      const id = interaction.options.getInteger("id", true);
      const cancelled = await cancelReminder(id, userId);

      if (!cancelled) {
        await interaction.reply({
          content: `⚠️ Could not find an active reminder with ID **#${id}** belonging to you. Use \`/remind list\` to verify.`,
          ephemeral: true
        });
        return;
      }

      const embed = new EmbedBuilder()
        .setColor(THEME.SUCCESS)
        .setTitle("✅ Reminder Cancelled")
        .setDescription(`>>> Reminder **#${id}** ("*${cancelled.message}*") has been removed from the schedule.`)
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }
  }
};
