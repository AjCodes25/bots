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
      .setTitle("🚀 Enzo Commands")
      .setDescription("Tap any command below to run it:")
      .addFields(
        {
          name: "📋 Tasks",
          value: [
            `${cmd("add task")} — Add 5 tasks and save, then click "Add Task" to add more.`,
            `${cmd("mytask")} — Open your private task board`,
            `${cmd("findmytask")} — Jump to your \`#to-dos\` board`,
            `${cmd("completed")} — View completed tasks`,
            `${cmd("incomplete")} — View pending tasks`
          ].join("\n"),
          inline: false
        },
        {
          name: "⏱️ Timer & Deadlines",
          value: [
            `${cmd("timer")} — Start or manage a timer`,
            `${cmd("deadline")} — View upcoming deadlines`,
            `${cmd("reminder")} — Set or manage reminders`
          ].join("\n"),
          inline: false
        },
        {
          name: "📊 Progress",
          value: [
            `${cmd("dashboard")} — View your productivity stats`,
            `${cmd("leaderboard")} — View weekly rankings`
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
