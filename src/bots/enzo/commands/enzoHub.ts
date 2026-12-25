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
            `${cmd("mytask")} • Open your private dismissible task board`,
            `${cmd("findmytask")} • Jump straight to your \`#to-dos\` message`,
            `${cmd("completed")} • View your completed tasks & recorded focus time`,
            `${cmd("incomplete")} • View your incomplete & pending tasks`
          ].join("\n"),
          inline: false
        },
        {
          name: "⏱️ Focus Timer",
          value: [
            `${cmd("timer")} • Open your focus timer hub (Presets, Custom, Today's Task Timer)`
          ].join("\n"),
          inline: false
        },
        {
          name: "🎯 Deadlines & Reminders",
          value: [
            `${cmd("deadline")} • View upcoming deadlines (Today, Tomorrow, In 2 Days, In 3 Days)`,
            `${cmd("remind")} • Set, list, or cancel personal reminders`
          ].join("\n"),
          inline: false
        },
        {
          name: "📊 Analytics & Leaderboard",
          value: [
            `${cmd("dashboard")} • View your custom Productivity Dashboard`,
            `${cmd("leaderboard")} • View weekly focus & task rankings`,
            `${cmd("goals")} • Set your daily goal & weekly objective`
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
