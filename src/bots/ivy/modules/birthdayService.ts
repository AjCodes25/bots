import { type Client, EmbedBuilder, type TextChannel } from "discord.js";
import { prisma } from "../../../database/prisma.js";
import { THEME } from "../../../utils/theme.js";

export async function setMemberBirthday(params: {
  userId: string;
  birthMonth: number;
  birthDay: number;
  isPublic: boolean;
}): Promise<void> {
  await prisma.memberBirthday.upsert({
    where: { userId: params.userId },
    create: {
      userId: params.userId,
      birthMonth: params.birthMonth,
      birthDay: params.birthDay,
      isPublic: params.isPublic
    },
    update: {
      birthMonth: params.birthMonth,
      birthDay: params.birthDay,
      isPublic: params.isPublic
    }
  });
}

export async function checkDailyBirthdays(client: Client): Promise<void> {
  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentDay = now.getDate();
  const currentYear = now.getFullYear();

  const birthdaysToday = await prisma.memberBirthday.findMany({
    where: {
      birthMonth: currentMonth,
      birthDay: currentDay,
      isPublic: true,
      OR: [
        { lastAnnouncedYear: null },
        { lastAnnouncedYear: { lt: currentYear } }
      ]
    }
  });

  if (birthdaysToday.length === 0) return;

  // Fetch celebration channels across guilds
  const guilds = await prisma.guildSettings.findMany({
    where: {
      celebrationChannelId: { not: null }
    }
  });

  for (const bday of birthdaysToday) {
    for (const g of guilds) {
      if (!g.celebrationChannelId) continue;

      try {
        const channel = await client.channels.fetch(g.celebrationChannelId) as TextChannel | null;
        if (channel && channel.isSendable()) {
          const embed = new EmbedBuilder()
            .setColor(THEME.WARNING)
            .setTitle("🎂 Happy Birthday from Outliers! 🎉")
            .setDescription(
              `>>> 🎈 **Wishing a fantastic Birthday to <@${bday.userId}>!**\nThank you for being an inspiring part of our community. May this year bring you focus, discipline, high achievement, and personal growth!`
            )
            .setFooter({ text: "Outliers Birthdays • Celebrating our community members" })
            .setTimestamp();

          await channel.send({
            content: `🎉 Happy Birthday <@${bday.userId}>! 🎂`,
            embeds: [embed]
          });
        }
      } catch (err) {
        console.error("Failed to announce birthday:", err);
      }
    }

    // Mark as announced for this year
    await prisma.memberBirthday.update({
      where: { id: bday.id },
      data: { lastAnnouncedYear: currentYear }
    });
  }
}
