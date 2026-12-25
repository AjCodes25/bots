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
            `${cmd("add task")} • Open the Add Tasks popup directly`,
            `${cmd("mytask")} • Open your private dismissible task board`,
            `${cmd("findmytask")} • Jump straight to your \`#to-dos\` board`,
            `${cmd("completed")} • View your completed tasks & recorded time`,
            `${cmd("incomplete")} • View your incomplete & pending tasks`
          ].join("\n"),
          inline: false
        },
        {
          name: "⏱️ Focus Timer",
          value: [
            `${cmd("timer")} • Open your Focus Timer Hub (presets, custom, & task timer)`
          ].join("\n"),
          inline: false
        },
        {
          name: "🎯 Deadlines & Reminders",
          value: [
            `${cmd("deadline")} • View deadlines grouped by Today, Tomorrow, In 2 Days, & In 3 Days`,
            `${cmd("remind set")} • Set personal reminders (\`list\` / \`cancel\`)`
          ].join("\n"),
          inline: false
        },
        {
          name: "📊 Analytics & Leaderboard",
          value: [
            `${cmd("dashboard")} • View your visual Productivity Dashboard`,
            `${cmd("goals")} • Set your daily North Star & weekly objective`,
            `${cmd("leaderboard")} • View the weekly focus & tasks leaderboard`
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
