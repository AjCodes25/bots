import { SlashCommandBuilder, EmbedBuilder } from "discord.js";
import type { BotCommand } from "../types/command.js";
import { THEME, formatUptime } from "../utils/theme.js";

export const infoCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("info")
    .setDescription("View system architecture, module statuses, and server statistics"),

  async execute(interaction) {
    const client = interaction.client;
    const uptime = formatUptime(Math.floor(process.uptime()));
    const memory = (process.memoryUsage().heapUsed / 1024 / 1024).toFixed(1);

    const embed = new EmbedBuilder()
      .setColor(THEME.PRIMARY)
      .setAuthor({
        name: client.user.username,
        iconURL: client.user.displayAvatarURL()
      })
      .setTitle("🤖 NexusBot • System Architecture")
      .setDescription(
        ">>> **NexusBot** is a high-performance, modular Discord assistant built for modern community management, automated server security, and member engagement."
      )
      .setThumbnail(client.user.displayAvatarURL({ size: 256 }))
      .addFields(
        {
          name: "⚙️ Core Framework",
          value: `• **Runtime:** \`Node.js ${process.version}\`\n• **Language:** \`TypeScript (ES2022)\`\n• **Library:** \`discord.js v14\`\n• **Dev Runner:** \`tsx watch\``,
          inline: true
        },
        {
          name: "🗄️ Database & Storage",
          value: `• **Engine:** \`SQLite 3\`\n• **ORM:** \`Prisma 7 Client\`\n• **Adapter:** \`better-sqlite3\`\n• **Persistence:** \`Survives Restarts\``,
          inline: true
        },
        {
          name: "📊 Host & Metrics",
          value: `• **Uptime:** \`${uptime}\`\n• **RAM Heap:** \`${memory} MB\`\n• **Gateway:** \`${client.ws.ping}ms ping\`\n• **Servers:** \`${client.guilds.cache.size}\``,
          inline: true
        },
        {
          name: "🧩 Active Modules & Engines",
          value: [
            "🟢 **Welcome & Onboarding:** Custom embeds, auto-roles, join/leave tracking",
            "🟢 **Anti-Spam Shield:** Rate-limit flood engine, invite filter, mass mentions, timeouts",
            "🟢 **Persistent Reminders:** Background polling scheduler with recurring options"
          ].join("\n"),
          inline: false
        }
      )
      .setFooter({
        text: `NexusBot v1.0.0 • Connected to ${interaction.guild?.name ?? "Discord"}`,
        iconURL: interaction.guild?.iconURL() ?? client.user.displayAvatarURL()
      })
      .setTimestamp();

    await interaction.reply({ embeds: [embed] });
  }
};
