import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../../../types/command.js";
import { buildJaxDashboard } from "../../../ui/dashboards/jaxDashboard.js";

export const jaxHubCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("jax")
    .setDescription("Open Jax's Interactive Focus & Ambience Music Station"),

  async execute(interaction: ChatInputCommandInteraction) {
    const guildId = interaction.guildId!;
    const { embed, components } = buildJaxDashboard(guildId);

    await interaction.reply({
      embeds: [embed],
      components,
      ephemeral: true
    });
  }
};
