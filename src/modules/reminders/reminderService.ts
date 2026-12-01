import { Client, EmbedBuilder } from "discord.js";
import { prisma } from "../../database/prisma.js";
import { THEME } from "../../utils/theme.js";

/**
 * Parses duration strings like:
 * "30s", "10m", "2h", "1d", "1w" or composites like "1h30m", "2d4h"
 * Returns milliseconds or null if invalid.
 */
export function parseDuration(input: string): number | null {
  const regex = /(?:(\d+)w)?(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/i;
  const trimmed = input.trim();

  // Simple number check: if just a single unit like "10m"
  const singleMatch = trimmed.match(/^(\d+)\s*(s|m|h|d|w)$/i);
  if (singleMatch) {
    const val = parseInt(singleMatch[1]!, 10);
    const unit = singleMatch[2]!.toLowerCase();
    switch (unit) {
      case "s":
        return val * 1000;
      case "m":
        return val * 60 * 1000;
      case "h":
        return val * 60 * 60 * 1000;
      case "d":
        return val * 24 * 60 * 60 * 1000;
      case "w":
        return val * 7 * 24 * 60 * 60 * 1000;
    }
  }

  // Composite check: "1h30m"
  const matches = trimmed.match(regex);
  if (!matches || matches[0] === "") return null;

  const weeks = parseInt(matches[1] || "0", 10);
  const days = parseInt(matches[2] || "0", 10);
  const hours = parseInt(matches[3] || "0", 10);
  const minutes = parseInt(matches[4] || "0", 10);
  const seconds = parseInt(matches[5] || "0", 10);

  const totalMs =
    weeks * 7 * 24 * 60 * 60 * 1000 +
    days * 24 * 60 * 60 * 1000 +
    hours * 60 * 60 * 1000 +
    minutes * 60 * 1000 +
    seconds * 1000;

  return totalMs > 0 ? totalMs : null;
}

export function getNextIntervalDate(current: Date, interval: string): Date {
  const next = new Date(current);
  switch (interval.toLowerCase()) {
    case "hourly":
      next.setHours(next.getHours() + 1);
      break;
    case "daily":
      next.setDate(next.getDate() + 1);
      break;
    case "weekly":
      next.setDate(next.getDate() + 7);
      break;
    default:
      next.setDate(next.getDate() + 1);
      break;
  }
  return next;
}

export async function createReminder(params: {
  guildId?: string | null;
  channelId: string;
  userId: string;
  message: string;
  remindAt: Date;
  isRecurring: boolean;
  repeatInterval?: string | null;
}) {
  return await prisma.reminder.create({
    data: {
      guildId: params.guildId,
      channelId: params.channelId,
      userId: params.userId,
      message: params.message,
      remindAt: params.remindAt,
      isRecurring: params.isRecurring,
      repeatInterval: params.repeatInterval
    }
  });
}

export async function getUserReminders(userId: string) {
  return await prisma.reminder.findMany({
    where: {
      userId,
      completed: false
    },
    orderBy: {
      remindAt: "asc"
    }
  });
}

export async function cancelReminder(id: number, userId: string) {
  const reminder = await prisma.reminder.findFirst({
    where: { id, userId }
  });

  if (!reminder) {
    return null;
  }

  return await prisma.reminder.delete({
    where: { id }
  });
}

/**
 * Polling scheduler: runs every 10 seconds and delivers any reminders
 * whose remindAt timestamp has arrived. Survives bot restarts!
 */
export function initReminderScheduler(client: Client) {
  console.log("⏰ Persistent Reminder Scheduler initialized.");

  setInterval(async () => {
    try {
      const now = new Date();
      const dueReminders = await prisma.reminder.findMany({
        where: {
          completed: false,
          remindAt: { lte: now }
        }
      });

      for (const rem of dueReminders) {
        try {
          const channel = await client.channels.fetch(rem.channelId).catch(() => null);

          if (channel && channel.isSendable()) {
            const embed = new EmbedBuilder()
              .setColor(THEME.WARNING)
              .setAuthor({
                name: "NexusBot Reminder Service",
                iconURL: client.user?.displayAvatarURL()
              })
              .setTitle("⏰ Reminder Notification")
              .setDescription(
                `>>> **Hey <@${rem.userId}>! Here is what you asked me to remember:**\n\n📌 **${rem.message}**`
              )
              .addFields(
                {
                  name: "🗓️ Scheduled Time",
                  value: `<t:${Math.floor(rem.remindAt.getTime() / 1000)}:F> (<t:${Math.floor(rem.remindAt.getTime() / 1000)}:R>)`,
                  inline: true
                },
                {
                  name: "🔁 Cadence",
                  value: rem.isRecurring && rem.repeatInterval ? `Every **${rem.repeatInterval}**` : "One-time notice",
                  inline: true
                }
              )
              .setFooter({
                text: `Reminder #${rem.id} • Use /remind set to schedule another reminder`
              })
              .setTimestamp();

            await channel.send({
              content: `🔔 <@${rem.userId}>`,
              embeds: [embed]
            });
          }

          // Handle recurrence or completion
          if (rem.isRecurring && rem.repeatInterval) {
            const nextDate = getNextIntervalDate(now, rem.repeatInterval);
            await prisma.reminder.update({
              where: { id: rem.id },
              data: { remindAt: nextDate }
            });
          } else {
            await prisma.reminder.update({
              where: { id: rem.id },
              data: { completed: true }
            });
          }
        } catch (deliveryError) {
          console.error(`Failed to deliver reminder #${rem.id}:`, deliveryError);
        }
      }
    } catch (pollError) {
      console.error("Error in reminder polling cycle:", pollError);
    }
  }, 10_000);
}
