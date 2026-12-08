import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import { getUserTasks } from "../modules/tasks/taskService.js";
import {
  buildEnzoDashboard,
  buildTaskManageCard,
  draftTaskSessions
} from "../ui/dashboards/enzoDashboard.js";
import { createTaskAddModal } from "../ui/modals/allModals.js";

export const taskCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("task")
    .setDescription("Manage your tasks")
    .addSubcommand(sub =>
      sub
        .setName("add")
        .setDescription("Open the Add Tasks popup directly")
    )
    .addSubcommand(sub =>
      sub
        .setName("edit")
        .setDescription("Edit or delete your pending tasks")
    )
    .addSubcommand(sub =>
      sub
        .setName("menu")
        .setDescription("Open your Today's Tasks board")
    )
    .addSubcommand(sub =>
      sub
        .setName("cancel")
        .setDescription("Cancel your current Add Tasks draft")
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const subcommand = interaction.options.getSubcommand();
    const userId = interaction.user.id;

    if (subcommand === "cancel") {
      const hadDraft = draftTaskSessions.delete(userId);
      await interaction.reply({
        content: hadDraft
          ? "✖️ Cancelled your current Add Tasks draft."
          : "⚪ You don't have an active Add Tasks draft to cancel.",
        ephemeral: true
      });
      return;
    }

    if (subcommand === "add") {
      await interaction.showModal(createTaskAddModal("Medium"));
      return;
    }

    if (subcommand === "edit") {
      const pendingTasks = await getUserTasks(userId, "PENDING");
      if (pendingTasks.length === 0) {
        await interaction.reply({
          content: "⚠️ You have no pending tasks to edit or delete. Use `/task add` or `/add` to create one!",
          ephemeral: true
        });
        return;
      }

      const { content, components } = buildTaskManageCard(pendingTasks);
      await interaction.reply({
        content,
        components,
        ephemeral: true
      });
      return;
    }

    // menu
    await interaction.deferReply();
    const { embed, components, files } = await buildEnzoDashboard(userId, interaction.user.username);
    await interaction.editReply({
      embeds: [embed],
      components,
      files
    });
  }
};
