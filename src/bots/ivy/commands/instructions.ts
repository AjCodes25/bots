import {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../../../types/command.js";
import { publishOrUpdateInstruction } from "../modules/instructionService.js";
import { THEME } from "../../../utils/theme.js";

export const instructionsCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("instructions")
    .setDescription("Ivy Channel Instructions & Pinned Template Manager")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addSubcommand(sub =>
      sub
        .setName("post")
        .setDescription("Publish and pin official instructions to a designated channel")
        .addChannelOption(opt =>
          opt
            .setName("channel")
            .setDescription("Target channel to post and pin instructions in")
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
        .addStringOption(opt =>
          opt
            .setName("template")
            .setDescription("Official template to post")
            .addChoices(
              { name: "📜 #rules — Server Rules & Guidelines", value: "RULES" },
              { name: "👋 #welcome — Welcome to Outliers!", value: "WELCOME" },
              { name: "📋 #introductions — Introduction Template", value: "INTRODUCTIONS" },
              { name: "💬 #general — General Discussion", value: "GENERAL" },
              { name: "📅 #weekly-goals — Weekly Planning Template", value: "WEEKLY_GOALS" },
              { name: "🎯 #12-week-year-goals — 12-Week Year Template", value: "TWELVE_WEEK_YEAR" }
            )
            .setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("edit")
        .setDescription("Edit existing pinned instructions without creating duplicates")
        .addChannelOption(opt =>
          opt
            .setName("channel")
            .setDescription("Channel containing the pinned instructions to edit")
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
        .addStringOption(opt =>
          opt
            .setName("new_text")
            .setDescription("Updated instructions markdown text")
            .setRequired(true)
        )
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const subcommand = interaction.options.getSubcommand();
    const guildId = interaction.guildId!;

    if (subcommand === "post") {
      const channel = interaction.options.getChannel("channel", true);
      const templateType = interaction.options.getString("template", true) as any;

      await interaction.deferReply({ ephemeral: true });

      const res = await publishOrUpdateInstruction({
        client: interaction.client,
        guildId,
        channelId: channel.id,
        templateType
      });

      if (!res.success) {
        await interaction.editReply(`❌ Failed to publish instructions: ${res.error}`);
        return;
      }

      const embed = new EmbedBuilder()
        .setColor(THEME.SUCCESS)
        .setTitle("📌 Channel Instructions Published & Pinned")
        .setDescription(
          `>>> Successfully published and pinned **${templateType}** instructions in <#${channel.id}>!\n${res.isEdit ? "*(Updated existing pinned message)*" : "*(Created fresh pinned message)*"}`
        )
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });
      return;
    }

    if (subcommand === "edit") {
      const channel = interaction.options.getChannel("channel", true);
      const newText = interaction.options.getString("new_text", true);

      await interaction.deferReply({ ephemeral: true });

      const res = await publishOrUpdateInstruction({
        client: interaction.client,
        guildId,
        channelId: channel.id,
        templateType: "CUSTOM",
        customText: newText
      });

      if (!res.success) {
        await interaction.editReply(`❌ Failed to edit instructions: ${res.error}`);
        return;
      }

      const embed = new EmbedBuilder()
        .setColor(THEME.SUCCESS)
        .setTitle("✏️ Pinned Instructions Updated")
        .setDescription(
          `>>> Pinned instruction message in <#${channel.id}> was updated without creating duplicates.`
        )
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });
      return;
    }
  }
};
