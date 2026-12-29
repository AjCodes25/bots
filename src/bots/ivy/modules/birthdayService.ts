import fs from "fs";
import path from "path";
import { AttachmentBuilder, type Client, type TextChannel } from "discord.js";
import { prisma } from "../../../database/prisma.js";

export const BIRTHDAY_CHANNEL_ID = "1587388886294724658";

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

function getIstDateParts(date: Date = new Date()): {
  month: number;
  day: number;
  year: number;
} {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "numeric",
    day: "numeric"
  }).formatToParts(date);
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = parseInt(p.value, 10);
  }
  return { month: map.month!, day: map.day!, year: map.year! };
}

export async function checkDailyBirthdays(client: Client): Promise<void> {
  const { month: currentMonth, day: currentDay, year: currentYear } = getIstDateParts();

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

  const bannerPath = path.join(process.cwd(), "assets", "images", "ivy_birthday_banner.jpg");
  const hasBanner = fs.existsSync(bannerPath);

  const channel = (await client.channels.fetch(BIRTHDAY_CHANNEL_ID).catch(() => null)) as TextChannel | null;
  if (!channel || !channel.isSendable()) return;

  for (const bday of birthdaysToday) {
    try {
      const files = hasBanner
        ? [new AttachmentBuilder(bannerPath, { name: "ivy_birthday_banner.jpg" })]
        : [];

      await channel.send({
        content: `🎉 Happy Birthday <@${bday.userId}>! 🎂`,
        files,
        allowedMentions: { users: [bday.userId] }
      });

      // Mark as announced for this year
      await prisma.memberBirthday.update({
        where: { id: bday.id },
        data: { lastAnnouncedYear: currentYear }
      });
    } catch (err) {
      console.error("Failed to announce birthday:", err);
    }
  }
}
