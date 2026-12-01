import { prisma } from "../database/prisma.js";
import type { GuildSettings } from "../generated/prisma/client.js";

export async function getGuildSettings(guildId: string): Promise<GuildSettings> {
  const settings = await prisma.guildSettings.findUnique({
    where: { guildId }
  });

  if (settings) {
    return settings;
  }

  return await prisma.guildSettings.create({
    data: {
      guildId,
      welcomeEnabled: false,
      goodbyeEnabled: false,
      welcomeEmbedColor: "#5865F2",
      timezone: "Asia/Kolkata"
    }
  });
}

export async function updateGuildSettings(
  guildId: string,
  data: Partial<Omit<GuildSettings, "id" | "guildId" | "createdAt" | "updatedAt">>
): Promise<GuildSettings> {
  return await prisma.guildSettings.upsert({
    where: { guildId },
    update: data,
    create: {
      guildId,
      ...data
    }
  });
}

