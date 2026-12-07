import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import { buildStudyStationEmbed } from "../modules/study/studyService.js";

export const studyCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("study")
    .setDescription("Open the interactive Study & Pomodoro Station with 1-click timer buttons"),

  async execute(interaction: ChatInputCommandInteraction) {
    const { embed, components } = buildStudyStationEmbed();
    await interaction.reply({ embeds: [embed], components, ephemeral: true });
  }
};

