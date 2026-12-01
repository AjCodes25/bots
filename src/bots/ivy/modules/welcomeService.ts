import {
  type GuildMember,
  EmbedBuilder,
  type TextChannel
} from "discord.js";
import { prisma } from "../../../database/prisma.js";
import { TEMPLATES } from "./instructionTemplates.js";
import { THEME } from "../../../utils/theme.js";

export async function handleGuildMemberAdd(member: GuildMember): Promise<void> {
  const guildId = member.guild.id;

  const settings = await prisma.guildSettings.findUnique({
    where: { guildId }
  });

  if (!settings || !settings.welcomeEnabled) return;

  // 1. Assign default role if configured
  if (settings.welcomeRoleId) {
    try {
      const role = member.guild.roles.cache.get(settings.welcomeRoleId);
      if (role) {
        await member.roles.add(role);
      }
    } catch (err) {
      console.error("Failed to assign default welcome role:", err);
    }
  }

  // 2. Send welcome message
  if (settings.welcomeChannel) {
    try {
      const channel = member.guild.channels.cache.get(settings.welcomeChannel) as TextChannel | undefined;
      if (channel && channel.isSendable()) {
        const customMessage = settings.welcomeMessage;
        const text = customMessage
          ? customMessage
              .replace(/{member_id}/g, member.id)
              .replace(/{user}/g, member.user.username)
              .replace(/{guild}/g, member.guild.name)
          : TEMPLATES.WELCOME.replace(/{member_id}/g, member.id);

        const embed = new EmbedBuilder()
          .setColor(THEME.PRIMARY)
          .setAuthor({
            name: `Welcome to Outliers • ${member.user.username}`,
            iconURL: member.user.displayAvatarURL()
          })
          .setTitle("👋 Welcome to Outliers!")
          .setDescription(text)
          .setThumbnail(member.user.displayAvatarURL())
          .setFooter({ text: "Ivy Community Manager • Let's grow together!" })
          .setTimestamp();

        await channel.send({
          content: `👋 Welcome <@${member.id}>!`,
          embeds: [embed]
        });
      }
    } catch (err) {
      console.error("Failed to send welcome message:", err);
    }
  }
}
