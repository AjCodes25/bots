import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../../../types/command.js";
import { buildLiveClockCard } from "../../../ui/dashboards/enzoDashboard.js";

export const clockCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("clock")
    .setDescription("Display your live ticking Focus Clock and countdown"),

  async execute(interaction: ChatInputCommandInteraction) {
    const { embed, components } = await buildLiveClockCard(
      interaction.user.id,
      interaction.user.username
    );

    await interaction.reply({
      embeds: [embed],
      components,
      ephemeral: true
    });
  }
};
