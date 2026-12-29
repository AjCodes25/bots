import {
  SlashCommandBuilder,
  EmbedBuilder,
  MessageFlags,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../../../types/command.js";
import { BIRTHDAY_CHANNEL_ID, setMemberBirthday } from "../modules/birthdayService.js";
import { prisma } from "../../../database/prisma.js";
import { THEME } from "../../../utils/theme.js";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export const setBirthdayCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("setbirthday")
    .setDescription("Set your birthday so Ivy can celebrate with you")
    .addIntegerOption(opt =>
      opt
        .setName("month")
        .setDescription("Birth month (1 - 12)")
        .setMinValue(1)
        .setMaxValue(12)
        .setRequired(true)
    )
    .addIntegerOption(opt =>
      opt
        .setName("day")
        .setDescription("Birth day (1 - 31)")
        .setMinValue(1)
        .setMaxValue(31)
        .setRequired(true)
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    if (interaction.channelId !== BIRTHDAY_CHANNEL_ID) {
      await interaction.reply({
        content: `🎂 You can only use \`/setbirthday\` in <#${BIRTHDAY_CHANNEL_ID}>!`,
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const month = interaction.options.getInteger("month", true);
    const day = interaction.options.getInteger("day", true);
    const maxDay = DAYS_IN_MONTH[month - 1] ?? 31;

    if (day > maxDay) {
      await interaction.reply({
        content: `⚠️ **${MONTHS[month - 1]}** only has **${maxDay}** days. Please enter a valid date.`,
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    await setMemberBirthday({
      userId: interaction.user.id,
      birthMonth: month,
      birthDay: day,
      isPublic: true
    });

    await interaction.reply({
      content: `🎂 Birthday set to **${MONTHS[month - 1]} ${day}**! Ivy will wish you here in <#${BIRTHDAY_CHANNEL_ID}> on your special day. 🎉`,
      flags: MessageFlags.Ephemeral
    });
  }
};

export const birthdayCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("birthday")
    .setDescription("Ivy Opt-In Birthday Celebrations")
    .addSubcommand(sub =>
      sub
        .setName("set")
        .setDescription("Register your birthday (Voluntary opt-in)")
        .addIntegerOption(opt =>
          opt
            .setName("month")
            .setDescription("Birth month (1 - 12)")
            .setMinValue(1)
            .setMaxValue(12)
            .setRequired(true)
        )
        .addIntegerOption(opt =>
          opt
            .setName("day")
            .setDescription("Birth day (1 - 31)")
            .setMinValue(1)
            .setMaxValue(31)
            .setRequired(true)
        )
        .addBooleanOption(opt =>
          opt
            .setName("public")
            .setDescription("Announce greeting publicly in the celebration channel on your birthday?")
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("view")
        .setDescription("View your registered birthday and privacy setting")
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const subcommand = interaction.options.getSubcommand();
    const userId = interaction.user.id;

    if (subcommand === "set") {
      const month = interaction.options.getInteger("month", true);
      const day = interaction.options.getInteger("day", true);
      const isPublic = interaction.options.getBoolean("public") ?? true;

      await setMemberBirthday({
        userId,
        birthMonth: month,
        birthDay: day,
        isPublic
      });

      const embed = new EmbedBuilder()
        .setColor(THEME.SUCCESS)
        .setTitle("🎂 Birthday Registered!")
        .setDescription(
          `>>> **Date:** \`${MONTHS[month - 1]} ${day}\`\n**Celebration Greeting:** ${isPublic ? "🟢 `Publicly Announced`" : "🔒 `Private / No Public Greeting`"}\n\n*Thank you for sharing with the Bizzies community!*`
        )
        .setFooter({ text: "Use /birthday set to update anytime." })
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (subcommand === "view") {
      const record = await prisma.memberBirthday.findUnique({
        where: { userId }
      });

      if (!record) {
        await interaction.reply({
          content: "ℹ️ You haven't registered your birthday yet. Run `/birthday set` to register (completely voluntary)!",
          ephemeral: true
        });
        return;
      }

      const embed = new EmbedBuilder()
        .setColor(THEME.PRIMARY)
        .setTitle("🎂 Your Birthday Settings")
        .setDescription(
          `>>> **Registered Date:** \`${MONTHS[record.birthMonth - 1]} ${record.birthDay}\`\n**Visibility:** ${record.isPublic ? "🟢 `Public Announcement Enabled`" : "🔒 `Private`"}`
        )
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }
  }
};
