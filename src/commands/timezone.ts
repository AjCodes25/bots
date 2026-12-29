import { SlashCommandBuilder, MessageFlags, type ChatInputCommandInteraction } from "discord.js";
import type { BotCommand } from "../types/command.js";
import { prisma } from "../database/prisma.js";
import { getLocalDateParts, parseUtcOffsetCommandInput } from "../utils/timezone.js";

export const setTimezoneCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("settimezone")
    .setDescription("Set your personal UTC timezone (UTC-12 to UTC+14)")
    .addStringOption(opt =>
      opt
        .setName("utc")
        .setDescription("Select + or -")
        .setRequired(true)
        .addChoices(
          { name: "+", value: "+" },
          { name: "-", value: "-" }
        )
    )
    .addStringOption(opt =>
      opt
        .setName("offset")
        .setDescription("Hours from UTC (e.g. 0, 5:30, 5.5, 8; -12 to +14)")
        .setRequired(true)
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const sign = interaction.options.getString("utc", true);
    const rawOffset = interaction.options.getString("offset", true);

    const parsed = parseUtcOffsetCommandInput(sign, rawOffset);
    if (!parsed) {
      await interaction.reply({
        content:
          "⚠️ Invalid UTC offset. Use `UTC-12` to `UTC+14` (examples: `0`, `5:30`, `5.5`, `8`, `12`, `14`).",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    await prisma.userProfile.upsert({
      where: { userId: interaction.user.id },
      create: {
        userId: interaction.user.id,
        timezone: parsed.stored
      },
      update: {
        timezone: parsed.stored
      }
    });

    const local = getLocalDateParts(new Date(), parsed.stored);
    const hh = String(local.hour).padStart(2, "0");
    const mm = String(local.minute).padStart(2, "0");

    await interaction.reply({
      content: `🕒 Timezone set to **${parsed.stored}** (your current local time: **${hh}:${mm}**).`,
      flags: MessageFlags.Ephemeral
    });
  }
};
