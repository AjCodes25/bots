import {
  SlashCommandBuilder,
  ChannelType,
  PermissionFlagsBits,
  EmbedBuilder,
  type ChatInputCommandInteraction,
  type GuildMember
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import { getGuildSettings, updateGuildSettings } from "../services/guildService.js";
import {
  buildWelcomeEmbed,
  getWelcomeFiles,
  parseHexColor
} from "../modules/welcome/welcomeService.js";
import { THEME } from "../utils/theme.js";
import { buildIvyDashboard } from "../ui/dashboards/ivyDashboard.js";

export const welcomeCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("welcome")
    .setDescription("Configure and test the welcome and goodbye system")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(subcommand =>
      subcommand
        .setName("menu")
        .setDescription("Open interactive Welcome & Auto-Role Configuration Hub")
    )
    .addSubcommand(subcommand =>
      subcommand
        .setName("setup")
        .setDescription("Setup or update welcome channel, auto-role, and message")
        .addChannelOption(option =>
          option
            .setName("channel")
            .setDescription("The channel where welcome messages will be posted")
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
        .addRoleOption(option =>
          option
            .setName("autorole")
            .setDescription("Role to automatically give to new members upon joining")
            .setRequired(false)
        )
        .addStringOption(option =>
          option
            .setName("message")
            .setDescription(
              "Custom message. Supports {user}, {username}, {server}, {count}"
            )
            .setRequired(false)
        )
        .addStringOption(option =>
          option
            .setName("color")
            .setDescription("Embed hex color, e.g. #5865F2 or #2ECC71")
            .setRequired(false)
        )
    )
    .addSubcommand(subcommand =>
      subcommand
        .setName("toggle")
        .setDescription("Enable or disable the welcome module")
        .addBooleanOption(option =>
          option
            .setName("enabled")
            .setDescription("Turn the welcome module on or off")
            .setRequired(true)
        )
    )
    .addSubcommand(subcommand =>
      subcommand
        .setName("test")
        .setDescription("Preview the welcome message right now")
    )
    .addSubcommand(subcommand =>
      subcommand
        .setName("config")
        .setDescription("Show the current welcome settings for this server")
    )
    .addSubcommand(subcommand =>
      subcommand
        .setName("goodbye")
        .setDescription("Configure the goodbye/leave notification")
        .addChannelOption(option =>
          option
            .setName("channel")
            .setDescription("The channel where goodbye messages will be posted")
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
        .addBooleanOption(option =>
          option
            .setName("enabled")
            .setDescription("Enable or disable goodbye messages")
            .setRequired(false)
        )
        .addStringOption(option =>
          option
            .setName("message")
            .setDescription(
              "Custom goodbye message. Supports {username}, {server}, {count}"
            )
            .setRequired(false)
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

    const subcommand = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;

    if (subcommand === "menu") {
      const { embed, components } = await buildIvyDashboard(guildId, interaction.guild.name);
      await interaction.reply({ embeds: [embed], components, ephemeral: true });
      return;
    }

    if (subcommand === "setup") {
      const channel = interaction.options.getChannel("channel", true);
      const role = interaction.options.getRole("autorole");
      const message = interaction.options.getString("message");
      const color = interaction.options.getString("color");

      const updateData: {
        welcomeEnabled: boolean;
        welcomeChannel: string;
        welcomeRoleId?: string | null;
        welcomeMessage?: string | null;
        welcomeEmbedColor?: string;
      } = {
        welcomeEnabled: true,
        welcomeChannel: channel.id
      };

      if (role) {
        updateData.welcomeRoleId = role.id;
      }

      if (message !== null) {
        updateData.welcomeMessage = message;
      }

      if (color) {
        const hexRegex = /^#?([A-Fa-f0-9]{6})$/;
        if (!hexRegex.test(color)) {
          await interaction.reply({
            content: "⚠️ Invalid hex color format. Please use a format like `#5865F2` or `2ECC71`.",
            ephemeral: true
          });
          return;
        }
        updateData.welcomeEmbedColor = color.startsWith("#") ? color : `#${color}`;
      }

      const settings = await updateGuildSettings(guildId, updateData);

      const embed = new EmbedBuilder()
        .setColor(THEME.SUCCESS)
        .setAuthor({
          name: interaction.guild.name,
          iconURL: interaction.guild.iconURL() ?? undefined
        })
        .setTitle("✅ Welcome System Successfully Configured")
        .setDescription(
          ">>> The automated onboarding system is now active. New members will be greeted with custom embeds when they join."
        )
        .addFields(
          {
            name: "📢 Greeting Channel",
            value: `<#${settings.welcomeChannel}>`,
            inline: true
          },
          {
            name: "🎭 Auto-Role",
            value: settings.welcomeRoleId ? `<@&${settings.welcomeRoleId}>` : "`None`",
            inline: true
          },
          {
            name: "🎨 Embed Accent",
            value: `\`${settings.welcomeEmbedColor}\``,
            inline: true
          },
          {
            name: "💬 Custom Message Template",
            value: settings.welcomeMessage ? `>>> ${settings.welcomeMessage}` : "*Default greeting template*"
          }
        )
        .setFooter({ text: "Use /welcome test to preview your live greeting embed!" })
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (subcommand === "toggle") {
      const enabled = interaction.options.getBoolean("enabled", true);
      await updateGuildSettings(guildId, { welcomeEnabled: enabled });

      const embed = new EmbedBuilder()
        .setColor(enabled ? THEME.SUCCESS : THEME.DANGER)
        .setTitle(`Welcome Module • ${enabled ? "Enabled 🟢" : "Disabled 🔴"}`)
        .setDescription(
          `Welcome notifications are now **${enabled ? "actively sending greetings to new members" : "temporarily paused"}**.`
        )
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (subcommand === "test") {
      const settings = await getGuildSettings(guildId);
      const member = interaction.member as GuildMember;

      const previewEmbed = buildWelcomeEmbed(member, settings);

      await interaction.reply({
        content: "🧪 **Live Welcome Card Preview:**",
        embeds: [previewEmbed],
        files: getWelcomeFiles(),
        ephemeral: true
      });
      return;
    }

    if (subcommand === "config") {
      const settings = await getGuildSettings(guildId);

      const embed = new EmbedBuilder()
        .setColor(parseHexColor(settings.welcomeEmbedColor))
        .setAuthor({
          name: `${interaction.guild.name} • Onboarding Settings`,
          iconURL: interaction.guild.iconURL() ?? undefined
        })
        .setTitle("⚙️ Welcome & Goodbye Profile")
        .setDescription(
          ">>> Current settings for greeting new members and handling departures."
        )
        .addFields(
          {
            name: "📢 Welcome Channel",
            value: settings.welcomeChannel ? `<#${settings.welcomeChannel}>` : "`Not Configured`",
            inline: true
          },
          {
            name: "⚡ Welcome Status",
            value: settings.welcomeEnabled ? "🟢 `Active`" : "🔴 `Disabled`",
            inline: true
          },
          {
            name: "🎭 Auto-Role",
            value: settings.welcomeRoleId ? `<@&${settings.welcomeRoleId}>` : "`None`",
            inline: true
          },
          {
            name: "💬 Welcome Message Template",
            value: settings.welcomeMessage ? `>>> ${settings.welcomeMessage}` : "*Default template*",
            inline: false
          },
          {
            name: "👋 Goodbye Channel",
            value: settings.goodbyeChannel ? `<#${settings.goodbyeChannel}>` : "`Not Configured`",
            inline: true
          },
          {
            name: "⚡ Goodbye Status",
            value: settings.goodbyeEnabled ? "🟢 `Active`" : "🔴 `Disabled`",
            inline: true
          },
          {
            name: "🎨 Embed Accent Color",
            value: `\`${settings.welcomeEmbedColor}\``,
            inline: true
          }
        )
        .setFooter({ text: "Template placeholders: {user}, {username}, {server}, {count}" })
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (subcommand === "goodbye") {
      const channel = interaction.options.getChannel("channel", true);
      const enabled = interaction.options.getBoolean("enabled") ?? true;
      const message = interaction.options.getString("message");

      const updateData: {
        goodbyeEnabled: boolean;
        goodbyeChannel: string;
        goodbyeMessage?: string | null;
      } = {
        goodbyeEnabled: enabled,
        goodbyeChannel: channel.id
      };

      if (message !== null) {
        updateData.goodbyeMessage = message;
      }

      const settings = await updateGuildSettings(guildId, updateData);

      const embed = new EmbedBuilder()
        .setColor(THEME.DANGER)
        .setTitle("👋 Goodbye System Updated")
        .setDescription(
          `Departure notices will now be sent to <#${settings.goodbyeChannel}>.`
        )
        .addFields(
          {
            name: "Status",
            value: settings.goodbyeEnabled ? "🟢 `Active`" : "🔴 `Disabled`",
            inline: true
          },
          {
            name: "Message Template",
            value: settings.goodbyeMessage ? `>>> ${settings.goodbyeMessage}` : "*Default departure notice*",
            inline: false
          }
        )
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }
  }
};
