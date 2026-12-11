import { SlashCommandBuilder, EmbedBuilder, type ChatInputCommandInteraction } from "discord.js";
import type { BotCommand } from "../../../types/command.js";

export const enzoHubCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("enzo")
    .setDescription("View the Bizzies productivity command directory"),

  async execute(interaction: ChatInputCommandInteraction) {
    const client = interaction.client;
    const guild = interaction.guild;

    const idByName = new Map<string, string>();
    if (guild) {
      const fetched = await guild.commands.fetch().catch(() => null);
      if (fetched) {
        for (const c of fetched.values()) {
          idByName.set(c.name, c.id);
        }
      }
    }

    const cmd = (fullCommand: string): string => {
      const root = fullCommand.split(" ")[0]!;
      const id = idByName.get(root);
      return id ? `</${fullCommand}:${id}>` : `\`/${fullCommand}\``;
    };

    const embed = new EmbedBuilder()
      .setColor(0x8B5CF6)
      .setAuthor({
        name: `${client.user.username} • Bizzies Command Directory`,
        iconURL: client.user.displayAvatarURL()
      })
      .setTitle("🚀 Bizzies Productivity Commands")
      .setDescription(
        ">>> Click any command below to auto-fill it in your message bar."
      )
      .addFields(
        {
          name: "📋 Tasks",
          value: [
            `${cmd("add task")} • Open the 5-task Add Tasks popup directly`,
            `${cmd("task")} • Pick an action (**Add**, **Edit**, **Menu**, **Cancel**)`
          ].join("\n"),
          inline: false
        },
        {
          name: "⏱️ Focus Timer",
          value: [
            `${cmd("timer")} • Pick **pomodoro**, **custom**, **status**, **cancel** (or press Enter for the hub)`
          ].join("\n"),
          inline: false
        },
        {
          name: "🎯 Deadlines & Reminders",
          value: [
            `${cmd("deadline")} • Pick **upcoming**, **today**, **reschedule**, or **settings**`
          ].join("\n"),
          inline: false
        },
        {
          name: "🌙 Night Check-In",
          value: [
            `${cmd("checkin night")} • Open your private daily Night Check-In & summary`
          ].join("\n"),
          inline: false
        },
        {
          name: "📊 Analytics & Leaderboard",
          value: [
            `${cmd("dashboard")} • View your Personal Productivity Dashboard`,
            `${cmd("leaderboard")} • Weekly \`/timer\` focus & \`/add\` tasks leaderboard`
          ].join("\n"),
          inline: false
        }
      )
      .setFooter({
        text: "Bizzies • Stay consistent! 💜",
        iconURL: guild?.iconURL() ?? client.user.displayAvatarURL()
      })
      .setTimestamp();

    await interaction.reply({ embeds: [embed], ephemeral: true });
  }
};
