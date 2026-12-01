import {
  SlashCommandBuilder,
  ChannelType,
  PermissionFlagsBits,
  EmbedBuilder,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import { getGuildSettings, updateGuildSettings } from "../services/guildService.js";
import {
  addWhitelist,
  removeWhitelist,
  getWhitelists,
  getUserWarnings,
  clearUserWarnings
} from "../modules/antispam/antiSpamService.js";
import { THEME } from "../utils/theme.js";

export const antiSpamCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("antispam")
    .setDescription("Configure and manage automated server anti-spam security")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(subcommand =>
      subcommand
        .setName("toggle")
        .setDescription("Enable or disable the anti-spam protection engine")
        .addBooleanOption(option =>
          option
            .setName("enabled")
            .setDescription("Turn anti-spam ON or OFF")
            .setRequired(true)
        )
    )
    .addSubcommand(subcommand =>
      subcommand
        .setName("setup")
        .setDescription("Configure spam sensitivity and punishment action")
        .addStringOption(option =>
          option
            .setName("action")
            .setDescription("Action to take when spam is detected")
            .addChoices(
              { name: "Timeout (Mute Member)", value: "timeout" },
              { name: "Warn (Delete message only)", value: "warn" },
              { name: "Kick Member", value: "kick" }
            )
            .setRequired(false)
        )
        .addChannelOption(option =>
          option
            .setName("logchannel")
            .setDescription("Channel where spam violation reports will be logged")
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(false)
        )
        .addBooleanOption(option =>
          option
            .setName("blockinvites")
            .setDescription("Auto-delete unauthorized Discord invite links")
            .setRequired(false)
        )
        .addIntegerOption(option =>
          option
            .setName("timeoutminutes")
            .setDescription("Duration of timeout in minutes (default: 5)")
            .setMinValue(1)
            .setMaxValue(1440)
            .setRequired(false)
        )
        .addIntegerOption(option =>
          option
            .setName("maxmessages")
            .setDescription("Max messages allowed within 5 seconds before triggering (default: 5)")
            .setMinValue(2)
            .setMaxValue(20)
            .setRequired(false)
        )
        .addIntegerOption(option =>
          option
            .setName("maxduplicates")
            .setDescription("Max identical messages allowed consecutively (default: 3)")
            .setMinValue(2)
            .setMaxValue(10)
            .setRequired(false)
        )
        .addIntegerOption(option =>
          option
            .setName("maxmentions")
            .setDescription("Max mentions allowed in a single message (default: 5)")
            .setMinValue(1)
            .setMaxValue(30)
            .setRequired(false)
        )
    )
    .addSubcommand(subcommand =>
      subcommand
        .setName("config")
        .setDescription("View the server's active anti-spam thresholds and settings")
    )
    .addSubcommandGroup(group =>
      group
        .setName("whitelist")
        .setDescription("Manage whitelisted roles or channels exempt from anti-spam")
        .addSubcommand(sub =>
          sub
            .setName("add")
            .setDescription("Add a role or channel to the anti-spam whitelist")
            .addRoleOption(opt =>
              opt.setName("role").setDescription("Role to whitelist").setRequired(false)
            )
            .addChannelOption(opt =>
              opt
                .setName("channel")
                .setDescription("Channel to whitelist")
                .addChannelTypes(ChannelType.GuildText)
                .setRequired(false)
            )
        )
        .addSubcommand(sub =>
          sub
            .setName("remove")
            .setDescription("Remove a role or channel from the anti-spam whitelist")
            .addRoleOption(opt =>
              opt.setName("role").setDescription("Role to remove").setRequired(false)
            )
            .addChannelOption(opt =>
              opt
                .setName("channel")
                .setDescription("Channel to remove")
                .addChannelTypes(ChannelType.GuildText)
                .setRequired(false)
            )
        )
        .addSubcommand(sub =>
          sub
            .setName("list")
            .setDescription("List all currently whitelisted roles and channels")
        )
    )
    .addSubcommand(subcommand =>
      subcommand
        .setName("warnings")
        .setDescription("View spam warning history for a user")
        .addUserOption(option =>
          option
            .setName("user")
            .setDescription("The user whose warnings you want to view")
            .setRequired(true)
        )
    )
    .addSubcommand(subcommand =>
      subcommand
        .setName("clearwarnings")
        .setDescription("Clear all spam warnings for a user")
        .addUserOption(option =>
          option
            .setName("user")
            .setDescription("The user whose warnings should be cleared")
            .setRequired(true)
        )
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    if (!interaction.guild) {
      await interaction.reply({
        content: "⚠️ This command can only be used inside a Discord server.",
        ephemeral: true
      });
      return;
    }

    const guildId = interaction.guild.id;
    const group = interaction.options.getSubcommandGroup(false);
    const subcommand = interaction.options.getSubcommand();

    if (group === "whitelist") {
      if (subcommand === "add") {
        const role = interaction.options.getRole("role");
        const channel = interaction.options.getChannel("channel");

        if (!role && !channel) {
          await interaction.reply({
            content: "⚠️ Please specify either a **role** or a **channel** to whitelist.",
            ephemeral: true
          });
          return;
        }

        const added: string[] = [];
        if (role) {
          await addWhitelist(guildId, role.id, "ROLE");
          added.push(`Role <@&${role.id}>`);
        }
        if (channel) {
          await addWhitelist(guildId, channel.id, "CHANNEL");
          added.push(`Channel <#${channel.id}>`);
        }

        const embed = new EmbedBuilder()
          .setColor(THEME.SUCCESS)
          .setTitle("🛡️ Whitelist Updated")
          .setDescription(`>>> Added to whitelist: ${added.join(" and ")}.\n\nMembers with this role or messages in this channel are exempt from anti-spam rules.`)
          .setTimestamp();

        await interaction.reply({ embeds: [embed], ephemeral: true });
        return;
      }

      if (subcommand === "remove") {
        const role = interaction.options.getRole("role");
        const channel = interaction.options.getChannel("channel");

        if (!role && !channel) {
          await interaction.reply({
            content: "⚠️ Please specify either a **role** or a **channel** to remove from whitelist.",
            ephemeral: true
          });
          return;
        }

        const removed: string[] = [];
        if (role) {
          await removeWhitelist(guildId, role.id);
          removed.push(`Role <@&${role.id}>`);
        }
        if (channel) {
          await removeWhitelist(guildId, channel.id);
          removed.push(`Channel <#${channel.id}>`);
        }

        const embed = new EmbedBuilder()
          .setColor(THEME.WARNING)
          .setTitle("🛡️ Whitelist Updated")
          .setDescription(`>>> Removed from whitelist: ${removed.join(" and ")}.`)
          .setTimestamp();

        await interaction.reply({ embeds: [embed], ephemeral: true });
        return;
      }

      if (subcommand === "list") {
        const whitelists = await getWhitelists(guildId);
        const roles = whitelists
          .filter(w => w.targetType === "ROLE")
          .map(w => `<@&${w.targetId}>`);
        const channels = whitelists
          .filter(w => w.targetType === "CHANNEL")
          .map(w => `<#${w.targetId}>`);

        const embed = new EmbedBuilder()
          .setColor(THEME.PRIMARY)
          .setAuthor({
            name: `${interaction.guild.name} • Security Policy`,
            iconURL: interaction.guild.iconURL() ?? undefined
          })
          .setTitle("🛡️ Anti-Spam Whitelist Index")
          .setDescription("Entities exempt from all automated anti-spam rate limits, filters, and punishments:")
          .addFields(
            {
              name: "🎭 Whitelisted Roles",
              value: roles.length > 0 ? roles.join(", ") : "*No roles whitelisted*",
              inline: false
            },
            {
              name: "📢 Whitelisted Channels",
              value: channels.length > 0 ? channels.join(", ") : "*No channels whitelisted*",
              inline: false
            }
          )
          .setFooter({ text: "Use /antispam whitelist add/remove to manage" })
          .setTimestamp();

        await interaction.reply({ embeds: [embed], ephemeral: true });
        return;
      }
    }

    if (subcommand === "toggle") {
      const enabled = interaction.options.getBoolean("enabled", true);
      await updateGuildSettings(guildId, { antiSpamEnabled: enabled });

      const embed = new EmbedBuilder()
        .setColor(enabled ? THEME.SUCCESS : THEME.DANGER)
        .setTitle(`Anti-Spam Shield • ${enabled ? "Activated 🟢" : "Deactivated 🔴"}`)
        .setDescription(
          `Automated message flood, duplicate, and link detection is now **${enabled ? "protecting all server channels" : "turned off"}**.`
        )
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (subcommand === "setup") {
      const action = interaction.options.getString("action");
      const logchannel = interaction.options.getChannel("logchannel");
      const blockinvites = interaction.options.getBoolean("blockinvites");
      const timeoutminutes = interaction.options.getInteger("timeoutminutes");
      const maxmessages = interaction.options.getInteger("maxmessages");
      const maxduplicates = interaction.options.getInteger("maxduplicates");
      const maxmentions = interaction.options.getInteger("maxmentions");

      const updateData: {
        antiSpamEnabled: boolean;
        spamAction?: string;
        logChannelId?: string | null;
        blockInvites?: boolean;
        timeoutDurationMinutes?: number;
        maxMessagesPerWindow?: number;
        maxDuplicates?: number;
        maxMentions?: number;
      } = {
        antiSpamEnabled: true
      };

      if (action) updateData.spamAction = action;
      if (logchannel) updateData.logChannelId = logchannel.id;
      if (blockinvites !== null) updateData.blockInvites = blockinvites;
      if (timeoutminutes !== null) updateData.timeoutDurationMinutes = timeoutminutes;
      if (maxmessages !== null) updateData.maxMessagesPerWindow = maxmessages;
      if (maxduplicates !== null) updateData.maxDuplicates = maxduplicates;
      if (maxmentions !== null) updateData.maxMentions = maxmentions;

      const settings = await updateGuildSettings(guildId, updateData);

      const embed = new EmbedBuilder()
        .setColor(THEME.SUCCESS)
        .setAuthor({
          name: interaction.guild.name,
          iconURL: interaction.guild.iconURL() ?? undefined
        })
        .setTitle("✅ Anti-Spam Security Profile Updated")
        .setDescription(">>> All anti-spam parameters and enforcement policies have been synchronized.")
        .addFields(
          {
            name: "⚡ Action Taken",
            value: `\`${settings.spamAction.toUpperCase()}\``,
            inline: true
          },
          {
            name: "⏱️ Timeout Length",
            value: `\`${settings.timeoutDurationMinutes} mins\``,
            inline: true
          },
          {
            name: "🔗 Block Invites",
            value: settings.blockInvites ? "🟢 `Enabled`" : "🔴 `Disabled`",
            inline: true
          },
          {
            name: "🚀 Flood Limit",
            value: `\`${settings.maxMessagesPerWindow} msgs / 5s\``,
            inline: true
          },
          {
            name: "🔁 Duplicate Limit",
            value: `\`${settings.maxDuplicates} msgs\``,
            inline: true
          },
          {
            name: "📣 Mention Limit",
            value: `\`${settings.maxMentions} mentions\``,
            inline: true
          },
          {
            name: "📋 Incident Audit Channel",
            value: settings.logChannelId ? `<#${settings.logChannelId}>` : "`None Configured`",
            inline: false
          }
        )
        .setFooter({ text: "Use /antispam config to view the full security dashboard" })
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (subcommand === "config") {
      const settings = await getGuildSettings(guildId);
      const whitelists = await getWhitelists(guildId);

      const embed = new EmbedBuilder()
        .setColor(THEME.PRIMARY)
        .setAuthor({
          name: `${interaction.guild.name} • Security Center`,
          iconURL: interaction.guild.iconURL() ?? undefined
        })
        .setTitle("🛡️ Anti-Spam Security Matrix")
        .setDescription(
          ">>> Real-time overview of automated detection thresholds, filters, and enforcement actions."
        )
        .addFields(
          {
            name: "⚡ Protection Engine",
            value: settings.antiSpamEnabled ? "🟢 `Active`" : "🔴 `Inactive`",
            inline: true
          },
          {
            name: "⚡ Enforcement Policy",
            value: `\`${settings.spamAction.toUpperCase()}\``,
            inline: true
          },
          {
            name: "⏱️ Timeout Duration",
            value: `\`${settings.timeoutDurationMinutes} minutes\``,
            inline: true
          },
          {
            name: "🔗 Unauthorized Invites",
            value: settings.blockInvites ? "🟢 `Auto-Delete`" : "⚪ `Allowed`",
            inline: true
          },
          {
            name: "🚀 Message Flood Rate",
            value: `\`${settings.maxMessagesPerWindow} per 5 seconds\``,
            inline: true
          },
          {
            name: "🔁 Duplicate Threshold",
            value: `\`${settings.maxDuplicates} identical msgs\``,
            inline: true
          },
          {
            name: "📣 Mention Threshold",
            value: `\`${settings.maxMentions} mentions / msg\``,
            inline: true
          },
          {
            name: "📋 Mod Log Channel",
            value: settings.logChannelId ? `<#${settings.logChannelId}>` : "`None (Disabled)`",
            inline: true
          },
          {
            name: "🛡️ Exempt Whitelists",
            value: `\`${whitelists.length} configured targets\` (use \`/antispam whitelist list\`)`,
            inline: true
          }
        )
        .setFooter({ text: "Administrators and Manage Messages permissions bypass these rules automatically." })
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (subcommand === "warnings") {
      const targetUser = interaction.options.getUser("user", true);
      const warnings = await getUserWarnings(guildId, targetUser.id);

      if (warnings.length === 0) {
        const cleanEmbed = new EmbedBuilder()
          .setColor(THEME.SUCCESS)
          .setTitle("✅ Clean Security Record")
          .setDescription(`>>> <@${targetUser.id}> (\`${targetUser.tag}\`) has **0 recorded spam violations**.`)
          .setTimestamp();

        await interaction.reply({ embeds: [cleanEmbed], ephemeral: true });
        return;
      }

      const embed = new EmbedBuilder()
        .setColor(THEME.WARNING)
        .setAuthor({
          name: targetUser.tag,
          iconURL: targetUser.displayAvatarURL()
        })
        .setTitle(`⚠️ Spam Infraction History • ${targetUser.username}`)
        .setDescription(`Found **${warnings.length}** recorded violation(s) on file:`)
        .addFields(
          warnings.map((w, index) => ({
            name: `${index + 1}. \`${w.actionTaken}\` • <t:${Math.floor(w.createdAt.getTime() / 1000)}:R>`,
            value: `>>> Violation: **${w.reason}**`
          }))
        )
        .setFooter({ text: "Use /antispam clearwarnings to reset" })
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (subcommand === "clearwarnings") {
      const targetUser = interaction.options.getUser("user", true);
      const res = await clearUserWarnings(guildId, targetUser.id);

      const embed = new EmbedBuilder()
        .setColor(THEME.SUCCESS)
        .setTitle("🧹 Infraction History Cleared")
        .setDescription(`>>> Removed **${res.count}** recorded spam infraction(s) for <@${targetUser.id}>.`)
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }
  }
};
