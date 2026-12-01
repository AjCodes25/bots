import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import { buildMasterDashboard } from "../ui/dashboards/masterDashboard.js";

export const menuCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("menu")
    .setDescription("Open the Outliers Interactive Operations Hub"),

  async execute(interaction: ChatInputCommandInteraction) {
    const { embed, components } = buildMasterDashboard();
    await interaction.reply({
      embeds: [embed],
      components,
      ephemeral: true
    });
  }
};
