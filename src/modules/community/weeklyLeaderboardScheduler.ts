import fs from "fs";
import path from "path";
import {
  EmbedBuilder,
  AttachmentBuilder,
  ContainerBuilder,
  TextDisplayBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  MessageFlags,
  type Client
} from "discord.js";
import { prisma } from "../../database/prisma.js";
import { formatDuration } from "../../bots/enzo/modules/taskTimerService.js";
import {
  calculateLevelFromSeconds,
  getAllUsersTotalFocusSeconds,
  getRankForLevel
} from "./rankService.js";

const COZY_PURPLE = 0x8B5CF6;
const lastSentWeekByGuild = new Map<string, string>();

export async function buildWeeklyFocusLeaderboardEmbed(guildName: string): Promise<EmbedBuilder> {
  const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [profiles, weeklyTimerSessions, weeklyCompletedTasks] = await Promise.all([
    prisma.userProfile.findMany({
      select: { userId: true, weeklyFocusMinutes: true }
    }),
    prisma.timerSession.findMany({
      where: {
        status: "COMPLETED",
        endedAt: { gte: oneWeekAgo }
      },
      select: { userId: true, accumulatedSeconds: true }
    }),
    prisma.task.groupBy({
      by: ["userId"],
      where: {
        status: "COMPLETED",
        completedAt: { gte: oneWeekAgo }
      },
      _count: { id: true }
    })
  ]);

  const userStats = new Map<string, { focusSeconds: number; completedTasks: number }>();

  const ensure = (uid: string) => {
    let entry = userStats.get(uid);
    if (!entry) {
      entry = { focusSeconds: 0, completedTasks: 0 };
      userStats.set(uid, entry);
    }
    return entry;
  };

  for (const p of profiles) {
    if (p.weeklyFocusMinutes > 0) {
      ensure(p.userId).focusSeconds = Math.max(ensure(p.userId).focusSeconds, p.weeklyFocusMinutes * 60);
    }
  }

  const sessionSecsByUser = new Map<string, number>();
  for (const s of weeklyTimerSessions) {
    sessionSecsByUser.set(s.userId, (sessionSecsByUser.get(s.userId) ?? 0) + s.accumulatedSeconds);
  }
  for (const [uid, secs] of sessionSecsByUser.entries()) {
    if (secs > 0) {
      const entry = ensure(uid);
      entry.focusSeconds = Math.max(entry.focusSeconds, secs);
    }
  }

  for (const t of weeklyCompletedTasks) {
    if (t._count.id > 0) {
      ensure(t.userId).completedTasks = t._count.id;
    }
  }

  const ranked = Array.from(userStats.entries())
    .filter(([, v]) => v.focusSeconds > 0 || v.completedTasks > 0)
    .sort((a, b) => b[1].focusSeconds - a[1].focusSeconds || b[1].completedTasks - a[1].completedTasks)
    .slice(0, 10);

  const allTimeTotals = await getAllUsersTotalFocusSeconds(ranked.map(([uid]) => uid));

  const rows = ranked.map(([uid, v], i) => {
    const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `**#${i + 1}**`;
    const timeFormatted = v.focusSeconds > 0 ? formatDuration(v.focusSeconds) : "0s";
    const totalSec = allTimeTotals.get(uid) ?? 0;
    const level = calculateLevelFromSeconds(totalSec);
    const tier = getRankForLevel(level);
    const totalHours = (totalSec / 3600).toFixed(1).replace(/\.0$/, "");
    const rankBadge = tier
      ? ` [${tier.emoji}](https://discord.com "${tier.name} • ${totalHours}h spent")`
      : "";
    return `${medal} <@${uid}>${rankBadge} — ⏱️ \`${timeFormatted}\` • ✅ \`${v.completedTasks}\` tasks`;
  });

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

export async function buildWeeklyFocusLeaderboardV2Payload(guildName: string): Promise<{
  components: ContainerBuilder[];
  files: AttachmentBuilder[];
}> {
  const embed = await buildWeeklyFocusLeaderboardEmbed(guildName);
  const bannerPath = path.join(process.cwd(), "assets", "images", "enzo_leaderboard_banner.png");
  const files: AttachmentBuilder[] = [];
  const hasBanner = fs.existsSync(bannerPath);
  if (hasBanner) {
    files.push(new AttachmentBuilder(bannerPath, { name: "enzo_leaderboard_banner.png" }));
  }

  const container = new ContainerBuilder()
    .setAccentColor(COZY_PURPLE)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent("### 🏆 Weekly Focus Leaderboard")
    );

  if (hasBanner) {
    container.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(
        new MediaGalleryItemBuilder().setURL("attachment://enzo_leaderboard_banner.png")
      )
    );
  }

  container
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(embed.data.description ?? "")
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent("*Enzo • Weekly Focus & Tasks • Every Saturday at 5:00 PM 💜*")
    );

  return { components: [container], files };
}

export function initWeeklyLeaderboardScheduler(client: Client): void {
  const targetDay = parseInt(process.env.LEADERBOARD_DAY ?? "6", 10); // 6 = Saturday
  const targetHour = parseInt(process.env.LEADERBOARD_HOUR ?? "17", 10); // 17 = 5 PM IST
  const targetMinute = parseInt(process.env.LEADERBOARD_MINUTE ?? "0", 10);
  const tz = process.env.BOT_TIMEZONE ?? "Asia/Kolkata";

  setInterval(async () => {
    try {
      const now = new Date();
      const ist = new Date(now.toLocaleString("en-US", { timeZone: tz }));
      if (
        ist.getDay() !== targetDay ||
        ist.getHours() < targetHour ||
        (ist.getHours() === targetHour && ist.getMinutes() < targetMinute)
      ) {
        return;
      }

      const weekKey = new Intl.DateTimeFormat("en-CA", {
        timeZone: tz,
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).format(now);

      for (const guild of client.guilds.cache.values()) {
        if (lastSentWeekByGuild.get(guild.id) === weekKey) continue;

        // Persistent DB guard: survive all Railway restarts/deploys so it posts at most once per week
        const alreadySentInDb = await prisma.dailyCheckin
          .findFirst({
            where: { userId: guild.id, date: weekKey, type: "WEEKLY_LEADERBOARD_AUTO" }
          })
          .catch(() => null);
        if (alreadySentInDb) {
          lastSentWeekByGuild.set(guild.id, weekKey);
          continue;
        }

        const channel = guild.channels.cache.find(
          c => c.isTextBased() && c.name.toLowerCase().includes("leaderboard")
        );
        if (!channel || !channel.isSendable()) continue;

        lastSentWeekByGuild.set(guild.id, weekKey);
        await prisma.dailyCheckin
          .create({ data: { userId: guild.id, date: weekKey, type: "WEEKLY_LEADERBOARD_AUTO" } })
          .catch(() => null);

        const payload = await buildWeeklyFocusLeaderboardV2Payload(guild.name);
        await channel.send({ ...payload, flags: MessageFlags.IsComponentsV2 }).catch(console.error);
      }
    } catch (err) {
      console.error("Weekly leaderboard scheduler error:", err);
    }
  }, 30_000);

  console.log(`🏆 Weekly Leaderboard Scheduler initialized (Sat ${String(targetHour).padStart(2, "0")}:${String(targetMinute).padStart(2, "0")} IST -> #leaderboard).`);
}
