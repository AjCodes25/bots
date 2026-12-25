import {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import {
  buildEnzoDashboard,
  findUserPublicTaskBoardMessage
} from "../ui/dashboards/enzoDashboard.js";

export const mytaskCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("mytask")
    .setDescription("Open your private dismissible task board right here"),

  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const { components, files } = await buildEnzoDashboard(
      interaction.user.id,
      interaction.user.username
    );
    await interaction.editReply({
      components,
      files,
      flags: MessageFlags.IsComponentsV2
    });
  }
};

export const findmytaskCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("findmytask")
    .setDescription("Get a direct jump link to your public #to-dos task board message"),

  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ ephemeral: true });
    const msg = await findUserPublicTaskBoardMessage({
      guild: interaction.guild,
      fallbackChannel: interaction.channel as any,
      userId: interaction.user.id,
      botUserId: interaction.client.user?.id
    });

    if (!msg) {
      await interaction.editReply({
        content:
          "🔍 Couldn't find a recent `#to-dos` board for you yet.\n" +
          "Use `/add task` to create tasks or `/mytask` to open your private task board right now!"
      });
      return;
    }

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setLabel("Jump to My #to-dos Board")
        .setEmoji("🔗")
        .setStyle(ButtonStyle.Link)
        .setURL(msg.url)
    );

    await interaction.editReply({
      content: `📌 Found your task board in <#${msg.channelId}>! Click below to jump straight to it:`,
      components: [row]
    });
  }
};
