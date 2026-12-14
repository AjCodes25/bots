import fs from "fs";
import path from "path";
import {
  EmbedBuilder,
  AttachmentBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionsBitField,
  type Guild,
  type GuildMember,
  type PartialGuildMember,
  type MessageActionRowComponentBuilder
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

export function getWelcomeFiles(): AttachmentBuilder[] {
  return [];
}

export function buildWelcomeLine(
  member: GuildMember,
  settings?: GuildSettings
): string {
  return settings?.welcomeMessage
    ? formatTemplate(settings.welcomeMessage, member)
    : `Heyy <@${member.id}>! Welcome to **${member.guild.name}** ♡ Glad to have you here!`;
}

export function buildWelcomeButtonRow(): ActionRowBuilder<MessageActionRowComponentBuilder> {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("wave_welcome")
      .setLabel("Wave to say hi!")
      .setEmoji("👋")
      .setStyle(ButtonStyle.Primary)
  );
}

async function resolveWelcomeChannel(guild: Guild, settings: GuildSettings) {
  if (settings.welcomeChannel) {
    const configured = await guild.channels.fetch(settings.welcomeChannel).catch(() => null);
    if (configured && configured.isSendable()) return configured;
  }

  const findByName = (channels: Iterable<any>, keyword: string) => {
    for (const c of channels) {
      if (c && c.isTextBased() && typeof c.name === "string" && c.name.toLowerCase().includes(keyword)) {
        return c;
      }
    }
    return null;
  };

  let target = findByName(guild.channels.cache.values(), "welcome")
    ?? findByName(guild.channels.cache.values(), "general");

  if (!target) {
    const fetched = await guild.channels.fetch().catch(() => null);
    if (fetched) {
      target = findByName(fetched.values(), "welcome")
        ?? findByName(fetched.values(), "general");
    }
  }

  return target && target.isSendable() ? target : null;
}

export function buildWelcomeEmbed(
  member: GuildMember,
  settings: GuildSettings
): EmbedBuilder {
  const desc = buildWelcomeLine(member, settings);
  const color = settings.welcomeEmbedColor ? parseHexColor(settings.welcomeEmbedColor) : 0x8B5CF6;

  return new EmbedBuilder()
    .setColor(color)
    .setDescription(desc);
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

    // 2. Send welcome message with "Wave to say hi!" button in #welcome (or #general fallback)
    if (settings.welcomeEnabled) {
      const targetChannel = await resolveWelcomeChannel(member.guild, settings);
      if (!targetChannel) {
        console.warn(`Welcome channel not found or not sendable in guild ${member.guild.id}.`);
        return;
      }

      const me = member.guild.members.me ?? await member.guild.members.fetchMe().catch(() => null);
      if (me && "permissionsIn" in targetChannel) {
        const perms = me.permissionsIn(targetChannel);
        if (!perms.has(PermissionsBitField.Flags.ViewChannel) || !perms.has(PermissionsBitField.Flags.SendMessages)) {
          console.warn(`Missing ViewChannel/SendMessages permission in welcome channel ${targetChannel.id}.`);
          return;
        }
      }

      const welcomeLine = buildWelcomeLine(member, settings);
      await targetChannel
        .send({
          content: welcomeLine,
          components: [buildWelcomeButtonRow()]
        })
        .catch((err: unknown) => {
          console.error(`Failed to send welcome message in ${targetChannel.id}:`, err);
        });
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
