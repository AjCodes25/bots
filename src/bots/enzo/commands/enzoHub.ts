import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../../../types/command.js";
import { buildEnzoDashboard } from "../../../ui/dashboards/enzoDashboard.js";

export const enzoHubCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("enzo")
    .setDescription("Open Enzo's Interactive Personal Productivity Dashboard"),

  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ ephemeral: true });
    const { embed, components } = await buildEnzoDashboard(interaction.user.id, interaction.user.username);
    await interaction.editReply({
      embeds: [embed],
      components
    });
  }
};
