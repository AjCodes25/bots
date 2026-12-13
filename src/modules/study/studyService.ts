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
}

export const activeStudySessions = new Map<string, StudySession>();

export function cancelStudySession(userId: string, recordElapsed: boolean = false): boolean {
  const existing = activeStudySessions.get(userId);
  if (!existing) return false;

  clearTimeout(existing.timeoutHandle);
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
}): {
  content: string;
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
  files?: Array<{ attachment: string; name: string }>;
} {
  const bellPath = path.join(process.cwd(), "assets", "sounds", "bell.wav");
  const files = fs.existsSync(bellPath) ? [{ attachment: bellPath, name: "bell_alarm.wav" }] : [];

  if (params.isBreak) {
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
      files
    };
  }

  // Focus block completed: Warm Congratulation + 3 Dedicated Action Areas
  const durationText = params.durationMinutes > 0 ? `${params.durationMinutes} minutes` : "focus sprint";

  const embed = new EmbedBuilder()
    .setColor(THEME.SUCCESS)
    .setTitle("🔔 ⏰ DING DING DING! 100% FOCUS TIME COMPLETE! 🏆")
    .setDescription(
      `>>> 🌟 **Outstanding focus, <@${params.userId}>!**\n` +
      `You just crushed **${durationText}** of focused work on **"${params.label}"**!\n\n` +
      `📌 **1. Did the work complete?**\n` +
      `Mark your task as finished or keep it pending in your active list.\n\n` +
      `➕ **2. Need to add more time?**\n` +
      `Extend your session below to ride your flow momentum.\n\n` +
      `⏹️ **3. Halt or take a break?**\n` +
      `Hydrate, rest your eyes, or wrap up your session for today.`
    )
    .setFooter({ text: "Bizzies Focus Engine • 100% Focus Interval Reached" })
    .setTimestamp();

  // Row 1: Did the work complete?
  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(params.taskId ? `btn:enzo:task_done_${params.taskId}` : `btn:enzo:task_done_picker`)
      .setLabel("✅ Yes, Mark Task Done!")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:task_in_progress`)
      .setLabel("⏳ Still In Progress")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:open_reflection`)
      .setLabel("📝 Reflection Pop-up")
      .setStyle(ButtonStyle.Primary)
  );

  // Row 2: Add time?
  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:add_time_5`)
      .setLabel("➕ Add 5m")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:add_time_10`)
      .setLabel("➕ Add 10m")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:add_time_25`)
      .setLabel("🍅 Add 25m Sprint")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:add_time_custom`)
      .setLabel("⚙️ Add Custom Mins")
      .setStyle(ButtonStyle.Secondary)
  );

  // Row 3: Halt options
  const row3 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`study_break_5_${params.userId}`)
      .setLabel("☕ Take 5m Break")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`study_break_15_${params.userId}`)
      .setLabel("🌿 Take 15m Long Break")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:halt_session`)
      .setLabel("⏹️ Halt & Stop Session")
      .setStyle(ButtonStyle.Danger)
  );

  return {
    content: `🔔 **DING DING DING!** 🔔 <@${params.userId}> **YOUR FOCUS TIMER IS COMPLETE!** ⏰`,
    embeds: [embed],
    components: [row1, row2, row3],
    files
  };
}

export function startStudySession(params: {
  client: Client;
  userId: string;
  channelId: string;
  sessionType: "POMODORO" | "DEEP_STUDY" | "SHORT_BREAK" | "LONG_BREAK" | "CUSTOM";
  label: string;
  durationMinutes: number;
  taskId?: number | null;
}): { endsAt: Date } {
  cancelStudySession(params.userId);

  const now = Date.now();
  const durationMs = params.durationMinutes * 60 * 1000;
  const endsAt = new Date(now + durationMs);

  const timeoutHandle = setTimeout(async () => {
    activeStudySessions.delete(params.userId);

    const isBreak = params.sessionType === "SHORT_BREAK" || params.sessionType === "LONG_BREAK";
    if (!isBreak && params.durationMinutes > 0) {
      await prisma.userProfile.upsert({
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
      }).catch(console.error);
    }

    const payload = buildTimerCompletionPayload({
      userId: params.userId,
      label: params.label,
      durationMinutes: params.durationMinutes,
      isBreak,
      taskId: params.taskId
    });

    try {
      const channel = await params.client.channels.fetch(params.channelId).catch(() => null);
      if (channel && channel.isSendable()) {
        await channel.send(payload).catch(async () => {
          // Retry without attachment in case Attach Files permission is missing
          await channel.send({
            content: payload.content,
            embeds: payload.embeds,
            components: payload.components
          }).catch(console.error);
        });
      }
    } catch (err) {
      console.error("Failed to deliver channel study alarm:", err);
    }

    try {
      const user = await params.client.users.fetch(params.userId).catch(() => null);
      if (user) {
        await user.send({
          content: `🔔 **DING DING DING!** <@${params.userId}> Your **${params.durationMinutes}m** session (**${params.label}**) is complete!`,
          embeds: payload.embeds
        }).catch(() => null);
      }
    } catch (err) {
      console.error("Failed to deliver DM study alarm:", err);
    }
  }, durationMs);

  activeStudySessions.set(params.userId, {
    userId: params.userId,
    channelId: params.channelId,
    sessionType: params.sessionType,
    label: params.label,
    durationMinutes: params.durationMinutes,
    taskId: params.taskId,
    startedAt: new Date(now),
    endsAt,
    timeoutHandle
  });

  return { endsAt };
}

