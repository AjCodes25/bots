import fs from "fs";
import path from "path";
import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  AttachmentBuilder,
  type Client,
  type Message,
  type MessageActionRowComponentBuilder
} from "discord.js";
import { getTodayNightCheckinTasks } from "./checkinService.js";
import { renderProgressBar } from "../../utils/theme.js";
import { prisma } from "../../database/prisma.js";
import { getActiveOrPausedUserTimer, formatDuration } from "../../bots/enzo/modules/taskTimerService.js";
import { activeStudySessions } from "../study/studyService.js";
import { getProductivityDayInfo } from "../../ui/dashboards/enzoDashboard.js";
import { getUserProfile } from "../users/userService.js";
import { DEFAULT_TIMEZONE, formatLocalDateKey, getLocalDateParts as getTzDateParts } from "../../utils/timezone.js";

async function getNightCheckinTimeStats(
  userId: string,
  tasks: Array<{ id: number; actualDurationSeconds: number }>
): Promise<{
  totalWorkSeconds: number;
  otherTimerSeconds: number;
  getTaskRecordedSec: (taskId: number, baseActualSec: number) => number;
}> {
  const profile = await getUserProfile(userId);
  const { dayStartUtc } = getProductivityDayInfo(new Date(), profile.timezone || DEFAULT_TIMEZONE);
  const [activeTimer, completedTodaySessions] = await Promise.all([
    getActiveOrPausedUserTimer(userId),
    prisma.timerSession.findMany({
      where: {
        userId,
        startedAt: { gte: dayStartUtc },
        status: "COMPLETED"
      },
      select: { sessionType: true, accumulatedSeconds: true }
    })
  ]);

  let liveTaskElapsedSec = 0;
  if (activeTimer) {
    liveTaskElapsedSec =
      activeTimer.status === "RUNNING"
        ? activeTimer.accumulatedSeconds +
          Math.max(0, Math.floor((Date.now() - activeTimer.lastResumedAt.getTime()) / 1000))
        : activeTimer.accumulatedSeconds;
  }

  const studySession = activeStudySessions.get(userId);
  const isStudyFocus = Boolean(
    studySession &&
    studySession.sessionType !== "SHORT_BREAK" &&
    studySession.sessionType !== "LONG_BREAK"
  );
  const liveStudySec = isStudyFocus && studySession
    ? Math.max(0, Math.floor((Date.now() - studySession.startedAt.getTime()) / 1000))
    : 0;

  let completedTaskSessionSec = 0;
  let completedOtherSessionSec = 0;
  for (const s of completedTodaySessions) {
    const sec = s.accumulatedSeconds ?? 0;
    if (s.sessionType === "TASK_TIMER") {
      completedTaskSessionSec += sec;
    } else if (s.sessionType !== "SHORT_BREAK" && s.sessionType !== "LONG_BREAK") {
      completedOtherSessionSec += sec;
    }
  }

  const taskActualSum = tasks.reduce((sum, t) => sum + (t.actualDurationSeconds ?? 0), 0);
  const taskTimerSeconds = Math.max(completedTaskSessionSec, taskActualSum) + liveTaskElapsedSec;
  const otherTimerSeconds = completedOtherSessionSec + liveStudySec;
  const totalWorkSeconds = taskTimerSeconds + otherTimerSeconds;

  const getTaskRecordedSec = (taskId: number, baseActualSec: number) =>
    baseActualSec + (activeTimer?.taskId === taskId ? liveTaskElapsedSec : 0);

  return { totalWorkSeconds, otherTimerSeconds, getTaskRecordedSec };
}

const COZY_PURPLE = 0x8B5CF6;
const lastSentDateByGuild = new Map<string, string>();
const lastSentDmByUser = new Map<string, string>();

function getLocalDateParts(now: Date, tz: string): { hour: number; minute: number; dateKey: string } {
  const p = getTzDateParts(now, tz);
  return {
    hour: p.hour,
    minute: p.minute,
    dateKey: formatLocalDateKey(now, tz)
  };
}

export function buildNightCheckinAnnouncement(): {
  embed: EmbedBuilder;
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
} {
  const embed = new EmbedBuilder()
    .setColor(COZY_PURPLE)
    .setTitle("🌙 Night Check-In is here!")
    .setDescription(
      "Review your day, update your tasks, and see what you accomplished.\n\n" +
      "*Your check-in and summary are completely private to you.*"
    )
    .setFooter({ text: "Click below to start your personal Night Check-In ✨" });

  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("btn:enzo:night_checkin_start")
      .setLabel("Start Night Check-In")
      .setEmoji("🌙")
      .setStyle(ButtonStyle.Primary)
  );

  return { embed, components: [row] };
}

export async function buildPersonalNightCheckinCard(
  userId: string,
  username: string
): Promise<{
  embed: EmbedBuilder;
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
  files: AttachmentBuilder[];
}> {
  const tasks = await getTodayNightCheckinTasks(userId);
  const { totalWorkSeconds, otherTimerSeconds, getTaskRecordedSec } = await getNightCheckinTimeStats(userId, tasks);
  const todayStr = new Date().toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric"
  });

  const nightCatPath = path.join(process.cwd(), "assets", "images", "enzo_night_cat.png");
  const files: AttachmentBuilder[] = [];
  const hasNightCat = fs.existsSync(nightCatPath);
  if (hasNightCat) {
    files.push(new AttachmentBuilder(nightCatPath, { name: "enzo_night_cat.png" }));
  }

  const formatCheckinTaskTime = (t: (typeof tasks)[number]) => {
    const recSec = getTaskRecordedSec(t.id, t.actualDurationSeconds ?? 0);
    const parts: string[] = [];
    if (t.estimatedMinutes) parts.push(`Est: \`${t.estimatedMinutes}m\``);
    parts.push(`Recorded: \`${recSec > 0 ? formatDuration(recSec) : "0m"}\``);
    return parts.join(" • ");
  };

  const taskLines = tasks.length > 0
    ? tasks.slice(0, 15).map(t =>
        t.status === "COMPLETED"
          ? `✅ ~~${t.title}~~ — ${formatCheckinTaskTime(t)}`
          : `☐ **${t.title}** — ${formatCheckinTaskTime(t)}`
      ).join("\n")
    : "*No tasks for today. You can still submit your check-in!*";

  const embed = new EmbedBuilder()
    .setColor(COZY_PURPLE)
    .setAuthor({ name: `${username} • ${todayStr}` })
    .setTitle("🌙 Night Check-In")
    .setDescription(
      `How was your day? Let's see what you completed!\n\n` +
      `**📅 Your Day's Goals**\n${taskLines}\n\n` +
      `🍅 **Other Timer Recorded:** \`${otherTimerSeconds > 0 ? formatDuration(otherTimerSeconds) : "0m"}\`\n` +
      `⏱️ **Total Time Spent Working:** \`${totalWorkSeconds > 0 ? formatDuration(totalWorkSeconds) : "0m"}\``
    )
    .setFooter({ text: "ℹ️ Don't worry, you can always update later!" });

  if (hasNightCat) {
    embed.setThumbnail("attachment://enzo_night_cat.png");
  }

  const components: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];

  if (tasks.length > 0) {
    const toggleMenu = new StringSelectMenuBuilder()
      .setCustomId(`menu:enzo:night_toggle:${userId}`)
      .setPlaceholder("✏️ Toggle tasks (mark completed or incomplete)...")
      .setMinValues(1)
      .setMaxValues(Math.min(tasks.length, 25))
      .addOptions(
        tasks.slice(0, 25).map(t =>
          new StringSelectMenuOptionBuilder()
            .setLabel(t.title.slice(0, 80))
            .setDescription(t.status === "COMPLETED" ? "Currently: Completed (select to undo)" : "Currently: Incomplete (select to complete)")
            .setValue(t.id.toString())
            .setEmoji(t.status === "COMPLETED" ? "✅" : "⬜")
        )
      );
    components.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(toggleMenu));
  }

  const actionRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:night_all_done:${userId}`)
      .setLabel("All Done ✨")
      .setEmoji("✅")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(tasks.every(t => t.status === "COMPLETED")),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:night_submit:${userId}`)
      .setLabel("Confirm")
      .setEmoji("✔️")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:night_skip:${userId}`)
      .setLabel("Skip")
      .setEmoji("⏭️")
      .setStyle(ButtonStyle.Secondary)
  );
  components.push(actionRow);

  return { embed, components, files };
}

export async function buildNightCheckinSummaryCard(
  userId: string,
  username: string
): Promise<{
  embed: EmbedBuilder;
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
}> {
  const tasks = await getTodayNightCheckinTasks(userId);
  const { totalWorkSeconds, otherTimerSeconds, getTaskRecordedSec } = await getNightCheckinTimeStats(userId, tasks);
  const completed = tasks.filter(t => t.status === "COMPLETED");
  const incomplete = tasks.filter(t => t.status !== "COMPLETED");
  const total = tasks.length;
  const pct = total > 0 ? Math.round((completed.length / total) * 100) : 100;
  const bar = renderProgressBar(completed.length, Math.max(1, total));

  const formatSummaryLine = (t: (typeof tasks)[number]) => {
    const recSec = getTaskRecordedSec(t.id, t.actualDurationSeconds ?? 0);
    const recStr = recSec > 0 ? formatDuration(recSec) : "0m";
    return t.estimatedMinutes
      ? `• ${t.title} — Est: \`${t.estimatedMinutes}m\` • Recorded: \`${recStr}\``
      : `• ${t.title} — Recorded: \`${recStr}\``;
  };

  const completedText = completed.length > 0
    ? completed.slice(0, 12).map(formatSummaryLine).join("\n")
    : "*None*";
  const incompleteText = incomplete.length > 0
    ? incomplete.slice(0, 12).map(formatSummaryLine).join("\n")
    : "*None — all done!* 🎉";

  const embed = new EmbedBuilder()
    .setColor(COZY_PURPLE)
    .setAuthor({ name: username })
    .setTitle("🌙 Night Check-In Summary")
    .setDescription(
      `**✅ Completed Tasks:**\n${completedText}\n\n` +
      `**❌ Incomplete Tasks:**\n${incompleteText}\n\n` +
      `🍅 **Other Timer Recorded:** \`${otherTimerSeconds > 0 ? formatDuration(otherTimerSeconds) : "0m"}\`\n` +
      `⏱️ **Total Time Spent Working:** \`${totalWorkSeconds > 0 ? formatDuration(totalWorkSeconds) : "0m"}\`\n` +
      `📊 **${completed.length} / ${total}** (**${pct}%**) • ${bar}\n` +
      `*Good night! Rest well and come back stronger tomorrow. 🌙*`
    );

  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:night_update:${userId}`)
      .setLabel("Update Check-In")
      .setEmoji("✏️")
      .setStyle(ButtonStyle.Secondary)
  );

  return { embed, components: [row] };
}

const publicNightSummaryMessages = new Map<string, string>();

function messageBelongsToUserNightCheckin(msg: Message, userId: string, botUserId?: string): boolean {
  if (botUserId && msg.author.id !== botUserId) return false;
  for (const row of msg.components) {
    if (!("components" in row)) continue;
    for (const comp of row.components) {
      if ("customId" in comp && comp.customId === `btn:enzo:night_update:${userId}`) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Ensures each user has one public Night Check-In summary message in #night-check-in,
 * editing their existing message in-place when they update/submit.
 */
export async function upsertPublicNightCheckinSummary(
  channel: {
    id: string;
    isSendable: () => boolean;
    messages?: { fetch: (options: any) => Promise<any> };
    send: (options: any) => Promise<Message>;
  },
  userId: string,
  username: string,
  botUserId?: string
): Promise<Message | null> {
  if (!channel.isSendable()) return null;

  const { embed, components } = await buildNightCheckinSummaryCard(userId, username);
  const payload = { content: `<@${userId}>`, embeds: [embed], components };
  const key = `${channel.id}:${userId}`;

  const cachedMsgId = publicNightSummaryMessages.get(key);
  if (cachedMsgId && channel.messages) {
    const cachedMsg = (await channel.messages.fetch(cachedMsgId).catch(() => null)) as Message | null;
    if (cachedMsg) {
      const edited = await cachedMsg.edit(payload).catch(() => null);
      if (edited) return edited;
    }
  }

  if (channel.messages) {
    const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
    if (recent && typeof recent.find === "function") {
      const existing = recent.find((m: Message) => messageBelongsToUserNightCheckin(m, userId, botUserId)) as
        | Message
        | undefined;
      if (existing) {
        publicNightSummaryMessages.set(key, existing.id);
        const edited = await existing.edit(payload).catch(() => null);
        if (edited) return edited;
      }
    }
  }

  const sent = await channel.send(payload).catch(() => null);
  if (sent) {
    publicNightSummaryMessages.set(key, sent.id);
  }
  return sent;
}

async function postNightCheckinToChannel(client: Client, dateKey: string): Promise<void> {
  const taskUsers = await prisma.task.findMany({
    distinct: ["userId"],
    select: { userId: true }
  });

  const activeUsers: Array<{ userId: string; username: string }> = [];
  for (const tu of taskUsers) {
    const tasks = await getTodayNightCheckinTasks(tu.userId);
    if (tasks.length === 0) continue;
    const user = await client.users.fetch(tu.userId).catch(() => null);
    if (!user || user.bot) continue;
    activeUsers.push({ userId: tu.userId, username: user.username });
  }

  const defaultTz = process.env.BOT_TIMEZONE ?? "Asia/Kolkata";

  for (const guild of client.guilds.cache.values()) {
    if (lastSentDateByGuild.get(guild.id) === dateKey) continue;

    const channel = guild.channels.cache.find(
      c => c.isTextBased() && c.name.toLowerCase().includes("night-check-in")
    );
    if (!channel || !channel.isSendable()) continue;

    // Persistent DB guard: survive all bot restarts/deploys so Night Check-In posts at most ONCE per day
    const alreadyRanInDb = await prisma.dailyCheckin
      .findFirst({
        where: { userId: guild.id, date: dateKey, type: "NIGHT_AUTO" }
      })
      .catch(() => null);
    if (alreadyRanInDb) {
      lastSentDateByGuild.set(guild.id, dateKey);
      continue;
    }

    // Prevent duplicate posts after bot restarts/deploys by checking recent channel history for today's dateKey
    if ("messages" in channel && channel.messages) {
      const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
      if (recent && typeof recent.some === "function") {
        const alreadyPostedToday = recent.some((m: Message) => {
          if (client.user && m.author.id !== client.user.id) return false;
          if (getLocalDateParts(m.createdAt, defaultTz).dateKey !== dateKey) return false;
          return m.embeds.some(e => e.title?.includes("Night Check-In"));
        });
        if (alreadyPostedToday) {
          lastSentDateByGuild.set(guild.id, dateKey);
          await prisma.dailyCheckin
            .create({ data: { userId: guild.id, date: dateKey, type: "NIGHT_AUTO" } })
            .catch(() => null);
          continue;
        }
      }
    }

    lastSentDateByGuild.set(guild.id, dateKey);
    await prisma.dailyCheckin
      .create({ data: { userId: guild.id, date: dateKey, type: "NIGHT_AUTO" } })
      .catch(() => null);

    for (const u of activeUsers) {
      const isMember =
        guild.members.cache.has(u.userId) ||
        (await guild.members.fetch(u.userId).then(() => true).catch(() => false));
      if (!isMember) continue;

      await upsertPublicNightCheckinSummary(
        channel as any,
        u.userId,
        u.username,
        client.user?.id
      );
    }
  }
}

export function initNightCheckinScheduler(client: Client): void {
  const targetHour = parseInt(process.env.NIGHT_CHECKIN_HOUR ?? "22", 10);
  const targetMinute = parseInt(process.env.NIGHT_CHECKIN_MINUTE ?? "0", 10);
  const DEMO_DONE_DATE = "2026-12-13";
  const sentNightUserDates = new Set<string>();

  setInterval(async () => {
    try {
      const now = new Date();
      const taskUsers = await prisma.task.findMany({
        distinct: ["userId"],
        select: { userId: true }
      });
      if (taskUsers.length === 0) return;

      const profiles = await prisma.userProfile.findMany({
        where: { userId: { in: taskUsers.map(u => u.userId) } },
        select: { userId: true, timezone: true }
      });
      const tzByUser = new Map(profiles.map(p => [p.userId, p.timezone || DEFAULT_TIMEZONE]));

      for (const guild of client.guilds.cache.values()) {
        const channel = guild.channels.cache.find(
          c => c.isTextBased() && c.name.toLowerCase().includes("night-check-in")
        );
        if (!channel || !channel.isSendable()) continue;

        for (const tu of taskUsers) {
          const userTz = tzByUser.get(tu.userId) ?? DEFAULT_TIMEZONE;
          const local = getLocalDateParts(now, userTz);
          if (local.dateKey === DEMO_DONE_DATE) continue;
          if (!(local.hour === targetHour && local.minute >= targetMinute && local.minute < targetMinute + 5)) {
            continue;
          }

          const memKey = `${guild.id}:${tu.userId}:${local.dateKey}`;
          if (sentNightUserDates.has(memKey)) continue;

          const alreadyRan = await prisma.dailyCheckin
            .findFirst({
              where: { userId: tu.userId, date: local.dateKey, type: "NIGHT_AUTO" }
            })
            .catch(() => null);
          if (alreadyRan) {
            sentNightUserDates.add(memKey);
            continue;
          }

          const isMember =
            guild.members.cache.has(tu.userId) ||
            (await guild.members.fetch(tu.userId).then(() => true).catch(() => false));
          if (!isMember) continue;

          const tasks = await getTodayNightCheckinTasks(tu.userId);
          if (tasks.length === 0) continue;

          const user = await client.users.fetch(tu.userId).catch(() => null);
          if (!user || user.bot) continue;

          sentNightUserDates.add(memKey);
          await prisma.dailyCheckin
            .create({ data: { userId: tu.userId, date: local.dateKey, type: "NIGHT_AUTO" } })
            .catch(() => null);

          await upsertPublicNightCheckinSummary(
            channel as any,
            tu.userId,
            user.username,
            client.user?.id
          );
        }
      }
    } catch (err) {
      console.error("Failed during Night Check-In channel dispatch:", err);
    }
  }, 30_000);

  console.log(`🌙 Night Check-In Scheduler initialized (${String(targetHour).padStart(2, "0")}:${String(targetMinute).padStart(2, "0")} per-user local time).`);
}
