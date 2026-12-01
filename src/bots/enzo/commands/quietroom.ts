import {
  SlashCommandBuilder,
  EmbedBuilder,
  ChannelType,
  PermissionFlagsBits,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../../../types/command.js";
import {
  configureQuietRoomSettings,
  CAMERA_DISCLAIMER
} from "../modules/quietRoomService.js";
import { prisma } from "../../../database/prisma.js";
import { THEME } from "../../../utils/theme.js";

export const quietRoomCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("quietroom")
    .setDescription("Enzo Focus-Room Management (Voice Channels, Timers & Camera Rules)")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(sub =>
      sub
        .setName("status")
        .setDescription("View currently monitored quiet rooms and active rules")
    )
    .addSubcommand(sub =>
      sub
        .setName("add")
        .setDescription("Add a voice channel to monitored quiet rooms")
        .addChannelOption(opt =>
          opt
            .setName("channel")
            .setDescription("Voice channel to monitor")
            .addChannelTypes(ChannelType.GuildVoice)
            .setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("remove")
        .setDescription("Remove a voice channel from quiet room monitoring")
        .addChannelOption(opt =>
          opt
            .setName("channel")
            .setDescription("Voice channel to remove")
            .addChannelTypes(ChannelType.GuildVoice)
            .setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("rules")
        .setDescription("Configure quiet room timer and camera enforcement rules")
        .addBooleanOption(opt =>
          opt
            .setName("require_timer")
            .setDescription("Require members to run an active focus timer to remain in the room")
            .setRequired(false)
        )
        .addIntegerOption(opt =>
          opt
            .setName("timer_grace")
            .setDescription("Seconds to start a timer before disconnection (default: 120)")
            .setMinValue(30)
            .setMaxValue(600)
            .setRequired(false)
        )
        .addBooleanOption(opt =>
          opt
            .setName("require_camera")
            .setDescription("Require camera video stream to be enabled in Discord voice")
            .setRequired(false)
        )
        .addIntegerOption(opt =>
          opt
            .setName("camera_grace")
            .setDescription("Seconds to enable camera before disconnection (default: 60)")
            .setMinValue(20)
            .setMaxValue(300)
            .setRequired(false)
        )
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const subcommand = interaction.options.getSubcommand();
    const guildId = interaction.guildId!;

    if (subcommand === "status") {
      const settings = await prisma.guildSettings.findUnique({
        where: { guildId }
      });

      let channels: string[] = [];
      try {
        channels = settings?.quietRoomChannelIds ? JSON.parse(settings.quietRoomChannelIds) : [];
      } catch {
        channels = [];
      }

      let bypassRoles: string[] = [];
      try {
        bypassRoles = settings?.quietRoomBypassRoleIds ? JSON.parse(settings.quietRoomBypassRoleIds) : [];
      } catch {
        bypassRoles = [];
      }

      const channelList =
        channels.length > 0
          ? channels.map(id => `• <#${id}> (\`${id}\`)`).join("\n")
          : "*No voice channels currently designated as quiet rooms.*";

      const bypassList =
        bypassRoles.length > 0
          ? bypassRoles.map(id => `<@&${id}>`).join(", ")
          : "*None (Administrators are always exempt)*";

      const embed = new EmbedBuilder()
        .setColor(THEME.PRIMARY)
        .setTitle("🏛️ Enzo Focus-Room Management Dashboard")
        .setDescription(
          ">>> **Outliers Quiet Rooms** enforce focus integrity by requiring active work timers and optional visual accountability."
        )
        .addFields(
          {
            name: "🎙️ Designated Quiet Rooms",
            value: channelList,
            inline: false
          },
          {
            name: "⏱️ Active Timer Rule",
            value: `Status: ${settings?.quietRoomRequireTimer ? "🟢 `Enabled`" : "🔴 `Disabled`"}\nGrace Period: \`${settings?.quietRoomTimerGracePeriodSeconds ?? 120}s\``,
            inline: true
          },
          {
            name: "📹 Camera-Status Rule",
            value: `Status: ${settings?.quietRoomRequireCamera ? "🟢 `Enabled`" : "🔴 `Disabled`"}\nGrace Period: \`${settings?.quietRoomCameraGracePeriodSeconds ?? 60}s\``,
            inline: true
          },
          {
            name: "🛡️ Exemptions & Overrides",
            value: `Bypass Roles: ${bypassList}\n*Admins and Server Owners bypass checks automatically.*`,
            inline: false
          },
          {
            name: "ℹ️ Technical Disclaimer",
            value: CAMERA_DISCLAIMER,
            inline: false
          }
        )
        .setFooter({ text: "Use /quietroom add, /quietroom remove, or /quietroom rules to modify." })
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (subcommand === "add") {
      const channel = interaction.options.getChannel("channel", true);
      const res = await configureQuietRoomSettings({
        guildId,
        channelId: channel.id
      });

      const embed = new EmbedBuilder()
        .setColor(THEME.SUCCESS)
        .setTitle("🎙️ Quiet Room Designated")
        .setDescription(
          `>>> Successfully added <#${channel.id}> to monitored focus rooms!\n\n**Current Rules:**\n• Active timer required: \`${res.requireTimer ? "Yes" : "No"}\` (Grace: \`${res.timerGracePeriodSeconds}s\`)\n• Camera stream required: \`${res.requireCamera ? "Yes" : "No"}\` (Grace: \`${res.cameraGracePeriodSeconds}s\`)`
        )
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (subcommand === "remove") {
      const channel = interaction.options.getChannel("channel", true);
      await configureQuietRoomSettings({
        guildId,
        removeChannelId: channel.id
      });

      const embed = new EmbedBuilder()
        .setColor(THEME.WARNING)
        .setTitle("🎙️ Quiet Room Removed")
        .setDescription(`>>> <#${channel.id}> is no longer monitored by Enzo's quiet room engine.`)
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (subcommand === "rules") {
      const requireTimer = interaction.options.getBoolean("require_timer");
      const timerGrace = interaction.options.getInteger("timer_grace");
      const requireCamera = interaction.options.getBoolean("require_camera");
      const cameraGrace = interaction.options.getInteger("camera_grace");

      const res = await configureQuietRoomSettings({
        guildId,
        requireTimer: requireTimer !== null ? requireTimer : undefined,
        timerGracePeriodSeconds: timerGrace !== null ? timerGrace : undefined,
        requireCamera: requireCamera !== null ? requireCamera : undefined,
        cameraGracePeriodSeconds: cameraGrace !== null ? cameraGrace : undefined
      });

      const embed = new EmbedBuilder()
        .setColor(THEME.SUCCESS)
        .setTitle("⚙️ Focus-Room Rules Updated")
        .setDescription(">>> Quiet room enforcement parameters have been updated across all designated rooms:")
        .addFields(
          {
            name: "⏱️ Focus Timer Enforcement",
            value: `Required: \`${res.requireTimer ? "Yes" : "No"}\`\nGrace Period: \`${res.timerGracePeriodSeconds}s\``,
            inline: true
          },
          {
            name: "📹 Camera Stream Enforcement",
            value: `Required: \`${res.requireCamera ? "Yes" : "No"}\`\nGrace Period: \`${res.cameraGracePeriodSeconds}s\``,
            inline: true
          }
        )
        .setFooter({ text: "Changes take effect immediately for all active quiet rooms." })
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return;
    }
  }
};
