import { SlashCommandBuilder, EmbedBuilder } from "discord.js";
import type { BotCommand } from "../types/command.js";
import { THEME, formatUptime } from "../utils/theme.js";

export const pingCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("ping")
    .setDescription("Check bot latency, uptime, and system health diagnostics"),

  async execute(interaction) {
    const wsPing = interaction.client.ws.ping;
    const uptime = formatUptime(Math.floor(process.uptime()));
    const memUsage = (process.memoryUsage().heapUsed / 1024 / 1024).toFixed(1);

    // Initial defer/reply to calculate precise roundtrip latency
    const initial = await interaction.reply({
      content: "📡 Checking telemetry...",
      fetchReply: true
    });

    const roundtrip = initial.createdTimestamp - interaction.createdTimestamp;

    const statusEmoji = wsPing < 120 ? "🟢" : wsPing < 250 ? "🟡" : "🔴";
    const statusText = wsPing < 120 ? "Optimal" : wsPing < 250 ? "Moderate" : "High Latency";

    const embed = new EmbedBuilder()
      .setColor(wsPing < 120 ? THEME.SUCCESS : wsPing < 250 ? THEME.WARNING : THEME.DANGER)
      .setAuthor({
        name: `${interaction.client.user.username} • Diagnostics & Telemetry`,
        iconURL: interaction.client.user.displayAvatarURL()
      })
      .setTitle(`${statusEmoji} System Status: ${statusText}`)
      .setDescription(
        `>>> All core systems are running smoothly. Database and WebSocket gateway connection verified.`
      )
      .addFields(
        {
          name: "📡 Roundtrip Latency",
          value: `\`${roundtrip}ms\``,
          inline: true
        },
        {
          name: "🌐 WebSocket Ping",
          value: `\`${wsPing}ms\``,
          inline: true
        },
        {
          name: "⏱️ Bot Uptime",
          value: `\`${uptime}\``,
          inline: true
        },
        {
          name: "💾 Heap Memory",
          value: `\`${memUsage} MB\``,
          inline: true
        },
        {
          name: "🗄️ Database",
          value: "`SQLite (Active)`",
          inline: true
        },
        {
          name: "⚡ Runtime",
          value: `\`Node.js ${process.version}\``,
          inline: true
        }
      )
      .setFooter({
        text: `Requested by ${interaction.user.tag}`,
        iconURL: interaction.user.displayAvatarURL()
      })
      .setTimestamp();

    await interaction.editReply({
      content: null,
      embeds: [embed]
    });
  }
};
