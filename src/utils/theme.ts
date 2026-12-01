import { EmbedBuilder, type Client, type Guild } from "discord.js";

export const THEME = {
  PRIMARY: 0x5865F2,  // Discord Blurple
  SUCCESS: 0x2ECC71,  // Emerald Green
  WARNING: 0xFEE75C,  // Warm Amber / Gold
  DANGER: 0xED4245,   // Ruby Red / Crimson
  INFO: 0x3498DB,     // Ocean Blue
  DARK: 0x2B2D31,     // Discord Dark Charcoal
  PURPLE: 0x9B59B6,   // Amethyst Purple
  DIVIDER: "──────────────────────────────────────",
  ICONS: {
    BOT: "🤖",
    SECURITY: "🛡️",
    WELCOME: "👋",
    REMINDER: "⏰",
    SETTINGS: "⚙️",
    SUCCESS: "✅",
    ERROR: "❌",
    WARNING: "⚠️",
    INFO: "ℹ️",
    PING: "⚡",
    STATS: "📊",
    USER: "👤",
    CHANNEL: "📢",
    ROLE: "🎭",
    CALENDAR: "🗓️",
    TIME: "⏱️",
    DATABASE: "🗄️"
  }
};

/**
 * Renders a high-aesthetic Discord progress bar with filled and empty blocks.
 * Example: `[ ▰▰▰▰▰▱▱▱▱▱ ] 50%`
 */
export function renderProgressBar(current: number, total: number, size = 10): string {
  if (total <= 0) return "`[ ▱▱▱▱▱▱▱▱▱▱ ] 0%`";
  const ratio = Math.max(0, Math.min(1, current / total));
  const percent = Math.round(ratio * 100);
  const filled = Math.round(ratio * size);
  const empty = size - filled;

  const bar = "▰".repeat(filled) + "▱".repeat(empty);
  return `\`[ ${bar} ] ${percent}%\``;
}

/**
 * Renders a progress bar directly from a percentage value (0-100).
 */
export function renderPercentBar(percent: number, size = 10): string {
  const safePercent = Math.max(0, Math.min(100, Math.round(percent)));
  const ratio = safePercent / 100;
  const filled = Math.round(ratio * size);
  const empty = size - filled;

  const bar = "▰".repeat(filled) + "▱".repeat(empty);
  return `\`[ ${bar} ] ${safePercent}%\``;
}

/**
 * Creates a pre-styled EmbedBuilder with standard branding, footer and timestamp.
 */
export function createStyledEmbed(options?: {
  title?: string;
  color?: number;
  client?: Client;
  guild?: Guild;
}): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(options?.color ?? THEME.PRIMARY)
    .setTimestamp();

  if (options?.title) {
    embed.setTitle(options.title);
  }

  const client = options?.client;
  const guild = options?.guild;

  if (client?.user) {
    embed.setFooter({
      text: `${client.user.username} • discord.js v14`,
      iconURL: client.user.displayAvatarURL()
    });
  } else if (guild) {
    embed.setFooter({
      text: guild.name,
      iconURL: guild.iconURL() ?? undefined
    });
  }

  return embed;
}

/**
 * Format uptime into human-readable string: e.g. "2d 4h 15m 30s"
 */
export function formatUptime(uptimeSeconds: number): string {
  const d = Math.floor(uptimeSeconds / (3600 * 24));
  const h = Math.floor((uptimeSeconds % (3600 * 24)) / 3600);
  const m = Math.floor((uptimeSeconds % 3600) / 60);
  const s = Math.floor(uptimeSeconds % 60);

  const parts = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0 || d > 0) parts.push(`${h}h`);
  if (m > 0 || h > 0 || d > 0) parts.push(`${m}m`);
  parts.push(`${s}s`);

  return parts.join(" ");
}

