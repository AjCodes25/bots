import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../../../types/command.js";
import { buildEnzoDashboard } from "../../../ui/dashboards/enzoDashboard.js";

export const enzoHubCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("enzo")
    .setDescription("Open Enzo's Cute Productivity & Focus Companion"),

  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply();
    const { embed, components, files } = await buildEnzoDashboard(interaction.user.id, interaction.user.username);
    await interaction.editReply({
      embeds: [embed],
      components,
      files
    });
  }
};
