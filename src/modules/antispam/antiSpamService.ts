import {
  EmbedBuilder,
  PermissionFlagsBits,
  type AnyThreadChannel,
  type Message,
  type GuildTextBasedChannel
} from "discord.js";
import { prisma } from "../../database/prisma.js";
import { getGuildSettings } from "../../services/guildService.js";
import { THEME } from "../../utils/theme.js";

interface UserSpamRecord {
  lastContent: string;
  lastChannelId: string;
  duplicateCount: number;
  timestamps: number[];
  recentChannels: Array<{ channelId: string; ts: number }>;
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
  /(?:https?:\/\/)?(?:www\.)?(?:d\s*i\s*s\s*c\s*o\s*r\s*d\s*\.\s*(?:g\s*g|i\s*o|m\s*e|l\s*i)|d\s*i\s*s\s*c\s*o\s*r\s*d\s*(?:a\s*p\s*p)?\s*\.\s*c\s*o\s*m\s*\/\s*i\s*n\s*v\s*i\s*t\s*e)\s*\/\s*[a-zA-Z0-9\-]+/i;

const URL_REGEX = /(?:https?:\/\/|www\.)[^\s<>()]+/gi;
const BARE_DOMAIN_REGEX =
  /\b([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|io|app|ai|dev|co|net|org|xyz|me|gg|ly|store|shop|online|site|club|tech|info|biz|cc|to|tv|fm|vc|so|us|uk|in))(?=\/|\b)/gi;

const SAFE_STUDY_DOMAINS = new Set([
  "discord.com",
  "discordapp.com",
  "cdn.discordapp.com",
  "media.discordapp.net",
  "tenor.com",
  "media.tenor.com",
  "giphy.com",
  "media.giphy.com",
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "github.com",
  "gist.github.com",
  "wikipedia.org",
  "en.wikipedia.org",
  "docs.google.com",
  "drive.google.com",
  "sheets.google.com",
  "slides.google.com",
  "scholar.google.com",
  "notion.so",
  "notion.site",
  "figma.com",
  "www.figma.com",
  "stackoverflow.com",
  "developer.mozilla.org",
  "khanacademy.org",
  "www.khanacademy.org",
  "coursera.org",
  "www.coursera.org",
  "edx.org",
  "www.edx.org",
  "arxiv.org",
  "quizlet.com",
  "ankiweb.net",
  "pomofocus.io",
  "open.spotify.com",
  "spotify.com"
]);

const PROMO_INTENT_REGEX =
  /\b(?:i\s+(?:have\s+)?(?:built|build|made|created|launched)|i've\s+(?:built|made|created|launched)|my\s+(?:app|website|site|tool|saas|product|startup|project|channel|server|newsletter|course|community|instagram|insta|ig|tiktok|youtube|yt|twitter|business|agency)|check\s+out\s+(?:my|our)|try\s+(?:my|our)\s+(?:app|tool|site|product)|download\s+(?:my|our)|join\s+(?:my|our)\s+(?:server|community|group|channel|discord|telegram|whatsapp)|follow\s+(?:my|me\s+on)|sub(?:scribe)?\s+to\s+my|promo\s*code|discount\s*code|use\s+(?:my\s+)?code|referral|waitlist|dm\s+me\s+(?:for|to\s+buy)|link\s+in\s+bio|check\s+my\s+bio)\b/i;

const SCAM_OR_SOLICITATION_REGEX =
  /\b(?:free\s+(?:discord\s+)?nitro|steam\s+gift|crypto\s+(?:airdrop|giveaway|signals?)|forex\s+signals?|guaranteed\s+profit|dm\s+me\s+for\s+(?:pricing|services|promo|collab|work|money|link|access|(?:the\s+)?(?:stuff|goods|products?|items?|deals?|offers?|accounts?|rates?|menu|catalog|catalogue|list))|(?:dm|pm|message|inbox)\s+me\s+(?:if\s+(?:you\s+)?(?:wanna|want|need|are\s+interested)|to\s+(?:buy|purchase|order|get|cop))|(?:wanna|want\s+to|looking\s+to|anyone\s+want(?:s)?\s+to|interested\s+in)\s+(?:buy|buying|purchase|get|cop|order)\b.{0,80}\b(?:dm|pm|message|inbox|hit\s+me\s+up|hmu)|(?:selling|for\s+sale|got\s+some\s+(?:good\s+)?stuff|have\s+some\s+(?:good\s+)?stuff|cheap\s+(?:accounts?|keys?|nitro|codes?|stuff|services?))\b.{0,80}\b(?:dm|pm|message|inbox|hit\s+me\s+up|hmu)|(?:dm|pm)\s+me\b.{0,60}\b(?:buy|sell|selling|stuff|cheap|discount|deal|price|prices|pricing|for\s+sale|hook\s+you\s+up)|(?:buy|sell|selling|for\s+sale|cheap|discount|deal|price|prices|pricing|hook\s+you\s+up)\b.{0,60}\b(?:dm|pm)\s+me|(?:hmu|hit\s+me\s+up)\s+(?:for|if\s+you\s+(?:want|need)|to\s+buy)|onlyfans|whatsapp\s+me|telegram\s+me|check\s+out\s+my\s+(?:app|channel|server|product|website)|download\s+my\s+app|join\s+my\s+(?:server|discord|telegram)|search\s+(?:for\s+)?.{1,40}\s+on\s+(?:the\s+)?(?:app\s*store|play\s*store|google\s*play)|available\s+on\s+(?:ios|android|app\s*store|play\s*store)|(?:looking\s+for|need)\s+(?:beta\s+)?testers\s+for\s+my|follow\s+my\s+(?:ig|insta|instagram|tiktok|twitter|x|yt|youtube)|sub\s+to\s+my\s+(?:channel|yt|youtube)|check\s+(?:out\s+)?my\s+(?:profile|about\s*me|status))\b/i;

const BANNED_WORDS_REGEX =
  /\b(?:porn|pornography|xxx|hentai|nude|nudes|sex|sexual|blowjob|handjob|onlyfans|fetish|incest|rape|molestation|pedophile|child\s+porn|dick\s+pic|racist|racism|racial\s+slur|white\s+supremacy|supremacist|nazi|hitler|fascist|segregation|lynching|genocide|ethnic\s+cleansing|casteist|casteism|homophobic|transphobic|misogyny|sexist|harassment|bullying|slut|whore|bitch|bastard|asshole|motherfucker|fuck|shit|damn|dick|pussy|cunt|phishing|scammer|fake\s+giveaway|free\s+nitro|nitro\s+generator|crypto\s+scam|mass\s+dm|invite\s+spam|antisemitism|antisemitic|islamophobia|islamophobic|xenophobia|xenophobic|ableism|ableist|colorism|white\s+power|religious\s+hatred|ethnic\s+slur|dox|doxxing|swatting|blackmail|extortion|stalking|stalker|grooming|predator|intimidation|threaten|threat|kill\s+yourself|kys|go\s+die|erotic|erotica|sexting|sext|lewd|horny|orgasm|masturbation|masturbate|dildo|vibrator|anal|threesome|orgy|escort|join\s+my\s+server|join\s+my\s+discord|check\s+out\s+my\s+server|check\s+out\s+my\s+website|subscribe\s+to\s+my\s+channel|follow\s+my\s+page|follow\s+me\s+on\s+instagram|check\s+out\s+my\s+youtube|support\s+my\s+business|visit\s+my\s+website|buy\s+my\s+product|use\s+my\s+referral\s+code|use\s+my\s+promo\s+code|check\s+out\s+my\s+portfolio|i'?m\s+promoting\s+my\s+business|i'?m\s+looking\s+for\s+customers|get\s+my\s+services\s+here|link\s+in\s+my\s+bio|i'?m\s+giving\s+(?:is|it|away)\s+for\s+free|it'?s\s+a\s+givea?way|i\s+made\s+this\s+app|chech?out\s+this\s+app|check\s+out\s+this\s+app|chech?out\s+this\s+website|check\s+out\s+this\s+website|click\s+the\s+link\s+below|click\s+here\s+to\s+join|invite\s+link\s+below|join\s+through\s+this\s+link|check\s+the\s+link\s+below|visit\s+this\s+external\s+website|don'?t\s+miss\s+this\s+opportunity|forward\s+this\s+message|share\s+this\s+with\s+everyone|send\s+this\s+to\s+your\s+friends|limited\s+spots\s+available|act\s+now\s+before\s+it'?s\s+too\s+late|i\s+will\s+find\s+you|i\s+know\s+where\s+you\s+live|you\s+should\s+kill\s+yourself|go\s+kill\s+yourself|nobody\s+wants\s+you\s+here|you\s+don'?t\s+belong\s+here|i\s+will\s+expose\s+you|i\s+will\s+leak\s+your\s+information|send\s+me\s+your\s+private\s+pictures|you\s+deserve\s+to\s+be\s+hurt|send\s+me\s+nudes|send\s+private\s+pictures|looking\s+for\s+sexual\s+partners|looking\s+for\s+hookups|dm\s+me\s+for\s+private\s+content|want\s+to\s+exchange\s+explicit\s+pictures|let'?s\s+have\s+cybersex|looking\s+for\s+sugar\s+daddy|looking\s+for\s+sugar\s+baby)\b/i;

function detectBannedWords(rawContent: string): string | null {
  const content = normalizeText(rawContent);
  if (!content) return null;
  if (BANNED_WORDS_REGEX.test(content)) {
    return "Prohibited language or NSFW/hate/harassment content";
  }
  return null;
}

function normalizeText(input: string): string {
  // Normalize compatibility Unicode (fullwidth chars, lookalikes), strip zero-width chars,
  // and re-fang common obfuscated URL patterns like hxxps://, example[.]com, discord(dot)gg
  return input
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF\u2060]/g, "")
    .replace(/\bhxxps?:\/\//gi, m => (m.toLowerCase().startsWith("hxxps") ? "https://" : "http://"))
    .replace(/\[\.\]|\(\.\)|\[\s*dot\s*\]|\(\s*dot\s*\)/gi, ".")
    .replace(/\[:\]|\(\:\)/g, ":");
}

function extractInspectableText(message: Message): string {
  const parts: string[] = [];
  if (message.content) parts.push(message.content);

  for (const embed of message.embeds) {
    if (embed.url) parts.push(embed.url);
    if (embed.title) parts.push(embed.title);
    if (embed.description) parts.push(embed.description);
  }

  // Forwarded messages (Discord message snapshots)
  const snapshots = (message as unknown as { messageSnapshots?: Map<string, { content?: string; embeds?: Array<{ url?: string; title?: string; description?: string }> }> }).messageSnapshots;
  if (snapshots && typeof snapshots.values === "function") {
    for (const snap of snapshots.values()) {
      if (snap.content) parts.push(snap.content);
      for (const embed of snap.embeds ?? []) {
        if (embed.url) parts.push(embed.url);
        if (embed.title) parts.push(embed.title);
        if (embed.description) parts.push(embed.description);
      }
    }
  }

  return parts.join("\n");
}

function extractHost(rawUrlOrDomain: string): string | null {
  try {
    const withScheme = /^https?:\/\//i.test(rawUrlOrDomain)
      ? rawUrlOrDomain
      : `https://${rawUrlOrDomain}`;
    return new URL(withScheme).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function isSafeDomain(host: string): boolean {
  if (SAFE_STUDY_DOMAINS.has(host)) return true;
  const cleanHost = host.replace(/^www\./, "");
  return SAFE_STUDY_DOMAINS.has(cleanHost);
}

function detectPromotionOrUnsafeLink(rawContent: string, isNewMember = false): string | null {
  const content = normalizeText(rawContent);
  if (!content) return null;

  if (SCAM_OR_SOLICITATION_REGEX.test(content)) {
    return "Unauthorized self-promotion or scam solicitation";
  }

  const urls = content.match(URL_REGEX) ?? [];
  const bareDomains = content.match(BARE_DOMAIN_REGEX) ?? [];
  const allLinkCandidates = [...urls, ...bareDomains];

  const hasPromoIntent = PROMO_INTENT_REGEX.test(content);

  for (const candidate of allLinkCandidates) {
    const host = extractHost(candidate);
    if (!host) continue;

    // New accounts (<24h in server) are not allowed to post any external links
    if (isNewMember && host !== "discord.com" && host !== "discordapp.com") {
      return `New-member external link restriction (${host})`;
    }

    // Even allowlisted domains (e.g. YouTube) are blocked if paired with explicit self-promo
    if (hasPromoIntent) {
      return `Unauthorized self-promotion link (${host})`;
    }

    // Any non-allowlisted external link/domain is blocked by default
    if (!isSafeDomain(host)) {
      return `Unauthorized external link (${host})`;
    }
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

export async function processMessageForSpam(
  message: Message,
  options: { isEdit?: boolean } = {}
): Promise<boolean> {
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

  // Check whitelists (channels, parent channel for threads, & roles)
  const whitelists = await getWhitelists(guildId);
  const parentId = message.channel.isThread() ? message.channel.parentId : null;
  const isChannelWhitelisted = whitelists.some(
    w =>
      w.targetType === "CHANNEL" &&
      (w.targetId === message.channel.id || (parentId !== null && w.targetId === parentId))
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
  const isNewMember =
    typeof member.joinedTimestamp === "number" && now - member.joinedTimestamp < 24 * 60 * 60 * 1000;

  const userKey = `${guildId}:${message.author.id}`;
  let record = userHistory.get(userKey);

  if (!record) {
    record = {
      lastContent: "",
      lastChannelId: message.channel.id,
      duplicateCount: 1,
      timestamps: [],
      recentChannels: []
    };
    userHistory.set(userKey, record);
  }

  if (!options.isEdit) {
    record.timestamps.push(now);
    const windowMs = settings.spamWindowSeconds * 1000;
    record.timestamps = record.timestamps.filter(ts => now - ts <= windowMs);

    record.recentChannels.push({ channelId: message.channel.id, ts: now });
    record.recentChannels = record.recentChannels.filter(c => now - c.ts <= 20_000);
  }

  let violationReason: string | null = null;

  const normalizedContent = normalizeText(extractInspectableText(message));
  const normalizedDisplayName = normalizeText(member.displayName ?? "");

  // 1. Check Discord Invite Links (in message or display name)
  if (
    settings.blockInvites &&
    (DISCORD_INVITE_REGEX.test(normalizedContent) ||
      DISCORD_INVITE_REGEX.test(normalizedDisplayName))
  ) {
    violationReason = "Posting unauthorized Discord invite links";
  }

  // 1a. Check Banned Words (NSFW, hate speech, harassment, slurs, scams)
  if (!violationReason) {
    violationReason =
      detectBannedWords(normalizedContent) ??
      detectBannedWords(normalizedDisplayName);
  }

  // 1b. Check Self-Promotion, Scam Solicitations & Unauthorized External Links
  if (!violationReason) {
    violationReason =
      detectPromotionOrUnsafeLink(normalizedContent, isNewMember) ??
      detectPromotionOrUnsafeLink(normalizedDisplayName, false);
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

  // 3. Check Duplicate Messages & Cross-Channel Posting (new messages only)
  if (!options.isEdit && !violationReason && message.content.trim().length > 3) {
    const normalizedForDup = message.content.trim().toLowerCase();
    if (record.lastContent === normalizedForDup) {
      record.duplicateCount += 1;
      if (record.lastChannelId !== message.channel.id) {
        violationReason = "Cross-channel duplicate spam";
      }
    } else {
      record.lastContent = normalizedForDup;
      record.duplicateCount = 1;
    }
    record.lastChannelId = message.channel.id;

    if (!violationReason && record.duplicateCount >= settings.maxDuplicates) {
      violationReason = `Duplicate message spam (${record.duplicateCount} identical messages)`;
    }
  }

  // 3b. Check Cross-Channel Rapid Spray (3+ distinct channels in 20s)
  if (!options.isEdit && !violationReason) {
    const distinctChannels = new Set(record.recentChannels.map(c => c.channelId));
    if (distinctChannels.size >= 3) {
      violationReason = `Cross-channel spam (${distinctChannels.size} channels in 20s)`;
    }
  }

  // 4. Check Fast Message Flooding (new messages only)
  if (!options.isEdit && !violationReason) {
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

  // 2. Execute configured punishment (escalate repeat offenders within 24h)
  const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recentWarnings = await prisma.warning
    .count({
      where: {
        guildId: guild.id,
        userId: member.id,
        createdAt: { gte: oneDayAgo }
      }
    })
    .catch(() => 0);

  if (recentWarnings >= 3 && member.kickable) {
    await member
      .kick(`Auto-Mod: Persistent spam (${recentWarnings + 1} infractions in 24h)`)
      .then(() => {
        actionTaken = "Auto-kicked (4+ infractions in 24h)";
      })
      .catch((err: unknown) => {
        console.error(`Failed to auto-kick member ${member.id}:`, err);
      });
  } else if (settings.spamAction === "timeout") {
    if (member.moderatable) {
      const multiplier = recentWarnings >= 2 ? 12 : recentWarnings === 1 ? 3 : 1;
      const effectiveMinutes = Math.min(settings.timeoutDurationMinutes * multiplier, 24 * 60);
      const timeoutMs = effectiveMinutes * 60 * 1000;
      await member
        .timeout(timeoutMs, `Anti-Spam: ${reason}`)
        .then(() => {
          actionTaken =
            recentWarnings >= 1
              ? `Escalated timeout (${effectiveMinutes}m)`
              : `Timed out for ${effectiveMinutes}m`;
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
        content: `🛡️ **Auto-Mod:** <@${member.id}>, your message was removed (**${reason}**). Action: \`${actionTaken}\`\n*If this was a mistake, please contact a **Mod** or **Mod Manager** to remove the timeout or ban.*`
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

export async function processThreadForSpam(thread: AnyThreadChannel): Promise<boolean> {
  if (!thread.guild || !thread.ownerId) return false;

  const owner = await thread.guild.members.fetch(thread.ownerId).catch(() => null);
  if (!owner || owner.user.bot) return false;

  if (
    owner.permissions.has(PermissionFlagsBits.Administrator) ||
    owner.permissions.has(PermissionFlagsBits.ManageGuild) ||
    owner.permissions.has(PermissionFlagsBits.ManageMessages)
  ) {
    return false;
  }

  const settings = await getGuildSettings(thread.guild.id);
  if (!settings.antiSpamEnabled) return false;

  const whitelists = await getWhitelists(thread.guild.id);
  if (
    whitelists.some(
      w =>
        (w.targetType === "CHANNEL" &&
          (w.targetId === thread.id || w.targetId === thread.parentId)) ||
        (w.targetType === "ROLE" && owner.roles.cache.has(w.targetId))
    )
  ) {
    return false;
  }

  const normalizedTitle = normalizeText(thread.name);
  let reason: string | null = null;
  if (settings.blockInvites && DISCORD_INVITE_REGEX.test(normalizedTitle)) {
    reason = "Thread title contains unauthorized Discord invite";
  } else {
    const isNewMember =
      typeof owner.joinedTimestamp === "number" &&
      Date.now() - owner.joinedTimestamp < 24 * 60 * 60 * 1000;
    reason =
      detectBannedWords(normalizedTitle) ??
      detectPromotionOrUnsafeLink(normalizedTitle, isNewMember);
  }

  if (!reason) return false;

  await thread.delete(`Anti-Spam: ${reason}`).catch(() => null);
  if (owner.moderatable) {
    await owner
      .timeout(settings.timeoutDurationMinutes * 60 * 1000, `Anti-Spam: ${reason}`)
      .catch(() => null);
  }
  await prisma.warning
    .create({
      data: {
        guildId: thread.guild.id,
        userId: owner.id,
        reason,
        actionTaken: "Thread Deleted"
      }
    })
    .catch(() => null);

  return true;
}
