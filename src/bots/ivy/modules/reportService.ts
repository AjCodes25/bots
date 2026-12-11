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
    const ch = guild.channels.cache.get(settings.logChannelId);
    if (ch && ch.isTextBased()) return ch as TextChannel;
  }
  const fallback = guild.channels.cache.find(
    c => c.isTextBased() && (c.name === "mod-logs" || c.name === "mod-log" || c.name === "logs")
  );
  return fallback && fallback.isTextBased() ? (fallback as TextChannel) : null;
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

  // Strip @ivy and @target mentions and leading "is"
  let issueText = message.content
    .replace(new RegExp(`<@!?${botUser.id}>`, "g"), "")
    .trim();
  if (targetUser) {
    issueText = issueText.replace(new RegExp(`<@!?${targetUser.id}>`, "g"), "").trim();
  }
  issueText = issueText.replace(/^is\b\s*/i, "").trim();

  if (!issueText && !targetUser) {
    await message.reply({
      content: "🛡️ To report someone, use: `@Ivy @user is <issue>` (e.g. `@Ivy @user is spamming`)."
    }).catch(() => null);
    return true;
  }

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

    const row = new ActionRowBuilder<ButtonBuilder>();
    if (targetUser) {
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`btn:ivy:report_timeout:${targetUser.id}`)
          .setLabel("Timeout 10m")
          .setEmoji("🔇")
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
          .setCustomId(`btn:ivy:report_warn:${targetUser.id}`)
          .setLabel("Warn")
          .setEmoji("⚠️")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`btn:ivy:report_ban:${targetUser.id}`)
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

    await logChannel.send({ embeds: [embed], components: [row] }).catch(console.error);
  }

  await message.reply({
    content: "🛡️ Report received. Our moderators have been notified."
  }).catch(() => null);

  return true;
}
