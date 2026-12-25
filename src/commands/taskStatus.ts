import {
  SlashCommandBuilder,
  EmbedBuilder,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import { getUserTasks } from "../modules/tasks/taskService.js";
import { formatDuration } from "../bots/enzo/modules/taskTimerService.js";
import { THEME } from "../utils/theme.js";

export const completedCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("completed")
    .setDescription("View your completed tasks and recorded focus time"),

  async execute(interaction: ChatInputCommandInteraction) {
    const userId = interaction.user.id;
    const completed = await getUserTasks(userId, "COMPLETED");

    const lines = completed.slice(0, 20).map(t => {
      const est = t.estimatedMinutes ? `Est: \`${t.estimatedMinutes}m\`` : null;
      const rec = `Recorded: \`${t.actualDurationSeconds > 0 ? formatDuration(t.actualDurationSeconds) : "0m"}\``;
      const when = t.completedAt ? `<t:${Math.floor(t.completedAt.getTime() / 1000)}:R>` : "";
      const meta = [est, rec, when].filter(Boolean).join(" • ");
      return `✅ **${t.title}** — ${meta}`;
    });

    const embed = new EmbedBuilder()
      .setColor(THEME.SUCCESS)
      .setAuthor({ name: `${interaction.user.username} • Completed Tasks` })
      .setTitle(`✅ Completed Tasks (${completed.length})`)
      .setDescription(
        lines.length > 0
          ? lines.join("\n") + (completed.length > 20 ? `\n\n*+${completed.length - 20} more completed tasks*` : "")
          : "*No completed tasks recorded yet.*"
      )
      .setTimestamp();

    await interaction.reply({ embeds: [embed], ephemeral: true });
  }
};

export const incompleteCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("incomplete")
    .setDescription("View your incomplete and pending tasks"),

  async execute(interaction: ChatInputCommandInteraction) {
    const userId = interaction.user.id;
    const pending = await getUserTasks(userId, "PENDING");
    const now = new Date();

    const lines = pending.slice(0, 20).map(t => {
      const est = t.estimatedMinutes ? `Est: \`${t.estimatedMinutes}m\`` : null;
      const rec = `Recorded: \`${t.actualDurationSeconds > 0 ? formatDuration(t.actualDurationSeconds) : "0m"}\``;
      const due = t.deadline
        ? `${t.deadline < now ? "⚠️ Due" : "📅 Due"} <t:${Math.floor(t.deadline.getTime() / 1000)}:R>`
        : null;
      const meta = [t.priority, est, rec, due].filter(Boolean).join(" • ");
      return `☐ **${t.title}** — ${meta}`;
    });

    const embed = new EmbedBuilder()
      .setColor(THEME.WARNING)
      .setAuthor({ name: `${interaction.user.username} • Incomplete Tasks` })
      .setTitle(`⏳ Incomplete Tasks (${pending.length})`)
      .setDescription(
        lines.length > 0
          ? lines.join("\n") + (pending.length > 20 ? `\n\n*+${pending.length - 20} more incomplete tasks*` : "")
          : "🎉 *All caught up! No incomplete tasks.*"
      )
      .setTimestamp();

    await interaction.reply({ embeds: [embed], ephemeral: true });
  }
};
