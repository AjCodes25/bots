import {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType,
  type TextChannel,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../../../types/command.js";
import { THEME } from "../../../utils/theme.js";

export const announceCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("announce")
    .setDescription("Publish formatted community announcements")
    .setDefaultMemberPermissions(PermissionFlagsBits.MentionEveryone)
    .addChannelOption(opt =>
      opt
        .setName("channel")
        .setDescription("Channel to publish announcement in")
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(true)
    )
    .addStringOption(opt =>
      opt
        .setName("message")
        .setDescription("Announcement body text")
        .setRequired(true)
    )
    .addStringOption(opt =>
      opt
        .setName("title")
        .setDescription("Optional announcement headline")
        .setRequired(false)
    )
    .addStringOption(opt =>
      opt
        .setName("mention")
        .setDescription("Mention level")
        .addChoices(
          { name: "None", value: "none" },
          { name: "@everyone", value: "everyone" },
          { name: "@here", value: "here" }
        )
        .setRequired(false)
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const channel = interaction.options.getChannel("channel", true) as TextChannel;
    const message = interaction.options.getString("message", true);
    const title = interaction.options.getString("title") || "📢 Outliers Community Announcement";
    const mention = interaction.options.getString("mention") || "none";

    const embed = new EmbedBuilder()
      .setColor(THEME.PRIMARY)
      .setTitle(title)
      .setDescription(`>>> ${message}`)
      .setFooter({
        text: `Published by ${interaction.user.username} • Outliers Community`,
        iconURL: interaction.user.displayAvatarURL()
      })
      .setTimestamp();

    let content: string | undefined = undefined;
    if (mention === "everyone") content = "@everyone";
    else if (mention === "here") content = "@here";

    await channel.send({ content, embeds: [embed] });

    await interaction.reply({
      content: `✅ Announcement published in <#${channel.id}>!`,
      ephemeral: true
    });
  }
};
