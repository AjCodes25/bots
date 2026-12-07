import { SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import type { BotCommand } from "../types/command.js";
import { createTaskAddModal } from "../ui/modals/allModals.js";

export const addCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("add")
    .setDescription("Add tasks quickly")
    .addSubcommand(sub =>
      sub
        .setName("task")
        .setDescription("Open the Add Tasks popup directly")
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.showModal(createTaskAddModal("Medium"));
  }
};
