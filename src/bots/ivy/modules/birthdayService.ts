import fs from "fs";
import path from "path";
import { AttachmentBuilder, type Client, type TextChannel } from "discord.js";
import { prisma } from "../../../database/prisma.js";
import { DEFAULT_TIMEZONE, getLocalDateParts } from "../../../utils/timezone.js";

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

export async function checkDailyBirthdays(client: Client): Promise<void> {
  const now = new Date();
  const candidates = await prisma.memberBirthday.findMany({
    where: { isPublic: true }
  });

  if (candidates.length === 0) return;

  const profiles = await prisma.userProfile.findMany({
    where: { userId: { in: candidates.map(c => c.userId) } },
    select: { userId: true, timezone: true }
  });
  const tzByUser = new Map(profiles.map(p => [p.userId, p.timezone || DEFAULT_TIMEZONE]));

  const birthdaysToday = candidates.filter(b => {
    const tz = tzByUser.get(b.userId) ?? DEFAULT_TIMEZONE;
    const local = getLocalDateParts(now, tz);
    const notAnnouncedYet = b.lastAnnouncedYear === null || b.lastAnnouncedYear < local.year;
    return notAnnouncedYet && b.birthMonth === local.month && b.birthDay === local.day;
  });

  if (birthdaysToday.length === 0) return;

  const bannerPath = path.join(process.cwd(), "assets", "images", "ivy_birthday_banner.jpg");
  const hasBanner = fs.existsSync(bannerPath);

  const channel = (await client.channels.fetch(BIRTHDAY_CHANNEL_ID).catch(() => null)) as TextChannel | null;
  if (!channel || !channel.isSendable()) return;

  for (const bday of birthdaysToday) {
    try {
      const tz = tzByUser.get(bday.userId) ?? DEFAULT_TIMEZONE;
      const localYear = getLocalDateParts(now, tz).year;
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
        data: { lastAnnouncedYear: localYear }
      });
    } catch (err) {
      console.error("Failed to announce birthday:", err);
    }
  }
}
