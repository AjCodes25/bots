import {
  Client,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle
} from "discord.js";
import { prisma } from "../../database/prisma.js";
import { getUserProfile } from "../users/userService.js";
import { formatCategory, formatPriority } from "./taskService.js";
import { THEME } from "../../utils/theme.js";

/**
 * Continuous background scheduler that tracks task deadlines
 * and fires 24h, 3h, 30m, and Overdue alerts!
 */
export function initDeadlineScheduler(client: Client) {
  console.log("🎯 Outliers Deadline Tracking Engine initialized.");

  setInterval(async () => {
    try {
      const now = new Date();
      const nowMs = now.getTime();

      // Find all pending tasks with deadlines
      const tasks = await prisma.task.findMany({
        where: {
          status: "PENDING",
          deadline: { not: null }
        }
      });

      for (const task of tasks) {
        if (!task.deadline) continue;

        const deadlineMs = task.deadline.getTime();
        const diffMs = deadlineMs - nowMs;

        let alertType: "24H" | "3H" | "30M" | "OVERDUE" | null = null;
        let updateField: "reminded24h" | "reminded3h" | "reminded30m" | "remindedOverdue" | null = null;

        if (diffMs <= 0 && !task.remindedOverdue) {
          alertType = "OVERDUE";
          updateField = "remindedOverdue";
        } else if (diffMs <= 30 * 60 * 1000 && diffMs > 0 && !task.reminded30m) {
          alertType = "30M";
          updateField = "reminded30m";
        } else if (diffMs <= 3 * 3600 * 1000 && diffMs > 30 * 60 * 1000 && !task.reminded3h) {
          alertType = "3H";
          updateField = "reminded3h";
        } else if (diffMs <= 24 * 3600 * 1000 && diffMs > 3 * 3600 * 1000 && !task.reminded24h) {
          alertType = "24H";
          updateField = "reminded24h";
        }

        if (!alertType || !updateField) continue;

        // Mark as reminded immediately in DB to prevent duplicate fires
        await prisma.task.update({
          where: { id: task.id },
          data: { [updateField]: true }
        });

        // Deliver notification
        await deliverDeadlineNotification(client, task, alertType);
      }
    } catch (err) {
      console.error("Error in deadline scheduler loop:", err);
    }
  }, 25_000);
}

async function deliverDeadlineNotification(
  client: Client,
  task: {
    id: number;
    userId: string;
    title: string;
    description: string | null;
    priority: string;
    category: string;
    deadline: Date | null;
  },
  alertType: "24H" | "3H" | "30M" | "OVERDUE"
) {
  try {
    const user = await client.users.fetch(task.userId).catch(() => null);
    if (!user) return;

    const profile = await getUserProfile(task.userId);
    if (!profile.dmReminders) return;

    let title = "";
    let color = THEME.PRIMARY;
    let description = "";

    if (alertType === "OVERDUE") {
      color = THEME.DANGER;
      title = "🚨 Task Overdue Alert!";
      description = `Your task **#${task.id}: ${task.title}** has passed its deadline! Please complete it or reschedule it.`;
    } else if (alertType === "30M") {
      color = THEME.WARNING;
      title = "⏰ Final Call: 30 Minutes Remaining!";
      description = `Your task **#${task.id}: ${task.title}** is due in less than **30 minutes**!`;
    } else if (alertType === "3H") {
      color = THEME.WARNING;
      title = "⏳ Approaching Deadline: 3 Hours Left";
      description = `Your task **#${task.id}: ${task.title}** is due in **3 hours**.`;
    } else if (alertType === "24H") {
      color = THEME.INFO;
      title = "🗓️ Upcoming Deadline: 24 Hours Notice";
      description = `Your task **#${task.id}: ${task.title}** is due tomorrow.`;
    }

    const embed = new EmbedBuilder()
      .setColor(color)
      .setTitle(title)
      .setDescription(`>>> ${description}`)
      .addFields(
        {
          name: "📌 Task Details",
          value: `**Category:** ${formatCategory(task.category)}\n**Priority:** ${formatPriority(task.priority)}`,
          inline: true
        },
        {
          name: "🕒 Deadline",
          value: task.deadline ? `<t:${Math.floor(task.deadline.getTime() / 1000)}:R>\n(<t:${Math.floor(task.deadline.getTime() / 1000)}:f>)` : "N/A",
          inline: true
        }
      )
      .setFooter({ text: "Outliers Productivity • Click below to mark done!" })
      .setTimestamp();

    if (task.description) {
      embed.addFields({
        name: "📝 Notes",
        value: task.description,
        inline: false
      });
    }

    const completeBtn = new ButtonBuilder()
      .setCustomId(`task_complete_${task.id}_${task.userId}`)
      .setLabel("Mark as Done")
      .setStyle(ButtonStyle.Success)
      .setEmoji("✅");

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(completeBtn);

    await user.send({
      embeds: [embed],
      components: [row]
    }).catch(async (dmError) => {
      // DMs are closed or blocked, log non-fatal
      console.warn(`Could not DM user ${user.tag} for task #${task.id}:`, (dmError as Error).message);
    });
  } catch (error) {
    console.error(`Failed to deliver deadline alert for task #${task.id}:`, error);
  }
}

