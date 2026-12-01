import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../../../types/command.js";
import { buildIvyDashboard } from "../../../ui/dashboards/ivyDashboard.js";

export const ivyHubCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("ivy")
    .setDescription("Open Ivy's Interactive Community & Moderation Dashboard")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  async execute(interaction: ChatInputCommandInteraction) {
    const guildId = interaction.guildId!;
    const guildName = interaction.guild?.name ?? "Server";
    const { embed, components } = await buildIvyDashboard(guildId, guildName);

    await interaction.reply({
      embeds: [embed],
      components,
      ephemeral: true
    });
  }
};
