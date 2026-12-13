import fs from "fs";
import path from "path";
import {
  EmbedBuilder,
  AttachmentBuilder,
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

export const WELCOME_STICKER_ID = "749054660769218631";

export function getWelcomeFiles(): AttachmentBuilder[] {
  return [];
}

export function buildWelcomeLine(
  member: GuildMember,
  settings?: GuildSettings
): string {
  return settings?.welcomeMessage
    ? formatTemplate(settings.welcomeMessage, member)
    : `👋 Welcome <@${member.id}>`;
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

async function sendWelcomeWave(
  channel: { send: (options: any) => Promise<any> },
  member: GuildMember,
  welcomeLine: string
): Promise<void> {
  await channel
    .send({
      content: welcomeLine,
      stickers: [WELCOME_STICKER_ID]
    })
    .catch(async () => {
      const waveSticker = member.guild.stickers.cache.find(
        s => s.name.toLowerCase().includes("wave")
      );
      await channel
        .send(
          waveSticker
            ? { content: welcomeLine, stickers: [waveSticker.id] }
            : { content: welcomeLine }
        )
        .catch(() => null);
    });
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

    const welcomeLine = buildWelcomeLine(member, settings);

    // 2. Send one-line welcome + wave sticker to configured welcome channel
    if (settings.welcomeEnabled && settings.welcomeChannel) {
      const channel = await member.guild.channels
        .fetch(settings.welcomeChannel)
        .catch(() => null);

      if (channel && channel.isSendable()) {
        await sendWelcomeWave(channel, member, welcomeLine);
      }
    }

    // 3. Also send wave + sticker in #general if it's a different channel
    const generalChannel = member.guild.channels.cache.find(
      c => c.isTextBased() && c.name.toLowerCase().includes("general")
    );
    if (
      generalChannel &&
      generalChannel.isSendable() &&
      generalChannel.id !== settings.welcomeChannel
    ) {
      await sendWelcomeWave(generalChannel, member, welcomeLine);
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
