import { ChannelType, EmbedBuilder, type Client, type Message, type TextChannel } from "discord.js";

const DISBOARD_BOT_ID = "302050872383242240";
const AI_BOT_ID = "1490632864729927800";

const DISBOARD_DELAY_MS = (2 * 60 + 2) * 60 * 1000; // 2 hours 2 minutes
const AI_DELAY_MS = (6 * 60 + 2) * 60 * 1000; // 6 hours 2 minutes

type BumpTarget = "disboard" | "ai";

interface BumpTargetConfig {
  key: BumpTarget;
  label: string;
  botId: string;
  delayMs: number;
  delayText: string;
}

const TARGETS: Record<BumpTarget, BumpTargetConfig> = {
  disboard: {
    key: "disboard",
    label: "DISBOARD",
    botId: DISBOARD_BOT_ID,
    delayMs: DISBOARD_DELAY_MS,
    delayText: "2h 2m"
  },
  ai: {
    key: "ai",
    label: "A.I",
    botId: AI_BOT_ID,
    delayMs: AI_DELAY_MS,
    delayText: "6h 2m"
  }
};

const activeTimers = new Map<string, NodeJS.Timeout>();

function isListedSitesChannel(channel: Message["channel"]): boolean {
  return (
    "name" in channel &&
    typeof channel.name === "string" &&
    channel.name.toLowerCase().includes("listed-sites")
  );
}

function detectBumpTarget(message: Message): BumpTargetConfig | null {
  if (message.author.id === DISBOARD_BOT_ID) {
    const isSuccess =
      message.embeds.some(e => e.description?.toLowerCase().includes("bump done")) ||
      (message.interaction?.commandName === "bump" &&
        !message.embeds.some(e => e.description?.toLowerCase().includes("wait")));
    return isSuccess ? TARGETS.disboard : null;
  }

  if (message.author.id === AI_BOT_ID) {
    const isBump =
      message.interaction?.commandName === "bump" ||
      message.content.toLowerCase().includes("bumped") ||
      message.embeds.some(e => e.description?.toLowerCase().includes("bump"));
    const isCooldown =
      message.content.toLowerCase().includes("wait") ||
      message.embeds.some(e => e.description?.toLowerCase().includes("wait"));
    return isBump && !isCooldown ? TARGETS.ai : null;
  }

  return null;
}

async function sendBumpReminder(
  channel: TextChannel,
  config: BumpTargetConfig,
  bumperUserId?: string
): Promise<void> {
  const embed = new EmbedBuilder()
    .setColor(config.key === "disboard" ? "#5865F2" : "#2ECC71")
    .setTitle(`🔔 Time to /bump ${config.label}!`)
    .setDescription(
      `**${config.delayText}** has passed since the last **${config.label}** bump.\n` +
        `Run \`/bump\` (${config.label}) in this channel to keep the server bumped!`
    )
    .setTimestamp();

  await channel
    .send({
      content: bumperUserId ? `<@${bumperUserId}>` : undefined,
      embeds: [embed],
      allowedMentions: bumperUserId ? { users: [bumperUserId] } : undefined
    })
    .catch(err => console.error(`Failed to send ${config.label} bump reminder:`, err));
}

function scheduleBumpReminder(
  channel: TextChannel,
  config: BumpTargetConfig,
  delayMs: number,
  bumperUserId?: string
): void {
  const timerKey = `${channel.guild.id}:${channel.id}:${config.key}`;
  const existing = activeTimers.get(timerKey);
  if (existing) clearTimeout(existing);

  const safeDelay = Math.max(1000, delayMs);
  const timeout = setTimeout(() => {
    activeTimers.delete(timerKey);
    void sendBumpReminder(channel, config, bumperUserId);
  }, safeDelay);

  activeTimers.set(timerKey, timeout);
}

export async function handleListedSitesBumpMessage(message: Message): Promise<void> {
  if (!message.guild || message.channel.type !== ChannelType.GuildText) return;
  if (!isListedSitesChannel(message.channel)) return;

  const config = detectBumpTarget(message);
  if (!config) return;

  const bumperUserId = message.interaction?.user?.id;
  scheduleBumpReminder(message.channel, config, config.delayMs, bumperUserId);
}

export async function initIvyBumpReminderScheduler(client: Client): Promise<void> {
  const ivyId = client.user?.id;

  for (const guild of client.guilds.cache.values()) {
    try {
      const channels = await guild.channels.fetch();
      for (const ch of channels.values()) {
        if (!ch || ch.type !== ChannelType.GuildText) continue;
        if (!ch.name.toLowerCase().includes("listed-sites")) continue;

        const messages = await ch.messages.fetch({ limit: 30 }).catch(() => null);
        if (!messages) continue;

        const sorted = [...messages.values()].sort(
          (a, b) => b.createdTimestamp - a.createdTimestamp
        );

        for (const config of Object.values(TARGETS)) {
          const lastBump = sorted.find(m => detectBumpTarget(m)?.key === config.key);
          if (!lastBump) continue;

          const alreadyReminded =
            ivyId !== undefined &&
            sorted.some(
              m =>
                m.author.id === ivyId &&
                m.createdTimestamp > lastBump.createdTimestamp &&
                m.embeds.some(e => e.title?.includes(config.label))
            );

          if (alreadyReminded) continue;

          const remainingMs = lastBump.createdTimestamp + config.delayMs - Date.now();
          const bumperUserId = lastBump.interaction?.user?.id;
          scheduleBumpReminder(ch, config, remainingMs, bumperUserId);
        }
      }
    } catch (err) {
      console.error(`Failed to initialize bump reminders for guild ${guild.id}:`, err);
    }
  }

  console.log("🔔 Ivy #listed-sites bump reminder scheduler initialized.");
}
