import {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import {
  saveMorningCheckin,
  saveNightCheckin,
  setDailyGoal,
  setWeeklyGoal
} from "../modules/checkins/checkinService.js";
import { getUserProfile } from "../modules/users/userService.js";
import { calculateTrackedHours } from "../bots/enzo/modules/taskTimerService.js";
import { prisma } from "../database/prisma.js";
import { THEME } from "../utils/theme.js";

export function buildCheckinPanel(username: string): {
  embed: EmbedBuilder;
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const embed = new EmbedBuilder()
    .setColor(THEME.PRIMARY)
    .setTitle("🌅 Outliers Daily Accountability Hub")
    .setDescription(
      `>>> Welcome **${username}**! Consistent morning intention-setting and evening reflection drive compounding results.\nUse the 1-click buttons below to log your check-ins and goals via quick popup forms!`
    )
    .addFields(
      {
        name: "🌅 Morning Check-In",
        value: "Set your top 3 daily priorities and today's execution mindset.",
        inline: true
      },
      {
        name: "🌙 Night Reflection",
        value: "Record what you accomplished and review incomplete items.",
        inline: true
      },
      {
        name: "🎯 Focus Goals",
        value: "Anchor your daily North Star or your broader weekly target.",
        inline: true
      }
    )
    .setFooter({ text: "Outliers Accountability • Showing up every single day" })
    .setTimestamp();

  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("checkin_morning_btn")
      .setLabel("🌅 Morning Check-In")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId("checkin_night_btn")
      .setLabel("🌙 Night Reflection")
      .setStyle(ButtonStyle.Primary)
  );

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("goals_daily_btn")
      .setLabel("🎯 Today's Focus Goal")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("goals_weekly_btn")
      .setLabel("📅 Weekly Objective")
      .setStyle(ButtonStyle.Secondary)
  );

  return { embed, components: [row1, row2] };
}

export const checkinCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("checkin")
    .setDescription("Daily morning and night accountability check-ins")
    .addSubcommand(sub =>
      sub
        .setName("menu")
        .setDescription("Open the interactive Check-In & Goals Hub (Buttons & Popup Forms)")
    )
    .addSubcommand(sub =>
      sub
        .setName("morning")
        .setDescription("Start your day with your top 3 priorities")
        .addStringOption(opt =>
          opt
            .setName("priorities")
            .setDescription("What are your top 3 main priorities for today?")
            .setRequired(true)
        )
        .addStringOption(opt =>
          opt
            .setName("notes")
            .setDescription("Mindset, obstacles, or extra context")
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("night")
        .setDescription("Close your day with accountability reflection")
        .addStringOption(opt =>
          opt
            .setName("accomplished")
            .setDescription("What did you accomplish today?")
            .setRequired(true)
        )
        .addStringOption(opt =>
          opt
            .setName("incomplete_reasons")
            .setDescription("If any task was not finished, what was the reason?")
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt
            .setName("notes")
            .setDescription("Key takeaways or plan for tomorrow")
            .setRequired(false)
        )
        .addBooleanOption(opt =>
          opt
            .setName("share_publicly")
            .setDescription("Share summary publicly in #night-check-in (default: false, private to you)")
            .setRequired(false)
        )
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const subcommand = interaction.options.getSubcommand();
    const userId = interaction.user.id;

    if (subcommand === "menu") {
      const { embed, components } = buildCheckinPanel(interaction.user.username);
      await interaction.reply({ embeds: [embed], components, ephemeral: true });
      return;
    }

    if (subcommand === "morning") {
      const priorities = interaction.options.getString("priorities", true);
      const notes = interaction.options.getString("notes");

      await saveMorningCheckin({
        userId,
        topPriorities: priorities,
        notes
      });

      const embed = new EmbedBuilder()
        .setColor(THEME.SUCCESS)
        .setAuthor({
          name: `Morning Commitment • ${interaction.user.username}`,
          iconURL: interaction.user.displayAvatarURL()
        })
        .setTitle("🌅 Morning Check-In Logged!")
        .setDescription(
          `>>> Great start! Setting clear intentions is how Outliers stay focused.`
        )
        .addFields(
          {
            name: "🎯 Top Priorities Today",
            value: `>>> ${priorities}`,
            inline: false
          }
        )
        .setFooter({ text: "Use /task add to break these down into tracked tasks!" })
        .setTimestamp();

      if (notes) {
        embed.addFields({ name: "📝 Context & Notes", value: notes });
      }

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (subcommand === "night") {
      const accomplished = interaction.options.getString("accomplished", true);
      const incompleteReasons = interaction.options.getString("incomplete_reasons");
      const notes = interaction.options.getString("notes");
      const sharePublicly = interaction.options.getBoolean("share_publicly") ?? false;

      const now = new Date();
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

      const [completedToday, pendingCount, tracked] = await Promise.all([
        prisma.task.count({
          where: { userId, status: "COMPLETED", completedAt: { gte: startOfToday } }
        }),
        prisma.task.count({
          where: { userId, status: "PENDING" }
        }),
        calculateTrackedHours(userId)
      ]);

      const trackedHours = Math.round((tracked.todaySeconds / 3600) * 10) / 10;

      await saveNightCheckin({
        userId,
        completedSummary: accomplished,
        incompleteReasons,
        notes
      });

      // Update checkin record with trackedHours and sharing flag
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      await prisma.dailyCheckin.updateMany({
        where: { userId, date: todayStr, type: "NIGHT" },
        data: {
          trackedHours,
          isPublicShared: sharePublicly
        }
      });

      const embed = new EmbedBuilder()
        .setColor(THEME.PRIMARY)
        .setAuthor({
          name: `Evening Accountability • ${interaction.user.username}`,
          iconURL: interaction.user.displayAvatarURL()
        })
        .setTitle("🌙 Night Check-In Recorded")
        .setDescription(
          `>>> Day concluded! Honest reflection is how we continuously optimize our habits.`
        )
        .addFields(
          {
            name: "⏱️ Tracked Deep Work Today",
            value: `\`${tracked.todayFormatted}\` logged`,
            inline: true
          },
          {
            name: "📋 Today's Output",
            value: `**${completedToday}** completed • **${pendingCount}** pending`,
            inline: true
          },
          {
            name: "✅ Accomplishments",
            value: `>>> ${accomplished}`,
            inline: false
          }
        )
        .setTimestamp();

      if (incompleteReasons) {
        embed.addFields({
          name: "⚠️ Unfinished Tasks & Obstacles",
          value: `>>> ${incompleteReasons}`,
          inline: false
        });
      }

      if (notes) {
        embed.addFields({
          name: "💭 Takeaways for Tomorrow",
          value: `>>> ${notes}`,
          inline: false
        });
      }

      embed.setFooter({
        text: sharePublicly
          ? "Shared to community • Private task details were kept hidden."
          : "Saved privately to your Outliers profile."
      });

      await interaction.reply({
        embeds: [embed],
        ephemeral: !sharePublicly
      });
      return;
    }
  }
};

export const goalsCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("goals")
    .setDescription("Set and view your personal Outliers goals")
    .addSubcommand(sub =>
      sub
        .setName("daily")
        .setDescription("Set your primary focus goal for today")
        .addStringOption(opt =>
          opt.setName("goal").setDescription("Your main goal for today").setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("weekly")
        .setDescription("Set your high-level weekly objective")
        .addStringOption(opt =>
          opt.setName("goal").setDescription("Your main goal for the week").setRequired(false)
        )
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const subcommand = interaction.options.getSubcommand();
    const userId = interaction.user.id;
    const goalInput = interaction.options.getString("goal");

    if (subcommand === "daily") {
      if (goalInput) {
        await setDailyGoal(userId, goalInput);
        const embed = new EmbedBuilder()
          .setColor(THEME.SUCCESS)
          .setTitle("🎯 Daily Focus Goal Updated")
          .setDescription(`>>> **Today's North Star:**\n${goalInput}`)
          .setTimestamp();
        await interaction.reply({ embeds: [embed] });
        return;
      }

      const profile = await getUserProfile(userId);
      const embed = new EmbedBuilder()
        .setColor(THEME.PRIMARY)
        .setTitle("🎯 Your Daily Focus Goal")
        .setDescription(
          profile.dailyGoal
            ? `>>> **Current Focus:**\n${profile.dailyGoal}`
            : ">>> *No daily goal set yet. Set one with `/goals daily goal:<your goal>`!*"
        )
        .setTimestamp();
      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (subcommand === "weekly") {
      if (goalInput) {
        await setWeeklyGoal(userId, goalInput);
        const embed = new EmbedBuilder()
          .setColor(THEME.SUCCESS)
          .setTitle("📅 Weekly Objective Updated")
          .setDescription(`>>> **This Week's Target:**\n${goalInput}`)
          .setTimestamp();
        await interaction.reply({ embeds: [embed] });
        return;
      }

      const profile = await getUserProfile(userId);
      const embed = new EmbedBuilder()
        .setColor(THEME.PURPLE)
        .setTitle("📅 Your Weekly Objective")
        .setDescription(
          profile.weeklyGoal
            ? `>>> **Target:**\n${profile.weeklyGoal}`
            : ">>> *No weekly goal set yet. Set one with `/goals weekly goal:<your goal>`!*"
        )
        .setTimestamp();
      await interaction.reply({ embeds: [embed] });
      return;
    }
  }
};
