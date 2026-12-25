import fs from "fs";
import path from "path";
import {
  SlashCommandBuilder,
  AttachmentBuilder,
  ContainerBuilder,
  TextDisplayBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  MessageFlags,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import { getUserTasks } from "../modules/tasks/taskService.js";
import { getUserProfile } from "../modules/users/userService.js";
import { formatDuration } from "../bots/enzo/modules/taskTimerService.js";

function getLocalDayKey(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(date);
  }
}

function formatDayHeaderDate(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      month: "short",
      day: "numeric"
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      weekday: "short",
      month: "short",
      day: "numeric"
    }).format(date);
  }
}

function priorityBadge(priority: string): string {
  switch (priority.toLowerCase()) {
    case "high":
      return "🔴";
    case "low":
      return "🟢";
    case "medium":
    default:
      return "🟡";
  }
}

export const deadlineCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("deadline")
    .setDescription("View your upcoming task deadlines grouped by date"),

  async execute(interaction: ChatInputCommandInteraction) {
    const userId = interaction.user.id;
    const [pending, profile] = await Promise.all([
      getUserTasks(userId, "PENDING"),
      getUserProfile(userId)
    ]);

    const tz = profile.timezone || "Asia/Kolkata";
    const now = new Date();
    const dayOffsets = [0, 1, 2, 3];
    const dayDates = dayOffsets.map(offset => new Date(now.getTime() + offset * 24 * 60 * 60 * 1000));
    const dayKeys = dayDates.map(d => getLocalDayKey(d, tz));

    const buckets: Record<number, typeof pending> = { 0: [], 1: [], 2: [], 3: [] };
    for (const task of pending) {
      if (!task.deadline) continue;
      const key = getLocalDayKey(task.deadline, tz);
      const idx = dayKeys.indexOf(key);
      if (idx !== -1) {
        buckets[idx]!.push(task);
      }
    }

    for (const idx of dayOffsets) {
      buckets[idx]!.sort((a, b) => a.deadline!.getTime() - b.deadline!.getTime());
    }

    const totalUpcoming = dayOffsets.reduce((sum, idx) => sum + buckets[idx]!.length, 0);

    const formatBucket = (tasks: typeof pending) => {
      if (tasks.length === 0) return "> *No deadlines scheduled.*";
      return tasks
        .map(t => {
          const unix = Math.floor(t.deadline!.getTime() / 1000);
          const meta: string[] = [`⏰ <t:${unix}:t> (<t:${unix}:R>)`];
          if (t.estimatedMinutes) meta.push(`Est \`${t.estimatedMinutes}m\``);
          if (t.actualDurationSeconds > 0) meta.push(`Rec \`${formatDuration(t.actualDurationSeconds)}\``);
          return `> ${priorityBadge(t.priority)} **${t.title}**\n> ↳ ${meta.join(" • ")}`;
        })
        .join("\n");
    };

    const bannerPath = path.join(process.cwd(), "assets", "images", "enzo_deadline_banner.png");
    const files: AttachmentBuilder[] = [];
    const hasBanner = fs.existsSync(bannerPath);
    if (hasBanner) {
      files.push(new AttachmentBuilder(bannerPath, { name: "enzo_deadline_banner.png" }));
    }

    const dayLabels = ["📅 Today", "📆 Tomorrow", "🗓️ In 2 Days", "🗓️ In 3 Days"];
    const sections = dayOffsets.map(
      idx => `**${dayLabels[idx]}** *(${formatDayHeaderDate(dayDates[idx]!, tz)})*\n${formatBucket(buckets[idx]!)}`
    );

    const container = new ContainerBuilder()
      .setAccentColor(0x8B5CF6)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`### 📅 Upcoming Deadlines • ${interaction.user.username}`)
      );

    if (hasBanner) {
      container.addMediaGalleryComponents(
        new MediaGalleryBuilder().addItems(
          new MediaGalleryItemBuilder().setURL("attachment://enzo_deadline_banner.png")
        )
      );
    }

    container
      .addSeparatorComponents(
        new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
      )
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(sections.join("\n\n")))
      .addSeparatorComponents(
        new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `*📌 ${totalUpcoming} upcoming ${totalUpcoming === 1 ? "task" : "tasks"} (next 4 days)  •  🕒 ${tz}*`
        )
      );

    await interaction.reply({
      components: [container],
      files,
      flags: [MessageFlags.IsComponentsV2, MessageFlags.Ephemeral]
    });
  }
};
