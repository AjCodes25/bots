import {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../../../types/command.js";
import { prisma } from "../../../database/prisma.js";
import { THEME } from "../../../utils/theme.js";

export const moderationCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("mod")
    .setDescription("Ivy Staff Moderation Tools (Warn, Timeout, Kick, Ban, ModLog)")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addSubcommand(sub =>
      sub
        .setName("warn")
        .setDescription("Issue a formal warning to a member")
        .addUserOption(opt =>
          opt.setName("user").setDescription("Member to warn").setRequired(true)
        )
        .addStringOption(opt =>
          opt.setName("reason").setDescription("Reason for warning").setRequired(true)
        )
        .addStringOption(opt =>
          opt.setName("rule").setDescription("Rule broken (e.g. Rule 1 Respect, Rule 5 No Spam)").setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("timeout")
        .setDescription("Temporarily timeout a member from sending messages")
        .addUserOption(opt =>
          opt.setName("user").setDescription("Member to timeout").setRequired(true)
        )
        .addIntegerOption(opt =>
          opt.setName("minutes").setDescription("Duration in minutes (e.g. 5, 15, 60)").setMinValue(1).setMaxValue(40320).setRequired(true)
        )
        .addStringOption(opt =>
          opt.setName("reason").setDescription("Reason for timeout").setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("kick")
        .setDescription("Kick a member from the server")
        .addUserOption(opt =>
          opt.setName("user").setDescription("Member to kick").setRequired(true)
        )
        .addStringOption(opt =>
          opt.setName("reason").setDescription("Reason for kick").setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("ban")
        .setDescription("Ban a member from the server (requires staff authorization)")
        .addUserOption(opt =>
          opt.setName("user").setDescription("Member to ban").setRequired(true)
        )
        .addStringOption(opt =>
          opt.setName("reason").setDescription("Reason for ban").setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("log")
        .setDescription("View moderation history and recorded warnings for a member")
        .addUserOption(opt =>
          opt.setName("user").setDescription("Member to view log for").setRequired(true)
        )
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const subcommand = interaction.options.getSubcommand();
    const guild = interaction.guild!;
    const moderator = interaction.user;

    if (subcommand === "warn") {
      const targetUser = interaction.options.getUser("user", true);
      const reason = interaction.options.getString("reason", true);
      const rule = interaction.options.getString("rule") || "Community Standards";

      const warning = await prisma.warning.create({
        data: {
          guildId: guild.id,
          userId: targetUser.id,
          rule,
          reason,
          actionTaken: "STAFF_WARN",
          source: moderator.id
        }
      });

      const totalWarnings = await prisma.warning.count({
        where: { guildId: guild.id, userId: targetUser.id }
      });

      const embed = new EmbedBuilder()
        .setColor(THEME.WARNING)
        .setTitle("⚠️ Member Warning Issued")
        .setDescription(`>>> **Member:** <@${targetUser.id}> (\`${targetUser.id}\`)\n**Moderator:** <@${moderator.id}>\n**Rule:** ${rule}\n**Reason:** ${reason}\n\n*Total Warnings on Record: ${totalWarnings}*`)
        .setFooter({ text: "Ivy Moderation System" })
        .setTimestamp();

      // DM member
      targetUser.send({
        content: `⚠️ **You received a warning in ${guild.name}**\n**Rule:** ${rule}\n**Reason:** ${reason}`
      }).catch(() => null);

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (subcommand === "timeout") {
      const targetUser = interaction.options.getUser("user", true);
      const minutes = interaction.options.getInteger("minutes", true);
      const reason = interaction.options.getString("reason", true);

      const member = await guild.members.fetch(targetUser.id).catch(() => null);
      if (!member) {
        await interaction.reply({ content: "❌ Member not found in this server.", ephemeral: true });
        return;
      }

      await member.timeout(minutes * 60 * 1000, reason);

      await prisma.modLog.create({
        data: {
          guildId: guild.id,
          moderatorId: moderator.id,
          targetUserId: targetUser.id,
          action: `TIMEOUT_${minutes}M`,
          reason
        }
      });

      const embed = new EmbedBuilder()
        .setColor(THEME.DANGER)
        .setTitle("⏳ Member Timed Out")
        .setDescription(`>>> **Target:** <@${targetUser.id}>\n**Duration:** \`${minutes} minutes\`\n**Reason:** ${reason}\n**Moderator:** <@${moderator.id}>`)
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (subcommand === "kick") {
      const targetUser = interaction.options.getUser("user", true);
      const reason = interaction.options.getString("reason", true);

      const member = await guild.members.fetch(targetUser.id).catch(() => null);
      if (!member) {
        await interaction.reply({ content: "❌ Member not found.", ephemeral: true });
        return;
      }

      await member.kick(reason);

      await prisma.modLog.create({
        data: {
          guildId: guild.id,
          moderatorId: moderator.id,
          targetUserId: targetUser.id,
          action: "KICK",
          reason
        }
      });

      const embed = new EmbedBuilder()
        .setColor(THEME.DANGER)
        .setTitle("👢 Member Kicked")
        .setDescription(`>>> **Member:** <@${targetUser.id}>\n**Reason:** ${reason}\n**Moderator:** <@${moderator.id}>`)
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (subcommand === "ban") {
      const targetUser = interaction.options.getUser("user", true);
      const reason = interaction.options.getString("reason", true);

      await guild.members.ban(targetUser.id, { reason });

      await prisma.modLog.create({
        data: {
          guildId: guild.id,
          moderatorId: moderator.id,
          targetUserId: targetUser.id,
          action: "BAN",
          reason
        }
      });

      const embed = new EmbedBuilder()
        .setColor(THEME.DANGER)
        .setTitle("🔨 Member Banned")
        .setDescription(`>>> **Member:** <@${targetUser.id}>\n**Reason:** ${reason}\n**Approved by:** <@${moderator.id}>`)
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (subcommand === "log") {
      const targetUser = interaction.options.getUser("user", true);

      const [warnings, modLogs] = await Promise.all([
        prisma.warning.findMany({
          where: { guildId: guild.id, userId: targetUser.id },
          orderBy: { createdAt: "desc" },
          take: 10
        }),
        prisma.modLog.findMany({
          where: { guildId: guild.id, targetUserId: targetUser.id },
          orderBy: { createdAt: "desc" },
          take: 5
        })
      ]);

      const embed = new EmbedBuilder()
        .setColor(THEME.PRIMARY)
        .setTitle(`🛡️ Moderation Record • ${targetUser.username}`)
        .setDescription(`>>> **User:** <@${targetUser.id}> (\`${targetUser.id}\`)\n**Total Warnings:** \`${warnings.length}\`\n**Actions Logged:** \`${modLogs.length}\``)
        .setTimestamp();

      if (warnings.length === 0) {
        embed.addFields({ name: "Warnings", value: "*Clean record! No warnings logged.*" });
      } else {
        embed.addFields({
          name: "Recent Warnings",
          value: warnings.map(w => `• **${w.rule || "Warning"}**: ${w.reason} *(<t:${Math.floor(w.createdAt.getTime() / 1000)}:R>)*`).join("\n")
        });
      }

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }
  }
};
