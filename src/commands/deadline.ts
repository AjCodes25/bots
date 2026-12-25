import fs from "fs";
import path from "path";
import {
  SlashCommandBuilder,
  AttachmentBuilder,
  ContainerBuilder,
  TextDisplayBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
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
    const dayKeys = [0, 1, 2, 3].map(offset =>
      getLocalDayKey(new Date(now.getTime() + offset * 24 * 60 * 60 * 1000), tz)
    );

    const buckets: Record<number, typeof pending> = { 0: [], 1: [], 2: [], 3: [] };
    for (const task of pending) {
      if (!task.deadline) continue;
      const key = getLocalDayKey(task.deadline, tz);
      const idx = dayKeys.indexOf(key);
      if (idx !== -1) {
        buckets[idx]!.push(task);
      }
    }

    const formatBucket = (tasks: typeof pending) => {
      if (tasks.length === 0) return "*No tasks*";
      return tasks
        .map(t => {
          const unix = Math.floor(t.deadline!.getTime() / 1000);
          const est = t.estimatedMinutes ? ` • Est: \`${t.estimatedMinutes}m\`` : "";
          const rec = t.actualDurationSeconds > 0 ? ` • Recorded: \`${formatDuration(t.actualDurationSeconds)}\`` : "";
          return `• **${t.title}** — <t:${unix}:t> (<t:${unix}:R>)${est}${rec}`;
        })
        .join("\n");
    };

    const bannerPath = path.join(process.cwd(), "assets", "images", "enzo_deadline_banner.png");
    const files: AttachmentBuilder[] = [];
    const hasBanner = fs.existsSync(bannerPath);
    if (hasBanner) {
      files.push(new AttachmentBuilder(bannerPath, { name: "enzo_deadline_banner.png" }));
    }

    const body = [
      `**• Today**\n${formatBucket(buckets[0]!)}`,
      `**• Tomorrow**\n${formatBucket(buckets[1]!)}`,
      `**• In 2 Days**\n${formatBucket(buckets[2]!)}`,
      `**• In 3 Days**\n${formatBucket(buckets[3]!)}`,
      `*Timezone: ${tz}*`
    ].join("\n\n");

    const container = new ContainerBuilder()
      .setAccentColor(0x8B5CF6)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`### 📅 Deadline • ${interaction.user.username}`)
      );

    if (hasBanner) {
      container.addMediaGalleryComponents(
        new MediaGalleryBuilder().addItems(
          new MediaGalleryItemBuilder().setURL("attachment://enzo_deadline_banner.png")
        )
      );
    }

    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(body));

    await interaction.reply({
      components: [container],
      files,
      flags: [MessageFlags.IsComponentsV2, MessageFlags.Ephemeral]
    });
  }
};
