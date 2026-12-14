import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type Message,
  type Guild,
  type TextChannel
} from "discord.js";
import { getGuildSettings } from "../../../services/guildService.js";
import { THEME } from "../../../utils/theme.js";

function classifyReportIssue(text: string): string {
  const lower = text.toLowerCase();
  if (/(promo|promotion|invite|discord\.gg|advert|self.?promo)/.test(lower)) {
    return "📢 Promotions / Invite Links";
  }
  if (/(violen|threat|harass|abuse|bully|toxic|hate)/.test(lower)) {
    return "🚨 Violence / Harassment";
  }
  if (/(spam|flood|mass.?ping)/.test(lower)) {
    return "⚠️ Spamming";
  }
  return "🛡️ General Report";
}

async function findModLogChannel(guild: Guild): Promise<TextChannel | null> {
  const settings = await getGuildSettings(guild.id);
  if (settings.logChannelId) {
    const ch =
      guild.channels.cache.get(settings.logChannelId) ??
      (await guild.channels.fetch(settings.logChannelId).catch(() => null));
    if (ch && ch.isTextBased()) return ch as TextChannel;
  }
  const matchLogChannel = (c: any) =>
    c &&
    c.isTextBased() &&
    typeof c.name === "string" &&
    (c.name.toLowerCase().includes("mod-log") || c.name.toLowerCase() === "logs");

  const cached = guild.channels.cache.find(matchLogChannel);
  if (cached && cached.isTextBased()) return cached as TextChannel;

  const fetched = await guild.channels.fetch().catch(() => null);
  const fallback = fetched?.find(c => c !== null && matchLogChannel(c));
  return fallback && fallback.isTextBased() ? (fallback as TextChannel) : null;
}

function buildReportActionRow(targetUserId?: string): ActionRowBuilder<ButtonBuilder> {
  const row = new ActionRowBuilder<ButtonBuilder>();
  if (targetUserId) {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:ivy:report_warn:${targetUserId}`)
        .setLabel("Send Warning")
        .setEmoji("⚠️")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`btn:ivy:report_kick:${targetUserId}`)
        .setLabel("Kick")
        .setEmoji("👢")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`btn:ivy:report_timeout:${targetUserId}`)
        .setLabel("Timeout 10m")
        .setEmoji("🔇")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`btn:ivy:report_ban:${targetUserId}`)
        .setLabel("Ban")
        .setEmoji("🔨")
        .setStyle(ButtonStyle.Danger)
    );
  }
  row.addComponents(
    new ButtonBuilder()
      .setCustomId("btn:ivy:report_dismiss")
      .setLabel("Dismiss")
      .setEmoji("✅")
      .setStyle(ButtonStyle.Success)
  );
  return row;
}

export async function handleIvyDirectMessage(message: Message): Promise<boolean> {
  if (message.author.bot || !message.channel.isDMBased()) return false;

  const content = message.content.trim();
  if (!content && message.attachments.size === 0) return false;

  await message.reply(
    "💌 Thank you! Your complaint/feedback has been forwarded privately to our moderators."
  ).catch(() => null);

  const category = classifyReportIssue(content);
  const attachmentUrls = message.attachments.map(a => a.url).join("\n");

  const embed = new EmbedBuilder()
    .setColor(THEME.PRIMARY)
    .setTitle("📩 DM Complaint / Feedback")
    .setDescription(
      `**From:** <@${message.author.id}> (\`${message.author.tag}\`)\n` +
      `**Category:** ${category}\n\n` +
      `**Message:**\n${content || "*Attachment only*"}\n` +
      (attachmentUrls ? `\n**Attachments:**\n${attachmentUrls}` : "")
    )
    .setTimestamp();

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("btn:ivy:report_dismiss")
      .setLabel("Mark Reviewed")
      .setEmoji("✅")
      .setStyle(ButtonStyle.Success)
  );

  for (const guild of message.client.guilds.cache.values()) {
    const logChannel = await findModLogChannel(guild);
    if (logChannel) {
      await logChannel.send({ embeds: [embed], components: [row] }).catch(console.error);
    }
  }

  return true;
}

export async function handleIvyMentionReport(message: Message): Promise<boolean> {
  if (message.author.bot || !message.inGuild()) return false;
  const botUser = message.client.user;
  if (!botUser || !message.mentions.has(botUser.id)) return false;

  // Find reported user: either another @mentioned user or the author of a replied-to message
  let targetUser = message.mentions.users.find(u => u.id !== botUser.id) ?? null;
  if (!targetUser && message.reference?.messageId) {
    const refMsg = await message.channel.messages.fetch(message.reference.messageId).catch(() => null);
    if (refMsg && !refMsg.author.bot) {
      targetUser = refMsg.author;
    }
  }

  const hasComplaintKeyword = /\bcomplaint\b/i.test(message.content);

  // Only treat as a report when another @user is mentioned, replying to a user's message, or using "complaint"
  if (!targetUser) {
    if (hasComplaintKeyword) {
      await message.reply({
        content: "🛡️ To file a complaint, use: `complaint @Ivy @username is <reason>`"
      }).catch(() => null);
      return true;
    }
    return false;
  }

  // Strip "complaint", @ivy, @target mentions, and leading "is"
  let issueText = message.content
    .replace(new RegExp(`<@!?${botUser.id}>`, "g"), "")
    .replace(new RegExp(`<@!?${targetUser.id}>`, "g"), "")
    .replace(/\bcomplaint\b/i, "")
    .trim();
  issueText = issueText.replace(/^is\b\s*/i, "").trim();

  const category = classifyReportIssue(issueText || "general");
  const logChannel = await findModLogChannel(message.guild);

  if (logChannel) {
    const embed = new EmbedBuilder()
      .setColor(THEME.DANGER)
      .setTitle("🚨 Member Report Received")
      .setDescription(
        `**Reporter:** <@${message.author.id}>\n` +
        `**Reported User:** ${targetUser ? `<@${targetUser.id}> (\`${targetUser.tag}\`)` : "`Not specified`"}\n` +
        `**Category:** ${category}\n` +
        `**Channel:** <#${message.channelId}>\n` +
        `**Details:** ${issueText || "*No details provided*"}\n\n` +
        `[Jump to Message](${message.url})`
      )
      .setTimestamp();

    const row = buildReportActionRow(targetUser?.id);

    await logChannel.send({ embeds: [embed], components: [row] }).catch(console.error);
  }

  await message.reply({
    content: "🛡️ Report received. Our moderators have been notified."
  }).catch(() => null);

  return true;
}
