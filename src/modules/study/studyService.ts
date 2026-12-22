import fs from "fs";
import path from "path";
import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type Client
} from "discord.js";
import { THEME } from "../../utils/theme.js";
import { prisma } from "../../database/prisma.js";

export interface StudySession {
  userId: string;
  channelId: string;
  sessionType: "POMODORO" | "DEEP_STUDY" | "SHORT_BREAK" | "LONG_BREAK" | "CUSTOM";
  label: string;
  durationMinutes: number;
  taskId?: number | null;
  startedAt: Date;
  endsAt: Date;
  timeoutHandle: NodeJS.Timeout;
  checkpointHandle?: NodeJS.Timeout;
  ephemeralFollowUp?: (options: any) => Promise<any>;
}

const SEGMENT_MS = 14 * 60 * 1000; // Refresh token every 14m to stay within Discord's 15m limit

export const activeStudySessions = new Map<string, StudySession>();

export function cancelStudySession(userId: string, recordElapsed: boolean = false): boolean {
  const existing = activeStudySessions.get(userId);
  if (!existing) return false;

  clearTimeout(existing.timeoutHandle);
  if (existing.checkpointHandle) clearTimeout(existing.checkpointHandle);
  activeStudySessions.delete(userId);

  if (recordElapsed) {
    const isBreak = existing.sessionType === "SHORT_BREAK" || existing.sessionType === "LONG_BREAK";
    const elapsedMinutes = Math.floor((Date.now() - existing.startedAt.getTime()) / 60_000);
    if (!isBreak && elapsedMinutes > 0) {
      prisma.userProfile.upsert({
        where: { userId },
        create: {
          userId,
          totalFocusMinutes: elapsedMinutes,
          dailyFocusMinutes: elapsedMinutes,
          weeklyFocusMinutes: elapsedMinutes
        },
        update: {
          totalFocusMinutes: { increment: elapsedMinutes },
          dailyFocusMinutes: { increment: elapsedMinutes },
          weeklyFocusMinutes: { increment: elapsedMinutes }
        }
      }).catch(console.error);
    }
  }

  return true;
}

export function buildStudyStationEmbed(): {
  embed: EmbedBuilder;
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const embed = new EmbedBuilder()
    .setColor(THEME.PRIMARY)
    .setTitle("📚 Bizzies Study & Pomodoro Station")
    .setDescription(
      ">>> **Welcome to your personal deep work hub!**\nChoose a study block or break below to start an automated countdown timer. The bot will notify you when it's time to rest or start your next block."
    )
    .addFields(
      {
        name: "🍅 25m Pomodoro Focus",
        value: "The gold standard: 25 minutes of high-intensity focus with zero distractions.",
        inline: true
      },
      {
        name: "📚 50m Deep Study Block",
        value: "Extended deep-work block for complex problem solving or writing.",
        inline: true
      },
      {
        name: "☕ 5m Short Break",
        value: "Rest your eyes, hydrate, and stretch before your next sprint.",
        inline: true
      },
      {
        name: "🌿 15m Long Rest",
        value: "Take a walk and disconnect after 3-4 consecutive study sprints.",
        inline: true
      }
    )
    .setFooter({ text: "Click any button below to start your study timer immediately!" })
    .setTimestamp();

  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("study_pomodoro_25")
      .setLabel("🍅 25m Pomodoro")
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId("study_deep_50")
      .setLabel("📚 50m Deep Study")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("study_break_5")
      .setLabel("☕ 5m Short Break")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId("study_break_15")
      .setLabel("🌿 15m Long Break")
      .setStyle(ButtonStyle.Secondary)
  );

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("study_custom_open")
      .setLabel("⚙️ Custom Study Timer")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("study_status_check")
      .setLabel("⏱️ Check Remaining Time")
      .setStyle(ButtonStyle.Secondary)
  );

  return { embed, components: [row1, row2] };
}

export function buildTimerCompletionPayload(params: {
  userId: string;
  label: string;
  durationMinutes: number;
  isBreak: boolean;
  taskId?: number | null;
  currentStreak?: number;
}): {
  content: string;
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
  files?: Array<{ attachment: string; name: string }>;
} {
  const bannerPath = path.join(process.cwd(), "assets", "images", "enzo_session_complete.png");
  const hasBanner = fs.existsSync(bannerPath);
  const files: Array<{ attachment: string; name: string }> = hasBanner
    ? [{ attachment: bannerPath, name: "enzo_session_complete.png" }]
    : [];

  if (params.isBreak) {
    const bellPath = path.join(process.cwd(), "assets", "sounds", "bell.wav");
    const breakFiles = fs.existsSync(bellPath) ? [{ attachment: bellPath, name: "bell_alarm.wav" }] : [];
    const embed = new EmbedBuilder()
      .setColor(THEME.PRIMARY)
      .setTitle("☕ Break Complete! Ready to Focus?")
      .setDescription(
        `>>> 🔔 **Time's up, <@${params.userId}>!**\nYour **${params.durationMinutes}-minute break** has ended. Hope you're refreshed and energized!\n\n**Ready to lock back in?** Choose an option below to dive back into deep work:`
      )
      .setFooter({ text: "Bizzies Study System • Deep Work Protocol" })
      .setTimestamp();

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`study_pomodoro_25_${params.userId}`)
        .setLabel("🍅 Start 25m Pomodoro")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`study_deep_50_${params.userId}`)
        .setLabel("📚 Start 50m Deep Study")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`study_break_5_${params.userId}`)
        .setLabel("☕ Extend Break 5m")
        .setStyle(ButtonStyle.Secondary)
    );

    return {
      content: `🔔 **DING DING DING!** 🔔 <@${params.userId}> **Your break is complete! Time to focus!**`,
      embeds: [embed],
      components: [row],
      files: breakFiles
    };
  }

  const streakDays = params.currentStreak ?? 1;
  const embed = new EmbedBuilder()
    .setColor(0xE879F9)
    .setDescription(`🌱 Take a well-deserved break, or start a new session! :)`)
    .addFields(
      {
        name: "🕒 Focus Time",
        value: `**${params.durationMinutes} min**`,
        inline: true
      },
      {
        name: "📊 Session Streak",
        value: `**${streakDays} ${streakDays === 1 ? "day" : "days"} 🔥**`,
        inline: true
      },
      {
        name: "⭐ Keep Going!",
        value: "You're doing amazing!",
        inline: true
      }
    );

  if (hasBanner) {
    embed.setImage("attachment://enzo_session_complete.png");
  }

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:start_new_session`)
      .setLabel("Start New Session")
      .setEmoji("▶️")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`study_break_5_${params.userId}`)
      .setLabel("Take a 5 min Break")
      .setEmoji("☕")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:view_stats`)
      .setLabel("View Stats")
      .setEmoji("📊")
      .setStyle(ButtonStyle.Secondary)
  );

  return {
    content: `<@${params.userId}>`,
    embeds: [embed],
    components: [row],
    files
  };
}

export function buildTimerCheckpointPayload(params: {
  userId: string;
  label: string;
  elapsedMinutes: number;
  remainingMinutes: number;
  endsAtUnix: number;
}): {
  content: string;
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const embed = new EmbedBuilder()
    .setColor(0x8B5CF6)
    .setTitle("⏱️ 14-Minute Focus Checkpoint")
    .setDescription(
      `✅ **${params.elapsedMinutes}m** completed on **${params.label}**!\n` +
      `⏳ **${params.remainingMinutes}m** remaining (ends <t:${params.endsAtUnix}:R>).\n\n` +
      `Click **Continue Timer** below so your final **Focus Session Complete!** alert stays dismissible in this chat.`
    );

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:continue_timer:${params.userId}`)
      .setLabel("Continue Timer")
      .setEmoji("▶️")
      .setStyle(ButtonStyle.Primary)
  );

  return {
    content: `<@${params.userId}>`,
    embeds: [embed],
    components: [row]
  };
}

export async function deliverTimerAlert(params: {
  client: Client;
  userId: string;
  channelId?: string | null;
  payload: ReturnType<typeof buildTimerCompletionPayload>;
  ephemeralFollowUp?: (options: any) => Promise<any>;
}): Promise<void> {
  // Strictly dismissible in the same channel (no public channel messages, no DMs)
  if (params.ephemeralFollowUp) {
    try {
      await params.ephemeralFollowUp({ ...params.payload, ephemeral: true });
      return;
    } catch {
      // Token expired (>15m) — user can click Refresh on their board to view the dismissible completion card
    }
  }
}

export function scheduleStudyCheckpoint(session: StudySession): void {
  if (session.checkpointHandle) {
    clearTimeout(session.checkpointHandle);
    session.checkpointHandle = undefined;
  }
  const remainingMs = session.endsAt.getTime() - Date.now();
  if (remainingMs <= SEGMENT_MS || !session.ephemeralFollowUp) return;

  session.checkpointHandle = setTimeout(async () => {
    if (!activeStudySessions.has(session.userId) || !session.ephemeralFollowUp) return;
    const now = Date.now();
    const elapsedMinutes = Math.max(1, Math.round((now - session.startedAt.getTime()) / 60_000));
    const remainingMinutes = Math.max(1, Math.ceil((session.endsAt.getTime() - now) / 60_000));
    const checkpointPayload = buildTimerCheckpointPayload({
      userId: session.userId,
      label: session.label,
      elapsedMinutes,
      remainingMinutes,
      endsAtUnix: Math.floor(session.endsAt.getTime() / 1000)
    });
    await session.ephemeralFollowUp({ ...checkpointPayload, ephemeral: true }).catch(() => null);
  }, SEGMENT_MS);
}

export function startStudySession(params: {
  client: Client;
  userId: string;
  channelId: string;
  sessionType: "POMODORO" | "DEEP_STUDY" | "SHORT_BREAK" | "LONG_BREAK" | "CUSTOM";
  label: string;
  durationMinutes: number;
  taskId?: number | null;
  ephemeralFollowUp?: (options: any) => Promise<any>;
}): { endsAt: Date } {
  cancelStudySession(params.userId);

  const now = Date.now();
  const durationMs = params.durationMinutes * 60 * 1000;
  const endsAt = new Date(now + durationMs);
  let completed = false;

  const fireCompletion = async () => {
    if (completed) return;
    completed = true;
    clearTimeout(timeoutHandle);
    clearInterval(driftGuard);
    const current = activeStudySessions.get(params.userId);
    if (current?.checkpointHandle) clearTimeout(current.checkpointHandle);
    activeStudySessions.delete(params.userId);

    let currentStreak = 1;
    const isBreak = params.sessionType === "SHORT_BREAK" || params.sessionType === "LONG_BREAK";
    if (!isBreak && params.durationMinutes > 0) {
      const updatedProfile = await prisma.userProfile.upsert({
        where: { userId: params.userId },
        create: {
          userId: params.userId,
          totalFocusMinutes: params.durationMinutes,
          dailyFocusMinutes: params.durationMinutes,
          weeklyFocusMinutes: params.durationMinutes
        },
        update: {
          totalFocusMinutes: { increment: params.durationMinutes },
          dailyFocusMinutes: { increment: params.durationMinutes },
          weeklyFocusMinutes: { increment: params.durationMinutes }
        }
      }).catch(() => null);
      if (updatedProfile) currentStreak = updatedProfile.currentStreak;
    }

    const payload = buildTimerCompletionPayload({
      userId: params.userId,
      label: params.label,
      durationMinutes: params.durationMinutes,
      isBreak,
      taskId: params.taskId,
      currentStreak
    });

    await deliverTimerAlert({
      client: params.client,
      userId: params.userId,
      channelId: params.channelId,
      payload,
      ephemeralFollowUp: current?.ephemeralFollowUp ?? params.ephemeralFollowUp
    });
  };

  const timeoutHandle = setTimeout(() => {
    void fireCompletion();
  }, durationMs);

  // Guard against setTimeout drift on long timers
  const driftGuard = setInterval(() => {
    if (!activeStudySessions.has(params.userId)) {
      clearInterval(driftGuard);
      return;
    }
    if (Date.now() >= endsAt.getTime()) {
      void fireCompletion();
    }
  }, 5000);

  const session: StudySession = {
    userId: params.userId,
    channelId: params.channelId,
    sessionType: params.sessionType,
    label: params.label,
    durationMinutes: params.durationMinutes,
    taskId: params.taskId,
    startedAt: new Date(now),
    endsAt,
    timeoutHandle,
    ephemeralFollowUp: params.ephemeralFollowUp
  };

  activeStudySessions.set(params.userId, session);
  scheduleStudyCheckpoint(session);

  return { endsAt };
}

