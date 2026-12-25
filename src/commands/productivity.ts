import {
  SlashCommandBuilder,
  EmbedBuilder,
  MessageFlags,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import {
  calculateUserStats,
  buildDashboardEmbed,
  buildDashboardImagePayload,
  getDashboardFiles,
  buildWeeklyReportEmbed,
  buildMonthlyReportEmbed
} from "../modules/productivity/productivityService.js";
import { THEME } from "../utils/theme.js";

export const productivityCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("productivity")
    .setDescription("View your personal productivity dashboard, consistency streak, and reports")
    .addSubcommand(sub =>
      sub
        .setName("dashboard")
        .setDescription("View your complete personal productivity dashboard")
    )
    .addSubcommand(sub =>
      sub
        .setName("streak")
        .setDescription("Check your current consistency streak and milestones")
    )
    .addSubcommand(sub =>
      sub
        .setName("weekly")
        .setDescription("Generate your weekly productivity briefing")
    )
    .addSubcommand(sub =>
      sub
        .setName("monthly")
        .setDescription("Generate your 30-day productivity retrospective")
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const subcommand = interaction.options.getSubcommand();
    const userId = interaction.user.id;
    const stats = await calculateUserStats(userId);

    if (subcommand === "dashboard") {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const payload = await buildDashboardImagePayload(interaction.user);
      await interaction.editReply({ ...payload, flags: MessageFlags.IsComponentsV2 });
      return;
    }

    if (subcommand === "streak") {
      const tier =
        stats.currentStreak >= 30
          ? "💎 Titan (30+ Days)"
          : stats.currentStreak >= 14
          ? "🔥 Dedicated (14+ Days)"
          : stats.currentStreak >= 7
          ? "⚡ Consistent (7+ Days)"
          : stats.currentStreak >= 3
          ? "🌱 In Motion (3+ Days)"
          : "🚀 Just Started";

      const embed = new EmbedBuilder()
        .setColor(THEME.WARNING)
        .setTitle(`🔥 ${interaction.user.username}'s Consistency Streak`)
        .setDescription(
          `>>> Consistency is the core foundation of **Bizzies**. Complete at least one task every day to keep your momentum alive!`
        )
        .addFields(
          {
            name: "🔥 Active Streak",
            value: `\`${stats.currentStreak} Consecutive Days\``,
            inline: true
          },
          {
            name: "🏆 Longest Record",
            value: `\`${stats.longestStreak} Days\``,
            inline: true
          },
          {
            name: "🎖️ Rank Tier",
            value: tier,
            inline: true
          },
          {
            name: "⭐ Bizzies Points",
            value: `\`${stats.totalPoints} points\``,
            inline: true
          }
        )
        .setFooter({ text: "Every completed task counts towards your streak!" })
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (subcommand === "weekly") {
      const embed = buildWeeklyReportEmbed(interaction.user, stats);
      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (subcommand === "monthly") {
      const embed = buildMonthlyReportEmbed(interaction.user, stats);
      await interaction.reply({ embeds: [embed] });
      return;
    }
  }
};

// Also export separate top-level /dashboard command for convenience!
export const dashboardCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("dashboard")
    .setDescription("Open your personal Bizzies productivity dashboard"),

  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const payload = await buildDashboardImagePayload(interaction.user);
    await interaction.editReply({ ...payload, flags: MessageFlags.IsComponentsV2 });
  }
};
