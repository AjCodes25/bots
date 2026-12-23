import {
  EmbedBuilder,
  PermissionFlagsBits,
  type Message,
  type GuildTextBasedChannel
} from "discord.js";
import { prisma } from "../../database/prisma.js";
import { getGuildSettings } from "../../services/guildService.js";
import { THEME } from "../../utils/theme.js";

interface UserSpamRecord {
  lastContent: string;
  duplicateCount: number;
  timestamps: number[];
}

const userHistory = new Map<string, UserSpamRecord>();

// Cleanup stale records periodically
setInterval(() => {
  const now = Date.now();
  for (const [key, record] of userHistory.entries()) {
    record.timestamps = record.timestamps.filter(ts => now - ts < 30_000);
    if (record.timestamps.length === 0) {
      userHistory.delete(key);
    }
  }
}, 60_000);

const DISCORD_INVITE_REGEX =
  /(?:https?:\/\/)?(?:www\.)?(?:discord\.(?:gg|io|me|li)|discord(?:app)?\.com\/invite)\/([a-zA-Z0-9\-]+)/i;

const URL_REGEX = /(?:https?:\/\/|www\.)[^\s<>]+/i;

const PROMO_DOMAIN_REGEX =
  /(?:https?:\/\/)?(?:www\.)?(?:apps\.apple\.com|play\.google\.com|gumroad\.com|patreon\.com|stan\.store|linktr\.ee|beacons\.ai|ko-fi\.com|buymeacoffee\.com|t\.me|chat\.whatsapp\.com|wa\.me|producthunt\.com|kickstarter\.com|indiegogo\.com)\b/i;

const PROMO_INTENT_REGEX =
  /\b(?:i\s+(?:have\s+)?(?:built|build|made|created|launched)|i've\s+(?:built|made|created|launched)|my\s+(?:app|website|site|tool|saas|product|startup|project|channel|server|newsletter|course|community|instagram|tiktok|youtube)|check\s+out\s+(?:my|this|our)|try\s+(?:my|our)\s+(?:app|tool|site|product)|download\s+(?:my|our)|join\s+(?:my|our)\s+(?:server|community|group|channel|discord)|follow\s+(?:my|me\s+on)|subscribe\s+to\s+my|promo\s*code|discount\s*code|use\s+(?:my\s+)?code|referral|waitlist|dm\s+me\s+(?:for|to\s+buy)|link\s+in\s+bio)\b/i;

function detectPromotion(content: string): string | null {
  if (!content) return null;

  if (PROMO_DOMAIN_REGEX.test(content)) {
    return "Unauthorized self-promotion / store or invite link";
  }

  const hasUrl = URL_REGEX.test(content);
  const hasPromoIntent = PROMO_INTENT_REGEX.test(content);

  if (hasUrl && hasPromoIntent) {
    return "Unauthorized self-promotion link";
  }

  if (
    /\b(?:check\s+out\s+my\s+(?:app|channel|server|product|website)|download\s+my\s+app|join\s+my\s+(?:server|discord|telegram)|dm\s+me\s+for\s+(?:pricing|services|promo))\b/i.test(
      content
    )
  ) {
    return "Unauthorized self-promotion";
  }

  return null;
}

export async function addWhitelist(
  guildId: string,
  targetId: string,
  targetType: "ROLE" | "CHANNEL"
) {
  return await prisma.antiSpamWhitelist.upsert({
    where: {
      guildId_targetId: {
        guildId,
        targetId
      }
    },
    update: { targetType },
    create: {
      guildId,
      targetId,
      targetType
    }
  });
}

export async function removeWhitelist(guildId: string, targetId: string) {
  return await prisma.antiSpamWhitelist.deleteMany({
    where: {
      guildId,
      targetId
    }
  });
}

export async function getWhitelists(guildId: string) {
  return await prisma.antiSpamWhitelist.findMany({
    where: { guildId }
  });
}

export async function getUserWarnings(guildId: string, userId: string) {
  return await prisma.warning.findMany({
    where: { guildId, userId },
    orderBy: { createdAt: "desc" },
    take: 10
  });
}

export async function clearUserWarnings(guildId: string, userId: string) {
  return await prisma.warning.deleteMany({
    where: { guildId, userId }
  });
}

export async function processMessageForSpam(message: Message): Promise<boolean> {
  // Ignore bots, system messages, webhooks, or DMs
  if (message.author.bot || !message.guild || !message.member) {
    return false;
  }

  const member = message.member;
  const guildId = message.guild.id;

  // Ignore server admins and moderators with manage permissions
  if (
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    member.permissions.has(PermissionFlagsBits.ManageGuild) ||
    member.permissions.has(PermissionFlagsBits.ManageMessages)
  ) {
    return false;
  }

  const settings = await getGuildSettings(guildId);
  if (!settings.antiSpamEnabled) {
    return false;
  }

  // Check whitelists (channels & roles)
  const whitelists = await getWhitelists(guildId);
  const isChannelWhitelisted = whitelists.some(
    w => w.targetType === "CHANNEL" && w.targetId === message.channel.id
  );
  if (isChannelWhitelisted) {
    return false;
  }

  const isRoleWhitelisted = whitelists.some(
    w => w.targetType === "ROLE" && member.roles.cache.has(w.targetId)
  );
  if (isRoleWhitelisted) {
    return false;
  }

  const now = Date.now();
  const userKey = `${guildId}:${message.author.id}`;
  let record = userHistory.get(userKey);

  if (!record) {
    record = {
      lastContent: "",
      duplicateCount: 1,
      timestamps: []
    };
    userHistory.set(userKey, record);
  }

  record.timestamps.push(now);
  const windowMs = settings.spamWindowSeconds * 1000;
  record.timestamps = record.timestamps.filter(ts => now - ts <= windowMs);

  let violationReason: string | null = null;

  // 1. Check Discord Invite Links
  if (settings.blockInvites && DISCORD_INVITE_REGEX.test(message.content)) {
    violationReason = "Posting unauthorized Discord invite links";
  }

  // 1b. Check Self-Promotion & Promo Links
  if (!violationReason) {
    violationReason = detectPromotion(message.content);
  }

  // 2. Check Mention Spam
  if (!violationReason) {
    const totalMentions =
      message.mentions.users.size +
      message.mentions.roles.size +
      (message.mentions.everyone ? 1 : 0);

    if (totalMentions > settings.maxMentions) {
      violationReason = `Mass mentions (${totalMentions} mentions, limit is ${settings.maxMentions})`;
    }
  }

  // 3. Check Duplicate Messages
  if (!violationReason && message.content.trim().length > 3) {
    const normalizedContent = message.content.trim().toLowerCase();
    if (record.lastContent === normalizedContent) {
      record.duplicateCount += 1;
    } else {
      record.lastContent = normalizedContent;
      record.duplicateCount = 1;
    }

    if (record.duplicateCount >= settings.maxDuplicates) {
      violationReason = `Duplicate message spam (${record.duplicateCount} identical messages)`;
    }
  }

  // 4. Check Fast Message Flooding
  if (!violationReason) {
    if (record.timestamps.length > settings.maxMessagesPerWindow) {
      violationReason = `Message flooding (${record.timestamps.length} messages in ${settings.spamWindowSeconds}s)`;
    }
  }

  // If no spam violation was found, continue normally
  if (!violationReason) {
    return false;
  }

  // Spam detected! Take action
  await handleSpamViolation(message, violationReason, settings);
  return true;
}

async function handleSpamViolation(
  message: Message,
  reason: string,
  settings: Awaited<ReturnType<typeof getGuildSettings>>
) {
  const member = message.member!;
  const guild = message.guild!;
  let actionTaken = "Message Deleted";

  // 1. Delete offending message
  await message.delete().catch(() => null);

  // 2. Execute configured punishment
  if (settings.spamAction === "timeout") {
    if (member.moderatable) {
      const timeoutMs = settings.timeoutDurationMinutes * 60 * 1000;
      await member
        .timeout(timeoutMs, `Anti-Spam: ${reason}`)
        .then(() => {
          actionTaken = `Timed out for ${settings.timeoutDurationMinutes}m`;
        })
        .catch((err: unknown) => {
          console.error(`Failed to timeout member ${member.id}:`, err);
        });
    }
  } else if (settings.spamAction === "kick") {
    if (member.kickable) {
      await member
        .kick(`Anti-Spam: ${reason}`)
        .then(() => {
          actionTaken = "Kicked from server";
        })
        .catch((err: unknown) => {
          console.error(`Failed to kick member ${member.id}:`, err);
        });
    }
  }

  // 3. Save warning in database
  await prisma.warning
    .create({
      data: {
        guildId: guild.id,
        userId: member.id,
        reason,
        actionTaken
      }
    })
    .catch((err: unknown) => console.error("Failed to log warning in DB:", err));

  // 4. Send sleek auto-expiring alert in channel
  if (message.channel.isSendable()) {
    const alertMsg = await message.channel
      .send({
        content: `🛡️ **Auto-Mod:** <@${member.id}>, your message was removed (**${reason}**). Action: \`${actionTaken}\``
      })
      .catch(() => null);

    if (alertMsg) {
      setTimeout(() => {
        alertMsg.delete().catch(() => null);
      }, 7000);
    }
  }

  // 5. Send rich audit report to mod-log channel if configured
  if (settings.logChannelId) {
    const logChannel = await guild.channels
      .fetch(settings.logChannelId)
      .catch(() => null);

    if (logChannel && logChannel.isSendable()) {
      const textLogChannel = logChannel as GuildTextBasedChannel;
      const logEmbed = new EmbedBuilder()
        .setColor(THEME.DANGER)
        .setAuthor({
          name: "Security Shield • Spam Infraction",
          iconURL: message.client.user.displayAvatarURL()
        })
        .setTitle("🚨 Automated Moderation Action")
        .setDescription(
          `An automated security action was triggered in <#${message.channel.id}>.`
        )
        .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
        .addFields(
          {
            name: "👤 Offending Member",
            value: `${member} (\`${member.user.tag}\`)`,
            inline: true
          },
          {
            name: "⚡ Action Enforced",
            value: `\`${actionTaken}\``,
            inline: true
          },
          {
            name: "📢 Channel",
            value: `<#${message.channel.id}>`,
            inline: true
          },
          {
            name: "📋 Policy Infraction",
            value: `\`${reason}\``,
            inline: false
          },
          {
            name: "💬 Captured Offending Content",
            value:
              message.content.length > 0
                ? `\`\`\`\n${message.content.length > 400 ? message.content.slice(0, 397) + "..." : message.content}\n\`\`\``
                : "*[Message had no text (Attachment/Sticker)]*"
          }
        )
        .setFooter({ text: `User ID: ${member.id}` })
        .setTimestamp();

      await textLogChannel.send({ embeds: [logEmbed] }).catch(() => null);
    }
  }
}
