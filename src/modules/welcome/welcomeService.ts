import {
  EmbedBuilder,
  type GuildMember,
  type PartialGuildMember
} from "discord.js";
import type { GuildSettings } from "../../generated/prisma/client.js";
import { getGuildSettings } from "../../services/guildService.js";
import { THEME } from "../../utils/theme.js";

export function formatTemplate(
  template: string,
  member: GuildMember | PartialGuildMember
): string {
  const username = member.user?.username ?? "Member";
  const server = member.guild.name;
  const count = member.guild.memberCount.toString();
  const user = `<@${member.id}>`;

  return template
    .replaceAll("{user}", user)
    .replaceAll("{username}", username)
    .replaceAll("{server}", server)
    .replaceAll("{count}", count);
}

export function parseHexColor(colorStr: string | null | undefined): number {
  if (!colorStr) return THEME.PRIMARY;
  const cleaned = colorStr.replace("#", "");
  const num = parseInt(cleaned, 16);
  return isNaN(num) ? THEME.PRIMARY : num;
}

export function buildWelcomeEmbed(
  member: GuildMember,
  settings: GuildSettings
): EmbedBuilder {
  const defaultDesc = `**Welcome to Outliers, <@${member.id}>!**
We're glad to have you here.

Outliers is a space for people who want to think differently, build better habits, work towards meaningful goals and stay accountable.

**Here's where to get started:**
• Read the rules in #rules.
• Introduce yourself in #introductions using the pinned introduction template.
• Use #general to connect and chat with other members.
• Share your daily tasks in #to-dos.
• Check in on your progress in #night-check-in.
• Plan your week in #weekly-goals.
• Set your bigger goals in #12-week-year-goals.

Take your time to explore the community and get comfortable.
One step at a time. Let's grow together!`;

  const desc = settings.welcomeMessage
    ? formatTemplate(settings.welcomeMessage, member)
    : defaultDesc;

  const color = parseHexColor(settings.welcomeEmbedColor);

  const embed = new EmbedBuilder()
    .setColor(color)
    .setAuthor({
      name: `Welcome to ${member.guild.name}!`,
      iconURL: member.guild.iconURL() ?? member.user.displayAvatarURL()
    })
    .setTitle(`👋 A new member has arrived!`)
    .setDescription(`>>> ${desc}`)
    .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
    .addFields(
      {
        name: "👤 Member",
        value: `${member} (\`${member.user.username}\`)`,
        inline: true
      },
      {
        name: "👥 Member #",
        value: `\`#${member.guild.memberCount}\``,
        inline: true
      },
      {
        name: "🗓️ Account Age",
        value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`,
        inline: true
      }
    )
    .setFooter({
      text: `${member.guild.name} • Member joined`,
      iconURL: member.guild.iconURL() ?? undefined
    })
    .setTimestamp();

  return embed;
}

export function buildGoodbyeEmbed(
  member: GuildMember | PartialGuildMember,
  settings: GuildSettings
): EmbedBuilder {
  const username = member.user?.tag ?? member.user?.username ?? "A member";
  const defaultDesc = `**${username}** has left the server. We wish them the best on their journey!`;
  const desc = settings.goodbyeMessage
    ? formatTemplate(settings.goodbyeMessage, member)
    : defaultDesc;

  const embed = new EmbedBuilder()
    .setColor(THEME.DANGER)
    .setAuthor({
      name: member.guild.name,
      iconURL: member.guild.iconURL() ?? undefined
    })
    .setTitle("👋 Member Departed")
    .setDescription(`>>> ${desc}`)
    .addFields(
      {
        name: "👤 User",
        value: `${member.user ? `${member.user.tag}` : "Unknown"} (\`${member.id}\`)`,
        inline: true
      },
      {
        name: "👥 Remaining Members",
        value: `\`${member.guild.memberCount}\``,
        inline: true
      }
    )
    .setFooter({
      text: `${member.guild.name} • Goodbye`,
      iconURL: member.guild.iconURL() ?? undefined
    })
    .setTimestamp();

  if (member.user) {
    embed.setThumbnail(member.user.displayAvatarURL({ size: 256 }));
  }

  return embed;
}

export async function handleMemberJoin(member: GuildMember): Promise<void> {
  try {
    const settings = await getGuildSettings(member.guild.id);

    // 1. Assign auto-role if configured (skip @everyone role)
    if (settings.welcomeRoleId && settings.welcomeRoleId !== member.guild.id) {
      const role = member.guild.roles.cache.get(settings.welcomeRoleId);
      if (role) {
        await member.roles.add(role).catch((err: unknown) => {
          console.error(`Failed to assign welcome role to ${member.user.tag}:`, err);
        });
      }
    }

    // 2. Send welcome message if enabled
    if (settings.welcomeEnabled && settings.welcomeChannel) {
      const channel = await member.guild.channels
        .fetch(settings.welcomeChannel)
        .catch(() => null);

      if (channel && channel.isSendable()) {
        const embed = buildWelcomeEmbed(member, settings);
        await channel.send({ embeds: [embed] }).catch((err: unknown) => {
          console.error(`Failed to send welcome message in ${channel.id}:`, err);
        });
      }
    }
  } catch (error) {
    console.error(`Error in handleMemberJoin for ${member.id}:`, error);
  }
}

export async function handleMemberLeave(
  member: GuildMember | PartialGuildMember
): Promise<void> {
  try {
    const settings = await getGuildSettings(member.guild.id);

    if (settings.goodbyeEnabled && settings.goodbyeChannel) {
      const channel = await member.guild.channels
        .fetch(settings.goodbyeChannel)
        .catch(() => null);

      if (channel && channel.isSendable()) {
        const embed = buildGoodbyeEmbed(member, settings);
        await channel.send({ embeds: [embed] }).catch((err: unknown) => {
          console.error(`Failed to send goodbye message in ${channel.id}:`, err);
        });
      }
    }
  } catch (error) {
    console.error(`Error in handleMemberLeave for ${member.id}:`, error);
  }
}
