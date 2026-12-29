import {
  SlashCommandBuilder,
  EmbedBuilder,
  MessageFlags,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../../../types/command.js";
import { BIRTHDAY_CHANNEL_ID, setMemberBirthday } from "../modules/birthdayService.js";
import { createBirthdayModal } from "../../../ui/modals/allModals.js";
import { prisma } from "../../../database/prisma.js";
import { THEME } from "../../../utils/theme.js";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

export const setBirthdayCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("setbirthday")
    .setDescription("Set your birthday so Ivy can celebrate with you"),

  async execute(interaction: ChatInputCommandInteraction) {
    if (interaction.channelId !== BIRTHDAY_CHANNEL_ID) {
      await interaction.reply({
        content: `🎂 You can only use \`/setbirthday\` in <#${BIRTHDAY_CHANNEL_ID}>!`,
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const profile = await prisma.userProfile.findUnique({
      where: { userId: interaction.user.id },
      select: { timezone: true }
    });
    const prefillTz = profile?.timezone && profile.timezone !== "Asia/Kolkata" ? profile.timezone : "UTC+5:30";
    await interaction.showModal(createBirthdayModal(prefillTz));
  }
};

export const removeBirthdayCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("removebirthday")
    .setDescription("Remove your registered birthday from Ivy"),

  async execute(interaction: ChatInputCommandInteraction) {
    if (interaction.channelId !== BIRTHDAY_CHANNEL_ID) {
      await interaction.reply({
        content: `🎂 You can only use \`/removebirthday\` in <#${BIRTHDAY_CHANNEL_ID}>!`,
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const deleted = await prisma.memberBirthday.deleteMany({
      where: { userId: interaction.user.id }
    });

    await interaction.reply({
      content:
        deleted.count > 0
          ? "🗑️ Your birthday has been removed from Ivy."
          : "ℹ️ You don't have a birthday registered with Ivy.",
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
