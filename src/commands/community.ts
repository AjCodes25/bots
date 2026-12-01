import {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import {
  getCommunityLeaderboard,
  setAccountabilityPartner,
  removeAccountabilityPartner,
  createCommunityChallenge,
  getActiveChallenges,
  joinChallenge
} from "../modules/community/communityService.js";
import { getUserProfile } from "../modules/users/userService.js";
import { THEME } from "../utils/theme.js";

export function buildCommunityPanel(username: string): {
  embed: EmbedBuilder;
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const embed = new EmbedBuilder()
    .setColor(THEME.WARNING)
    .setTitle("🏛️ Outliers Community & Accountability Hub")
    .setDescription(
      `>>> Welcome **${username}** to the Outliers community headquarters! Tap any button below for instant 1-click access.`
    )
    .addFields(
      {
        name: "🏆 Consistency Leaderboard",
        value: "View top community streaks and honor members showing up every single day.",
        inline: true
      },
      {
        name: "🎯 Community Challenges",
        value: "Join collective pushes to crush backlogs or conquer deep work sprints.",
        inline: true
      },
      {
        name: "🤝 Accountability Partners",
        value: "Pair up with another member for mutual support and goal auditing.",
        inline: true
      }
    )
    .setFooter({ text: "Outliers Community • Collective accountability breeds excellence" })
    .setTimestamp();

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("community_leaderboard_btn")
      .setLabel("🏆 Leaderboard")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId("community_challenges_btn")
      .setLabel("🎯 Challenges")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("community_partner_btn")
      .setLabel("🤝 Partner Status")
      .setStyle(ButtonStyle.Secondary)
  );

  return { embed, components: [row] };
}

export const communityCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("community")
    .setDescription("Community accountability, leaderboards, and shared challenges")
    .addSubcommand(sub =>
      sub
        .setName("menu")
        .setDescription("Open the Outliers Community Hub (Buttons & Quick Access)")
    )
    .addSubcommand(sub =>
      sub
        .setName("leaderboard")
        .setDescription("View top community members by consistency streak and points")
    )
    .addSubcommand(sub =>
      sub
        .setName("partner")
        .setDescription("Manage your accountability partner")
        .addUserOption(opt =>
          opt
            .setName("user")
            .setDescription("Partner to link with for mutual accountability")
            .setRequired(false)
        )
        .addBooleanOption(opt =>
          opt
            .setName("remove")
            .setDescription("Remove your current accountability partner")
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("challenges")
        .setDescription("View active Outliers community productivity challenges")
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const subcommand = interaction.options.getSubcommand();
    const userId = interaction.user.id;
    const guildId = interaction.guildId ?? "default";

    if (subcommand === "menu") {
      const { embed, components } = buildCommunityPanel(interaction.user.username);
      await interaction.reply({ embeds: [embed], components, ephemeral: true });
      return;
    }

    if (subcommand === "leaderboard") {
      const leaders = await getCommunityLeaderboard(10);

      const embed = new EmbedBuilder()
        .setColor(THEME.WARNING)
        .setTitle("🏆 Outliers Community Consistency Leaderboard")
        .setDescription(
          ">>> Honoring members who show up every single day. Ranked by active streak and points."
        )
        .setTimestamp();

      if (leaders.length === 0) {
        embed.setDescription(">>> *No members on the leaderboard yet. Start completing tasks to climb!*");
      } else {
        const medals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];
        embed.addFields(
          leaders.map((leader, i) => ({
            name: `${medals[i] || "🔹"} <@${leader.userId}>`,
            value: `🔥 **${leader.currentStreak} Day Streak** • ⭐ \`${leader.totalPoints} pts\` • 🎖️ Record: \`${leader.longestStreak}d\``,
            inline: false
          }))
        );
      }

      embed.setFooter({ text: "Want to hide from the leaderboard? Use /deadline settings leaderboard:false" });

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (subcommand === "partner") {
      const partnerUser = interaction.options.getUser("user");
      const remove = interaction.options.getBoolean("remove");

      if (remove) {
        await removeAccountabilityPartner(userId);
        const embed = new EmbedBuilder()
          .setColor(THEME.WARNING)
          .setTitle("Accountability Partner Unlinked")
          .setDescription(">>> Your accountability partner connection has been cleared.")
          .setTimestamp();
        await interaction.reply({ embeds: [embed] });
        return;
      }

      if (partnerUser) {
        if (partnerUser.id === userId) {
          await interaction.reply({
            content: "⚠️ You cannot set yourself as your own accountability partner!",
            ephemeral: true
          });
          return;
        }

        await setAccountabilityPartner(userId, partnerUser.id);

        const embed = new EmbedBuilder()
          .setColor(THEME.SUCCESS)
          .setTitle("🤝 Accountability Partner Linked!")
          .setDescription(
            `>>> You are now paired with <@${partnerUser.id}>! Support each other, verify daily commitments, and push each other to stay consistent.`
          )
          .setFooter({ text: "Outliers Partner Protocol • Mutual growth" })
          .setTimestamp();

        await interaction.reply({ embeds: [embed] });
        return;
      }

      const profile = await getUserProfile(userId);
      const embed = new EmbedBuilder()
        .setColor(THEME.PRIMARY)
        .setTitle("🤝 Your Accountability Partner")
        .setDescription(
          profile.accountabilityPartnerId
            ? `>>> You are currently paired with <@${profile.accountabilityPartnerId}>!\nCheck in on their goals and keep each other accountable.`
            : ">>> You have not linked an accountability partner yet! Find an ally and run `/community partner user:@partner`."
        )
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (subcommand === "challenges") {
      const challenges = await getActiveChallenges(guildId);

      const embed = new EmbedBuilder()
        .setColor(THEME.PRIMARY)
        .setTitle("🎯 Active Outliers Community Challenges")
        .setDescription(
          ">>> Join community-wide pushes to build deep focus, finish backlogs, or hit new milestones together."
        )
        .setTimestamp();

      if (challenges.length === 0) {
        embed.setDescription(">>> *No active challenges at the moment. Administrators can launch one with `/challenge create`!*");
      } else {
        challenges.forEach(ch => {
          embed.addFields({
            name: `🏆 #${ch.id}: ${ch.title}`,
            value: `>>> **Goal:** Complete **${ch.targetCount}** tasks ${ch.category ? `in \`${ch.category}\`` : ""}\n**Ends:** <t:${Math.floor(ch.endDate.getTime() / 1000)}:R>\n*Participants: ${ch.participants.length} members*\n${ch.description}`
          });
        });
      }

      await interaction.reply({ embeds: [embed] });
      return;
    }
  }
};

// Also export standalone /leaderboard command
export const leaderboardCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("leaderboard")
    .setDescription("View top Outliers community members by consistency streak and points"),

  async execute(interaction: ChatInputCommandInteraction) {
    const leaders = await getCommunityLeaderboard(10);

    const embed = new EmbedBuilder()
      .setColor(THEME.WARNING)
      .setTitle("🏆 Outliers Community Consistency Leaderboard")
      .setDescription(
        ">>> Honoring members who show up every single day. Ranked by active streak and points."
      )
      .setTimestamp();

    if (leaders.length === 0) {
      embed.setDescription(">>> *No members on the leaderboard yet. Start completing tasks to climb!*");
    } else {
      const medals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];
      embed.addFields(
        leaders.map((leader, i) => ({
          name: `${medals[i] || "🔹"} <@${leader.userId}>`,
          value: `🔥 **${leader.currentStreak} Day Streak** • ⭐ \`${leader.totalPoints} pts\` • 🎖️ Record: \`${leader.longestStreak}d\``,
          inline: false
        }))
      );
    }

    embed.setFooter({ text: "Want to hide from the leaderboard? Use /deadline settings leaderboard:false" });

    await interaction.reply({ embeds: [embed] });
  }
};
