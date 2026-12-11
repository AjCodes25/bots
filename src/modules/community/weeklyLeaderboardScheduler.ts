import { EmbedBuilder, type Client } from "discord.js";
import { prisma } from "../../database/prisma.js";
import { formatDuration } from "../../bots/enzo/modules/taskTimerService.js";

const COZY_PURPLE = 0x8B5CF6;
const lastSentWeekByGuild = new Map<string, string>();

export async function buildWeeklyFocusLeaderboardEmbed(guildName: string): Promise<EmbedBuilder> {
  const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const profiles = await prisma.userProfile.findMany({
    where: { weeklyFocusMinutes: { gt: 0 } },
    orderBy: { weeklyFocusMinutes: "desc" },
    take: 10
  });

  const rows: string[] = [];
  for (let i = 0; i < profiles.length; i++) {
    const p = profiles[i]!;
    const completedCount = await prisma.task.count({
      where: {
        userId: p.userId,
        status: "COMPLETED",
        completedAt: { gte: oneWeekAgo }
      }
    });

    const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `**#${i + 1}**`;
    const timeFormatted = formatDuration(p.weeklyFocusMinutes * 60);
    rows.push(`${medal} <@${p.userId}> — ⏱️ \`${timeFormatted}\` • ✅ \`${completedCount}\` tasks`);
  }

  const embed = new EmbedBuilder()
    .setColor(COZY_PURPLE)
    .setTitle("🏆 Weekly Focus Leaderboard")
    .setDescription(
      rows.length > 0
        ? `*Most focus time spent this week in **${guildName}** using \`/timer\` & tasks:*\n\n${rows.join("\n")}`
        : `*No focus sessions logged this week yet. Start a \`/timer\` to claim #1!*`
    )
    .setFooter({ text: "Enzo • Weekly Focus & Tasks • Every Saturday at 5:00 PM 💜" })
    .setTimestamp();

  return embed;
}

export function initWeeklyLeaderboardScheduler(client: Client): void {
  const targetDay = parseInt(process.env.LEADERBOARD_DAY ?? "6", 10); // 6 = Saturday
  const targetHour = parseInt(process.env.LEADERBOARD_HOUR ?? "17", 10); // 17 = 5 PM
  const targetMinute = parseInt(process.env.LEADERBOARD_MINUTE ?? "0", 10);

  setInterval(async () => {
    const now = new Date();
    const ist = new Date(now.toLocaleString("en-US", { timeZone: process.env.BOT_TIMEZONE ?? "Asia/Kolkata" }));
    if (
      ist.getDay() !== targetDay ||
      ist.getHours() < targetHour ||
      (ist.getHours() === targetHour && ist.getMinutes() < targetMinute)
    ) {
      return;
    }

    const weekKey = ist.toISOString().slice(0, 10);

    for (const guild of client.guilds.cache.values()) {
      if (lastSentWeekByGuild.get(guild.id) === weekKey) continue;

      const channel = guild.channels.cache.find(
        c => c.isTextBased() && c.name.toLowerCase().includes("leaderboard")
      );
      if (!channel || !channel.isSendable()) continue;

      lastSentWeekByGuild.set(guild.id, weekKey);
      const embed = await buildWeeklyFocusLeaderboardEmbed(guild.name);
      await channel.send({ embeds: [embed] }).catch(console.error);
    }
  }, 30_000);

  console.log(`🏆 Weekly Leaderboard Scheduler initialized (Sat ${String(targetHour).padStart(2, "0")}:${String(targetMinute).padStart(2, "0")} -> #leaderboard).`);
}
